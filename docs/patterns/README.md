# Implementation Patterns

Reusable, battle-tested implementation patterns for game systems that fall
between the workflow skills and the engine references. Each pattern documents
**what to build, where it goes, and which traps to avoid** — with code that can
be copied into a project and tests that prove it works.

These are not GDDs and not ADRs: a GDD says what the game does, an ADR records a
project decision, a pattern says how a known-good implementation is structured.

| Pattern | Applies to | Source |
|---|---|---|
| [Web 音频系统与音量设置](web-audio-system.md) | HGF-Web / Vite + React；BGM、短音效、静音与音量设置 | 实战项目验证（V0.2b，247 单测 + Playwright 验收） |

## Adding a pattern

- One file per pattern, kebab-case name, Chinese body with English identifiers.
- Include: when to use it, directory layout, the key code, the traps, the
  verification recipe, and a reuse checklist.
- Link the pattern from this index in the same change.
- Patterns describe implementation, not game rules or project-specific balance.
