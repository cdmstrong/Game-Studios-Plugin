# Game Studios 制作模式

从游戏根目录运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/studio.mjs" state`。下文用 `studio` 表示这条命令去掉最后的 `state`。宿主未提供环境变量时，从当前 skill 的目录向上两级找插件根。需要 Node 22.17+ 和 Bash。配置解析器随插件附带。没有 Node 的旧工程仍用原来的 Studio 流程和旧文件。若已有 project.yaml 但解析失败，先报告错误，不能猜配置。

## 路由与决策

`docs/workflow-catalog.yaml` 的 `paths.quick`、`paths.standard`、`phases` 分别为三条路线。先按本次明确指定的模式，再按项目设置。已有旧阶段、评审、引擎、正式设计或运行记录的项目默认 Studio。新网页游戏默认 Quick。显式指定原生引擎的新项目默认 Studio。`/auto-game-in-sleep` 本次固定 autonomous，无模式参数且无设置的新项目默认 Studio。未指定引擎的新游戏优先使用 HGF-Web。

| 模式 | 制作范围 | 默认评审 |
| --- | --- | --- |
| quick | 一页简报、一个能完整玩一轮的版本、验证和试玩反馈。调研按需 | solo |
| standard | 简报、简版调研、核心 GDD、美术规范、关键 ADR、Story、验收 | lean |
| studio | 原有七阶段、完整调研、系统与架构设计、Sprint、打磨和发布检查 | full |

`--review` 只覆盖当次评审。`workflow.review` 显式值优先于模式默认。`interactive` 让用户选择设计方向与接受改动。`guided` 自行处理常规实现并概述，方向、范围和基线改变先沟通。`autonomous` 在已授权范围内自行选取方案，逐条记入 `production/auto-game-in-sleep/decisions.md`，交给无人值守入口推进整条路线。单独调用的设置、查询或局部修改只完成所请求的范围。自动化不代替发布、付费或删除授权。被调用技能继承本次模式，不重复进入编排器。交互时未回答的问题保持未决。

先做只读判断。全新 HGF 游戏先在内存选模板和名字，再执行以下步骤。不得先往目标目录写简报、配置或日志。

1. `studio new ui_flat "<目标目录>" "<游戏名>" quick guided` 一次完成 new-game、工作区初始化和配置。模板还可用 text_idle、three_ui、three_wave。非空目录先识别已有工程。已有游戏原地接入插件，保留原配置和版本锁。仅含 .git、文档、素材或插件文件的目录可原地生成模板。遇到冲突先报告路径，禁止清空或另建目录。
2. 在生成的目录 `npm install`，执行 `/setup-engine hgf-web` 填好技术偏好。项目或插件引擎目录需要 Vitest，插件首次可在 `engines/hgf-web` 执行 `npm ci`。工作区已生成时只补缺失步骤。
3. `studio state` 给出步骤、Story、验证结果、断点和下一步。`PRESENT` 只表示有文件，仍须看质量。`REVIEW` 表示需人工或技能核查，不能自动通过。每步完成后 `studio checkpoint <step> <证据文件>`。续跑先看证据再看断点。Studio 仍执行完整 gate，目录扫描不替代评审。

## Quick 与 Standard 的执行规则

Quick 按 `skills/prototype/references/playable.md` 做一轮。新项目生成前先用问题确定模板。Standard 按目录顺序执行，已有合格产物直接复用。下列短流程替代同名技能中仅适用于 Studio 的全套前置条件。不要递归调用当前技能。

- `/brainstorm` 或 `/prototype` 用 `docs/templates/game-brief.md` 写 `design/game-brief.md`。Standard 先写简报，待 Story 实现核心循环。Quick 直接实现。原生引擎在已有引擎工程里按输入、运行、截图、回归要求做同样的一轮，用对应的引擎测试命令。
- `/game-market-research` 给出简版目标人群、同平台竞品、差异点、证据来源与研究可信度评分。`/design-system` 写 `design/gdd/core.md`，覆盖核心循环、数值、状态、失败及重试和可观测验收条件。`/art-bible` 写视觉识别、配色、反馈层次和关键素材。`/architecture-decision` 用 ADR 模板记录实际关键决定，明确接受后再实现。保留既有 ADR 状态和引用。
- `/create-stories` 从简报未完成的功能按依赖排序，写 `production/epics/core/story-NNN-<slug>.md`。每项写 `**Status**: Ready`、功能、依赖、核心 GDD 段落、已接受的 ADR、文件范围、验收标准、测试和排除项。保留已有 Story 和编号。无需额外 Epic 文档、TR 注册表、控制清单或 Sprint。所有功能已实现时核对已有代码和证据，记录验证任务，不重复开发。
- `/story-readiness` 查依赖、验收条件与 ADR。`/dev-story` 逐项按引擎约束实现，状态改为 In Progress，补单测、运行证据和实际文件列表。`/story-done` 查变更范围、证据、评审人及验收条件，未通过则继续修复。通过后置 Complete 并勾选简报功能。`/code-review` 按需独立检查。`studio story-status` 仅统计 story-*.md。
- `/gate-check` 对短路线只评估本路线。HGF 要求最新 `verify-game` 通过、回放通过、检查截图与简报一致，触屏目标另有触摸操作证据（自动化模拟触摸与真机试玩分开记录）。Standard 还要有核心单测、所有 Story 关闭、调研和已接受 ADR。原生引擎需替代运行记录和截图。未运行、失效、阻断项单列，不能据此放行。输出试玩候选结论，不推进 Studio 阶段，不自动发布。

## 模式转换与兼容

`studio set workflow.mode=standard` 或 `studio set workflow.mode=studio` 在原目录继续。先保存快照。升入 Studio 时将简报、试玩反馈与现有代码交给 `/adopt`，补概念文档、完整调研和未覆盖的设计、测试与评审，按实际证据推进阶段。复用测试通过的玩法、素材和存档。保留原生引擎与实验隔离规则。

`project.yaml` 为主配置，`project.local.yaml` 只允许个人自动化、评审与文档语言。`production/stage.txt`、`production/review-mode.txt` 是共享配置的兼容输出，旧项目无 YAML 时作为输入。技术偏好保留详细工程约束，`hgf_lock.json` 决定实际模板，运行进度放在 production。`studio migrate` 预览，`studio migrate --apply` 首次迁移，不删除原文件。已有无关 YAML 时停止写入。`studio read-section <文件> "<标题>"` 按段读取大文档。

`studio snapshot v1` 保存本地 HGF 代码、资源、测试和设计到 `.studio/iterations/v1`。`studio restore v1 ../game-v1` 导出到不存在的目录，安装依赖再验收。快照不含浏览器本地存档、私有配置、生产日志和依赖目录，无法代替完整备份。
