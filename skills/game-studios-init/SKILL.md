---
name: game-studios-init
description: "Initializes a game project workspace for the Game Studios plugin: scaffolds directories, copies per-project seeds (technical-preferences, architecture registries, settings, rules), generates AGENTS.md with the anti-compression anchor, and merges .gitignore. Invoke when the user asks to initialize or set up a new or existing game project, including 初始化、接入已有工程、非空项目 and 新项目开工."
user-invocable: true
allowed-tools: Read, Glob, Grep, Bash, Write, Edit
---

# Game Studios Project Initialization

Turns the current workspace into a Game Studios project. Idempotent: safe to
rerun in a populated directory. Seed files are create-only. The initializer appends or refreshes its own blocks in `AGENTS.md` and `CLAUDE.md` and adds a missing ignore block to `.gitignore`. All mechanical work is done by a cross-platform (Windows /
Linux / macOS) Bash script (bash + awk — the same runtime the hooks already
require), so behavior is identical on every host and every run.

With Node 22.17+ the initializer also seeds project.yaml from legacy settings if absent. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/studio.mjs" migrate` before initialization for a read-only preview. HGF games should use `studio new` from `docs/workflow-modes.md`, which calls this script after generation and supplies the chosen mode. Existing YAML is preserved.

## What the script copies (and why)

| Workspace path | Source | Why |
|---|---|---|
| `.studio/technical-preferences.md` | plugin `docs/technical-preferences.md` | Per-project config with `[TO BE CONFIGURED]` placeholders; filled by `/game-studios:setup-engine`; **marker file that activates all hooks** |
| `.claude/settings.json` + `.studio/statusline.sh` | skill assets | Host plumbing for Claude Code: permission guardrails + production-stage status line (statusline script lives in the neutral `.studio/` dir). ZCode reads no project-level settings file, so none is written for it |
| `.claude/rules/` (11 files + `hgf-web/`) | plugin `rules/` | Path-scoped coding standards, auto-enforced by Claude Code (verified). Other hosts: reference-only via the plugin copy (`${CLAUDE_PLUGIN_ROOT}/rules/`) — no third copy is seeded |
| `.codex/agents/` (51 files) | plugin `codex/agents/` | Codex-format subagents (TOML, `developer_instructions`) generated from `agents/*.md` by `codex/build_agents.sh`. Codex plugins cannot bundle subagents, so the workspace copy is the delivery mechanism (loaded only in trusted projects) |
| `CLAUDE.md` | skill asset template | **Standalone** Claude Code entry (collaboration protocol, stack placeholders, `@.studio/technical-preferences.md`) — not an `@AGENTS.md` shell. Created if missing; if present, only its managed anchor block is refreshed |
| `docs/registry/architecture.yaml` | plugin `docs/registry/architecture.yaml` | Empty scaffold; `/game-studios:architecture-decision` appends with user approval |
| `docs/architecture/tr-registry.yaml` | plugin `docs/architecture/tr-registry.yaml` | Empty scaffold; keeps TR-IDs stable across runs |
| `AGENTS.md` | skill asset template | Collaboration protocol, stack placeholders, anti-compression anchor (created only if missing) |
| directories | — | `src/ assets/ design/ design/gdd/ docs/ docs/architecture/ docs/registry/ tests/ tools/ prototypes/ production/*` |
| `.gitignore` | skill asset block | Framework ignores appended between managed markers |

## Procedure

1. **Use the requested project root, including non-empty directories.**
    - For initialization or adoption, run the initializer directly in that directory. Keep source, assets, manifests, existing settings, progress, and Git history. Never clear the directory, relocate it or require a fresh clone. Existing HGF projects keep their lock and template. Use `/adopt` afterwards only for a requested format audit.
    - Only when the user requests a new HGF game, inspect the target first. A Git repo with docs, assets, or plugin files can receive a template in place. Run `node "${CLAUDE_PLUGIN_ROOT}/engines/hgf-web/tools/new-game.mjs" --template <template> --out "<workspace-dir>" --name "<title>" --no-git --check` for a preview, then omit `--check` to generate. For an existing game skip template generation. Never run npm install on an unrelated app as part of initialization.
    - Preserve existing project instructions and mode. If the preview reports conflicting paths, name those paths and stop before writing. No extra confirmation is needed just because files exist.
2. **Locate the script**: `scripts/init_workspace.sh` next to this file. The
   script resolves the plugin root from its own location; no environment
   variable is needed. It runs with bash and uses awk only — no sed multiline, no Python.
3. **Preview and apply.** Run `bash <skill-dir>/scripts/init_workspace.sh "<workspace-dir>" --check`. For a preview-only request stop here. Otherwise apply with the same command without `--check` after a successful preview.
4. Keep user-authored project titles and technical preferences. Offer `/game-studios:setup-engine` only if configuration is still needed.
5. **Verify**: the script prints `[created]`/`[skipped]`/`[updated]` per path
   and the hooks-marker status. Confirm `AGENTS.md` and `CLAUDE.md` contain both
   `<!-- GAME-STUDIOS:BEGIN -->` and `<!-- GAME-STUDIOS:END -->`.
6. **Environment inventory (optional functional extension).** Run
   `bash <skill-dir>/scripts/env_inventory.sh` (add `--no-launch` to keep it
   strictly read-only) and walk the user through the four sections. These
   checks only enrich the setup — the workspace core (scaffold, rules,
   registries, hooks marker) is fully functional without any of them; skip
   freely if the user is not interested.
   - **Game engines** — detects Godot / Unity / Unreal (PATH, program
     directories, drive-root scan, registry). If none are found, recommend
     https://godotengine.org/download (free, open source).
     **HGF-Web**: this probe does not look for HGF at all — HGF needs no engine binary, only Node + npm, and its project comes from `hgf.sh new`. Details: `${CLAUDE_PLUGIN_ROOT}/docs/engine-reference/hgf-web/ENGINE-CHANNEL.md` §3, §11. For an HGF-Web project, "no engine found" is the expected result, not a problem: skip the Godot download recommendation and check `node --version` / `npm --version` instead.
   - **Blender / MCP** — probes the Blender MCP addon socket on
     `127.0.0.1:9876` and the `blender-mcp` bridge CLI. If the socket is down:
     Blender installed but not running → the script launches Blender and
     re-probes; if it is still down (or Blender is not installed at all), tell
     the user that if they need Blender they should follow
     https://www.blender.org/lab/mcp-server/ (Blender 5.1+, add-on + MCP server).
   - **Open Design** (Windows only) — locates the desktop app (registry
     `InstallLocation`) and reports whether its sidecar pipe is live. The
     plugin's `open-design-windows` MCP server resolves everything at runtime
     via `mcp/opendesign-mcp.sh` (install dir + a live `open-design-sidecar-*`
     pipe) — **Windows only: auto-discovery uses the Windows registry and
     Windows named pipes.** On macOS/Linux this server is not provided
     automatically; tell the user to configure the open-design MCP server
     manually instead (the app can generate its MCP registration) — official
     site and downloads: https://open-design.ai .
7. **Next steps**: `/game-studios:setup-engine` (engine choice) or the full
   onboarding flow (`game-studios:start`).

## Notes

- Brownfield projects: initialize in place. The optional `game-studios:adopt` audit checks existing document formats.
- The plugin repo itself is never modified; the workspace owns everything
  created. Refusing to run inside the plugin repo is built into the script.
