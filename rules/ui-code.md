---
globs: src/ui/**
paths:
  - "src/ui/**"
---

# UI Code Rules

- UI must NEVER own or directly modify game state — display only, use commands/events to request changes
- All UI text must go through the localization system — no hardcoded user-facing strings
- Support both keyboard/mouse AND gamepad input for all interactive elements
- All animations must be skippable and respect user motion/accessibility preferences
- UI sounds trigger through the audio event system, not directly
- UI must never block the game thread
- Scalable text and colorblind modes are mandatory, not optional
- Test all screens at minimum and maximum supported resolutions


## HGF-Web Path Mapping

For HGF-Web projects:

- React/Phaser/Three UI lives in `src/ui/**` or `src/game/pages/**`.
- UI must never mutate domain state; use `runtime.dispatch(command)`.
- Colors/fonts come from theme tokens (`theme/tokens.ts` or Tailwind `@theme`).
- Numbers use the shared formatter (`formatNumber()` / `fmt()`), not ad-hoc formatting.
- New pages/panels must be added to `scripts/verify.cjs` assertions and screenshots.
