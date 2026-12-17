# 可成长版本

遵循 `${CLAUDE_PLUGIN_ROOT}/docs/workflow-modes.md`。下文 studio 表示 `node "${CLAUDE_PLUGIN_ROOT}/scripts/studio.mjs"`。直接使用当前游戏根目录，不能套用实验代码的丢弃规则。

1. 读已有简报、设计、测试和用户新要求。已有版本直接进入改动步骤。首次从 `docs/genres/chipsets.yaml` 按含义匹配一至两个类型，只读对应 `docs/genres/chipsets/<类型>.md`，混合类型参考 mashups.md。资料里的假设与上游脚本路径不构成本地要求。想法模糊时先给两三个简短方向。只问一轮影响核心循环、第一分钟、风格、挑战和设备的缺失问题。用户让你决定的部分直接标假设。
2. 按模式文档建项，再从 `docs/templates/game-brief.md` 写一页 `design/game-brief.md`。已有 GDD 是依据。交互模式确认首版范围，自动模式记录决定。Standard 在这里交回目录，等 Story 完成后再做第 4 步。Studio 仅在用户明确要可成长版本时进入此路线，之后回到原阶段。
3. Quick 在模板里实现能通过真实输入完成目标、出现挑战、反馈并重玩的最小循环。替换模板玩法和演示文案，验收脚本同步改成简报中的实际操作。遵循 `rules/hgf-web/`，数值只放数据表，玩法只进 domain，禁止项目引入 prototypes/。复用既有工程。已有游戏每轮只改反馈涉及的部分，先核对保留项、避免项和范围。太简单时检查是否缺少有意义的选择，不盲目提高数值。
4. HGF 首次在 `tests/studio/input.json` 约定固定 seed、domain（文件名去掉 -state.ts）、klass、actions（真实命令或 `{"steps":5}`）。无文件时可从模板默认输入起步。`studio replay --record` 记录首个已核对的基线。随后 `studio verify-game` 执行架构、编译、构建、已有单测、回放、浏览器和截图检查。若回放改变，比较 `production/qa/replay-actual.json` 与 `tests/studio/replay.json`。只在确认预期变化后重录并重新验收，禁止为消除失败直接覆盖。`studio evidence-check` 查过期，源码、脚本、简报或证据变化要重新验收。
5. 看真实截图，核对每条简报，列出已满足、缺失、损坏和未检查项。手机游戏另用 Playwright 的 hasTouch 和真实 tap 完成核心操作并留图。修复问题后重跑。`production/qa/playable-review.md` 记录 `Run: <报告 finished 原值>`、截图、触摸结果、人工或自动试玩者、未检查项和 `Verdict: PROCEED`、`PIVOT` 或 `KILL`。自动试玩没有人的主观反馈时明确注明。交接可运行命令和剩余问题。用户可继续修改、改变方向或结束。
6. 接受的每一版用 `studio snapshot vN` 留存，回退用 `studio restore vN ../restored-vN`。调参用 `studio tune` 打开它输出的 ?tune 地址，滑块只影响该开发服务的预览，重载应用，导出后 `studio apply-tune <JSON文件>` 持久化并重测。仅支持 BALANCE 内独立正数常量。分享用通过验收的 dist。升级用 `/project-settings workflow.mode=standard` 或 studio，直接复用项目。
