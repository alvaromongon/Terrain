# Agent workflow

This repo uses the GitHub-native workflow from `~/.claude/skills/github-*`
(design: [ADR 0001](https://github.com/alvaromongon/claude-config/blob/main/docs/decisions/0001-github-driven-triage-refinement-and-autonomous-implementation.md)
and [ADR 0004](https://github.com/alvaromongon/claude-config/blob/main/docs/decisions/0004-three-layer-baseline-decisions-shaping-implementation.md)
in `claude-config`). A `spec` issue holds the shaped what and why; its milestone is the epic;
issues are tracer-bullet tickets; blocking dependencies are GitHub's native issue-blocking
relations. The order between milestones is the real blocking edges between their specs.

## Cycle

0. **Shape** (`github-shape`) — the owner's idea becomes a `spec` issue (problem, why it matters,
   success metric, appetite, options, not doing); open questions are `decision` issues that block
   it. Skipped for work that is already bounded. When the milestone closes, the spec is closed
   with the metric checked against its target.
1. **Triage** (`github-triage`) — incoming issues start `needs-triage`. Classified into
   `needs-info`, `ready-for-agent`, `ready-for-human`, or closed `wontfix`. External PRs are
   reviewed as text and never checked out or run on the host.
2. **Refine** (`github-refine`) — a spec with a success metric (a `spec` issue, or a bounded change stating its metric) is broken into tracer-bullet issues with
   blocking edges (GitHub's native issue dependencies). Only the frontier is briefed and labeled
   `ready-for-agent` or `ready-for-human`; the other slices are outlines, briefed just in time by
   the work queue's checkpoint.
3. **Implement** (`github-implement`) — one `ready-for-agent` issue at a time, TDD, in an
   isolated subagent; ends with a pushed branch and an open PR.
4. **Review** — two separate subagents review the PR's branch in parallel, each in its own git
   worktree, report-only: `code-review` (correctness) and `security-review` (security). One fix
   round if either finds blocking issues.
5. **Work queue** (`github-work-queue`) — orchestrates steps 3-4 sequentially over the
   `ready-for-agent` backlog, waits for CI, merges, and escalates individual tickets to a human
   when needed (see below) without stopping the rest of the queue.
6. **Checkpoint and findings** — after each ticket with findings (the PR's *Learned* section,
   the reviews' non-blocking items), a checkpoint on `sonnet` that reads no code routes them by
   cost, impact, probability and the spec's phase: high-impact risks become tickets, trivial fixes
   ride on the fix round, low-impact unlikely risks go to the spec's *Known risks* issue and other
   debt to its *Polish* issue while the spec is proving itself; spec changes go to the owner as a
   `decision`. It also briefs the outlines that reached the frontier, and reports a pivot for
   `github-refine` when one no longer fits. The milestone escalates once discovered work passes
   50 % of its original size
   ([ADR 0005](https://github.com/alvaromongon/claude-config/blob/main/docs/decisions/0005-adaptive-milestones-findings-rule-and-two-level-design-records.md),
   [ADR 0009](https://github.com/alvaromongon/claude-config/blob/main/docs/decisions/0009-decide-findings-by-cost-risk-and-product-phase.md)).

## Autonomy

Per-issue, via labels:
- `ready-for-agent`: the agent may implement it without asking after every step.
- `ready-for-human`: needs supervision; the work queue skips it.

Per repo:
- **Work mode**: prototype — steps 4 and 6 of the cycle are
  skipped except for PRs that touch workflows, dependencies, secrets or a sensitive area; green CI
  is the gate and a bad merge is reverted. Only the owner changes it. What it changes and when it
  stops being valid:
  [modes.md](https://github.com/alvaromongon/claude-config/blob/main/skills/github-workflow-setup/references/modes.md).
- **Unattended merge**: yes — the work queue merges once both reviews (when the work mode
  has them) and CI are green; `no`: it stops at "ready for your review" and moves on to the next ticket. With
  `no`, waiting PRs can conflict with each other once you merge one: merge one, then re-run the
  work queue — it refreshes the conflicting ones (merges the default branch in, re-reviews) and
  leaves them ready for review again.
- **Push policy**: see `CLAUDE.md` › *Push and merge policy* (enforced by `.claude/settings.json`).

## Intake

New issues come through the issue forms in `.github/ISSUE_TEMPLATE/`, which apply
`needs-triage`. When the reporter answers a `needs-info` issue, the `needs-info-reply` workflow
moves it back to `needs-triage`; GitHub notifies the maintainers of the reply as usual.

## Escalation triggers

The work queue stops working on a ticket — leaves its branch/PR as-is, relabels it
`ready-for-human` with a comment explaining why — and moves on to the next one when:
- tests don't stabilize after 3 attempts,
- acceptance criteria turn out ambiguous mid-implementation,
- the change touches a sensitive area — CI and publication (`.github/`), agent settings (`.claude/`), dependencies —
  not listed in the brief's *Sensitive areas*,
- the issue lacks the `ready-for-agent` label or still has an open blocker,
- the review fix round didn't produce a clean review.

## High impact

A finding whose risk could cause any of these becomes a ticket however unlikely it is (the
defaults: wrong money figures, lost or corrupted data, an exposed secret, a broken main flow).
This repo adds: the published site doesn't load, or the same seed gives a different island.

## Overrides for this repo

- **Verticals**: every ticket carries one label — `juego` (rules, turns, tribe), `mundo` (`src/gen`),
  `vista` (`src/scene`, interface) or `plataforma` (performance, saving, publication, tooling). A
  milestone is something playable and may cross verticals. What each one covers:
  [vision.md](../vision.md) › *Verticales*.
- **Visual evidence**: the PR says which seed and view were checked and what was seen. Screenshots
  aren't committed.
- **Language**: issues, briefs and PRs in Spanish, keeping the section names the skills read.
- **No ruleset** on `master`: green CI is enforced only by the work queue's own check.
