#!/usr/bin/env bash
set -euo pipefail

main() {
	work=$(mktemp -d "$PWD/node_modules/release-test.XXXXXXXX")
	trap 'rm -rf "$work"' EXIT
	extract_check publish
	extract_check github-release
	mock_github
	test_environment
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
repos/koajs/compose/environments/release) data=$RELEASE_ENVIRONMENT ;;
repos/koajs/compose/environments/release/deployment-branch-policies) data=$DEPLOYMENTS ;;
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

test_environment() {
	export RELEASE_ENVIRONMENT='{"deployment_branch_policy":{"custom_branch_policies":true},"protection_rules":[{"type":"required_reviewers","prevent_self_review":true,"reviewers":[{}]}]}'
	export DEPLOYMENTS='{"total_count":1,"branch_policies":[{"type":"tag","name":"v*.*.*"}]}'
	npm run release:check | grep -F 'Another reviewer must approve the deployment.'
	RELEASE_ENVIRONMENT=$(jq -c '.protection_rules[0].prevent_self_review = false' <<<"$RELEASE_ENVIRONMENT")
	npm run release:check | grep -F 'A listed reviewer can approve their own deployment.'
	expect_blocked '.protection_rules = []'
	expect_blocked '.protection_rules[0].reviewers = []'
	expect_blocked 'del(.protection_rules[0].prevent_self_review)'
	expect_blocked '.deployment_branch_policy.custom_branch_policies = false'
	expect_blocked '.branch_policies[0].type = "branch"'
	expect_blocked '.total_count = 2'
}

expect_blocked() (
	local change=${1:?}
	case "$change" in
	.branch_policies* | .total_count*) DEPLOYMENTS=$(jq -c "$change" <<<"$DEPLOYMENTS") ;;
	*) RELEASE_ENVIRONMENT=$(jq -c "$change" <<<"$RELEASE_ENVIRONMENT") ;;
	esac
	if bash scripts/release.sh check >"$work/log" 2>&1; then
		echo "Release check accepted $change" >&2
		exit 1
	fi
	grep -Eq 'at least one reviewer|Allow only' "$work/log"
)

test_release_pr() (
	source scripts/release.sh
	mock_pr_commands
	local ready pending merged merge_sha delay=30
	sleep() { SECONDS=$((SECONDS + delay)); }
	ready='{"state":"OPEN","headRefOid":"original","baseRefName":"master","reviewDecision":"APPROVED","mergeStateStatus":"CLEAN","statusCheckRollup":[{"workflowName":"Node.js CI","status":"COMPLETED","conclusion":"SUCCESS"}]}'
	pending=$(jq -c '.reviewDecision = "REVIEW_REQUIRED" | .mergeStateStatus = "BLOCKED"' <<<"$ready")
	merged=$(jq -c '.state = "MERGED" | .mergeCommit.oid = "squash"' <<<"$ready")
	wait_for_release_pr example original < <(printf '%s\n' "$pending" "$ready" "$ready" "$merged")
	[[ "$(cat "$work/merges")" == 'pr merge example --squash --match-head-commit original' ]]
	[[ "$merge_sha" == squash ]]
	: >"$work/merges"
	wait_for_release_pr example original <<<"$merged"
	delay=5400
	test_blocked_prs "$ready"
	[[ ! -s "$work/merges" ]]
)

mock_pr_commands() {
	gh() {
		local response
		case "$1 $2" in
		'pr view')
			IFS= read -r response || exit 1
			jq -r "$7" <<<"$response"
			;;
		'pr merge') echo "$*" >>"$work/merges" ;;
		*) exit 1 ;;
		esac
	}
}

test_blocked_prs() {
	expect_stopped "$1" '.reviewDecision = "REVIEW_REQUIRED"' 'Timed out'
	expect_stopped "$1" '.mergeStateStatus = "BLOCKED"' 'Timed out'
	expect_stopped "$1" '.headRefOid = "changed"' 'head changed'
	expect_stopped "$1" '.state = "CLOSED"' 'closed without merging'
	expect_stopped "$1" '.reviewDecision = "CHANGES_REQUESTED"' 'Changes requested'
	expect_stopped "$1" '.statusCheckRollup[0].conclusion = "FAILURE"' 'Checks failed'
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
