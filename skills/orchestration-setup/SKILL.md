---
name: orchestration-setup
description: "Inspect Orca, configure opt-in Game Studios routing, or explicitly smoke-test three read-only workers."
argument-hint: "[check | init | smoke]"
user-invocable: true
allowed-tools: Read, Glob, Bash, AskUserQuestion
---

# Set up Orca for Game Studios

## Phase 1. Discover the host

Default to `check`. From the game Git root resolve the plugin root (two directories
above this skill directory). Load the installed official `orchestration` skill and
its version-matched guide. For the commands below use the resolved plugin path
if the host does not expand `CLAUDE_PLUGIN_ROOT`.

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/preflight.mjs" --check`
with Node 18+. Report Git root, CLI, installed agents, catalog IDs and errors.
Discovery does not establish sign-in, launch or callback success. No model
inference from the agent name. Never print credentials.

## Phase 2. Configure or probe

- `check` is read-only. Report missing prerequisites as BLOCKED.
- `init` is approval to create the project config. Before writing, explain that
  hybrid delegates development and QA to local Orca workers. Run the same
  command with `--init`. It preserves an existing file. Read
  `.studio/orchestration.yaml` (JSON syntax, YAML 1.2 subset). If the DeepSeek
  ID is ambiguous, use a user-selected catalog ID. Keep the expert budget at
  zero unless the user explicitly changes it. Never change host defaults.
- `smoke` explicitly starts three read-only workers. Only use it for the
  requested three-host check with Codex, DeepSeek and Gemini 4 Neon Medium.
  Load the official parallel-start reference and run
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/orchestration/smoke.mjs"`.
  Each worker reads the same plugin metadata. Follow every receipt's next
  action and official recovery instructions. End the turn after dispatch.
  On wake compare the reported name/version and per-host nonce with the
  recorded specs. Report launch and callback separately for each host.
  Never retry automatically or substitute a Claude expert.

## Phase 3. Next step

Report READY only for capabilities actually verified. Use
`/studio-orchestrate plan <file>` to check a route before a live story.
