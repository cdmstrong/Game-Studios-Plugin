# Web 音频系统与音量设置模式

> 适用范围：HGF-Web（Vite + TypeScript + React）的 `ui_flat` / `text_idle` / `three_ui` 模板，以及任何纯 DOM 或 DOM 覆盖层的 Web 游戏。
> 解决：BGM + 短音效接入、静音开关、音乐/音效音量、自动播放策略、可测试的音频事件系统。
> 来源：实战项目「天命皇朝」（朝堂文字游戏）V0.2b 音频接入，247 个单测与 Playwright 验收通过。

## 1. 何时使用

- 游戏有持续 BGM 与短音效（点击、结算、警示、结局等）。
- 需要设置面板提供静音与音量，偏好只存本机。
- 声音不承载规则信息：所有声音事件必须有等价的视觉反馈，静音不影响可玩性。
- 项目规则要求 UI 组件不直接播放声音（`.claude/rules/ui-code.md`:
  "UI sounds trigger through the audio event system, not directly"）。

不适用：需要位置音频、实时混音、Web Audio 节点图（3D 场景空间音效）时，本模式只提供事件层，播放器需替换为 Web Audio 实现。

## 2. 目录落点

音频属于**游戏表现层**，不进 `src/framework/hgf/`（框架层升级走 hgf-sync，不能手改）：

```text
src/game/data/audio-data.ts           音频清单：id → 路径、基准音量、偏好键
src/game/foundation/audio-manager.ts  播放器：元素生命周期、BGM、SFX 池、静音、音量
src/game/audio/audio-cues.ts          纯函数：命令 → 音效；快照 → BGM
src/game/audio/audio-director.ts      导演：订阅 runtime，把命令结果翻译成音频事件
public/audio/music/*.wav              BGM（Vite 原样复制到产物根目录）
public/audio/sfx/*.wav                短音效
```

## 3. 三层职责

| 层 | 职责 | 不做什么 |
|---|---|---|
| 清单 `audio-data.ts` | 资源路径、基准音量、偏好键、id 类型 | 不含播放逻辑 |
| 播放器 `AudioManager` | `playSfx` / `playBgm` / `setMuted` / 音量、自动播放重试 | 不知道游戏规则、不读快照 |
| 导演 `AudioDirector` | 命令结果 → 音效；快照 → BGM；维护 `before` 基线 | 不直接碰 DOM 元素 |

组件只调用音频系统的公开方法（设置面板的开关与滑块），不出现 `new Audio()`。

## 4. 组合根接线（HGF-Web）

`GameRuntime` 的 `acted` 事件在快照 publish **之后**才发出，所以 `before` 快照由导演自己保存：

```ts
// src/app/game.ts
const audio = new AudioManager();
const audioDirector = new AudioDirector(audio, runtime.getSnapshot());

runtime.store.subscribe((snapshot) => audioDirector.syncBgm(snapshot));
runtime.events.on('acted', ({ command, result }) => {
    audioDirector.handleActed({
        command,
        ok: result.ok,
        after: runtime.getSnapshot(),
    });
});
```

```ts
// src/game/audio/audio-director.ts
export class AudioDirector {
    private last: ImperialSnapshot;

    handleActed(input: ActedAudioInput): void {
        const cues = cuesForActed({
            command: input.command,
            ok: input.ok,
            before: this.last,
            after: input.after,
        });
        for (const cue of cues) this.audio.playSfx(cue.id);
        this.last = input.after;
    }

    /** 读档 / 新朝 / 重开后必须重置基线 */
    reset(snapshot: ImperialSnapshot): void {
        this.last = snapshot;
        this.audio.playBgm(desiredBgm(snapshot));
    }
}
```

**不要**在 `store.subscribe` 里更新 `before` 基线：publish 会先触发 store 订阅，再触发 `acted`，顺序会互相覆盖。

## 5. 数据驱动的音频清单

```ts
export type BgmId = 'court' | 'crisis' | 'ending';

export const BGM_MANIFEST: Record<BgmId, AudioAsset> = {
    court: { src: 'audio/music/court-loop.wav', volume: 0.35 },
    crisis: { src: 'audio/music/crisis-underscore.wav', volume: 0.35 },
    ending: { src: 'audio/music/ending-theme.wav', volume: 0.4 },
};

export const SFX_MANIFEST: Record<SfxId, AudioAsset> = {
    stamp: { src: 'audio/sfx/stamp.wav', volume: 0.7 },
    tap: { src: 'audio/sfx/tap.wav', volume: 0.4 },
    // ...
};

export const AUDIO_MUTED_KEY = 'game:audio:muted';
export const AUDIO_BGM_VOLUME_KEY = 'game:audio:bgmVolume';
export const AUDIO_SFX_VOLUME_KEY = 'game:audio:sfxVolume';
```

`public/` 下的资源运行时用 `import.meta.env.BASE_URL` 拼路径，兼容 `vite.config.ts` 的 `base: './'`。

## 6. 音量与静音（核心）

### 6.1 最终音量公式

```ts
element.volume = manifestVolume * userVolume;   // userVolume 默认 1，范围 0–1
```

- `manifestVolume` 控制各音源之间的**相对平衡**（提示音轻、结算音重）。
- `userVolume` 是玩家设置的总音量（0–100%，步进 10%）。
- 默认 `userVolume = 1`，保持设计听感不变。
- 音量变化必须**立即作用于已存在的元素**，不能只影响下一次播放。

```ts
setBgmVolume(volume: number): number {
    this.bgmVolume = clampVolume(volume);
    if (this.wantedBgm !== null && this.bgmElement) {
        this.bgmElement.volume =
            BGM_MANIFEST[this.wantedBgm].volume * this.bgmVolume;
    }
    writeVolume(this.store, AUDIO_BGM_VOLUME_KEY, this.bgmVolume);
    return this.bgmVolume;
}

setSfxVolume(volume: number): number {
    this.sfxVolume = clampVolume(volume);
    for (const [id, pool] of this.sfxPools) {
        const base = SFX_MANIFEST[id].volume;
        for (const element of pool) element.volume = base * this.sfxVolume;
    }
    writeVolume(this.store, AUDIO_SFX_VOLUME_KEY, this.sfxVolume);
    return this.sfxVolume;
}
```

### 6.2 静音：暂停，而不是只设 `muted`

**真实 bug**：第一版只设置 `element.muted = true`。调试时属性确实变成 `true`，但实机反馈「设置显示关，音乐还在响」。`muted` 在部分浏览器/播放状态下不可靠，**静音必须同时暂停**：

```ts
setMuted(muted: boolean): boolean {
    this.muted = muted;
    for (const element of this.allElements()) element.muted = muted;

    if (muted) {
        this.bgmStarted = false;
        this.bgmElement?.pause();
        for (const pool of this.sfxPools.values()) {
            for (const element of pool) element.pause();
        }
    } else {
        this.retryPending(); // 取消静音后从暂停位置继续
    }

    writeMuted(this.store, muted);
    return this.muted;
}
```

配套规则：

- 静音期间 `playBgm(id)` 只记录期望曲目，不调用 `play()`；取消静音时 `retryPending()` 补播。
- 静音时 `playSfx(id)` 只计数、不创建实例，避免无谓解码。
- `getDebugState().playingBgm` 在静音时为 `null`，验收脚本据此断言“真的停了”。

### 6.3 恢复播放不要重置进度

`element.src` 是绝对 URL，清单里是相对路径，直接比较永远不相等，会导致每次恢复都重新设 `src`、曲目从头播放。**自己记录已写入的源**：

```ts
private bgmSrc: string | null = null;

const src = this.resolveSrc(asset.src);
if (this.bgmSrc !== src) {          // 只在真正换曲时重置
    element.src = src;
    this.bgmSrc = src;
    element.currentTime = 0;
}
```

### 6.4 偏好持久化与存档分离

- 静音与音量只进 `localStorage`，不进游戏存档，不参与存档迁移。
- 音量存 0–1 的十进制字符串，读取时 `parseFloat` 并夹取到 `[0, 1]`；脏值回落默认 `1`。
- 换浏览器 / 设备不同步是预期行为，要在设置说明里写清楚。

## 7. 自动播放策略

- 音频必须在用户手势后启动。`main.tsx` 在全局 `pointerdown` / `keydown` 上调用 `unlock()`，幂等重试待播 BGM。
- 进入游戏前的档位 / 开始按钮点击，在同步手势内先请求 BGM，减少“进游戏后没声音”的窗口。
- `play()` 返回的 Promise 必须 `.catch(() => {})`，失败静默降级，不能让错误冒泡成页面异常。
- 声音不承载规则信息，被拦截也不影响可玩性。

## 8. 事件映射与优先级

音效由**命令结果**驱动，而不是按钮的 `onClick`；失败命令不发声：

| 命令 | 音效 | 说明 |
|---|---|---|
| `resolve_memorial` / `resolve_demand` | 朱印 | 批红、处理索取 |
| `select_route` / `change_route` | 朱印 | 定国是，仪式时刻 |
| `enact_edict` / `repeal_edict` / 内购 | 木叩 | 轻量界面动作 |
| `advance`（普通） | 季锣 | 退朝结算 |
| `advance`（本季有留中） | 搁卷 | 优先级高于季锣 |
| `advance`（危机计数上升） | 铜铃 | 平静提醒，不做倒计时音效 |
| 终局出现 | 大钟 | 最高优先级，覆盖其他音效 |

BGM 由快照决定：终局 > 危机（任一倒计时 > 0）> 朝会。同一曲目重复 `playBgm` 不重启，避免状态刷新打断音乐。

## 9. 设置面板 UI（React range）

```tsx
function VolumeRow({ label, testId, value, onChange }: VolumeRowProps) {
    const percent = Math.round(value * 100);
    return (
        <label className="flex items-center justify-between gap-3">
            <span className="w-[4.5rem] shrink-0 text-[0.75rem] font-bold">{label}</span>
            <input
                type="range"
                data-testid={testId}
                min={0}
                max={100}
                step={10}
                value={percent}
                aria-label={label}
                onChange={(event) => onChange(Number(event.target.value) / 100)}
                className="h-1.5 min-w-0 flex-1 accent-imperial-accent"
            />
            <span className="w-8 shrink-0 text-right text-[0.6875rem] tabular-nums">
                {percent}%
            </span>
        </label>
    );
}
```

- 受控值是百分比整数，存储值是 0–1 小数，边界转换只发生在 UI 层。
- 原生 `range` 支持方向键 / Home / End，无障碍成本最低。
- 静音与音量独立：静音时调音量不自动取消静音。
- 360px 宽度下两行滑块 + 百分比文字无横向溢出。

## 10. 测试与验收

### 10.1 注入 fake Audio 的单测

`AudioManager` 只依赖最小接口，测试不需要 DOM：

```ts
export type AudioElementLike = {
    play(): Promise<void> | void;
    pause(): void;
    muted: boolean;
    volume: number;
    currentTime: number;
    loop: boolean;
    preload: string;
    src: string;
};
```

fake 工厂记录 `played` / `pauses` / `volume`，覆盖：

- 音频池轮换、静音不创建实例；
- 静音暂停 BGM 与在播音效，取消静音后 `currentTime` 保持不变；
- 音量即时应用到现有元素、新实例继承当前音量、非法值夹取；
- 自动播放被拒绝后 `unlock()` 重试成功。

### 10.2 Playwright 验证滑块：用键盘而不是直接改 value

React 的受控 `input[type=range]` 有自己的 value tracker，直接 `el.value = '50'` 不会触发 `onChange`。模拟真实键盘最稳：

```js
await page.locator('[data-testid="bgm-volume"]').focus();
for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press('ArrowLeft'); // 100% → 50%（step=10）
}
await page.waitForTimeout(120);

const state = await page.evaluate(() => ({
    stored: localStorage.getItem('game:audio:bgmVolume'),
    volume: window.__PROBE__?.audio?.getDebugState?.().bgmVolume,
}));
// stored === '0.5' && volume === 0.5
await page.keyboard.press('End'); // 恢复 100%
```

在页面暴露只读的 `getDebugState()`（muted / wantedBgm / playingBgm / 音量 / 已发音效计数）供验收断言。**静音断言要检查 `playingBgm === null`（已暂停），而不只是 `muted === true`。**

## 11. 踩坑清单

| 现象 | 原因 | 处理 |
|---|---|---|
| 设置显示「关」但音乐还在响 | 只设 `muted`，部分环境不生效 | 静音时直接 `pause()`，取消静音再恢复 |
| 取消静音后曲目从头播放 | `element.src`（绝对 URL）与相对路径比较永不相等 | 内部记录 `bgmSrc`，只在换曲时重置 |
| 进游戏后没有 BGM | 自动播放策略拦截异步 `play()` | 全局手势 `unlock()` 重试；开始按钮内先请求 BGM |
| 多个标签页各自有声 | localStorage 偏好共享，但每页独立播放 | 属预期；调试时关闭其他标签页 |
| 音频首播有延迟 | 首次创建元素才开始加载 | 短音效懒加载可接受；BGM 进入游戏即创建 |
| 12 秒素材循环感明显 | 生成素材短 | 换更长素材，代码不变 |
| 仓库体积变大 | WAV 未压缩 | 转 OGG/MP3 或 Git LFS；iOS 兼容性另行验证 |

## 12. 音频资源生成（Stable Audio 3 MLX，可选）

本模式不依赖特定生成工具；实战项目使用本机 MLX 版 Stable Audio 3 Small：

```bash
python scripts/sa3_mlx.py \
  --prompt 'Traditional Chinese imperial court ambient instrumental, guqin, low xiao flute, sparse drum, solemn, no vocals' \
  --dit sm-music --decoder same-s --seconds 12 \
  --out ~/models/stable-audio-3/generated/music/court-loop.wav
```

- BGM 用 `--dit sm-music`；单次音效用 `--dit sm-sfx`，时长 1.5–4 秒。
- prompt 用英文，写清音源、动作、质感与 `no music / no speech` 等排除项。
- 产物是 44.1kHz 立体声 16-bit WAV，可直接放 `public/audio/`。
- 主观听感必须真人试听确认；生成成功不等于好听。

## 13. 复用检查清单

- [ ] 音频清单数据化（路径 + 基准音量），播放器不硬编码数值
- [ ] `AudioManager` 可注入元素工厂，单测不依赖 DOM
- [ ] UI 组件不直接 `new Audio()`；音效由命令结果驱动，失败命令无声
- [ ] 静音 = 暂停 + `muted` 双保险；取消静音保留进度
- [ ] 音量 = 基准 × 偏好，立即作用于现有元素
- [ ] 偏好只存 `localStorage`，不进存档、不参与迁移
- [ ] 自动播放：全局手势解锁 + 幂等重试 + 失败静默
- [ ] 验收：`playingBgm === null` 断言静音；键盘操作滑块验证音量持久化
- [ ] 所有声音事件都有视觉等价反馈，静音不影响可玩性
