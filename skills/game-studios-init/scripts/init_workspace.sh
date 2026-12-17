#!/usr/bin/env bash
# Game Studios workspace scaffolder (POSIX sh + awk; bash shebang is safe —
# the hooks already require bash, and this avoids the Windows python-shim
# roulette for the one script that must run first on a fresh machine).
#
# Copies per-project seeds from the game-studios plugin into a game workspace:
# directory skeleton, technical preferences (hooks marker file), architecture
# registries, host settings (statusline + permissions), path-scoped rules,
# AGENTS.md (collaboration protocol + anti-compression anchor), and a managed
# .gitignore block.
#
# Existing seeds are preserved. Only plugin anchors in AGENTS.md and CLAUDE.md
# are refreshed. The ignore block is appended only when missing.
#
# Usage:
#   init_workspace.sh [WORKSPACE_DIR] [--check] [--dry-run]
#
# Exit codes: 0 = ok (or nothing to do), 1 = error.
# Anchor-block surgery uses awk only — no sed multiline (broken on Git Bash).

set -euo pipefail

PLUGIN_MARKER=".claude-plugin/plugin.json"
GITIGNORE_BEGIN="# === Game Studios plugin (managed) ==="
ANCHOR_BEGIN='<!-- GAME-STUDIOS:BEGIN -->'
ANCHOR_END='<!-- GAME-STUDIOS:END -->'

MODE="APPLY"
DRY=0
WS=""

usage() {
  sed -n '2,20p' "$0" | sed 's/^# \?//'
}

die() {
  echo "error: $*" >&2
  exit 1
}

say() {
  echo "$*"
}

# ── args ──────────────────────────────────────────────────────────────────
while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="CHECK"; DRY=1 ;;
    --dry-run) MODE="DRY-RUN"; DRY=1 ;;
    -h|--help) usage; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) if [ -z "$WS" ]; then WS="$1"; else die "unexpected argument: $1"; fi ;;
  esac
  shift
done
WS="${WS:-$PWD}"

# ── resolve plugin root (scripts/ -> skill/ -> skills/ -> plugin root) ───
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
PLUGIN_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd -P)"
ASSETS="$SCRIPT_DIR/../assets"

[ -f "$PLUGIN_ROOT/$PLUGIN_MARKER" ] || die "plugin marker not found at $PLUGIN_ROOT/$PLUGIN_MARKER"

# Resolve the existing parent even for a missing target. A preview must not
# create the target or leave stray directories inside the plugin.
case "$WS" in /*|?:/*) ;; *) WS="$PWD/$WS" ;; esac
parent="$WS"
suffix=""
while [ ! -d "$parent" ]; do
  [ ! -e "$parent" ] && [ ! -L "$parent" ] || die "not a directory: $parent"
  leaf="$(basename "$parent")"
  case "$leaf" in .|..) die "ambiguous workspace path: $WS" ;; esac
  suffix="/$leaf$suffix"
  parent="$(dirname "$parent")"
done
WS="$(cd "$parent" && pwd -P)$suffix"
case "$WS" in
  "$PLUGIN_ROOT"|"$PLUGIN_ROOT"/*) die "refusing to scaffold inside the plugin repo itself" ;;
esac

# Check all write paths before creating any files, including nested rule folders.
check_path() {
  local rel="$1" part="$WS"
  while [[ "$rel" == */* ]]; do
    part="$part/${rel%%/*}"
    [ ! -L "$part" ] && { [ ! -e "$part" ] || [ -d "$part" ]; } || die "unsafe directory: $part"
    rel="${rel#*/}"
  done
  part="$part/$rel"
  [ ! -L "$part" ] || die "symlink at managed path: $part"
  if [ -e "$part" ]; then
    if [ "$2" = dir ]; then
      [ -d "$part" ] || die "expected a directory: $part"
    else
      [ -f "$part" ] || die "expected a regular file: $part"
    fi
  fi
}

# ── helpers ───────────────────────────────────────────────────────────────
# Copy a file as LF text (strip CR so autocrlf checkouts cannot poison
# bash scripts / JSON in the target workspace).
# NOTE: sh has no locals — every function uses its own cf_/en_/gi_ prefixed
# names so nested calls cannot clobber each other's state.
copy_file() { # $1 = absolute source, $2 = workspace-relative destination
  cf_src="$1"
  cf_dst_rel="$2"
  cf_dst="$WS/$cf_dst_rel"
  check_path "$cf_dst_rel" file
  if [ -e "$cf_dst" ]; then
    say "[skipped] $cf_dst_rel (already exists)"
    return
  fi
  if [ $DRY -eq 0 ]; then
    mkdir -p "$(dirname "$cf_dst")"
    tr -d '\r' < "$cf_src" > "$cf_dst"
  fi
  say "[created] $cf_dst_rel"
}

copy_tree() { # $1 = absolute source dir, $2 = workspace-relative base
  ct_src="$1"
  ct_base="$2"
  # Subshell keeps the cd confined; "./"-relative find output avoids any
  # prefix comparison (MSYS pwd may return Windows form, find POSIX form).
  ( cd "$ct_src" && find . -type f -print0 ) | while IFS= read -r -d '' f; do
    rel="${f#./}"
    copy_file "$ct_src/$rel" "$ct_base/$rel"
  done
}

ensure_dirs() {
  for d in src assets design design/gdd docs docs/architecture docs/registry \
           tests tools prototypes \
           production/session-state production/session-logs \
           production/sprints production/milestones; do
    check_path "$d" dir
    if [ -d "$WS/$d" ]; then
      say "[skipped] $d/ (already exists)"
    else
      [ $DRY -eq 0 ] && mkdir -p "$WS/$d"
      say "[created] $d/"
    fi
  done
}

print_anchor() {
  cat <<ANCHOREOF
$ANCHOR_BEGIN
## Game Studios Orchestrator — Anti-Compression Anchor

> Managed by the game-studios plugin's init script. Do not edit this block manually — rerun the init skill to refresh.
> This block is STATIC — it holds instructions and pointers, never live state values.

### State Pointer (live state lives here — this block never holds stale values)

- Run state (machine truth): \`production/auto-game-in-sleep/state.json\`
  - No state file means no active unattended run. Respect the current request and the project.yaml workflow.
- Human-readable log: \`production/auto-game-in-sleep/journal.md\` (self-contained, last 50 lines are enough to resume)
- Decision audit trail: \`production/auto-game-in-sleep/decisions.md\`
- Test evidence packs: \`production/auto-game-in-sleep/test-runs/\`
- Orchestrator: invoke the \`game-studios:auto-game-in-sleep\` skill (the full pipeline spec is bundled with the plugin)
- Pipeline catalog: bundled with the plugin at \`docs/workflow-catalog.yaml\`
- This block does NOT contain \`state\` / \`current_phase\` / \`last_seen\` — those live only in \`state.json\`.

### Recovery Protocol

1. Read the project mode from project.yaml and the last production/studio-checkpoint.json when present. Resume only work the user requested. If there is no running unattended session, use the current request or /next-step and stop this recovery procedure.
2. For an active unattended session, resume auto-game-in-sleep in the recorded mode. Check production/auto-game-in-sleep/state.json and revalidate evidence before skipping a step.
3. Read \`production/auto-game-in-sleep/journal.md\` (last 50 lines) — self-contained progress; also scan \`decisions.md\` for recent overrides.
4. If \`state.json\` \`status == "running"\`: resume the pipeline at the first \`steps[]\` entry whose \`status != "accepted"\` (re-verify any \`done\` without evidence). Follow the orchestrator skill, step-by-step. Do not stop for user questions.
5. Heartbeat discipline: at the START of every pipeline step, update \`state.json\` \`last_seen\`/\`current_phase\`/\`current_step\` and append a self-contained entry to \`journal.md\` before any long or crash-prone work — so the next compaction finds the true position in the state file, not in this AGENTS.md block.

### Rules while the orchestrator is active

- The Decision Protocol in \`auto-game-in-sleep\` suspends the \`Question -> Options -> Decision -> Draft -> Approval\` gate in this file's Collaboration Protocol. Decisions are made autonomously and appended to \`decisions.md\` (template: Context / Options / Chose / Override).
- Unattended commits allowed: commit locally as workflow skills prescribe (checkpoint commits are bookkeeping, not publishing). \`git push\`, force-anything, and deleting user-authored content outside \`production/auto-game-in-sleep/\` remain forbidden — publishing stays a human act.
- Never mark a step \`accepted\` without evidence (review report / test record / catalog artifact — see skill § Phase 0 / Steps definition).
- \`journal.md\` entries must be self-contained (what was attempted, what is next, which paths matter) so a compacted session can resume from the journal alone.
- Invoke pipeline skills via the Skill tool (e.g. \`game-studios:setup-engine\`, \`game-studios:design-system\`); reading a SKILL.md with Read is for inspection only and never substitutes for invocation. Do not re-implement a skill's workflow by hand from its prose.

<!-- initialized: $(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date) — rerun the init skill to refresh -->
$ANCHOR_END
ANCHOREOF
}

ensure_anchor() { # $1 = entry file (absolute), $2 = entry label
  em_file="$1"
  em_label="$2"
  count=$(awk -v b="$ANCHOR_BEGIN" -v e="$ANCHOR_END" '
    { sub(/\r$/, "") }
    $0 == b { if (started || ended) exit 1; started=1 }
    $0 == e { if (!started || ended) exit 1; ended=1 }
    END { if (started != ended) exit 1; print ended+0 }
  ' "$em_file") || die "unbalanced or duplicate managed markers in $em_label"
  if [ "$count" -eq 1 ]; then
    old_block="$(awk -v b="$ANCHOR_BEGIN" -v e="$ANCHOR_END" '
      { sub(/\r$/, "") }
      $0 == b { inblk = 1 }
      inblk { print }
      inblk && $0 == e { inblk = 0 }
    ' "$em_file")"
    new_block="$(print_anchor)"
    # Compare ignoring the initialized timestamp line.
    old_cmp="$(printf '%s\n' "$old_block" | grep -v '^<!-- initialized:')"
    new_cmp="$(printf '%s\n' "$new_block" | grep -v '^<!-- initialized:')"
    if [ "$old_cmp" = "$new_cmp" ]; then
      say "[skipped] $em_label anchor (up to date)"
      return
    fi
    if [ $DRY -eq 0 ]; then
      # Preserve the surrounding bytes, including text following the block.
      local tmp line="" in_block=0
      tmp=$(mktemp "$em_file.XXXXXX")
      while IFS= read -r line; do
        case "${line%$'\r'}" in
          "$ANCHOR_BEGIN") in_block=1; print_anchor ;;
          "$ANCHOR_END") in_block=0 ;;
          *) if [ "$in_block" -eq 0 ]; then printf '%s\n' "$line"; fi ;;
        esac
      done < "$em_file" > "$tmp"
      if [ -n "$line" ] && [ "${line%$'\r'}" != "$ANCHOR_END" ]; then printf '%s' "$line" >> "$tmp"; fi
      cat "$tmp" > "$em_file"
      rm -f "$tmp"
    fi
    say "[updated] $em_label anchor (refreshed)"
  else
    if [ $DRY -eq 0 ]; then
      printf '\n\n%s\n' "$(print_anchor)" >> "$em_file"
    fi
    say "[updated] $em_label (anchor appended)"
  fi
}

ensure_agents_md() {
  ag_file="$WS/AGENTS.md"
  if [ ! -f "$ag_file" ]; then
    if [ $DRY -eq 0 ]; then
      {
        tr -d '\r' < "$ASSETS/AGENTS.template.md"
        printf '\n%s\n' "$(print_anchor)"
      } > "$ag_file"
    fi
    say "[created] AGENTS.md (template + anchor)"
    return
  fi
  ensure_anchor "$ag_file" "AGENTS.md"
}

ensure_claude_md() {
  cl_file="$WS/CLAUDE.md"
  if [ ! -f "$cl_file" ]; then
    if [ $DRY -eq 0 ]; then
      {
        tr -d '\r' < "$ASSETS/CLAUDE.template.md"
        printf '\n%s\n' "$(print_anchor)"
      } > "$cl_file"
    fi
    say "[created] CLAUDE.md (standalone CC entry + anchor)"
    return
  fi
  ensure_anchor "$cl_file" "CLAUDE.md"
}

ensure_gitignore() {
  gi="$WS/.gitignore"
  if [ -f "$gi" ] && grep -qF "$GITIGNORE_BEGIN" "$gi"; then
    say "[skipped] .gitignore managed block (already present)"
    return
  fi
  if [ -f "$gi" ]; then
    if [ $DRY -eq 0 ]; then
      printf '\n\n%s\n' "$(tr -d '\r' < "$ASSETS/gitignore-block.txt")" >> "$gi"
    fi
    say "[updated] .gitignore (managed block appended)"
  else
    if [ $DRY -eq 0 ]; then
      tr -d '\r' < "$ASSETS/gitignore-block.txt" > "$gi"
    fi
    say "[created] .gitignore (managed block)"
  fi
}

# ── main ──────────────────────────────────────────────────────────────────
echo "Game Studios init [$MODE]"
echo "  plugin root : $PLUGIN_ROOT"
echo "  workspace   : $WS"
echo ""

scaffold() {
  for entry in AGENTS.md CLAUDE.md .gitignore; do check_path "$entry" file; done
  for entry in project.yaml project.local.yaml production/stage.txt production/review-mode.txt; do
    check_path "$entry" file
  done
  ensure_dirs
  copy_file "$PLUGIN_ROOT/docs/technical-preferences.md" ".studio/technical-preferences.md"
  copy_file "$PLUGIN_ROOT/docs/registry/architecture.yaml" "docs/registry/architecture.yaml"
  copy_file "$PLUGIN_ROOT/docs/architecture/tr-registry.yaml" "docs/architecture/tr-registry.yaml"
  copy_tree "$PLUGIN_ROOT/rules" ".claude/rules"
  copy_tree "$PLUGIN_ROOT/codex/agents" ".codex/agents"
  # .claude/settings.json only: verified to be read by Claude Code. ZCode does
  # NOT read a project-level .zcode/settings.json (verified against the desktop
  # app binary), so writing one would be dead weight.
  copy_file "$ASSETS/settings.json" ".claude/settings.json"
  copy_file "$ASSETS/statusline.sh" ".studio/statusline.sh"
  ensure_agents_md
  ensure_claude_md
  ensure_gitignore
}

if [ "$DRY" -eq 0 ]; then
  ( DRY=1; scaffold ) >/dev/null
else
  scaffold
fi
# Validate legacy inputs before creating files, including during a preview.
if [ -d "$WS" ] && [ ! -f "$WS/project.yaml" ] && [ "${STUDIO_DEFER_CONFIG:-}" != 1 ] &&
   command -v node >/dev/null && node -e 'process.exit(typeof require("node:fs").globSync==="function"?0:1)'; then
  (cd "$WS" && node "$PLUGIN_ROOT/scripts/studio.mjs" migrate >/dev/null) || die "check legacy settings before migration"
fi
if [ "$DRY" -eq 0 ]; then scaffold; fi

# Preserve existing YAML and old projects. The new-game wrapper supplies explicit defaults.
if [ "$DRY" -eq 0 ] && [ ! -f "$WS/project.yaml" ] && [ "${STUDIO_DEFER_CONFIG:-}" != 1 ]; then
  if command -v node >/dev/null && node -e 'process.exit(typeof require("node:fs").globSync==="function"?0:1)'; then
    (cd "$WS" && node "$PLUGIN_ROOT/scripts/studio.mjs" migrate --apply) || die "config migration failed; legacy files preserved"
  else
    say "[legacy] Node 22.17+ needed for project.yaml and short workflows"
  fi
fi

echo ""
if [ -f "$WS/.studio/technical-preferences.md" ]; then
  say "hooks marker : .studio/technical-preferences.md OK"
else
  say "hooks marker : MISSING (hooks stay dormant until /game-studios:setup-engine run)"
fi
if [ "$MODE" != "APPLY" ]; then
  say "no changes were written"
fi
