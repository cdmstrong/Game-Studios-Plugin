# Game Studios CLI

在游戏目录运行。需要 Node 22.17+ 和 Bash。把下面的路径换成实际插件目录。插件内置 YAML 解析器，读取配置不需要安装依赖。

```bash
studio_cli="/path/to/Game-Studios-Plugin/scripts/studio.mjs"
node "$studio_cli" --help
node "$studio_cli" new ui_flat ./cat-cafe "猫咪食堂" quick guided
cd ./cat-cafe
npm install
node "$studio_cli" state
```

`new` 末尾加 `--check` 可预览，不写项目。

`new` 用 HGF 的现有模板生成项目，初始化插件并保存配置，不安装项目依赖、不创建提交。按 `/setup-engine hgf-web` 补全详细技术偏好。由 `/prototype` 根据游戏简报实现玩法。非空目录可原地使用。含 Git、文档或素材的目录可生成模板。已有游戏仅接入插件，保留进度和设置。若只需初始化插件，在工程根目录运行 `/game-studios-init`。

## 设置

```bash
node "$studio_cli" config
node "$studio_cli" migrate                   # 旧工程预览
node "$studio_cli" migrate --apply           # 仅首次创建 project.yaml
node "$studio_cli" set --dry-run workflow.mode=standard
node "$studio_cli" set workflow.mode=standard workflow.automation=guided
node "$studio_cli" set --local workflow.review=lean
node "$studio_cli" set platform.targets=web,taptap language.game=简体中文,English
```

支持 project.name、goal、stage，workflow.mode、automation、review，engine.name、template、language，platform.input、orientation、targets，language.game、documents，art.style、generation 和 quality.score_threshold。列表用逗号分隔。个人设置只允许 workflow.automation、workflow.review 和 language.documents。单独修改平台清单不代表完成平台接入。流程说明见[制作模式](../docs/workflow-modes.md)。

## 迭代与验证

```bash
node "$studio_cli" read-section design/game-brief.md 首分钟
node "$studio_cli" story-status
node "$studio_cli" replay --record           # 首次核对后记录；重录会替换现有基线
node "$studio_cli" verify-game
node "$studio_cli" evidence-check
node "$studio_cli" checkpoint playable production/qa/studio-verify.json
node "$studio_cli" snapshot v1
node "$studio_cli" tune                      # 仅开发服务；在输出地址打开面板
node "$studio_cli" apply-tune ./tuning.json  # 写入导出的参数，随后重测
node "$studio_cli" replay
node "$studio_cli" restore v1 ../cat-cafe-v1 # 仅导出到新目录
```

`verify-game` 使用游戏自己的 Vite、TypeScript 和 Playwright，优先使用项目安装的 Vitest，否则使用插件 `engines/hgf-web` 下的 Vitest。准备 Chrome 或 Playwright Chromium。标准输出为 JSON，诊断写入 stderr。`production/qa/studio-verify.json` 保留项目文件和截图的 SHA-256。`PASS` 仅覆盖已执行的自动检查。`touch` 表示在模板设计视口用模拟触摸完成一个具体操作，视觉质量和真机体验另行检查。无单测、无回放基线、无人工评审均需看各自状态。旧版脚本可参照新版模板补上错误监听与 STUDIO_VERIFY 汇总，保留游戏自己的断言。

回放使用 `tests/studio/input.json` 中的种子、状态类和命令序列，比较每一步的玩法快照。玩法改名后同步更新输入。出错时先比对 `production/qa/replay-actual.json` 和 `tests/studio/replay.json`。存档恢复、渲染、时间和外部服务仍需各自检查。调参面板只改变开发服务的页面加载值，已存在的存档可能遮住初始数值变化。

## 维护

- 插件检查用 `node --test scripts/studio.test.mjs`。工厂测试用 `npm ci --prefix engines/hgf-web` 和 `npm test --prefix engines/hgf-web`。
- 默认建项不需要上游工作树。可选的旧式 `--ccgs` 安装和同步从 `CCGS_SOURCE` 指定的本地 Git 仓库或 `engines/hgf-web/ccgs` 读取。指定 `CCGS_SOURCE` 后运行工厂测试可校验真实版本，没有检出时使用隔离的 Git 样例。支持读取上游 modes.rigor 和 modes.automation。
- `docs/genres` 源自 [Donchitos v1.3.0](https://github.com/Donchitos/Claude-Code-Game-Studios/tree/abc0de79d6ceb0b5d7aa693945849b3937afbe6a/.claude/genres)，版权见 [MIT](../LICENSE)。使用时按类型选读。
- `vendor/yaml.mjs` 来自 yaml 2.9.1，附 [ISC 许可证](vendor/yaml.LICENSE)。可在临时 npm 目录安装 yaml@2.9.1 和 esbuild@0.28.2，入口 entry.js 写 `export {parseDocument,parse} from 'yaml';`，运行 `npx esbuild entry.js --bundle --platform=browser --format=esm --minify --outfile=yaml.mjs` 后复制产物。
