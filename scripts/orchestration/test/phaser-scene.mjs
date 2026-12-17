import assert from 'node:assert/strict'

// Self-contained browser entry point shared by the smoke pilot and the paired build replay.
function startScene(fixed) {
  const state = (window.state = { ticks: 0, coins: 0, clicks: 0, actions: 0, choosing: false })
  new Phaser.Game({
    type: Phaser.CANVAS,
    width: 360,
    height: 480,
    audio: { noAudio: true },
    scene: {
      create() {
        const timer = this.time.addEvent({ delay: 20, loop: true, callback: () => state.ticks++ })
        const button = (y, name, onClick) => {
          this.add.rectangle(180, y, 280, 64, 0x267568).setInteractive().on('pointerdown', onClick)
          this.add.text(180, y, name).setOrigin(0.5)
        }
        button(80, 'Level up', () => {
          state.choosing = true
          timer.paused = true
        })
        button(200, 'Claim reward', () => {
          state.clicks++
          if (fixed && !state.choosing) return
          state.coins++
          state.choosing = false
          timer.paused = false
        })
        button(320, 'Move', () => {
          if (!state.choosing) state.actions++
        })
      },
    },
  })
}
export const sceneSource = (fixed) => '(' + startScene.toString() + ')(' + fixed + ')'

export async function play(browser, phaser, source) {
  const page = await browser.newPage({ viewport: { width: 360, height: 480 } })
  try {
    await page.setContent('<style>body{margin:0}</style>')
    await page.addScriptTag({ path: phaser })
    await page.addScriptTag({ content: source })
    await page.waitForFunction(() => window.state.ticks > 2, null, { timeout: 5000 })
    await page.mouse.click(180, 80)
    await page.waitForFunction(() => window.state.choosing)
    const before = await page.evaluate(() => window.state.ticks)
    await page.mouse.click(180, 320)
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 10
          function count() {
            if (--frames) requestAnimationFrame(count)
            else resolve()
          }
          requestAnimationFrame(count)
        }),
    )
    const paused = await page.evaluate(() => window.state.ticks)
    await page.mouse.dblclick(180, 200)
    await page.mouse.click(180, 320)
    await page.waitForFunction((t) => window.state.ticks > t, before, { timeout: 5000 })
    const state = await page.evaluate(() => window.state)
    assert.equal(state.clicks, 2)

    return { before, paused, ...state }
  } finally {
    await page.close()
  }
}
export function checks({ before, paused, coins, actions, choosing }) {
  return [paused === before, coins === 1, actions === 1 && !choosing]
}
