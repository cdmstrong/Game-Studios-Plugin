---
name: project-settings
description: "查看和调整游戏项目的制作模式、自动化、评审、语言、平台和质量阈值，迁移旧项目配置。"
argument-hint: "[--local] [key=value ...] | migrate [--apply]"
user-invocable: true
allowed-tools: Read, Bash
---

读 `${CLAUDE_PLUGIN_ROOT}/docs/workflow-modes.md`。在游戏根目录用 `node "${CLAUDE_PLUGIN_ROOT}/scripts/studio.mjs"` 加以下参数。将每项参数独立安全引用，不把用户原话当作 shell 命令。

- 无参数用 `config`，展示生效值和局部覆盖。迁移用 `migrate` 预览，指定 --apply 才落盘。
- 修改用 `set [--local] key=value ...`，如 `set workflow.mode=standard workflow.automation=guided`。数组用逗号分隔。质量阈值范围 0 ≤ score_threshold < 10。项目模式决定路线，评审只控制导演参与。配置不替换引擎代码，不写入本地凭据。
- 升级制作模式前对 HGF 已验收版本做唯一命名的 snapshot。完成后用 `state` 给出下一项和缺失产物。不得重新生成已有工程。
