---
name: prototype
description: "Build and iterate a playable game from an idea, tune it or grow it in place. 做个游戏、试玩、调参、继续开发。Use --spike for an isolated mechanic test."
argument-hint: "[concept-description] [--path html|engine|paper] [--review full|lean|solo] [--spike | --experiment | --playable] [--grow standard|studio]"
user-invocable: true
allowed-tools: Read, Glob, Grep, Write, Edit, Bash, Task, Skill, AskUserQuestion
model: sonnet
---

# Prototype

Read `${CLAUDE_PLUGIN_ROOT}/docs/workflow-modes.md` and resolve the current mode with `node "${CLAUDE_PLUGIN_ROOT}/scripts/studio.mjs" config`. For `--grow standard|studio` require a playable project, check evidence, and follow the conversion section via `/project-settings`. Keep the original game. For `--spike`, `--experiment` or explicit experimental `--path` use `references/experiment.md` (isolated experiments only). A Studio mechanic test also uses it unless `--playable` was requested. Read only the selected route’s reference.

For Quick, Standard, `--playable` or a request to iterate on an existing playable, follow `references/playable.md` in the current project and stop there. A full autonomous build goes to `/auto-game-in-sleep` once unless already in that run. Do not delegate this route to the throwaway prototyper.
