# Game Studios 接入 Orca 官方 orchestration 的改造方案

**状态**　2026-12-16 完成 P0 至 P2 的实现和首轮三宿主 Story 验收。P0 已接入开发与 QA，验证了三宿主只读回传和 Phaser 浏览器回归。

**P1**　已接入子 Worktree、补丁集成、无人值守恢复、状态查询及独立 Director Gates。回归测试使用临时 Git 仓库和真实子 Worktree，模拟 Orca 的派发、中断及回传。运行 `node --test scripts/orchestration/test/*.test.mjs` 可复验。

**P2**　[本地校准](#p2-calibration)调整前后各回放 6 对 Phaser 用例。[三宿主实测](#p2-live)完成 1 对真实对照。原生组用时 8.814 秒，混合组含跨宿主评审用时 166.949 秒。四份回执均未提供 Token 或费用。

P0 至 P2 共 19 组回归测试通过。另在临时账本导入下述三个真实派发回执，用 `live-status` 读取 Orca 的完成状态，用 `resume` 取回三个 Worker 的原始报告。此项验证的模型派发次数为零。

**真实 Worker 回传**　Run `run_4e47ffc306de` 的三个 Worker 均返回插件名 `game-studios`、版本 `0.2.0` 和各自的校验码。Task ID、Dispatch ID 和校验码均与原始派发记录匹配。

| 宿主 | 回执中的模型信息 | 校验码 |
| --- | --- | --- |
| Claude Code CLI | 运行时确认 DeepSeek V4.1 Flash | `57acb2f7` |
| Codex | 运行时确认 `gpt-6.3-astra` | `3270be0d` |
| Antigravity | 派发配置为 `gemini-4-neon`，推理强度 `medium` | `5f6e7782` |

P0 联调验证了启动、只读执行和回传，Opus / Sonnet 专家派发为 0 次。P0 的模拟多宿主 Story 和 P2 的真实三宿主 Story 均验证了重复奖励缺陷能阻止验收，修复后同一操作只发放一次。

**首版分工**　Codex 负责技术拆解、核心开发和集成，Antigravity 中的 Gemini 负责日常策划、交互和独立 QA，Claude Code CLI 中的 DeepSeek 承接低风险、确定性的执行工作。Antigravity 中的 Claude Opus 和 Sonnet 额度有限，仅在重大问题上按需请其中一位提供专家意见。常规 Story 从开发到复验应消耗 **零次 Opus / Sonnet 调用**。

**首个里程碑**　在一个 Phaser Story 上跑通开发、独立 QA、缺陷分派和复验。通过后再扩展到无人值守开发。未启用 Orca 的项目继续沿用现有流程。

## 1. 改造边界

[协作规则](coordination-rules.md)定义了专业分工和升级路径，部分流程直接调用 Claude 的 `Task`。[Codex 转换脚本](../codex/build_agents.sh)可以复用角色定义，但无法协调独立会话。建议保留现有角色、工作流和评审规则，在派发任务时接入 Orca。

| 层级 | 负责的决策 | 状态归属 |
| --- | --- | --- |
| Game Studios 工作流 | 研发阶段、Story 范围、验收条件和用户决策 | 现有 Story、设计文档及 QA 报告 |
| Coordinator（首选 Codex 主会话） | 拆分任务、选择执行者、划分写入范围、核对证据、集成 | 业务进度、证据索引、Orca ID 映射 |
| Orca 官方 orchestration | 启动 Worker、任务依赖、消息、工作区和生命周期 | Run、Task、Dispatch 的实际状态 |
| Claude Code、Codex、Antigravity | 按专业角色完成指定工作并提交证据 | 授权范围内的产物与各自报告 |

每次运行只有一个跨宿主调度者。Worker 收到带 Task 和 Dispatch ID 的任务后遵循官方 Worker 协议，需要协作时向 Coordinator 提问，不再启动另一套调度流程。

## 2. 接入方式与路由

适配层按官方 Skill 的发现规则选择当前会话的 Orca 可执行文件，通过 `skills get orchestration` 加载匹配版本的指南。涉及 DAG、并发启动或故障恢复时，再加载对应参考资料。插件不复制官方 Skill 正文，也不注册同名入口。

插件提供三个入口。

| 入口 | 行为 |
| --- | --- |
| `/game-studios:orchestration-setup` | 检测 CLI、宿主能力和 Git 环境，区分已安装、可启动、可回传三种结果，生成项目配置 |
| `/game-studios:studio-orchestrate` | 读取工作流和配置，生成任务范围、依赖和验收要求，按批次派发。使用 `calibrate` 离线核对配对记录 |
| `/game-studios:studio-status`（P1） | 按需展示任务、执行者、工作区、阻塞、验收结论和证据，不消费消息 |

### 首版岗位与职责

Orca 的 `--agent` 选择宿主。下表按本项目当前的模型配置分工，后续更换模型时可单独更新映射与任务范围。现有角色文件中的 `model: opus` 等标记不能直接决定跨宿主派发目标。

| Orca ID 与实际配置 | 岗位 | 默认负责 | 交付边界 |
| --- | --- | --- | --- |
| `codex` · Codex | 技术负责人、资深工程师 | 任务拆解、架构和接口、核心玩法、复杂排错、代码集成、复核 DeepSeek 的改动 | 自己实现的功能交独立评审者验收 |
| `antigravity` · Gemini 4 | 日常策划、交互设计师、QA 评审者 | GDD 起草、玩法细化、交互规则、体验走查、回归证据复核 | 评审者独立于被评对象的实现者，重大争议提交 Coordinator |
| `antigravity` · Claude Opus 5.5 Medium 或 Claude Sonnet 5.5 Medium | 低频特邀专家 | 重大疑难问题、核心代码架构复核、关键策划案评估 | 只回答本次决策问题，交回 Codex 或 Gemini 执行与复验 |
| `claude` · DeepSeek | 初中级执行工程师 | 按样例补齐 UI 绑定、按表填配置、局部重复修改、按清单补测试数据、执行既定回归并整理日志 | 交付局部变更和原始证据，无权自行调整接口、验收标准或签收结果 |

### Antigravity 的日常模型和专家额度

首版暂选 **Gemini 4 Neon Medium** 作为日常默认模型。Gemini 4 Carbon Medium 和 Gemini 4 Hydrogen Medium 可在验证后替换默认项。三者的能力差异待实测。界面中显示的 `Orchestrator Gemini 4 Neon Hi...` 全名和行为尚未确认，暂不自动派发，也不增加第二个调度者。

Opus 和 Sonnet 均使用同一套低频规则。Sonnet 也不承担常规评审、日常编码或自动兜底。

| 场景 | 日常处理 | 可申请一次专家评估的条件 |
| --- | --- | --- |
| 疑难问题 | Codex 复现、排查并收集证据 | 已尝试的方案仍无法解决，且阻塞核心功能，能明确提出待判断的问题 |
| 核心代码架构 | Codex 设计、实现并做常规代码审查 | 变更影响多个系统的核心接口、状态一致性或存档兼容性，需要在高代价方案间取舍 |
| 策划案评估 | Gemini 起草、修订和日常走查 | 核心玩法或经济方案定稿前存在重大分歧，判断结果将改变研发范围或方向 |

Coordinator 将同一问题的证据、已试方案、候选方案和待决事项合并成一份简报，按本次指定模型或项目配置只选一位专家。首版建议每个重大问题最多派发一次专家任务，默认不串联两款模型、不自动追问或重试。该上限约束任务派发次数，实际额度消耗以服务端计量为准。

无人值守运行需预先配置专家模型和每次 Run 的共享派发预算，未配置时预算为零。派发前按问题 ID 记录预算占用，恢复时核对原 Dispatch，避免重复扣用。额度不足或模型无法确认时，保留待评事项并继续独立任务。常规 QA 失败、Worker 忙碌、开启 `full` 评审都不会触发专家调用。

### DeepSeek 派工条件

同一个专业角色可以有不同难度的工作。以 `ui-programmer` 为例，Gemini 确定交互规则，Codex 负责状态与事件，DeepSeek 按已验证的组件样例补齐其余显示项。派发到 `claude` 前须同时满足以下条件。

1. **做法确定**　已有样例、字段映射或逐步操作清单，无需自行决定产品行为。
2. **影响局部**　明确列出可改文件，改动易撤回，不涉及公共接口、核心状态、存档迁移、依赖升级或发布操作。
3. **结果可核验**　提供可运行的检查命令与预期结果，或可逐项比对的基准。执行者不得放宽断言来使检查通过。

任一条件不满足时，技术问题交 Codex，需求和体验取舍交 Gemini。执行中发现样例冲突、需要越界修改或检查异常且原因不明时，DeepSeek 保留现场和失败证据，通过 `ask` 上报后等待回复。负责人明确方案后可将其中确定性的步骤重新交给 DeepSeek。

### P0 使用方法

要求 Node.js 18+。从游戏项目根目录运行，子 Worktree 需要已有提交的 Git 基线，普通文件夹使用当前工作区。先执行 `/game-studios:orchestration-setup check`，再用 `init` 启用 hybrid。`smoke` 会启动三个真实只读 Worker，单独验证回传。

完整配置见 [agent-routing.yaml](registry/agent-routing.yaml)。`init` 使用 YAML 1.2 的 JSON 子集创建 `.studio/orchestration.yaml`，保留已有文件。编辑时保留 JSON 语法。Claude Code 的 `model_id` 必须能在本机目录中明确匹配 DeepSeek。Antigravity 的 `model_label` 会映射为真实 ID 和 `medium`。当前模型目录提供 `gemini-4-neon`、`gemini-4-carbon`、`gemini-4-hydrogen` 和两款 Claude 专家模型。CLI 缺失、模型未知或目录不匹配时停止该派发。

```sh
# 从插件仓库检查本地环境和测试
node scripts/orchestration/preflight.mjs --check
node --test scripts/orchestration/test/p0.test.mjs
# 可选浏览器试点，参数为已安装 Phaser 和 Playwright 的 node_modules 目录
node scripts/orchestration/test/phaser-pilot.mjs ./node_modules
```

浏览器试点使用独立的 Phaser 场景和 Playwright Chromium，参考版本为 Phaser 4.2.1、Playwright 1.65.1。先注入重复发奖缺陷，再启用修复。两次运行都核对暂停计时、双击和恢复输入。记录位于 `production/qa/phaser-pilot/`。试点使用本地验收函数，不消耗模型额度。

- **native** 沿用原生工作流，不依赖 Orca。
- **hybrid** 在当前会话处理简单查询和小改动，独立开发、跨宿主评审及耗时检查交给 Orca。
- **orca** 统一通过 Orca 派发独立任务，主会话保留决策和集成职责。

`roles` 指定整项工作的负责人，其中 `antigravity` 默认只走 Gemini 日常名单。仅对负责人拆出的、满足上述三项条件且命中 `allowed_tasks` 的子任务应用 `low_risk_subtasks`。未分类任务由 Coordinator 先定责。Codex 或 Gemini 忙碌时保留队列，不能仅因 DeepSeek 空闲就把高风险任务转给它。验收时检查评审者是否参与了被评对象的实现。

配置使用界面显示名，接入时需核对宿主实际模型和 Orca 接受的模型 ID，不能直接将显示名拼入 `--model`。每次向 Antigravity 派发或续派前确认模型，尤其要防止上一次专家会话留下的选择被日常任务沿用。无法确认日常任务会使用 Gemini 时暂停该派发。用户指定目标不可用时报告阻塞。启动失败后按官方回执恢复，禁止直接换宿主重复派发。

预检、只读回传和实际项目权限分开验证。浏览器、视觉读取、MCP 和 Hooks 的能力仍需根据具体宿主检查。

## 3. 首个试点如何运行

以 Phaser 的“升级时暂停游戏，选择奖励后恢复”为例。验收要求包括暂停期间计时器停止、奖励只生效一次、关闭面板后输入恢复。

| 步骤 | 执行者 | 交付和放行条件 |
| --- | --- | --- |
| 1. 定义体验 | Antigravity · Gemini | 明确重复点击、暂停和恢复的预期行为，给出验收用例 |
| 2. 技术拆解 | Codex | 定义事件、奖励接口和测试数据样例，列明可改文件和检查命令 |
| 3a. 实现逻辑 | Codex | 实现暂停与恢复、防重复发奖及面板事件，提交单元测试结果 |
| 3b. 补齐测试数据 | Claude Code · DeepSeek | 按样例和用例表填写指定数据文件并校验，可与 3a 并行 |
| 4. 集成和回归 | Codex、DeepSeek | Codex 复核差异并集成构建，DeepSeek 运行既定脚本，回传日志和版本 |
| 5. 独立 QA | Antigravity · Gemini | 对未参与实现的集成版本逐项复验。缺少试玩工具或证据时标为待验证 |
| 6. 修复与复验 | Codex、DeepSeek、Gemini | 数据漏填交 DeepSeek，重复发奖等逻辑缺陷交 Codex。重新集成后由 Gemini 复验 |

**任务完成与质量通过分开记录。** Orca 中执行成功的测试任务可能发现严重缺陷，依赖它的任务仍可能被解锁。仅将纯执行顺序放进 DAG。需要质量判断的步骤由 Coordinator 读完报告再启动。保留 [Director Gates](director-gates.md) 的 `full / lean / solo` 模式及[工作流目录](workflow-catalog.yaml)中阶段评审的建议性质，用户保留最终决定权。

## 4. 任务、证据和工作区

使用 [任务模板](templates/orca-task.json) 和 [结果模板](templates/orca-result.json)。示例结果故意包含一次失败。具体流程见 [协调 Skill](../skills/studio-orchestrate/SKILL.md) 和 [任务分类规则](coordination-rules.md)。

1. 在已启用的项目中通过 `/dev-story` 或 `/team-qa` 创建任务。使用 Orca 实际 Run ID，填写 Story、job_id、当前构建版本、角色、上下文、精确可写文件和验收条件。独立 QA 填入实际开发宿主列表 `implementers`。
2. `/studio-orchestrate plan <job.json>` 离线预览路由与任务说明，`dispatch` 在核对目录和工作区后派发。写入前在 `production/orchestration/<run_id>/<job_id>/` 保留原始任务、基线、说明和回执。专家预算在派发前占用，同一 Run 下同一个问题最多一次。
3. 收到 `worker_done` 后，运行一次 `studio.mjs resume <run_id>` 保存对应的原始回传。协调者核对回执和证据，填写结果并运行 `/studio-orchestrate validate <result.json>`。验收失败会保存 BLOCKED，修复用新的 job_id，复测使用新的版本号。不可复用已经验收的回执。
4. 主会话恢复时运行 `studio.mjs resume <run_id>`。它用原 Task、Dispatch 和 Run 核对回执，按需从协调者收件箱找回证据。启动回执丢失时，用派发前保存的唯一标题定位任务。匹配不唯一时保留占用并显示未知状态。

旧任务省略 `workspace` 时使用当前工作区。新模板使用 `auto`，可显式指定 `new-child`。检查范围包括 Git 可见的变化和任务列出的可写文件，其他被 Git 忽略的文件需由宿主权限约束。

验收前检查证据是否可读、是否对应当前集成版本、是否覆盖每条验收条件。缺失或过期的证据标为待验证。沿用 [test-evidence-review](../skills/test-evidence-review/SKILL.md) 的证据评审标准。

### P1 并行写入规则

子任务验收通过后生成带校验和的 `delivery.patch`，由协调者运行 `studio.mjs integrate <job.json>`。脚本核对目标文件的内容及执行位，按任务顺序应用补丁。目标文件出现其他改动时报告冲突。集成中断后可再次运行，已经应用的交付会补记完成标识。合入后仍需在集成版本上执行构建和 QA。

1. 只读评审可共享当前工作区。并行写任务使用独立子工作区，以便准确归属文件变更。
2. 存在写冲突时由 Orca 创建 `new-child`，先确认基线包含所需接口和上下文。非 Git 项目遇到冲突时串行执行。
3. 场景入口、依赖清单、锁文件、全局状态由 Coordinator 统一维护。独立工作区交付时附变更基线、提交或补丁及证据位置。
4. Coordinator 检查实际变更和授权范围，再按依赖顺序集成并验证。任务说明中的路径限制只表达约定，各宿主的权限和守卫需要分别验证。

## 5. P1 无人值守运行和恢复

首次派发前运行 `studio.mjs bind <run_id>`，将实际 Orca Run 绑定到 sleep 状态。再次进入时运行 `studio.mjs resume <run_id>`。日常查看使用 `/studio-status`，需要读取 Orca 当前状态时使用 `/studio-status <run_id> --live`。

在 [auto-game-in-sleep](../skills/auto-game-in-sleep/SKILL.md) 现有 `production/auto-game-in-sleep/state.json` 下增加可选的 `orchestration` 字段。记录每个 Story 对应的 Run、Task、Dispatch、工作区、尝试次数、被测版本、验收结论和证据路径。仅 Coordinator 更新全局状态和 `journal.md`，旧状态文件缺少新字段时仍可读取。

| 事件 | Coordinator 行为 |
| --- | --- |
| Worker 发出 `ask` | 根据任务范围和已有决策回复，超出授权的事项遵循原工作流的阻塞规则 |
| 收到 `worker_done` | 按任务及派发 ID 核对结果，避免重复集成，分别记录执行状态和验收结论 |
| 验收发现缺陷 | 按风险重新分派。原 Worker 仍符合条件时通过 `send` 交回，否则转交相应负责人并记录后续任务 ID |
| 主会话中断 | 读取状态和日志，按已保存 ID 与 Orca 核对，先找回已有结果再决定下一步 |
| 超时或失联 | 查看官方状态和恢复指南，存活情况不明时保留写入范围，不启动重复执行者 |

依靠 Orca 消息唤醒继续工作。禁止后台脚本轮询或消费 `check` 消息。业务心跳只记录已知进度，不能单凭心跳过期判定 Worker 已退出。

## 6. 实施清单与验收

| 阶段 | 建议改动 | 完成标准 |
| --- | --- | --- |
| P0 接入 | 新增 `skills/orchestration-setup/`、`docs/registry/agent-routing.yaml`、`scripts/orchestration/preflight.mjs` | 无 Orca 时原生流程正常，三个宿主分别完成只读任务并回传，失败原因可见 |
| P0 分工验证 | 检查宿主与模型映射、任务类别及风险条件 | 按表补数据派给 DeepSeek，修复重复发奖派给 Codex，体验判断派给 Gemini。缺少样例、需要改接口或评审者离线时，不将整项工作转给 DeepSeek |
| P0 额度验证 | 使用模拟派发记录验证专家规则 | 常规试点含失败复验、Gemini 离线、上次选中 Sonnet 和零预算时均无专家派发。有预算且已选模型的重大问题只派一次，中断恢复不重复派发 |
| P0 任务协议 | 新增 `skills/studio-orchestrate/`、任务模板、结果校验脚本，更新协作规则 | 能识别越界修改、缺失证据、失败结论和重复回执 |
| P0 业务试点 | 接入 [dev-story](../skills/dev-story/SKILL.md) 和 [team-qa](../skills/team-qa/SKILL.md)，核对工具许可 | 跑通第 3 节案例，故意引入重复奖励缺陷，确认 QA 发现后不会自动签收，修复后复验通过 |
| P1 隔离与恢复 | 接入 Worktree、`skills/studio-status/` 和无人值守流程 | 模拟写入冲突与主会话中断，确认不重复派发、不覆盖已有修改、可找回证据 |
| P1 评审 | 将独立评审接入现有 Director Gates | 验证三种评审模式，无法独立评审时明确报告缺口 |
| P2 校准 | 对同一基线和验收用例比较原生与混合模式 | 记录耗时、可获取的用量、首次构建通过率、冲突、返工、人工干预和试玩结果，再调整路由 |

**回退方式**　停止派发新任务，核对在途 Worker 并保留未集成产物。确认写入已结束后切回 `native`，保留业务进度与证据。切换配置本身不会终止已启动的 Worker。

<a id="p2-calibration"></a>
## 7. P2 校准记录与复验

2026-12-16 用 STORY-023 验证了短检查的路由。两组运行相同的 esbuild 构建和 Chromium 操作，每对核对产物 SHA-256，交替安排先运行的模式。原生组直接执行，混合组调用路由器，派发路径使用临时 Git 项目、真实账本和模拟回执。计时从写入缺陷版开始，到保存修复版试玩证据结束。浏览器启动和预热不计时。未启动真实 Worker，两组均无模型用量数据。

| 混合组配置 | 配对数 | 原生耗时中位数 | 混合耗时中位数 | 每对混合减原生的中位数 | 混合组单次构建检查总耗时中位数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 固定检查走派发流程 | 6 | 887.4 ms | 1176.3 ms | +290.8 ms | 73.0 ms |
| 短检查留给协调者 | 6 | 867.8 ms | 1009.7 ms | +141.8 ms | 3.7 ms |

每行的两个模式均首次构建通过 6/6。缺陷版均因双击发奖两次而拦截 6/6，预设每次返工一次，修复版的暂停、单次发奖、恢复输入均通过 6/6。冲突和人工干预均为 0。本试点串行回放既定修复，无法据此估计真实团队的返工率、并发冲突或模型效率。

**路由调整**　原混合组构建本身的中位耗时为 3.1 ms，其他处理为 70.1 ms。新配置先取 10 ms 作为保守试用值。仅对已满足低风险条件的只读 `qa-tester` 的 `scripted_check`，填写同环境、同命令的实测 `previous_check_ms`。当 `0 < previous_check_ms <= routing.hybrid_local_check_max_ms` 时，hybrid 可返回 `LOCAL`。此时未执行命令，协调者核实操作、在本地检查并记录证据。显式宿主、指定子工作区和独立评审的路由保持不变。旧配置缺少阈值或设置为 0 时关闭该优化。

### 复跑本地对照

在插件根目录运行。依赖目录需有 Phaser、Playwright 和 esbuild，另需 Playwright 对应的 Chromium。本轮版本依次为 4.2.1、1.65.1、0.25.12，使用 Node 22.22.2。每次生成独立的 `production/qa/orca-calibration/<批次>/`，保留输入、各版本证据和 `report.json`。检查 `hybrid.stages.build.routes` 可确认实际命中的路由。

```sh
node scripts/orchestration/test/phaser-calibration.mjs ./node_modules 6 --delegate-checks
node scripts/orchestration/test/phaser-calibration.mjs ./node_modules 6
for input in production/qa/orca-calibration/*/pairs.json; do
  node scripts/orchestration/studio.mjs calibrate "$input"
done
```

### 导入实际运行记录

从项目根目录调用 `/studio-orchestrate calibrate <pairs.json>`。命令仅核对文件、输出统计，不会派发、消费消息或修改项目配置。实际运行使用 `kind: live`，与 `replay` 分开存放。每份文件限同一 Story、同一基线和相同顺序的验收项。每个样本使用唯一 Run ID。记录启动到最后一次验收的墙钟耗时，保留失败和未验证的版本。保留原始日志供复核。

输入形如 `{"kind":"live","pairs":[{"native":{…},"hybrid":{…}}]}`。下面是其中一侧的字段示例，另一侧填写对应模式和独立测量值。

```json
{
  "kind": "live", "mode": "native", "run_id": "native_01",
  "story_id": "STORY-023", "baseline": "git-sha-and-fixture-digest",
  "acceptance": ["Double click grants one reward"],
  "elapsed_ms": 18000, "usage": null,
  "conflicts": 0, "rework": 0, "interventions": 0,
  "builds": [{"revision": "v1", "evidence": "production/qa/native_01/v1.json"}]
}
```

- `usage` 仅填已知的 `input_tokens`、`output_tokens`、`cost_usd`。全部未知时填 `null`。各项单独给出有数据的运行数和合计。
- `conflicts` 统计发生集成冲突的交付数，同一补丁重试只计一次。`rework` 统计因失败而重新修改的轮次。`interventions` 统计人工介入解除阻塞的次数。
- `builds` 按时间排列。每条证据为项目内 JSON，重复填写匹配的 `kind`、`mode`、`run_id`、`story_id`、`baseline` 和 `revision`，另填布尔值 `built` 和按验收顺序排列的 `checks`，如 `[{"criterion":"Double click grants one reward","passed":true}]`。构建失败或未试玩时填 `checks: null`，报告计入未验证。缺文件、错版本或缺少部分验收项会阻止统计。

<a id="p2-live"></a>
## 8. 三宿主真实验收

2026-12-16，Run `run_10075d62fff6`。两组均从同一缺陷场景出发，使用相同 esbuild、Phaser、Chromium 和验收步骤。两个版本的浏览器构建产物按版本逐一比对，SHA-256 均一致。原生组由当前 Codex 会话直接完成，混合组由协调者运行浏览器并让下列 Worker 核对证据、修改代码和复验。

| 任务 | 宿主和模型证据 | Dispatch | 结论 |
| --- | --- | --- | --- |
| trace | Claude Code 运行时确认 DeepSeek V4.1 Flash | `ctx_118d1a97c9ee` | 原始记录为两次点击、两次发奖，观察任务通过 |
| review-v1 | Antigravity 配置 Gemini 4 Neon Medium | `ctx_269dc87e4ec6` | 暂停和恢复正常，单次发奖失败，验收 BLOCKED |
| repair | Codex 运行时确认 gpt-6.3-astra | `ctx_711420a6444a` | 仅修改试点 hybrid.js，加入发奖前置条件，语法检查通过 |
| review-v2 | Antigravity 配置 Gemini 4 Neon Medium | `ctx_f798970c61b8` | 两次点击只发一次奖励，三项全部 PASS |

| 模式 | 墙钟时间 | 首次构建 | 首次试玩 | 最终试玩 | 冲突 | 返工 | 人工解阻 |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: |
| 原生 | 8.814 秒 | 1/1 | 2/3 | 3/3 | 0 | 1 | 0 |
| 混合 | 166.949 秒 | 1/1 | 2/3 | 3/3 | 0 | 1 | 0 |

从首次构建开始计时，原生组结束于本地复测，混合组结束于独立复验签收，含派发、等待、协调和核对时间。四次派发均执行成功，专家调用 0 次。回执仅提供了 Gemini 的配置，未提供运行时模型证明。用量缺失保留为 `null`。单次小修复的结果只适用于此次试点。今后若固定检查仅重复读取独立 QA 已覆盖的数值，协调者直接复用原始证据，保留独立签收。复杂或可并行任务仍按项目配置分工。

### 复核与重跑

原始任务及回传位于 `production/orchestration/<run_id>/`。试点文件和报告保存在 `production/qa/orca-live/<run_id>/`。这些运行时文件由 Git 忽略。已有结果可用以下命令离线复核，重复执行不会派发或覆盖文件。

```sh
node scripts/orchestration/test/phaser-live.mjs run_10075d62fff6 finish
node scripts/orchestration/studio.mjs calibrate production/qa/orca-live/run_10075d62fff6/pairs.json
```

新试点会使用真实模型额度。经用户指定模型后，按官方 orchestration 指引在插件仓库创建全新 Run。以下操作均以 `node scripts/orchestration/test/phaser-live.mjs <run_id>` 开头。使用独立试点配置，保留项目默认后端。

1. `init <node_modules目录>` 生成两份相同场景，默认使用本轮 DeepSeek 供应商 ID。其他安装可在初始化前通过 `STUDIO_DEEPSEEK_ID` 指定本机目录中对应的 V4.1 Flash ID。
2. `play native v1` 后检查缺陷，仅在试点 `native.js` 的点击计数与发奖之间加入 `if (!state.choosing) return`。执行 `play native v2` 和 `play hybrid v1`。
3. 每个任务先 `plan <job>`，核实范围后 `dispatch <job>`。先并发派发 `trace` 与 `review-v1`。收到回传后用 `node scripts/orchestration/studio.mjs resume <run_id>` 找回原始消息，核对后用 `review <job> <逐项结论>` 验收。逐项结论依次用 1 表示通过、0 表示失败，须按实际回传填写。不要轮询或重试不确定的派发。
4. 确认首轮 QA 拦截后派发 `repair`，审查修改并验收。运行 `play hybrid v2`，再派发并验收 `review-v2`。如有人工解阻，在试点目录 `interventions.json` 数组中按事件记录 `mode` 和 `reason`。执行 `finish` 生成配对输入和报告。保留每轮的独立证据。
