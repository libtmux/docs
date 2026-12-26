---
name: refresh-port-docs
description: Bring libtmux.org's port pages up to date after a port release, or find out why a port's live Core page, install command or version badge is behind. Covers refreshing committed Core data, regenerating the release registry, approving the publisher commit and re-pinning every port's docs workflow.
---

# Refresh port documentation

[`.github/RELEASE.md`](../../../.github/RELEASE.md) is the procedure. Read it
in full first and follow its order. This skill adds what an agent needs to run
it.

## Start with the measurement

Run `scripts/staleness.mjs` against the commit the callers pin. Get that SHA
from any port's `.github/workflows/docs.yml`. The report shows which ports are
behind and whether an old revision is a deliberate release pin. Answer "why
is this page out of date" from that report and the port's recent `docs`
runs, not from the age of the last publish: a port that publishes daily can
still serve old Core data.

## Split the work

- Refresh each port family on its own branch in its own worktree, one
  subagent per family. Give each one RELEASE.md's per-port steps, its clean
  clones and the revision to pin. Ask for a report of old and new revisions,
  symbol changes, tmux evidence edits, whether the program changed, and
  every step skipped with its reason.
- Run the cross-port generators once yourself, after merging every family
  branch. A family agent that runs them makes the other branches conflict.
- Use clean clones in a scratch directory. The maintainer's own checkouts,
  the `checkout` and `worktree` locations in `site/src/lib/ports.ts`, can
  hold uncommitted work; never build in them or switch their branches.

## What needs the maintainer

- The docs pull request merges under the repository's merge rules.
- The publisher approval is a Terraform change outside this repository.
  Ask for it, or make it only where the maintainer has given you that access.
- Pin changes are port-repository changes. Prepare them with
  `scripts/bump-pins.sh`, move any other copies of the pin it lists, and open
  or merge their pull requests only with the maintainer's authorization for
  that release. Open them in priority order, not all at once.

## While CI runs

The docs `test` job takes over an hour, and the build only runs after every
source check and unit test passes. Run the source checks locally before each
push, so one push carries every fix. Wait for checks with an event listener
or a single background wait, not repeated polling.

## Finish

Dispatch the callers that publish only from a dispatch, with `publish` set,
and any port whose `serves` column is older than its newest release.
Verify the live pages as RELEASE.md describes, from each tree's
`Last-Modified` header rather than the run's conclusion: a run whose publish
job was skipped still passes. Then report which ports moved,
which stayed behind and why, and any release that did not reach its package
registry.
