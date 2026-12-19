#!/usr/bin/env bash
set -euo pipefail

main() {
	if [[ "${BASH_SOURCE[0]}" != "$0" ]]; then return; fi
	local action='' dry="${npm_config_dry_run:-false}" current version requested=''
	parse_args "$@"
	if [[ "$action" == check ]]; then
		check_release_environment
		return
	fi
	current=$(node -p 'require("./package.json").version')
	version=$(release_version)
	[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta)\.[0-9]+)?$ ]] || fail 'Invalid version.'
	if [[ "$dry" == true ]]; then
		preview
		return
	fi
	release
}

parse_args() {
	local arg
	for arg in "$@"; do
		case "$arg" in
		--dry-run) dry=true ;;
		check | patch | minor | major | alpha | beta | tag)
			[[ -z "$action" ]] || fail 'Choose one release type.'
			action=$arg
			;;
		[0-9]* | v[0-9]*)
			[[ "$action" == tag ]] || fail 'Only release:tag accepts a version.'
			[[ -z "$requested" ]] || fail 'Choose one release version.'
			requested=${arg#v}
			;;
		*) fail "Unknown release option $arg" ;;
		esac
	done
}

release_version() {
	case "$action" in
	tag) printf '%s\n' "${requested:-$current}" ;;
	alpha | beta)
		local increment=preminor
		[[ "$current" == *-* ]] && increment=prerelease
		release-it "$increment" --preRelease="$action" --no-git --release-version
		;;
	'')
		[[ "$dry" == true ]] || fail 'Choose patch, minor, major, alpha, beta or tag.'
		local bump=patch
		[[ "$current" == 4.2.0 ]] && bump=minor
		release-it "$bump" --no-git --release-version
		;;
	*) release-it "$action" --no-git --release-version ;;
	esac
}

preview() {
	if [[ "$action" != tag ]]; then
		release-it "$version" --no-git --ci --dry-run
		echo "Would push release/v$version, open a PR into master, wait for checks and approval, then squash-merge."
	elif git show-ref --verify --quiet "refs/tags/v$version"; then
		echo "v$version already exists locally. Only a tag matching the merged release PR can be pushed."
		return
	fi
	echo "Would tag the merged release PR as v$version to trigger npm publishing via OIDC."
}

release() {
	local branch="release/v$version" changes merge_sha=''
	[[ "$(git rev-parse --abbrev-ref HEAD)" == master ]] || fail 'Start from master.'
	changes=$(git status --porcelain)
	[[ -z "$changes" ]] || fail 'Working tree must be clean.'
	gh auth status --active >/dev/null
	check_release_environment
	git fetch origin master
	[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/master)" ]] || fail 'Update master first.'
	if [[ "$action" != tag ]]; then
		assert_tag_available
		create_release_pr
	fi
	tag_release
}

check_release_environment() {
	local environment=repos/koajs/compose/environments/release prevent_self_review tags
	prevent_self_review=$(gh api "$environment" --jq '
		select(.deployment_branch_policy.custom_branch_policies == true)
		| .protection_rules[]?
		| select(.type == "required_reviewers" and (.reviewers | length) > 0)
		| .prevent_self_review | booleans
	') || fail 'Cannot read the GitHub release environment. See .github/RELEASING.md.'
	[[ -n "$prevent_self_review" ]] || fail 'Restrict deployments and require at least one reviewer. See .github/RELEASING.md.'
	tags=$(gh api "$environment/deployment-branch-policies" --jq '
		.total_count == 1 and .branch_policies[0].type == "tag" and .branch_policies[0].name == "v*.*.*"
	') || fail 'Cannot verify release deployment tags.'
	[[ "$tags" == true ]] || fail 'Allow only v*.*.* tags in the release environment.'
	echo 'The release environment requires approval and allows only v*.*.* tags.'
	if [[ "$prevent_self_review" == true ]]; then
		echo 'Another reviewer must approve the deployment.'
	else
		echo 'A listed reviewer can approve their own deployment.'
	fi
}

assert_tag_available() {
	local remote
	remote=$(git ls-remote --tags origin "refs/tags/v$version")
	[[ -z "$remote" ]] || fail "v$version already exists on origin."
	if git show-ref --verify --quiet "refs/tags/v$version"; then
		fail "v$version already exists locally."
	fi
}

create_release_pr() {
	local head pr
	git switch --no-track --create "$branch"
	release-it "$version" --ci
	head=$(git rev-parse HEAD)
	pr=$(gh pr create --base master --head "$branch" --title "chore(release): v$version" \
		--body "Release koa-compose@$version. After checks and approval, the release command squash-merges this PR and tags the merge.")
	echo "$pr"
	wait_for_release_pr "$pr" "$head"
	git switch master
	git pull --ff-only origin master
}

wait_for_release_pr() {
	local url=${1:?} expected=${2:?} deadline=$((SECONDS + 90 * 60)) submitted=false
	local snapshot head base state review readiness checks
	echo "Waiting for checks and approval on $url"
	while ((SECONDS < deadline)); do
		snapshot=$(release_pr_status "$url")
		read -r head base state review readiness checks merge_sha <<<"$snapshot"
		validate_release_pr
		if [[ "$state" == MERGED ]]; then return; fi
		if ready_to_merge; then
			gh pr merge "$url" --squash --match-head-commit "$expected"
			submitted=true
			continue
		fi
		sleep 30
	done
	fail "Timed out waiting for $url. See .github/RELEASING.md for recovery."
}

release_pr_status() {
	gh pr view "$1" --json headRefOid,baseRefName,state,reviewDecision,mergeStateStatus,statusCheckRollup,mergeCommit --jq '
		def passed:
			(.conclusion // .state) == "SUCCESS" or
			(.workflowName != "Node.js CI" and (.conclusion == "NEUTRAL" or .conclusion == "SKIPPED"));
		def failed:
			.state == "FAILURE" or .state == "ERROR" or (.status == "COMPLETED" and (passed | not));
		def checks:
			if any(.statusCheckRollup[]; failed) then "FAILED"
			elif any(.statusCheckRollup[]; .workflowName == "Node.js CI")
				and all(.statusCheckRollup[]; passed) then "PASSED"
			else "PENDING" end;
		[.headRefOid, .baseRefName, .state, (.reviewDecision // "PENDING"),
			(.mergeStateStatus // "UNKNOWN"), checks, .mergeCommit.oid] | @tsv'
}

validate_release_pr() {
	[[ "$head" == "$expected" ]] || fail "Release PR head changed on $url."
	[[ "$base" == master ]] || fail "Release PR no longer targets master on $url."
	[[ "$state" != CLOSED ]] || fail "Release PR closed without merging on $url."
	[[ "$checks" != FAILED ]] || fail "Checks failed on $url."
	[[ "$review" != CHANGES_REQUESTED ]] || fail "Changes requested on $url."
	[[ "$readiness" != DIRTY ]] || fail "Merge conflict on $url."
	[[ "$readiness" != BEHIND ]] || fail "Update the release branch on $url."
	if [[ "$state" == MERGED ]]; then
		[[ "$review" == APPROVED ]] || fail "Cannot verify approval for merged PR $url."
		[[ "$checks" == PASSED ]] || fail "Cannot verify checks for merged PR $url."
	fi
}

ready_to_merge() {
	[[ "$state" == OPEN ]] || return 1
	[[ "$submitted" == false ]] || return 1
	[[ "$checks" == PASSED ]] || return 1
	[[ "$review" == APPROVED ]] || return 1
	[[ "$readiness" == CLEAN ]]
}

tag_release() {
	local sha="$merge_sha" tag="v$version" merged_version
	if [[ "$action" == tag ]]; then
		sha=$(gh pr list --state merged --base master --head "$branch" \
			--json mergeCommit,isCrossRepository --jq '.[] | select(.isCrossRepository == false) | .mergeCommit.oid')
	fi
	[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || fail "Expected one merged PR for $branch."
	git merge-base --is-ancestor "$sha" origin/master || fail 'Release commit is missing from master.'
	merged_version=$(git show "$sha:package.json" | node -p 'JSON.parse(require("node:fs").readFileSync(0)).version')
	[[ "$merged_version" == "$version" ]] || fail 'Release version mismatch.'
	if git show-ref --verify --quiet "refs/tags/$tag"; then
		[[ "$(git rev-parse "refs/tags/$tag^{commit}")" == "$sha" ]] || fail "$tag already points elsewhere."
	else
		git tag --annotate "$tag" --message "$tag" "$sha"
	fi
	git push --no-follow-tags origin "refs/tags/$tag"
}

fail() {
	printf '%s\n' "$*" >&2
	exit 1
}

main "$@"
