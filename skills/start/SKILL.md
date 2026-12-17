---
name: start
description: "First-time onboarding — asks where you are, then guides you to the right workflow. No assumptions."
argument-hint: "[idea] [--mode quick|standard|studio] [--automation interactive|guided|autonomous]"
user-invocable: true
allowed-tools: Read, Glob, Grep, Write, AskUserQuestion, Skill, Bash(node */scripts/studio.mjs state)
model: sonnet
---

## Choose the route before the Studio interview

Read `${CLAUDE_PLUGIN_ROOT}/docs/workflow-modes.md` and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/studio.mjs" state` from the game root. Preserve existing work. A new game idea defaults to Quick for HGF, Studio for an explicitly named native engine. If the request is simply onboarding, offer Quick (play first), Standard (core design + stories), Studio (full production). Explicit preferences take precedence. An unattended request without a selected mode uses the auto skill's default.

- For autonomous production pass the chosen mode and idea once to `/auto-game-in-sleep`.
- For Quick, take the idea directly to `/prototype`. For Standard, use its brief step then follow paths.standard. If there's no idea, begin with brief ideation. Existing games resume at the first unverified step. Never write to a fresh HGF destination before generation.
- Pass mode/automation to `studio new` for new HGF projects or `/project-settings` for existing projects when a change was requested. Only Studio continues below. In guided mode skip questions already answered by the request.

# Guided Onboarding

The following onboarding interview is for the Studio route only.

This skill is the entry point for new users. It does NOT assume you have a game idea, an engine preference, or any prior experience. It asks first, then routes you to the right workflow.

---

## Phase 1: Detect Project State

Before asking anything, silently gather context so you can tailor your guidance. Do NOT show these results unprompted — they inform your recommendations, not the conversation opener.

Check:
- **Engine configured?** Read `.studio/technical-preferences.md`. If the Engine field contains `[TO BE CONFIGURED]`, the engine is not set.
- **HGF-Web project already generated?** Check for `hgf_lock.json` (and `src/framework/hgf/`) at the project root — the marker of a project made by `hgf.sh new`. If it exists, the engine *is* effectively chosen even before `/setup-engine` runs.
- **Game concept exists?** Check for `design/gdd/game-concept.md`.
- **Source code exists?** Glob for source files in `src/` (`*.gd`, `*.cs`, `*.cpp`, `*.h`, `*.rs`, `*.py`, `*.js`, `*.ts`). For an HGF-Web project, exclude `src/framework/hgf/` — that is the read-only runtime copy, not the user's code.
- **Prototypes exist?** Check for subdirectories in `prototypes/`.
- **Design docs exist?** Count markdown files in `design/gdd/`.
- **Production artifacts?** Check for files in `production/sprints/` or `production/milestones/`.

Store these findings internally to validate the user's self-assessment and tailor recommendations.

---

## Phase 2: Ask Where the User Is

This is the first thing the user sees. Use `AskUserQuestion` with these exact options so the user can click rather than type:

- **Prompt**: "Welcome to Claude Code Game Studios! Before I suggest anything, I'd like to understand where you're starting from. Where are you at with your game idea right now?"
- **Options**:
  - `A) No idea yet` — I don't have a game concept at all. I want to explore and figure out what to make.
  - `B) Vague idea` — I have a rough theme, feeling, or genre in mind (e.g., "something with space" or "a cozy farming game") but nothing concrete.
  - `C) Clear concept` — I know the core idea — genre, basic mechanics, maybe a pitch sentence — but haven't formalized it into documents yet.
  - `D) Existing work` — I already have design docs, prototypes, code, or significant planning done. I want to organize or continue the work.

Wait for the user's selection. Do not proceed until they respond.

---

## Phase 3: Route Based on Answer

#### If A: No idea yet

The user needs creative exploration before anything else.

1. Acknowledge that starting from zero is completely fine
2. Briefly explain what `/brainstorm` does (guided ideation using professional frameworks — MDA, player psychology, verb-first design). Mention that it has two modes: `/brainstorm open` for fully open exploration, or `/brainstorm [hint]` if they have even a vague theme (e.g., "space", "cozy", "horror").
3. Recommend running `/brainstorm open` as the next step, but invite them to use a hint if something comes to mind
4. Show the recommended path:
   **Concept phase:**
   - `/brainstorm open` — discover your game concept
   - `/game-market-research` — **required Concept gate step**: evidence-graded market brief (competitors, platform sizing, positioning)
   - `/setup-engine` — configure the engine (brainstorm will recommend one)
   - `/prototype --experiment` — optional throwaway concept build: validate the core idea is fun before designing (1–3 days)
   - `/art-bible` — define visual identity (uses the Visual Identity Anchor brainstorm produces)
   - `/map-systems` — decompose the concept into systems
   - `/design-system` — author a GDD for each MVP system
   - `/review-all-gdds` — cross-system consistency check
   - `/gate-check` — validate readiness before architecture work
   **Architecture phase:**
   - `/create-architecture` — produce the master architecture blueprint and Required ADR list
   - `/architecture-decision (×N)` — record key technical decisions, following the Required ADR list
   - `/create-control-manifest` — compile decisions into an actionable rules sheet
   - `/architecture-review` — validate architecture coverage
   **Pre-Production phase:**
   - `/ux-design` — author UX specs for key screens (main menu, HUD, core interactions)
   - `/vertical-slice` — production-quality end-to-end build to validate the full game loop
   - `/playtest-report (×1+)` — document each vertical slice playtest session
   - `/create-epics` — map systems to epics
   - `/create-stories` — break epics into implementable stories
   - `/sprint-plan` — plan the first sprint
   **Production phase:** → pick up stories with `/dev-story`

#### If B: Vague idea

1. Ask them to share their vague idea — even a few words is enough
2. Validate the idea as a starting point (don't judge or redirect)
3. Recommend running `/brainstorm [their hint]` to develop it
4. Show the recommended path:
   **Concept phase:**
   - `/brainstorm [hint]` — develop the idea into a full concept
   - `/game-market-research` — **required Concept gate step**: evidence-graded market brief (competitors, platform sizing, positioning)
   - `/setup-engine` — configure the engine
   - `/prototype --experiment` — optional throwaway concept build: validate the core idea is fun before designing (1–3 days)
   - `/art-bible` — define visual identity (uses the Visual Identity Anchor brainstorm produces)
   - `/map-systems` — decompose the concept into systems
   - `/design-system` — author a GDD for each MVP system
   - `/review-all-gdds` — cross-system consistency check
   - `/gate-check` — validate readiness before architecture work
   **Architecture phase:**
   - `/create-architecture` — produce the master architecture blueprint and Required ADR list
   - `/architecture-decision (×N)` — record key technical decisions, following the Required ADR list
   - `/create-control-manifest` — compile decisions into an actionable rules sheet
   - `/architecture-review` — validate architecture coverage
   **Pre-Production phase:**
   - `/ux-design` — author UX specs for key screens (main menu, HUD, core interactions)
   - `/vertical-slice` — production-quality end-to-end build to validate the full game loop
   - `/playtest-report (×1+)` — document each vertical slice playtest session
   - `/create-epics` — map systems to epics
   - `/create-stories` — break epics into implementable stories
   - `/sprint-plan` — plan the first sprint
   **Production phase:** → pick up stories with `/dev-story`

#### If C: Clear concept

1. Ask them to describe their concept in one sentence — genre and core mechanic. Use plain text, not AskUserQuestion (it's an open response).
2. Acknowledge the concept, then use `AskUserQuestion` to offer two paths:
   - **Prompt**: "How would you like to proceed?"
   - **Options**:
     - `Formalize it first` — Run `/brainstorm [concept]` to structure it into a proper game concept document
     - `Jump straight in` — Go to `/setup-engine` now and write the GDD manually afterward
3. Show the recommended path:
   **Concept phase:**
   - `/brainstorm` or `/setup-engine` — (their pick from step 2)
   - `/game-market-research` — **required Concept gate step**: evidence-graded market brief (competitors, platform sizing, positioning)
   - `/prototype --experiment` — optional throwaway concept build: validate the core idea is fun before designing (1–3 days)
   - `/art-bible` — define visual identity (after brainstorm if run, or after concept doc exists)
   - `/design-review` — validate the concept doc
   - `/map-systems` — decompose the concept into individual systems
   - `/design-system` — author a GDD for each MVP system
   - `/review-all-gdds` — cross-system consistency check
   - `/gate-check` — validate readiness before architecture work
   **Architecture phase:**
   - `/create-architecture` — produce the master architecture blueprint and Required ADR list
   - `/architecture-decision (×N)` — record key technical decisions, following the Required ADR list
   - `/create-control-manifest` — compile decisions into an actionable rules sheet
   - `/architecture-review` — validate architecture coverage
   **Pre-Production phase:**
   - `/ux-design` — author UX specs for key screens (main menu, HUD, core interactions)
   - `/vertical-slice` — production-quality end-to-end build to validate the full game loop
   - `/playtest-report (×1+)` — document each vertical slice playtest session
   - `/create-epics` — map systems to epics
   - `/create-stories` — break epics into implementable stories
   - `/sprint-plan` — plan the first sprint
   **Production phase:** → pick up stories with `/dev-story`

#### If D: Existing work

Use the existing project root. When setup is requested, run `/game-studios-init` there. Preserve stage and review settings. Existing code, engine manifests or prototypes count as work even without a GDD. Use `/adopt` only for an artifact audit.

1. Share what you found in Phase 1:
   - "I can see you have [X source files / Y design docs / Z prototypes]..."
   - "Your engine is [configured as X / not yet configured]..."

2. **Sub-case D1 — Early stage** (engine not configured or only a game concept exists):
   - Recommend `/setup-engine` first if engine not configured
   - Then `/project-stage-detect` for a gap inventory

   **Sub-case D2 — GDDs, ADRs, or stories already exist:**
   - Explain: "Having files isn't the same as the template's skills being able to use them. GDDs might be missing required sections. `/adopt` checks this specifically."
   - Recommend:
     1. `/project-stage-detect` — understand what phase and what's missing entirely
     2. `/adopt` — audit whether existing artifacts are in the right internal format

3. Show the recommended path for D2:
   - `/project-stage-detect` — phase detection + existence gaps
   - `/adopt` — format compliance audit + migration plan
   - `/setup-engine` — if engine not configured
   - `/game-market-research` — if no market brief exists: required before concept gate; use `refresh` when a stale brief exists
   - `/design-system retrofit [path]` — fill missing GDD sections
   - `/architecture-decision retrofit [path]` — add missing ADR sections
   - `/architecture-review` — bootstrap the TR requirement registry
   - `/gate-check` — validate readiness for next phase

#### If the project is HGF-Web (any answer)

**HGF-Web**: an H5 project is not scaffolded by hand and has no engine binary to install — it is generated from one of four templates, then `/game-studios-init`, then `/setup-engine` to record the engine. Details: `${CLAUDE_PLUGIN_ROOT}/docs/engine-reference/hgf-web/ENGINE-CHANNEL.md` §2, §3.

For an existing game, keep its code and lock and skip generation. For a new H5 game, use the requested directory even when it contains Git metadata, documentation, assets or plugin files.

Use `studio new <template> "<target>" "<name>" studio <automation>` as described in `docs/workflow-modes.md`. Only after template creation, run `npm install` in the new project, then `/setup-engine hgf-web`. Pick the template by what the game is: pure 2D play → `ui_flat`; 3D scene with DOM panels → `three_ui`; waves / enemy advance / shooting / tower defence → `three_wave`; text-only numbers → `text_idle`. The template decides the stack (Phaser 4 / Three.js / React 19 / no canvas), so there is no engine or language question to ask afterwards. Do not offer `/setup-engine godot 4.6`-style arguments for an HGF project.

---

## Record Studio choices

Use `/project-settings` to persist workflow.mode=studio, the chosen automation, any explicit review override and the actual starting project.stage after scaffolding. Keep existing choices and progress. Review defaults to full for Studio. The resolver maintains legacy mirrors.

## Phase 4: Confirm Before Proceeding

After presenting the recommended path, use `AskUserQuestion` to ask the user which step they'd like to take first. Never auto-run the next skill.

- **Prompt**: "Would you like to start with [recommended first step]?"
- **Options**:
  - `Yes, let's start with [recommended first step]`
  - `I'd like to do something else first`

---

## Phase 5: Hand Off

When the user confirms their next step, respond with a single short line: "Type `[skill command]` to begin." Nothing else. Do not re-explain the skill or add encouragement. The `/start` skill's job is done.

Verdict: **COMPLETE** — user oriented and handed off to next step.

---

## Edge Cases

- **User picks D but project is empty**: Gently redirect — "It looks like the project is a fresh template with no artifacts yet. Would Path A or B be a better fit?"
- **User picks A but project has code**: Mention what you found — "I noticed there's already code in `src/`. Did you mean to pick D (existing work)?"
- **User is returning (engine configured, concept exists)**: Skip onboarding entirely — "It looks like you're already set up! Your engine is [X] and you have a game concept at `design/gdd/game-concept.md`. Review mode: `[resolved workflow.review]`. Want to pick up where you left off? Try `/sprint-plan` or just tell me what you'd like to work on."
- **Template collisions**: report the exact paths. Keep the requested directory and its contents. Never clear it or silently create a sibling project.
- **User's concept needs a desktop cursor, an open world, or a native build**: that is outside what the four HGF templates carry. Say so plainly and offer the choice between reshaping the idea to H5 scope and picking a native engine via `/setup-engine` — do not silently pick one.
- **User doesn't fit any option**: Let them describe their situation in their own words and adapt.

---

## Collaborative Protocol

1. **Ask first** — never assume the user's state or intent
2. **Present options** — give clear paths, not mandates
3. **User decides** — they pick the direction
4. **No auto-execution** — recommend the next skill, don't run it without asking
5. **Adapt** — if the user's situation doesn't fit a template, listen and adjust
