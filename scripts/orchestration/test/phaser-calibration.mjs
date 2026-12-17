// Paired local replay. Real esbuild + Chromium, synthetic receipts in a disposable ledger.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { calibrate } from '../calibration.mjs'
import { jobDir, json, reserve, save, settle, verdict } from '../ledger.mjs'
import { defaults } from '../preflight.mjs'
import { route } from '../router.mjs'
import { digest, gitAt } from '../workspace.mjs'
import { sceneSource, play, checks } from './phaser-scene.mjs'

const modules = resolve(process.argv[2] ?? 'node_modules')
const require = createRequire(resolve(modules, '../package.json'))
const esbuild = require('esbuild')
const phaser = join(modules, 'phaser/dist/phaser.min.js')
const rounds = Number(process.argv[3] ?? 6)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0, 'Expected a positive pair count')
const config = structuredClone(defaults)
if (process.argv[4] === '--delegate-checks') config.routing.hybrid_local_check_max_ms = 0
else assert.equal(process.argv[4], undefined, 'Unexpected replay option')
const batch = randomUUID()
const output = 'production/qa/orca-calibration/' + batch
const root = process.cwd()
const { story_id, acceptance } = json(new URL('../../../docs/templates/orca-task.json', import.meta.url))
const browser = await require('playwright').chromium.launch({ headless: true })
const environment = {
  phaser: json(join(modules, 'phaser/package.json')).version,
  playwright: json(join(modules, 'playwright/package.json')).version,
  esbuild: esbuild.version,
  chromium: browser.version(),
  node: process.version,
}
const baseline = digest(
  JSON.stringify([
    environment,
    digest(readFileSync(phaser)),
    digest(readFileSync(new URL('./phaser-scene.mjs', import.meta.url))),
  ]),
)
const ms = (start) => Number((performance.now() - start).toFixed(3))

// Compare direct execution with the adapter around exactly the same operation.
async function observe(mode, task, operation) {
  const start = performance.now()
  const plan = mode === 'hybrid' ? route(config, task) : null
  const delegated = plan && !plan.local
  const dir = jobDir(task)
  const key = task.run_id + '-' + task.job_id
  const ids = { task_id: 'task-' + key, dispatch_id: 'dispatch-' + key }
  if (delegated) {
    assert.equal(plan.expert, null)
    assert.equal(plan.agent, task.role === 'qa-lead' ? 'antigravity' : 'claude')
    reserve(config, task, plan)
    save(dir + '/receipt.json', {
      ok: true,
      result: { taskId: ids.task_id, dispatchId: ids.dispatch_id },
    })
  }
  const begin = performance.now()
  const { results, raw } = await operation()
  const operation_ms = ms(begin)
  const evidence = dir + '/evidence/result.json'
  mkdirSync(dir + '/evidence', { recursive: true })
  save(evidence, raw)
  const report = {
    ...ids,
    ...task,
    changed_files: [],
    evidence: [evidence],
    execution_status: 'succeeded',
    quality_verdict: results.every(Boolean) ? 'passed' : 'failed',
    checks: task.acceptance.map((criterion, i) => ({ criterion, passed: results[i], evidence })),
    findings: task.acceptance.filter((_, i) => !results[i]),
    blockers: [],
  }
  const outcome = delegated ? settle(report) : verdict(task, report, [])
  assert.equal(outcome.verdict, results.every(Boolean) ? 'PASS' : 'BLOCKED')
  return { agent: plan?.agent ?? mode, operation_ms, elapsed_ms: ms(start), outcome, raw }
}

const compile = () =>
  esbuild.build({
    absWorkingDir: process.cwd(),
    entryPoints: ['scene.js'],
    bundle: true,
    minify: true,
    write: false,
  })

async function replay(mode, round, previous_check_ms) {
  const run_id = batch + '-' + mode + '-' + round
  const sample = {
    kind: 'replay',
    mode,
    run_id,
    story_id,
    baseline,
    acceptance,
    usage: null,
    conflicts: 0,
    rework: 0,
    interventions: 0,
    builds: [],
  }
  const start = performance.now()
  for (const fixed of [false, true]) {
    const revision = fixed ? 'fixed' : 'regression'
    if (fixed) sample.rework++
    const source = sceneSource(fixed)
    writeFileSync('scene.js', source)
    const task = { run_id, story_id, revision, allowed_paths: [], context: ['scene.js'] }
    let bundle
    const build = await observe(
      mode,
      {
        ...task,
        job_id: 'build-' + revision,
        role: 'qa-tester',
        task_type: 'scripted_check',
        previous_check_ms,
        risk: 'low',
        local_only: true,
        changes_contract: false,
        example: 'scene.js',
        objective: 'Check the scene build in memory',
        check: 'esbuild scene.js --bundle --minify',
        expected: 'A non-empty JavaScript bundle',
        acceptance: ['Build succeeds'],
      },
      async () => {
        const result = await compile()
        bundle = result.outputFiles[0].text
        return {
          results: [bundle.length > 0],
          raw: { sha256: digest(bundle), warnings: result.warnings },
        }
      },
    )
    const qa = await observe(
      mode,
      {
        ...task,
        job_id: 'play-' + revision,
        role: 'qa-lead',
        implementers: ['codex'],
        objective: 'Test the reward interaction',
        acceptance,
      },
      async () => {
        const raw = await play(browser, phaser, bundle)
        return { results: checks(raw), raw }
      },
    )
    const results = checks(qa.raw)
    assert.deepEqual(results, [true, fixed, true])
    const evidence = output + '/' + mode + '-' + round + '-' + revision + '.json'
    save(join(root, evidence), {
      kind: 'replay',
      mode,
      run_id,
      story_id,
      baseline,
      revision,
      built: build.outcome.verdict === 'PASS',
      checks: acceptance.map((criterion, i) => ({ criterion, passed: results[i] })),
      build,
      qa,
    })
    sample.builds.push({ revision, evidence })
  }
  return { ...sample, elapsed_ms: ms(start) }
}

const scratch = mkdtempSync(join(tmpdir(), 'studio-p2-'))
try {
  mkdirSync(output, { recursive: true })
  process.chdir(scratch)
  const git = (...args) => gitAt('.', ['-c', 'core.hooksPath=/dev/null', ...args])
  git('init', '-q')
  writeFileSync('scene.js', sceneSource(false))
  git('add', 'scene.js')
  git(
    '-c',
    'user.name=Replay',
    '-c',
    'user.email=replay@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-qm',
    'fixture',
  )
  // Warm up the build service and browser once, then alternate the first mode.
  await compile()
  const warmup = []
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    await compile()
    warmup.push(ms(start))
  }
  const previous_check_ms = warmup.sort((a, b) => a - b)[1]
  await play(browser, phaser, sceneSource(false))
  const pairs = []
  for (let i = 0; i < rounds; i++) {
    const pair = {}
    for (const mode of i % 2 ? ['hybrid', 'native'] : ['native', 'hybrid'])
      pair[mode] = await replay(mode, i + 1, previous_check_ms)
    for (const [index, build] of pair.native.builds.entries()) {
      const hash = (sample) => json(join(root, sample.evidence)).build.raw.sha256
      assert.equal(hash(build), hash(pair.hybrid.builds[index]), 'Different browser bundles')
    }
    pairs.push(pair)
  }
  process.chdir(root)
  const input = {
    kind: 'replay',
    environment,
    previous_check_ms,
    hybrid_local_check_max_ms: config.routing.hybrid_local_check_max_ms,
    worker_dispatches: 0,
    pairs,
  }
  save(join(output, 'pairs.json'), input)
  const report = calibrate(input)
  save(join(output, 'report.json'), report)
  console.log(JSON.stringify({ output, ...report }, null, 2))
} finally {
  process.chdir(root)
  rmSync(scratch, { recursive: true, force: true })
  await browser.close()
}
