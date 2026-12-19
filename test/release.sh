#!/usr/bin/env bash
set -euo pipefail

main() {
	work=$(mktemp -d "$PWD/node_modules/release-test.XXXXXXXX")
	trap 'rm -rf "$work"' EXIT
	extract_check publish
	extract_check github-release
	mock_github
	test_publish_environment
	test_release_pr
	npm run release:tag:dry -- 4.1.0 | grep -F 'v4.1.0'
	cd "$work"
	test_tag publish
	test_tag github-release
	export GITHUB_OUTPUT="$work/output" INTEGRITY=matching
	export GITHUB_JOB=publish
	test_retries
	test_new_releases
	export GITHUB_JOB=github-release
	test_release_only_retry
}

mock_github() {
	cat >"$work/gh" <<'BASH'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == api && "$3" == --jq ]]
case "$2" in
repos/koajs/compose/commits/refs/tags/v4.3.0)
    [[ "$target" != missing ]]
    data=$(jq -n --arg sha "$target" '{sha: $sha}') ;;
*) exit 1 ;;
esac
printf '%s\n' "$data" | jq -r "$4"
BASH
	chmod +x "$work/gh"
	export PATH="$work:$PATH"
}

test_publish_environment() {
	yq -e '.jobs.publish.environment == "release" and
		([.jobs.pack.steps[].env.GH_TOKEN] | all_c(. == null))' .github/workflows/release.yml
}

test_release_pr() (
	source scripts/release.sh
	mock_pr_commands
	mock_branch_history
	local ready pending unstable merged merge_sha delay=30
	sleep() { SECONDS=$((SECONDS + delay)); }
	ready='{"state":"OPEN","headRefOid":"original","baseRefName":"master","baseRefOid":"base","mergeStateStatus":"CLEAN"}'
	pending=$(jq -c '.mergeStateStatus = "BLOCKED"' <<<"$ready")
	unstable=$(jq -c '.mergeStateStatus = "UNSTABLE"' <<<"$ready")
	merged=$(jq -c '.state = "MERGED" | .mergeCommit.oid = "squash"' <<<"$ready")
	expect_merge original "$pending" "$ready" "$ready" "$merged"
	expect_merge original "$unstable" "$merged"
	wait_for_release_pr example original <<<"$merged"
	[[ "$merge_sha" == squash ]]
	test_branch_update "$ready" "$merged"
	delay=5400
	test_blocked_prs "$ready"
	[[ ! -s "$work/merges" ]]
)

expect_merge() {
	local commit=${1:?}
	shift
	wait_for_release_pr example original < <(printf '%s\n' "$@")
	[[ "$(cat "$work/merges")" == "pr merge example --squash --match-head-commit $commit" ]]
	: >"$work/merges"
}

test_branch_update() {
	local ready=${1:?} merged=${2:?} behind updated update_parents='original base'
	behind=$(jq -c '.mergeStateStatus = "BEHIND"' <<<"$ready")
	updated=$(jq -c '.headRefOid = "updated"' <<<"$ready")
	merged=$(jq -c '.headRefOid = "updated"' <<<"$merged")
	expect_merge updated "$behind" "$behind" "$updated" "$merged"
	[[ "$(cat "$work/updates")" == 'pr update-branch example' ]]
	update_parents='original newer'
	updated=$(jq -c '.baseRefOid = "newest"' <<<"$updated")
	expect_merge updated "$behind" "$updated" "$merged"
	expect_rejected_update 'changed base' "$behind" "$updated"
	expect_rejected_update 'original older' "$behind" "$updated"
	expect_rejected_update 'original unrelated' "$behind" "$updated"
}

expect_rejected_update() {
	local update_parents=${1:?}
	shift
	if (wait_for_release_pr example original < <(printf '%s\n' "$@")) >"$work/log" 2>&1; then
		echo "Accepted unexpected parents: $update_parents" >&2
		exit 1
	fi
	grep -Fq 'Unexpected branch update' "$work/log"
	[[ ! -s "$work/merges" ]]
}

mock_branch_history() {
	git() {
		case "$*" in
		'fetch origin master') return 0 ;;
		'merge-base --is-ancestor base newer' | 'merge-base --is-ancestor base unrelated') return 0 ;;
		'merge-base --is-ancestor newer origin/master' | 'merge-base --is-ancestor older origin/master') return 0 ;;
		*) return 1 ;;
		esac
	}
}

mock_pr_commands() {
	gh() {
		local response
		case "$1 $2" in
		'pr view')
			IFS= read -r response || exit 1
			jq -r "$7" <<<"$response"
			;;
		'pr merge') echo "$*" >>"$work/merges" ;;
		'pr update-branch') echo "$*" >>"$work/updates" ;;
		'api repos/koajs/compose/commits/updated')
			jq -nr --arg parents "$update_parents" '{parents: ($parents | split(" ") | map({sha: .}))}' | jq -r "$4"
			;;
		*) exit 1 ;;
		esac
	}
}

test_blocked_prs() {
	expect_stopped "$1" '.mergeStateStatus = "BLOCKED"' 'Timed out'
	expect_stopped "$1" '.mergeStateStatus = "UNKNOWN"' 'Timed out'
	expect_stopped "$1" '.mergeStateStatus = "DIRTY"' 'Merge conflict'
	expect_stopped "$1" '.headRefOid = "changed"' 'head changed'
	expect_stopped "$1" '.baseRefName = "other"' 'no longer targets master'
	expect_stopped "$1" '.state = "CLOSED"' 'closed without merging'
	expect_stopped "$1" '.state = "MERGED"' 'Missing merge commit'
}

expect_stopped() {
	local fixture=${1:?} change=${2:?} error=${3:?} snapshot
	snapshot=$(jq -c "$change" <<<"$fixture")
	if (wait_for_release_pr example original <<<"$snapshot") >"$work/log" 2>&1; then
		echo "Release accepted $change" >&2
		exit 1
	fi
	grep -Fq "$error" "$work/log"
}

extract_check() {
	local job=${1:?}
	job="$job" yq -er 'explode(.) | .jobs[strenv(job)].steps[] | select(.id == "registry") | .run' \
		.github/workflows/release.yml >"$work/$job.sh"
	job="$job" yq -er 'explode(.) | .jobs[strenv(job)].steps[] | select(.id == "verify-tag") | .run' \
		.github/workflows/release.yml >"$work/$job-tag.sh"
}

test_tag() (
	local job=${1:?}
	export GITHUB_REPOSITORY=koajs/compose GITHUB_REF=refs/tags/v4.3.0 GITHUB_SHA=original
	export target=original
	bash "$job-tag.sh"
	for target in moved missing; do
		if bash "$job-tag.sh" >log 2>&1; then
			echo "$job accepted a $target tag" >&2
			exit 1
		fi
	done
)

test_retries() {
	check_release latest 4.3.0 blocked <<'JSON'
{"dist-tags":{"latest":"4.3.1"},"versions":{"4.3.1":{}}}
JSON
	check_release latest 4.3.0 latest=false <<'JSON'
{"dist-tags":{"latest":"4.3.1"},"versions":{"4.3.0":{"dist":{"integrity":"matching"}},"4.3.1":{}}}
JSON
	check_release latest 4.3.0 blocked <<'JSON'
{"dist-tags":{"latest":"4.3.1"},"versions":{"4.3.0":{"dist":{"integrity":"different"}},"4.3.1":{}}}
JSON
	check_release latest 4.3.0 blocked <<'JSON'
{"dist-tags":{"latest":"4.2.0"},"versions":{"4.3.0":{"dist":{"integrity":"matching"}},"4.2.0":{}}}
JSON
	check_release latest 4.3.0 latest=true <<'JSON'
{"dist-tags":{"latest":"4.3.0"},"versions":{"4.3.0":{"dist":{"integrity":"matching"}}}}
JSON
}

test_new_releases() {
	check_release latest 4.10.0 publish=true <<'JSON'
{"dist-tags":{"latest":"4.9.0"},"versions":{"4.9.0":{}}}
JSON
	check_release alpha 4.3.0-alpha.0 publish=true <<'JSON'
{"dist-tags":{"latest":"4.2.0"},"versions":{"4.2.0":{}}}
JSON
	check_release beta 4.3.0-beta.2 blocked <<'JSON'
{"dist-tags":{"beta":"4.3.0-beta.10"},"versions":{"4.3.0-beta.10":{}}}
JSON
}

test_release_only_retry() {
	check_release latest 4.3.0 latest=true <<'JSON'
{"dist-tags":{"latest":"4.3.0"},"versions":{"4.3.0":{"dist":{"integrity":"matching"}}}}
JSON
	check_release latest 4.3.0 latest=false <<'JSON'
{"dist-tags":{"latest":"4.3.1"},"versions":{"4.3.0":{"dist":{"integrity":"matching"}},"4.3.1":{}}}
JSON
	check_release latest 4.3.0 blocked <<'JSON'
{"dist-tags":{"latest":"4.2.0"},"versions":{"4.2.0":{}}}
JSON
	check_release latest 4.3.0 blocked <<'JSON'
{"dist-tags":{"latest":"4.3.0"},"versions":{"4.3.0":{"dist":{"integrity":"different"}}}}
JSON
	check_release beta 4.3.0-beta.1 latest=false <<'JSON'
{"dist-tags":{"beta":"4.3.0-beta.1"},"versions":{"4.3.0-beta.1":{"dist":{"integrity":"matching"}}}}
JSON
}

check_release() {
	local tag=${1:?} version=${2:?} expected=${3:?} result
	cat >metadata.json
	: >output
	if DIST_TAG="$tag" GITHUB_REF_NAME="v$version" bash "$GITHUB_JOB.sh" >log 2>&1; then
		result=$(cat output)
	else
		result=blocked
	fi
	if [[ "$result" != "$expected" ]]; then
		cat log >&2
		echo "$tag $version expected $expected, got $result" >&2
		exit 1
	fi
}

main
