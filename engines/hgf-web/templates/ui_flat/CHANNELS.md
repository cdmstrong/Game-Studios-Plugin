# ui_flat 渠道与发包

新项目默认关闭广告，不附带厂商、广告位、订单、支付或任何旧游戏的绑定。安装依赖后可独立使用 [发布技能](docs/phaser-h5-release/SKILL.md)。本模板统一使用 `hgf` 前缀，打包脚本由 npm 命令自动传参。

## 玩法接入

主场景已将每局共用的 RewardedSession 放在 Phaser registry 的 `hgf:rewards`，启动和转屏会探测，广告结束后重新探测。页面通过下方方式取用。示例中的命令、奖励条件和回合编号由新游戏定义，模板没有默认发钱按钮。

```ts
import type { RewardedSession } from '../../framework/hgf/platform/rewarded';

// 页面刷新时看 rewards.available。仅在玩家主动点击后执行 claim。
const rewards: RewardedSession = this.scene.registry.get('hgf:rewards');
const round = this.runtime.getSnapshot().day;
if (rewards.available) {
    await rewards.claim('bonus', round, () =>
        this.runtime.dispatch({ type: 'claimBonus', payload: { round } }).ok);
}
```

在 domain 校验当前回合、资格、限次、已领取标记，一起落盘。过期时返回失败。离开领取页面时对自己的在途请求调用 rewards.cancel()，旧视频结束前不会开启第二条。宿主暂时不可用时保留免费按钮，可在重新进入页面后调用 rewards.probe()。不要在每帧发起探测。真实广告位和具体奖励的联调需另做游戏级验证。

## 构建与验收

在项目根目录执行。依赖 Node 22.22 或兼容版本、zip/unzip 与 Chrome 或 Playwright Chromium。下列命令仅本地构建，输出路径不可重复使用。

```bash
npm run verify:release
npm run pack:tap -- offline/tap-free.zip off
# 按 TapTap 手册查验本应用的广告位。没有对应方向时将其置空。
TAP_LANDSCAPE="${verified_landscape:-}" TAP_PORTRAIT="${verified_portrait:-}" npm run pack:tap -- offline/tap-ads.zip ads
npm run pack:233 -- offline/leyuan-ads.zip
```

- [TapTap](docs/phaser-h5-release/references/taptap.md) 用单目录 game/index.html，按屏幕方向选位。普通浏览器不会注入 SDK。
- [233](docs/phaser-h5-release/references/233.md) 用根入口 index.html。接入前核对当前官方 SDK 说明。纯广告包不启用支付。
- 将目标 ZIP 单独解压，用静态 HTTP 服务打开入口所在目录。设置 UI_FLAT_URL 为该目录网址、HGF_TEST_BUILD 为 taptap、233 或 off，运行 `node scripts/verify-channels.cjs`。测试桥只注入独立浏览器。正式验收还要核对客户端实际播放和到账。
- 上传、更新草稿、提交审核和上线是不同操作。按用户要求分阶段办理，依次核对目标、配置、材料、资质和后台读回。使用 [交付单](docs/phaser-h5-release/assets/release.md) 记录证据。
