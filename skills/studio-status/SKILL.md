---
name: studio-status
description: "Inspect Game Studios assignments, live Orca worker state, pending integration and review evidence."
argument-hint: "[run_id] [--live]"
user-invocable: true
allowed-tools: Read, Bash
---

# Studio status

## Phase 1. Select the run

From the game Git root resolve the plugin root from this Skill directory
if the host does not expand `CLAUDE_PLUGIN_ROOT`. Run
`node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/studio.mjs" status`.
An optional Run ID restricts the listing. An empty list means the studio
ledger contains no assignments for that selection.
For a live request, resolve the desired Run ID from the listing or the
sleep state and run the same command as `live-status <run_id>`. This
performs a single read-only Orca worker-list query.

## Phase 2. Report progress

For each Story show the job, agent, worktree, attempt, revision, worker
state when available, quality verdict, blockers and evidence paths. Mark
uncertain launches UNKNOWN and list child deliveries awaiting integration.
A PASS verdict covers the reported revision. Include director verdicts
and any remaining integrated-build checks. Next step for recovery of a
sleep run is its coordinator's resume action. Status is read-only.
