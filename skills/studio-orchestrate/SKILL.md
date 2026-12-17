---
name: studio-orchestrate
description: "Plan, dispatch and validate scoped Game Studios jobs with local Orca, or compare matched native and hybrid runs offline."
argument-hint: "plan | dispatch | validate | integrate | calibrate <json-file>"
user-invocable: true
allowed-tools: Read, Glob, Grep, Write, Bash, AskUserQuestion
---

# Supervise one Game Studios assignment

For `calibrate <pairs.json>` only, run
`node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/studio.mjs" calibrate "<pairs.json>"`
from the project root and stop after reporting the paired comparison.
See [P2 measurements](../../docs/orca-orchestration-plan.md#p2-calibration)
for the input and evidence format. This offline action needs no project
config or Orca session. Report usage coverage and unverified tests.
Keep replay findings separate from live performance. Never start workers
or change project settings as a side effect of comparison.

## Phase 1. Scope the job

If given an Orca worker preamble, follow it. Do not dispatch recursively.
Use the official `orchestration` skill and version-matched guide for the
current session. Work from the project Git root with Node 18+. Resolve the
plugin root from this skill when `CLAUDE_PLUGIN_ROOT` is unavailable.

No config or backend native means use the caller's native flow. If the user
explicitly requested Orca report BLOCKED and suggest `/orchestration-setup init`.
For hybrid keep simple local reads and deterministic coordinator chores local.
When an independent reviewer already evaluates a browser trace, reuse the
observations for that revision. Avoid a second dispatch solely to restate
the same values unless a separate check or host verification is requested.
For delegated work in hybrid or orca use only the procedure below. Preserve
the calling skill's readiness checks and approval before writing artifacts.

Use `docs/templates/orca-task.json` under the plugin root. Store requests
and reports under `production/orchestration/`. Use the actual current Orca
Run ID. For a new goal only, load the official coordinator-loop reference,
then use the resolved CLI's `orchestration run-create --environment local --objective "<goal>" --json`.
Keep the same Run through fixes and rechecks. Give each assignment a fresh
job_id and each build a distinct revision. Never mint a new ID for an
uncertain launch. Include the caller's specialist brief, project-relative
context paths, acceptance criteria and exact approved writable files.
Read-only tasks have an empty allowed_paths list. Use `workspace: auto`
for new jobs. Concurrent readers can share a checkout. If sharing would
mix edits with another assignment the adapter requests a new Orca child.
Choose `new-child` for isolated work from the outset. The child uses the
recorded HEAD. Verify its committed context includes all required inputs.
Keep live uncommitted inputs in the current checkout and sequence dependent
work there. Existing requests that omit workspace use current. Respect
configured host limits and reserve shared entry points for the coordinator.

Read `docs/coordination-rules.md` under the plugin root for task classes.
Use only explicitly configured hosts/models. A plan cannot authorize an
expert call. Never edit budget or model policy to work around a block.

## Phase 2. Dispatch and wait

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/studio.mjs" plan "<job.json>"`
and inspect the scope and route. Plan is offline and cannot prove readiness.
For read-only qa-tester scripted checks include `previous_check_ms` only
when a comparable prior timing is available. If plan or dispatch returns
`LOCAL`, nothing has run. The coordinator verifies the check against the
trusted project procedure, runs it locally when safe, and records the actual
evidence and revision in the caller's QA log. Serialize this step with
current-workspace writers and recheck the revision before use. Never execute arbitrary job
text or fabricate a receipt. Skip worker validation for this observation.
Keep independent QA and director approval separate.

For an authorized live job run the same command with `dispatch` instead of
`plan`. Do not issue another worker-start. The adapter saves the exact spec,
assignment and Orca receipt under `production/orchestration/<run_id>/<job_id>/`.
Follow the receipt's next action. End the turn when waiting for Orca to
wake you. No polling or message-consuming scripts. On failed or uncertain
start, preserve the reservation and files, follow the CLI and official
recovery guide. BLOCKED until reconciled. Do not automatically retry.

## Phase 3. Validate on worker_done

On the worker notification run
`node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/studio.mjs" resume "<run_id>"`
once to archive the matching Orca report. If the message cannot be recovered,
keep the assignment pending and inspect the original dispatch. Never infer
completion from a successful launch.

Match the actual reported Task, Dispatch, Story and Run. Capture the raw
test output or review transcript under the job's `evidence/` directory.
Complete a copy of `docs/templates/orca-result.json` from the actual report,
including all criteria verbatim, measured results, changed files, evidence
paths and the tested revision. Never copy placeholder verdicts. Verify
the evidence belongs to the current build and supports each conclusion.
A completed test can report failed quality. DeepSeek supplies observations,
the coordinator or independent reviewer makes the quality judgement.

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/studio.mjs" validate "<result.json>"`.
For a child delivery inspect the saved `delivery.patch` and run the same
script with `integrate "<job.json>"` in dependency order. Resolve reported
conflicts with a scoped revision on the updated baseline. Verify the build
and run the Story checks together after integration. Keep the child until
its patch and evidence are accounted for. For read-only director gates
capture the independent verdict using the shared director-gates procedure.
PASS enables the caller's next review step. BLOCKED prevents acceptance.
Keep failed results, assign a scoped correction and independently recheck
the new revision. No follow-up to expert workers. If receipt validation
itself fails, reconcile before further writes.

## Phase 4. Next step

Return the verdict, evidence paths and remaining blockers to the caller.
Continue `/dev-story` at evidence collection or `/team-qa` at its current
review step. Preserve user decision points and report partial results.
