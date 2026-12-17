# Game Studios Project

Indie game development managed through the **game-studios** plugin
(50+ coordinated subagents, 70+ workflow skills, guarded automation hooks).

## Technology Stack

- **Engine**: [CHOOSE: HGF-Web / Godot 4 / Unity / Unreal Engine 5]
- **Language**: [CHOOSE: TypeScript / GDScript / C# / C++ / Blueprint]
- **Version Control**: Git with trunk-based development
- **Build System**: [SPECIFY after choosing engine]
- **Asset Pipeline**: [SPECIFY after choosing engine]

## Technical Preferences

@.studio/technical-preferences.md

## Coding Standards

Path-scoped coding standards are auto-enforced from `.claude/rules/`
(engine, gameplay, AI, networking, UI, shaders, data files, tests, design
docs, narrative, prototypes). They load automatically when a file in their
scope is edited — do not restate them here.

## Collaboration Protocol

Read the effective workflow settings with `/project-settings`. Use `/next-step` to resume. Respect the user's request and the selected production scope. Quick uses the brief, Standard adds core design and stories, Studio follows the full phase catalog.

- Interactive uses Question → Options → Decision → Draft → Approval for design decisions and file writes.
- Guided proceeds with routine implementation and confirms major direction or scope changes.
- Autonomous logs decisions within the authorized scope. Only resume an active unattended run.
- No publishing or commits without authorization.

Framework docs (director gates, coding standards, templates, engine reference,
workflow catalog) are bundled with the plugin under its `docs/` directory.
