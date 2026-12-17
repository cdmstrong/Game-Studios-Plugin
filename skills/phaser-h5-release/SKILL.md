---
name: phaser-h5-release
description: 支持无模板 H5 项目按需接入 HGF 广告（hgf add ads）。用于 Phaser 4、Vite、HGF ui_flat 休闲游戏的立项、核心循环、开发回归、激励视频、手机适配、素材准备以及 TapTap H5 和 233 乐园的打包、上传与版本更新。用户提到复用搬家别翻车流程、H5 游戏发包、TapTap 广告位或商店提审、翻车救援或双倍奖励时使用。只做本轮请求的阶段。
---

# Phaser H5 游戏从立项到 TapTap / 233 交付

先读目标项目的 AGENTS.md、project.yaml、hgf_lock.json 和现有检查点。确认本次目标是设计、开发、打包、创建还是更新。已经给出的决定直接沿用。仅整理流程或制作本地 ZIP 时不要上传。

## 无模板项目单独接广告

先看项目锁和已有广告入口。模板锁 `hgf_lock.json` 继续走原流程。已有独立封装时先确认是否需要迁移。无模板项目按下列步骤接入，跳过模板创建和场景假设。

1. 在项目根执行 `hgf add ads --dry-run`，确认路径后 `hgf add ads`。未安装命令时使用 h5-game-factory 的 scripts/hgf.sh。已有 `hgf_modules.json` 且已装 ads 时先用 `hgf upgrade --check`，仅在要求升级时写入。不要对模块项目运行全量同步。
2. 从 `src/framework/hgf/platform/rewarded.ts` 导入 createRewardedSession，启动时创建一次 `createRewardedSession('hgf-')`，启动和转屏调用 probe()，销毁时移除监听并 dispose()。无 Phaser registry 依赖。仅在 available 且玩家主动点击后调用 `claim(slot, roundId, grant)`，grant 同步校验资格、幂等发奖并返回布尔值。离页取消本页请求。保留免费路径。
3. 使用项目自身的类型、测试和构建命令，验证完播、跳过、重复回调、过期和无填充。Vite 单页项目使用 `node tools/hgf-release/pack-taptap.mjs hgf offline/tap.zip ads` 或 `node tools/hgf-release/pack-233.mjs hgf offline/233.zip`。按渠道手册配置本应用的环境变量，勿假设存在模板 npm 命令。实测 ZIP 和宿主，不能把模拟回调当真实播放。
4. 仅接入模块时到此结束。需要发布再按下方对应渠道手册办理。

## 快速入口

1. 新游戏先复制 [项目卡](assets/project-card.md) 到目标项目的 design/game-brief.md，已有文件则合并缺项。按 [制作手册](references/production.md) 打通一个成功回合和一个失败回合，再扩关。
2. 接广告先确定玩家在哪里获得什么，免费路线和不发奖情况是什么。按 [广告与适配](references/ads-qa.md) 实现，并分别验证普通包、宿主支持和无填充。
3. 本地回归共用 verify-local.mjs。先确定目标渠道，按渠道选打包器。检查打出的实际 ZIP，记录证据。画面问题回到游戏源码修复。
4. TapTap H5 使用 [TapTap 广告与发布手册](references/taptap.md)，按需做授权、横竖屏选位、打包、素材、主包绑定、自测、隐私、提审与上线。上传、提审、发布分别按用户要求执行。
5. 需要 233 提交时先读 [发布手册](references/233.md) 和当前官方 233 技能。按 [交付单](assets/release.md) 展示待提交内容，取得对应确认。首次创建和已有游戏更新分开处理。
6. 两个渠道分别填写 [交付单](assets/release.md)。交付时写清测试环境、包、游戏编号、版本、后台核验结果、仍待人工事项。将复盘写回项目，保留可回放的输入和失败案例。

## 本地命令

从目标游戏根目录执行，KIT 指向本技能文件夹。使用 Node 22.22 或兼容版本、Vite 6、zip、unzip，项目安装 TypeScript、Vitest 和 Playwright。未安装时先按项目锁文件安装依赖。示例以 macOS 为准。

```bash
KIT="${CODEX_HOME:-$HOME/.codex}/skills/phaser-h5-release"
# 若使用项目内副本，改为 KIT="$PWD/docs/phaser-h5-release"
node "$KIT/scripts/verify-local.mjs"
# 以下两行仅用于 233 广告版
PREFIX=hgf
ZIP="offline/game-233-$(date +%Y%m%d-%H%M%S).zip"
node "$KIT/scripts/pack-233.mjs" "$PREFIX" "$ZIP"
```

- 验证器会启动独立 Vite 服务，按实际端口传入 UI_FLAT_URL。先跑类型和单测，再跑 verify、verify-save、已有的 verify-rewarded 与 verify-channels，最后构建到 production/qa/local-*。缺少广告检查时补测后再交广告版。新模板若尚无 Vitest 或测试用例，先补齐项目测试。脚本若用 __dirname 固定截图位置，先确认不会覆盖重要证据。
- TapTap 使用 [pack-taptap.mjs](scripts/pack-taptap.mjs)，按 [本地打包步骤](references/taptap.md#3-本地打包) 选择 ads 或 off。两种渠道都从源码单独构建，不串联打包器。
- 233 打包器仅用于已接入 MetaH5Ad、通过 `<前缀>-rewarded` 读取渠道的 Vite 单页游戏。HGF 新模板用 hgf，旧版《搬家别翻车》用 moving，新游戏以实际代码为准。换 SDK、换构建器或接内购时改用项目自己的构建流程。它只生成新 ZIP，拒绝覆盖、已知测试标记和缺失渠道特征。静态特征无法证明广告可播。
- scripts/compat.js 沿用本案例的窄范围回退，仅覆盖简单字符串替换、数组索引、属性检测和正尺寸单半径圆角。新游戏如用正则替换、多半径等，使用符合其需求的兼容实现。
- 不要从案例复制 .233-agent、publish.json、素材网址、广告位、商品、密钥、存档命名空间、旧包或玩家数据。工具自带的模板不包含上一款游戏的绑定。

## 示例指令

- 用这套流程做一个原创单指小游戏，先交一局可玩的版本，附失败重试和触控截图。
- 核对当前 TapTap H5 草稿和广告位，生成可自测的横屏广告包，更新草稿并提供二维码，暂不提审。
- 检查当前游戏的 233 激励广告包，复测横竖屏安全区，只做本地交付。
- 沿用已绑定游戏的素材，准备 233 更新预览，列出旧版与新版的差异。
