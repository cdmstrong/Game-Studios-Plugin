# HGF-Web Engine Lane

本目录是 Game Studios Plugin 的内置 H5/Web 引擎通道。

它来源于 `h5-game-factory`，保留 HGF 的运行时、模板、工具链和浏览器验收流程，并作为 plugin 的一等引擎流程维护。

## 目录

```text
engines/hgf-web/
├── framework/hgf/              # HGF 运行时框架
├── templates/                  # ui_flat / three_ui / three_wave / text_idle
├── tools/                      # new-game / hgf-sync / hgf-release / arch / i18n
├── skills/h5-game-factory/     # HGF 新建、换皮、加页面、升级 skill
├── docs/HARNESS.md             # HGF runtime 与 harness 分工
├── docs/08-Factory工具链.md    # 工具链细节
└── AGENTS.md                   # HGF 工厂硬规则
```

## 关键规则

- 玩法规则只写在 `src/game/domain/**`。
- 数值集中在 `src/game/data/**`，`game-data.ts` 只做聚合导出。
- 页面/组件只 `runtime.dispatch(command)`，不改状态。
- 新页面/面板必须进入 `scripts/verify.cjs` 断言。
- 提交前跑：

```bash
npx vitest run
node scripts/verify.cjs
npx vite build
```

## 工厂级检查

在 `engines/hgf-web/` 下：

```bash
node tools/validate-architecture.mjs
node tools/hgf-sync.mjs --all --check
node tools/hgf-release.mjs --no-e2e
```
