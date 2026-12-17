// Optional browser pilot. Supply a directory containing phaser and playwright.
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { play, checks, sceneSource } from './phaser-scene.mjs'
import { verdict } from '../ledger.mjs'
import { route } from '../router.mjs'
import { defaults } from '../preflight.mjs'

const require = createRequire(resolve(process.argv[2] ?? 'node_modules', '../package.json'))
const browser = await require('playwright').chromium.launch({ headless: true })
const phaser = resolve(process.argv[2] ?? 'node_modules', 'phaser/dist/phaser.min.js')
const template = (name) =>
  JSON.parse(readFileSync(new URL('../../../docs/templates/orca-' + name + '.json', import.meta.url)))
const output = 'production/qa/phaser-pilot'
mkdirSync(output, { recursive: true })
try {
  for (const fixed of [false, true]) {
    const state = await play(browser, phaser, sceneSource(fixed))
    const revision = fixed ? 'fixed' : 'regression'
    const evidence = join(output, revision, 'evidence', 'play.json')
    mkdirSync(join(output, revision, 'evidence'), { recursive: true })
    writeFileSync(evidence, JSON.stringify(state, null, 2))
    const task = {
      ...template('task'),
      run_id: 'phaser-pilot',
      job_id: revision,
      revision,
      role: 'qa-lead',
      implementers: ['codex'],
      allowed_paths: [],
      context: [],
    }
    const plan = route(defaults, task)
    assert.ok(!plan.expert && plan.model === 'gemini-4-neon')
    const results = checks(state)
    const outcome = verdict(
      task,
      {
        ...template('result'),
        ...task,
        changed_files: [],
        quality_verdict: results.every(Boolean) ? 'passed' : 'failed',
        evidence: [evidence],
        findings: results[1] ? [] : ['duplicate reward'],
        checks: task.acceptance.map((criterion, i) => ({ criterion, passed: results[i], evidence })),
      },
      [],
    )
    console.log({ revision, state, results, outcome })
    assert.deepEqual(results, [true, fixed, true])
    assert.equal(outcome.verdict, fixed ? 'PASS' : 'BLOCKED')
  }
} finally {
  await browser.close()
}
