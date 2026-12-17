# TapTap H5 广告与发布

适用于 Phaser / Vite H5。按请求选择阶段，查状态、做本地包、上传包体、替换草稿、提审、上线分别执行。只整理流程或做本地包时不写后台。以下命令为本机 CLI 示例，先用当前版本的 --help 或 schema 核对操作名、参数和限制。Tap 小游戏原生包、Maker / Spark 与 H5 分开办理。

## 1. 找到应用和当前版本

- 新建用 taptap-publish-game 核对厂商、游戏类型和 H5 声明。已有编号用 taptap-identity 和 taptap-cli 确认归属。列表名可能与草稿名不同，交叉核对开发者 ID、应用 ID、basic-info、版本和当前主包。目标不明确时先澄清，勿自动新建、清空或撤审。已有审核中的版本只读查询。
- 广告用 TapTap 小游戏 MCP，资料和包体用开发者 CLI。二者登录与选中状态独立。CLI 登录按 taptap-cli 的设备授权流程。MCP 缺授权时用 start_oauth_authorization，把本次链接和有效期交给用户，扫码确认后 complete_oauth_authorization。链接过期重新生成。不要记录授权链接、凭据或用户数据。
- 在项目根目录设置本次 DEV_ID、APP_ID 后使用下面的 Bash 函数。资料、包体和资质按需加载 taptap-app-edit、taptap-package-management、taptap-materials、taptap-qualification。读写都显式指定同一应用。

```bash
tap_game() { taptap-cli "$@" --dev-id "${DEV_ID:?}" --app-id "${APP_ID:?}"; }
tap_game app list-versions
tap_game app get-module --data '{"module_id":"basic-info"}'
tap_game package-management get-available-package-types
tap_game app list-packages
```

## 2. 激励视频

1. 先核对 [奖励设计和手机验收](ads-qa.md)。MCP 调用 get_current_app_info，未选中目标则 list_developers_and_apps，按已确认的两个 ID 调 select_app，再读 get_current_app_info。调用 check_ads_status。未开通交接返回的开通入口，开通后再查。封禁或无可用位时停止广告版，不能拿示例或其他应用的 ID 替代。
2. 读取 get_ad_integration_guide，使用此次查询为该应用生成的 placements。按实际窗口宽高选 landscape 或 portrait，尺寸未就绪时按指南取系统窗口信息或等待布局。缺对应方向的位、宿主没有注入 window.tap、广告无填充时保留免费路线。切方向后重新探测，正在播放时等关闭再切换实例。
3. 使用 tap.createRewardedVideoAd({ adUnitId, orientation })，保留 SDK 的调用上下文。每个实例只绑定一次 onClose，按文档监听加载和错误。用户点击时 show()，失败后 load() 再 show() 最多一次。仅当前请求收到 onClose 的 isEnded === true 才能在规则层核验并发奖。show 成功不发奖。取消等待后隔离迟到回调，超时销毁旧实例，防止奖励落入下一次请求。
4. 在隔离浏览器模拟桥，测双方向、缺单侧位、无 SDK、首次失败重试、跳过、超时、重复关闭、切后台和取消后迟到。验证 TapTap 包不调用 233 广告或支付，普通包不调用任何广告。真实填充、播放、音频恢复和到账需在 TapTap 客户端另测。

## 3. 本地打包

[打包器](../scripts/pack-taptap.mjs) 适用于 Vite 单页项目，前提是项目已读取同一前缀的 rewarded、tap-portrait、tap-landscape 元标签，且实现了以上桥接。其他项目用自己的构建方式。仅向当前进程传入本次核验的公开广告位，缺的方向明确置空。不要借用环境中以前项目的变量。广告包与普通包二选一。

```bash
KIT="${CODEX_HOME:-$HOME/.codex}/skills/phaser-h5-release"
PREFIX=hgf  # 按项目入口改
node "$KIT/scripts/verify-local.mjs"
# 广告版。用本次查得的值设置 verified_landscape 和 verified_portrait，至少一项非空
ZIP="offline/game-tap-ads-$(date +%Y%m%d-%H%M%S).zip"
TAP_LANDSCAPE="${verified_landscape:-}" TAP_PORTRAIT="${verified_portrait:-}" \
  node "$KIT/scripts/pack-taptap.mjs" "$PREFIX" "$ZIP" ads
```

普通包设置新的 ZIP 路径，执行 `node "$KIT/scripts/pack-taptap.mjs" "$PREFIX" "$ZIP" off`。保留输出的 SHA-256、大小和路径。用 unzip -Z1 核对 ZIP 根目录只有 game/，入口为 game/index.html，资源相对引用。解压到独立目录通过 HTTP 启动，复测实际包的广告参数、界面与存档。静态检查不能证明运行时可播。

## 4. 上传、绑定和自测

按 [交付单](../assets/release.md) 核对目标和操作范围。以下示例只预览上传。横屏为 0，竖屏为 1，以当前 upload-h5-package --help 为准。上传方向与运行时广告方向分别设置。

```bash
taptap-cli materials +inspect "$ZIP"
tap_game upload-h5-package "$ZIP" --screen-orientation "${ORIENTATION:?}" --idempotency-key "${UPLOAD_KEY:?}" --dry-run
```

- 写操作先预览。操作已获授权后保持同一文件、参数与稳定的 ASCII 幂等键，用 --yes 替换 --dry-run。每次新的写入意图单独用键。超时先查结果和现有任务，勿换键重复上传。限流时按提示等待，仅串行重试未成功的文件。
- 用 package-management list-h5-packages 和 app list-packages 回读。核对新 H5 版本与 ready 候选的 package_id，勿用上传资源 ID 代替。只有用户要求更新草稿且 package_slots.main.available 为真、expected 存在时才绑定。按当前 schema 生成绑定 JSON，slot 为 main，package 为候选的 type 和 id，expected 原样复制主槽快照。用 app select-package 预览再执行，回读主槽版本 ID。冲突先重读，已绑定则结束，有其他改动时不强制覆盖。保留旧包用于回退。
- 自测按当前版本 ID 生成二维码，例 `tap_game test-qr-code --data "{\"package_id\":${VERSION_ID:?}}" --output "production/test-$VERSION_ID.png" --json`。创建输出目录，交付 PNG 图片。扫码核实加载版本、实际广告完播和中断，未真机验证时明确标注。

## 5. 商店与素材

读取 basic-info、assets-upload、profile-promotion、developer-info 和 platform-status。逐字段核对可见性、必填、现值、选项和素材规格。旧项目改名时检查旧截图、图标、分类、描述、iOS 覆盖和首页推荐，保留无关设置。以下仅为本案例规格，使用时按实时字段复核。

| 素材 | 本案例参考 |
|---|---|
| 图标和截图 | 方形图标至少 512 像素，3～10 张同方向实机截图，本例用 5 张 1280×720 |
| 横版和方形宣传图 | 16:9 至少 1920×1080，1:1 至少 1440×1440，各不超过 4 MB |
| 实机录屏 | 前 5 秒内出现核心玩法，核心操作至少 10 秒，总长至少 15 秒，避免额外配音、字幕及设备界面 |
| 宣传片 | 16:9 横屏至少 1280×720、15 秒，可剪辑多场景，与实机录屏分别制作上传 |

用 materials +inspect 盘点并实际查看。图片用 upload，视频用 upload-video --scene gameplay_demo_video 或 trailer。每个文件独立预览、上传。用 app save-changes 写入 changes，每项带 field_id、当前值 expected、新值 value。图片复制完整 url 和 info，明确整组替换截图才用 op=replace。两种视频分别用不同的数字 videoId。首页推荐素材选已填的有效选项。写后重读模块逐项比对，上传成功不等于商店保存成功。

## 6. 隐私、提审与发布

- 先 app analyze-status、app list-packages，再 qualification get-assessment 和 qualification get-mini-app-privacy-progress。核对实际广告 SDK、网络请求、存档、分析、分享和个人信息处理情况。只依据实际数据流和当前平台规定起草说明。不能从接广告或单机玩法直接推断是否处理个人信息。用户已手填时先读回，不覆盖。涉及主体、联系人、协议和声明时按官方能力及授权办理，敏感材料转开发者后台。
- 核对 AI 接入声明、适龄、隐私、备案等适用项目。已保存、审核中、已生效分开列。读取不完整时列明未知项。资质独立审核与游戏整版审核分别跟踪。无素材缺口不代表资质通过。
- 用户明确要求整版提审时按 taptap-app-edit 查版本历史、分发设置和审核风险。按当前 CLI 用 app prepare-review-snapshot、app precheck-review 核对版本、阻塞、警告与发布方式。展示过审自动上线或手动发布的影响。按最终确认的同一版本与排期执行 app submit-review，回读审核状态。仅上传不提审。手动上线、调整分发或撤审需要相应指令，按实时状态和命令执行，回读后再报告结果。
