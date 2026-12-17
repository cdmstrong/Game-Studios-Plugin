# HGF-Web Engine Lane

已有项目可直接用 `hgf add ads`、`hgf add ads save` 或 `hgf add framework`。[按需安装、升级与广告接入](docs/12-按需安装.md)。

本目录是 Game Studios Plugin 的内置 H5/Web 引擎通道，来源于 `h5-game-factory`，并作为 plugin 的一等引擎流程维护。

Vite + TypeScript + Phaser 4 / Three.js / React 19 的 H5 小游戏运行时、模板与工具链都在这里。

## 目录

| 路径 | 内容 |
|---|---|
| `framework/hgf/` | HGF 运行时框架（状态、tick、命令、存档、平台、UI 绑定；含 Three / Babylon 渲染宿主）|
| `templates/` | 四个模板：`ui_flat` / `text_idle` / `three_ui` / `three_wave` |
| `tools/` | new-game / hgf-sync / hgf-release / i18n-check / i18n-lint / validate-architecture |
| `skills/h5-game-factory/` | HGF 新建、换皮、加页面、升级 skill（指向插件根目录的同名技能）|
| `docs/` | 框架方案、模板实测、工具链等工厂文档；`AGENTS.md` 是 HGF 硬规则 |
| `package.json` / `tsconfig.base.json` / `vitest.config.ts` | 引擎级检查配置 |

## 建新项目

```bash
node engines/hgf-web/tools/new-game.mjs \
  --template <ui_flat|text_idle|three_ui|three_wave> \
  --out <目录> --name "游戏名"
cd <目录> && npm install
```

> 模板已排除 `node_modules` / `dist` / `shots`，所以新项目必须先 `npm install`。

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
npm test
npm run arch
npm run sync
npm run release:fast
```

## 规则与参考

- 硬规则：`rules/hgf-web/`
- 引擎参考：`docs/engine-reference/hgf-web/`
- 实现模式：`docs/patterns/web-audio-system.md`

## 维护入口

引擎源码由本目录维护。建项目和发布技能分别位于插件根目录的 [h5-game-factory](../../skills/h5-game-factory/SKILL.md) 与 [phaser-h5-release](../../skills/phaser-h5-release/SKILL.md)。模板中的链接只用于兼容原有路径。新建项目导出普通文件，移动到另一台电脑仍可独立运行。修改 framework/hgf 后在本目录运行 npm run sync:fix 和 npm run sync，再跑测试。项目的旧版本锁仍可读取。

Codex 和 Claude 的本地市场都从插件根目录加载。更新时改源码，避免编辑缓存或 production 下的发布快照。可选旧版 CCGS 通过 CCGS_SOURCE 指向独立检出目录。
