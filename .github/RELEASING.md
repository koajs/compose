# Releasing koa-compose

Use Bash, Node.js 24.15+ (24.x) or 26+, and an authenticated GitHub CLI.
Start on a clean, up-to-date `master` with `origin` set to `koajs/compose`.

```sh
npm ci
npm run release:check
npm run release:patch:dry
```

With 4.3.0 in `package.json`, the patch preview shows 4.3.1. Run
`npm run release:patch` from `master`. It creates `release/v4.3.1`, bumps the
version and lockfile with release-it, and opens a PR. It waits up to 90 minutes
for checks and approval, then squash-merges the PR and tags the merged commit.

Use `release:patch`, `release:minor` or `release:major` for stable releases.
`release:alpha` and `release:beta` use separate npm tags. Append `:dry`
to preview a bump or tag.

## Approving a release

GitHub runs the [workflow](workflows/release.yml) from the tagged commit.
A listed reviewer must verify that the run's SHA matches the approved release
PR's squash commit on `master`. Reject the deployment if the PR is missing
or the commits differ. Approval starts npm publishing via OIDC, followed by
the GitHub release.

If you started the release and are a listed reviewer, you can approve the
deployment when **Prevent self-review** is off. When it is on, another
reviewer must approve. The release PR still needs approval in either case.

## One-time setup

1. Create two active [tag rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
   for `v*.*.*`. Restrict creation to release maintainers in one. In the other,
   restrict updates and deletions with an empty bypass list, including for maintainers.
2. Limit the [GitHub environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
   named `release` to the tag pattern `v*.*.*` and no branches. Disable administrator
   bypass. Under **Required reviewers**, add the npm maintainers authorized to
   publish. To allow those maintainers to approve their own deployments, clear
   **Prevent self-review** and click **Save protection rules**.
3. In [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/),
   allow `npm publish` for `koajs/compose`, workflow `release.yml`, environment
   `release`. Enter the environment name even though npm marks it optional.

Run `npm run release:check` to verify the required reviewers and tag restriction.
It reports whether reviewers can approve their own deployments. The workflow
repeats this check before packing, including when someone pushes a tag directly.
Verify the tag rulesets, administrator bypass setting and npm publisher separately.

## Recovery

- **PR failed checks or timed out.** Resolve any review requests and failing
  checks. Squash-merge once approved, then run `git switch master` and
  `git pull --ff-only origin master` before tagging.
- **Merged PR missing a tag.** From updated `master`, run
  `npm run release:tag -- 4.3.1` with the missing version. This tags the original
  merge even if `master` has advanced. Omitting the version uses `package.json`.
- **Draft GitHub release.** Review and publish the draft before retrying.
  Leave Latest unchecked if a newer version has shipped.
- **A job failed after tagging.** Check `npm view koa-compose versions --json`
  to see whether npm already has the version. If the tagged code is correct,
  fix the cause and select **Re-run failed jobs** in the original Actions run.
  Both publishing jobs recheck npm and the tag before proceeding.
- **The tagged script or workflow needs a fix.** [Reruns use the original
  commit](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).
  Leave the tag in place. If the version never reached npm, merge the fix into
  `master` and start a new patch release. For example, rerunning `v4.3.0`
  cannot pick up the [self-review fix](https://github.com/koajs/compose/pull/210)
  merged after that tag.
