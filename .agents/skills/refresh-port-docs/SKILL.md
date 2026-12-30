---
name: refresh-port-docs
description: Bring libtmux.org's port pages up to date after a port release, or find out why a port's live Core page, install command or version badge is behind. Covers refreshing the data in a port's docs folder, checking it, and re-pinning every port's docs workflow.
---

# Refresh port documentation

[`.github/RELEASE.md`](../../../.github/RELEASE.md) is the procedure. Read it
in full first and follow its order. This skill adds what an agent needs to run
it.

## Start with the measurement

Lay what the ports last published, as RELEASE.md's "Where the generators read and
write" shows, then run `scripts/staleness.mjs`. The report shows which ports are
behind and whether an old revision is a deliberate release pin. Answer "why
is this page out of date" from that report and the port's recent `docs`
runs, not from the age of the last publish: a port that publishes daily can
still serve old Core data.

## Split the work

- Refresh each port family in its own worktree of this repository, one
  subagent per family, because one tree holds one port's laid folder. Give each one RELEASE.md's per-port steps, its clean
  clones and the revision to pin. Ask for a report of old and new revisions,
  symbol changes, tmux evidence edits, whether the program changed, and
  every step skipped with its reason.
- Use clean clones in a scratch directory. The maintainer's own checkouts,
  the `checkout` and `worktree` locations in `site/src/lib/ports.ts`, can
  hold uncommitted work; never build in them or switch their branches.

## What needs the maintainer

- A docs pull request merges under the repository's merge rules.
- Refreshed data and pin changes are port-repository changes. Prepare pins with
  `scripts/bump-pins.sh`, move any other copies of the pin it lists, and open
  or merge their pull requests only with the maintainer's authorization for
  that release. Open them in priority order, not all at once.

## While CI runs

The docs `test` job takes over an hour, and the build only runs after every
source check and unit test passes. Run the source checks locally before each
push, so one push carries every fix. Wait for checks with an event listener
or a single background wait, not repeated polling.

## Finish

Dispatch any port whose `serves` column is older than its newest release, with
`publish` set.
Verify the live pages as RELEASE.md describes, from each tree's
`Last-Modified` header rather than the run's conclusion: a run that only built
still passes. Then report which ports moved,
which stayed behind and why, and any release that did not reach its package
registry.
