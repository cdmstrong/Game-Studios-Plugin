// Run each step explicitly. This tool never polls Orca or changes project configuration.
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assign } from '../studio.mjs'
import { id, requireThat, readable } from '../router.mjs'
import { jobDir, json, save, settle, assignments } from '../ledger.mjs'
import { defaults, deepseekIds } from '../preflight.mjs'
import { digest } from '../workspace.mjs'
import { calibrate } from '../calibration.mjs'
import { play, checks, sceneSource } from './phaser-scene.mjs'

const [, , run, action, arg, revision] = process.argv
const root = 'production/qa/orca-live/' + id(run)
const meta = root + '/pilot.json'
const template = json(new URL('../../../docs/templates/orca-task.json', import.meta.url))
const { story_id, acceptance } = template
const scene = (mode) => root + '/' + mode + '.js'
const record = (mode, version) => root + '/' + mode + '-' + version + '.json'
const pathFor = (job_id) => jobDir({ run_id: run, job_id })
const initial = sceneSource(false).replace(/ +if \(fixed && !state.choosing\) return\r?\n/, '')
const provider = () => process.env.STUDIO_DEEPSEEK_ID || 'ccs-claude-deepseek--cn:deepseek-v4.1-flash'
const sha = (path) => digest(readFileSync(readable(path, true)))

function environment(modules) {
  return {
    node: process.version,
    phaser: shaExternal(modules + '/phaser/dist/phaser.min.js'),
    playwright: json(modules + '/playwright/package.json').version,
    esbuild: json(modules + '/esbuild/package.json').version,
    driver: shaExternal(new URL('./phaser-scene.mjs', import.meta.url)),
  }
}
const shaExternal = (path) => digest(readFileSync(path))
function init(modules) {
  const env = environment(modules)
  requireThat(
    !initial.includes('if (fixed') && initial.includes('state.coins++'),
    'Scene fixture changed',
  )
  const baseline = digest(JSON.stringify([initial, env, acceptance]))
  const deepseek = provider()
  requireThat(
    /(^|:)deepseek-v4\.1-flash$/i.test(deepseek) && deepseekIds([{ id: deepseek }]).length,
    'Pilot requires a DeepSeek V4.1 Flash provider ID',
  )
  mkdirSync('production/qa/orca-live', { recursive: true })
  mkdirSync(root)
  for (const mode of ['native', 'hybrid']) writeFileSync(scene(mode), initial, { flag: 'wx' })
  save(meta, { run, story_id, acceptance, baseline, modules, env, deepseek })
  return { root, baseline }
}
function outcome(job, verdict) {
  const result = json(pathFor(job) + '/result.json')
  requireThat(result.outcome.verdict === verdict, 'Review ' + job + ' before proceeding')
  return result
}

function verifyTrace(row, mode, version) {
  const { baseline } = json(meta)
  const values = checks(row.raw)
  requireThat(
    row.kind === 'live' &&
      row.mode === mode &&
      row.revision === version &&
      row.run_id === (mode === 'native' ? 'native_' + run : run) &&
      row.story_id === story_id &&
      row.baseline === baseline &&
      row.built === true &&
      row.raw.clicks === 2 &&
      row.raw.ticks > row.raw.paused &&
      row.checks.length === acceptance.length &&
      row.checks.every((c, i) => c.criterion === acceptance[i] && c.passed === values[i]) &&
      (version !== 'v1' || row.source_sha256 === digest(initial)),
    'Invalid browser trace',
  )
  return row
}

async function build(mode, version) {
  requireThat(['native', 'hybrid'].includes(mode) && ['v1', 'v2'].includes(version), 'Invalid run step')
  const { modules, baseline, env } = json(meta)
  requireThat(
    JSON.stringify(env) === JSON.stringify(environment(modules)) &&
      baseline === digest(JSON.stringify([initial, env, acceptance])),
    'Different build environment',
  )
  const file = record(mode, version)
  requireThat(!existsSync(file), 'Revision already recorded')
  const source = readFileSync(readable(scene(mode)), 'utf8')
  if (version === 'v1') {
    requireThat(source === initial, 'Different initial source')
    if (mode === 'hybrid')
      requireThat(
        json(record('native', 'v2')).checks.every((c) => c.passed),
        'Finish native first',
      )
  } else {
    requireThat(
      json(record(mode, 'v1')).checks.some((c) => !c.passed) && source !== initial,
      'Expected a scoped fix',
    )
    if (mode === 'hybrid') outcome('repair', 'PASS')
  }
  const started = Date.now()
  const require = createRequire(modules + '/../package.json')
  const bundle = await require('esbuild').build({
    stdin: { contents: source, sourcefile: 'scene.js' },
    bundle: true,
    minify: true,
    write: false,
  })
  const js = bundle.outputFiles[0].text
  const browser = await require('playwright').chromium.launch({ headless: true })
  try {
    const raw = await play(browser, modules + '/phaser/dist/phaser.min.js', js)
    const passed = checks(raw)
    const row = {
      kind: 'live',
      mode,
      run_id: mode === 'native' ? 'native_' + run : run,
      story_id,
      baseline,
      revision: version,
      started,
      finished: Date.now(),
      source_sha256: digest(source),
      bundle_sha256: digest(js),
      chromium: browser.version(),
      built: true,
      raw,
      checks: acceptance.map((criterion, i) => ({ criterion, passed: passed[i] })),
    }
    save(file, row)
    return row
  } finally {
    await browser.close()
  }
}

function job(name) {
  requireThat(['trace', 'review-v1', 'repair', 'review-v2'].includes(name), 'Unknown job')
  const version = name === 'review-v2' ? 'v2' : 'v1'
  const evidence = record('hybrid', version)
  const trace = verifyTrace(json(evidence), 'hybrid', version)
  const target = scene('hybrid')
  if (name === 'repair') {
    outcome('trace', 'PASS')
    outcome('review-v1', 'BLOCKED')
    requireThat(
      trace.checks.some((c) => !c.passed),
      'No regression found',
    )
  }
  if (version === 'v2') outcome('repair', 'PASS')
  requireThat(sha(target) === trace.source_sha256, 'Source differs from browser trace')
  const t = {
    run_id: run,
    job_id: name,
    story_id,
    revision: version,
    workspace: 'current',
    context: [evidence, target],
    allowed_paths: [],
    acceptance,
    role: 'qa-lead',
    implementers: ['codex'],
    objective:
      'Read only the two listed local files. Independently check the raw Chromium observations against each criterion, including that two clicks occurred. Do not trust precomputed booleans. Report the revision, raw observations and three PASS/FAIL results in order, with a brief explanation in worker_done. Report defects as findings of a successfully executed review. Do not write files or run new tests. This is a bounded pilot with criteria already approved.',
  }
  if (name === 'trace')
    return {
      ...t,
      role: 'qa-tester',
      task_type: 'scripted_check',
      risk: 'low',
      local_only: true,
      changes_contract: false,
      example: evidence,
      context: [evidence],
      check: 'Inspect numeric raw fields in the supplied local JSON only',
      expected: 'clicks=2, before=paused, ticks>paused. Record coins and actions verbatim.',
      acceptance: ['Report the actual double-click trace and timer values'],
      objective:
        'Read only the listed local JSON. Check the raw values per the checklist and report the revision and actual values in worker_done, including coins. You are recording observations only. No edits or other tests.',
    }
  if (name === 'repair')
    return {
      ...t,
      role: 'gameplay-programmer',
      revision: 'v2',
      allowed_paths: [target],
      acceptance: ['Guard the reward before granting coins and preserve the existing input counters'],
      objective:
        'Fix the confirmed duplicate grant in the allowed pilot JS file. Only insert a one-line guard that returns when no choice is active, after counting clicks and before incrementing coins. Do not change anything else. Run node --check on that file. Report the edit and result in worker_done. Coordinator runs Chromium separately. This exact fix is authorized; use only the local pilot files, no new design or approval is needed.',
    }
  return t
}

function launch(name) {
  const config = structuredClone(defaults)
  config.agents.claude.model_id = json(meta).deepseek ?? provider()
  const task = job(name)
  const preview = assign('plan', task, config)
  const expected = name === 'trace' ? 'claude' : name === 'repair' ? 'codex' : 'antigravity'
  requireThat(
    preview.plan.agent === expected &&
      !preview.plan.expert &&
      (expected !== 'antigravity' || preview.plan.model === 'gemini-4-neon'),
    'Unexpected pilot route',
  )
  if (action === 'plan') return { plan: preview.plan, task }
  return assign('dispatch', task, config)
}

// The coordinator reads the original response and supplies one bit per criterion.
function review(name, bits) {
  requireThat(
    json(meta).run === run && ['trace', 'review-v1', 'repair', 'review-v2'].includes(name),
    'Invalid pilot job',
  )
  const dir = pathFor(id(name))
  const { task, plan } = json(dir + '/assignment.json')
  const message = json(dir + '/worker-done.json')
  const payload = typeof message.payload === 'string' ? JSON.parse(message.payload) : message.payload
  requireThat(
    payload.outcome === 'succeeded' && message.body?.trim(),
    'Missing successful worker report',
  )
  const settings = payload.workerSettings
  requireThat(
    (settings?.runtime?.model ?? settings?.configured?.model) &&
      (!plan.model || (settings.runtime?.model ?? settings.configured?.model) === plan.model),
    'Unconfirmed pilot model',
  )
  requireThat(
    /^[01]+$/.test(bits) && bits.length === task.acceptance.length,
    'Supply one reviewed bit per criterion',
  )
  const evidence = dir + '/evidence/worker.json'
  mkdirSync(dir + '/evidence', { recursive: true })
  if (!existsSync(evidence)) save(evidence, message)
  requireThat(JSON.stringify(json(evidence)) === JSON.stringify(message), 'Transcript mismatch')
  const report = {
    run_id: run,
    job_id: name,
    story_id,
    revision: task.revision,
    task_id: payload.taskId,
    dispatch_id: payload.dispatchId,
    execution_status: 'succeeded',
    quality_verdict: bits.includes('0') ? 'failed' : 'passed',
    changed_files: task.allowed_paths,
    checks: task.acceptance.map((criterion, i) => ({ criterion, passed: bits[i] === '1', evidence })),
    findings: task.acceptance.filter((_, i) => bits[i] === '0'),
    blockers: [],
    evidence: [evidence],
  }
  if (task.role === 'qa-lead') {
    const row = verifyTrace(json(record('hybrid', task.revision)), 'hybrid', task.revision)
    requireThat(
      sha(scene('hybrid')) === row.source_sha256 &&
        row.checks.every((c, i) => c.passed === report.checks[i].passed),
      'Browser and reviewer disagree; investigate before validation',
    )
  }
  return settle(report)
}

function finish() {
  const jobs = assignments(run)
  requireThat(
    jobs.length === 4 && jobs.every((j) => j.settled && !j.plan.expert),
    'Outstanding or unexpected jobs',
  )
  const workers = jobs.map((j) => {
    const { report, settled_at } = outcome(
      j.task.job_id,
      j.task.job_id === 'review-v1' ? 'BLOCKED' : 'PASS',
    )
    const done = json(j.path + '/worker-done.json')
    const launch = json(
      j.path +
        (existsSync(j.path + '/recovered-receipt.json') ? '/recovered-receipt.json' : '/receipt.json'),
    ).result
    const p = typeof done.payload === 'string' ? JSON.parse(done.payload) : done.payload
    requireThat(
      done.run_id === run &&
        done.type === 'worker_done' &&
        done.to_handle === 'run:' + run &&
        launch.runId === run &&
        p.taskId === launch.taskId &&
        p.dispatchId === launch.dispatchId &&
        p.taskId === report.task_id &&
        p.dispatchId === report.dispatch_id &&
        p.outcome === 'succeeded',
      'Worker ID mismatch',
    )
    requireThat(
      JSON.stringify(done) === JSON.stringify(json(j.path + '/evidence/worker.json')),
      'Transcript mismatch',
    )
    if (j.task.role === 'qa-lead') {
      const trace = json(record('hybrid', j.task.revision))
      requireThat(
        report.revision === trace.revision &&
          report.checks.length === acceptance.length &&
          report.checks.every(
            (c, i) => c.criterion === acceptance[i] && c.passed === trace.checks[i].passed,
          ),
        'Reviewer checks differ from trace',
      )
    }
    return {
      job: j.task.job_id,
      agent: j.plan.agent,
      task: p.taskId,
      dispatch: p.dispatchId,
      settings: p.workerSettings,
      reserved: j.reserved_at,
      received: done.created_at,
      settled: settled_at,
      usage: p.usage ?? null,
    }
  })
  const audit = root + '/interventions.json'
  const interventions = existsSync(audit) ? json(audit) : []
  requireThat(
    Array.isArray(interventions) &&
      interventions.every(
        (i) => ['native', 'hybrid'].includes(i.mode) && typeof i.reason === 'string' && i.reason.trim(),
      ),
    'Invalid intervention log',
  )
  const pair = {}
  for (const mode of ['native', 'hybrid']) {
    const builds = ['v1', 'v2'].map((revision) => ({ revision, evidence: record(mode, revision) }))
    const [first, last] = builds.map((b) => verifyTrace(json(b.evidence), mode, b.revision))
    requireThat(
      first.checks.map((c) => +c.passed).join('') === '101' &&
        last.checks.every((c) => c.passed) &&
        sha(scene(mode)) === last.source_sha256 &&
        first.chromium === last.chromium,
      'Unexpected pilot traces',
    )
    const end = mode === 'native' ? last.finished : Date.parse(outcome('review-v2', 'PASS').settled_at)
    pair[mode] = {
      kind: 'live',
      mode,
      story_id,
      run_id: first.run_id,
      baseline: first.baseline,
      acceptance,
      elapsed_ms: end - first.started,
      usage: null,
      conflicts:
        mode === 'hybrid'
          ? jobs.filter((j) => existsSync(j.path + '/integration-conflict.json')).length
          : 0,
      rework: builds.length - 1,
      interventions: interventions.filter((i) => i.mode === mode).length,
      builds,
    }
  }
  for (const rev of ['v1', 'v2']) {
    const a = json(record('native', rev)),
      b = json(record('hybrid', rev))
    requireThat(
      a.bundle_sha256 === b.bundle_sha256 && a.chromium === b.chromium,
      'Non-matching build or browser',
    )
  }
  const data = { kind: 'live', workers, pairs: [pair] }
  const report = calibrate(data)
  for (const [file, value] of [
    ['pairs', data],
    ['report', report],
  ]) {
    const path = root + '/' + file + '.json'
    if (!existsSync(path)) save(path, value)
    requireThat(JSON.stringify(json(path)) === JSON.stringify(value), 'Existing report differs')
  }
  return { root, workers, report }
}

async function main() {
  if (action === 'init') return init(resolve(arg))
  if (action === 'play') return build(arg, revision)
  if (action === 'plan' || action === 'dispatch') return launch(arg)
  if (action === 'review') return review(arg, revision)
  if (action === 'finish') return finish()
  throw Error(
    'Use run_id init <node_modules> | play native|hybrid v1|v2 | plan|dispatch job | review job bits | finish',
  )
}
const result = await main()
if (result) console.log(JSON.stringify(result, null, 2))
