#!/usr/bin/env bash
set -euo pipefail

main() {
	if [[ "${BASH_SOURCE[0]}" != "$0" ]]; then return; fi
	local action='' dry="${npm_config_dry_run:-false}" current version requested=''
	parse_args "$@"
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
		patch | minor | major | alpha | beta | tag)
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
		echo "Would push release/v$version, open a PR into master, then squash-merge when GitHub allows it."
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
	git fetch origin master
	[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/master)" ]] || fail 'Update master first.'
	if [[ "$action" != tag ]]; then
		assert_tag_available
		create_release_pr
	fi
	tag_release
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
		--body "Release koa-compose@$version. The release command squash-merges this PR when GitHub allows it and tags the merge.")
	echo "$pr"
	wait_for_release_pr "$pr" "$head"
	git switch master
	git pull --ff-only origin master
}

wait_for_release_pr() {
	local url=${1:?} expected=${2:?} deadline=$((SECONDS + 90 * 60)) submitted=false
	local snapshot head base base_sha state readiness updating=''
	echo "Waiting for GitHub to allow merging $url"
	while ((SECONDS < deadline)); do
		snapshot=$(release_pr_status "$url")
		read -r head base base_sha state readiness merge_sha <<<"$snapshot"
		validate_release_pr
		if [[ "$state" == MERGED ]]; then return; fi
		advance_release_pr
		sleep 30
	done
	fail "Timed out waiting for $url. See .github/RELEASING.md for recovery."
}

release_pr_status() {
	gh pr view "$1" --json headRefOid,baseRefName,baseRefOid,state,mergeStateStatus,mergeCommit --jq '
		[.headRefOid, .baseRefName, .baseRefOid, .state, (.mergeStateStatus // "UNKNOWN"), .mergeCommit.oid] | @tsv'
}

validate_branch_update() {
	local parents previous merged_base
	parents=$(gh api "repos/koajs/compose/commits/$head" --jq '
		select(.parents | length == 2) | [.parents[].sha] | @tsv')
	read -r previous merged_base <<<"$parents"
	[[ "$previous" == "$expected" ]] || fail "Unexpected branch update on $url."
	if [[ "$merged_base" == "$updating" ]]; then return; fi

	# master can advance both before the update and before the next poll.
	git fetch origin master
	git merge-base --is-ancestor "$updating" "$merged_base" || fail "Unexpected branch update on $url."
	git merge-base --is-ancestor "$merged_base" origin/master || fail "Unexpected branch update on $url."
}

validate_release_pr() {
	if [[ "$head" != "$expected" ]]; then
		[[ -n "$updating" ]] || fail "Release PR head changed on $url."
		validate_branch_update
		expected=$head
		updating=''
	fi
	[[ "$base" == master ]] || fail "Release PR no longer targets master on $url."
	if [[ "$state" == MERGED ]]; then
		[[ -n "$merge_sha" ]] || fail "Missing merge commit for $url."
		return
	fi
	[[ "$state" == OPEN ]] || fail "Release PR closed without merging on $url."
	[[ "$readiness" != DIRTY ]] || fail "Merge conflict on $url."
}

advance_release_pr() {
	if [[ "$submitted" == true ]]; then return; fi
	if [[ -n "$updating" ]]; then return; fi
	case "$readiness" in
	CLEAN | UNSTABLE)
		gh pr merge "$url" --squash --match-head-commit "$expected"
		submitted=true
		;;
	BEHIND)
		gh pr update-branch "$url"
		updating=$base_sha
		;;
	esac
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
