import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calibrate } from '../calibration.mjs'
import { defaults } from '../preflight.mjs'
import { route } from '../router.mjs'

const write = (file, obj) => writeFileSync(file, JSON.stringify(obj))
function fixture(t) {
  const root = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'studio-p2-test-'))
  process.chdir(dir)
  t.after(() => {
    process.chdir(root)
    rmSync(dir, { recursive: true, force: true })
  })
  return (action, input) => {
    write('request.json', input)
    return spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../studio.mjs', import.meta.url)), action, 'request.json'],
      {
        env: { ...process.env, ORCA_CLI_COMMAND: 'missing-orca' },
        encoding: 'utf8',
      },
    )
  }
}

function sample(mode, index, elapsed_ms, states = [true]) {
  const common = { kind: 'live', mode, story_id: 'story', baseline: 'commit-abc', run_id: mode + index }
  const acceptance = ['reward once']
  const builds = states.map((state, idx) => {
    const revision = 'v' + idx
    const evidence = common.run_id + '-' + revision + '.json'
    write(evidence, {
      ...common,
      revision,
      built: state !== 'build-failed',
      checks: typeof state === 'boolean' ? [{ criterion: acceptance[0], passed: state }] : null,
    })
    return { revision, evidence }
  })
  return {
    ...common,
    acceptance,
    elapsed_ms,
    builds,
    usage: null,
    conflicts: 0,
    interventions: 0,
    rework: states.length - 1,
  }
}
function dataset() {
  return { kind: 'live', pairs: [{ native: sample('native', 1, 20), hybrid: sample('hybrid', 1, 22) }] }
}

test('calibrate reads evidence offline, pairs elapsed times and separates builds from playtests', (t) => {
  const cli = fixture(t)
  const data = dataset()
  data.pairs.push(
    {
      native: sample('native', 2, 90, ['build-failed', true]),
      hybrid: sample('hybrid', 2, 80, [false, true]),
    },
    { native: sample('native', 3, 30, [null]), hybrid: sample('hybrid', 3, 40, [false]) },
  )
  Object.assign(data.pairs[0].hybrid, {
    conflicts: 1,
    interventions: 2,
    usage: { input_tokens: 0, cost_usd: 0.1 },
  })
  data.pairs[1].hybrid.usage = { input_tokens: 23, output_tokens: 18 }
  const result = cli('calibrate', data)
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.median_paired_delta_ms, 2)
  assert.equal(report.native.first_build_pass_rate, 2 / 3)
  assert.equal(report.hybrid.first_build_pass_rate, 1)
  assert.equal(report.hybrid.first_playtest.failed, 2)
  assert.deepEqual(report.hybrid.final_playtest, { passed: 2, failed: 1, unverified: 0 })
  assert.equal(report.native.final_playtest.unverified, 1)
  assert.equal(report.hybrid.conflicts, 1)
  assert.equal(report.hybrid.rework, 1)
  assert.equal(report.hybrid.interventions, 2)
  assert.deepEqual(report.hybrid.usage.input_tokens, { reported_runs: 2, reported_total: 23 })
  assert.equal(report.hybrid.usage.output_tokens.reported_runs, 1)
  assert.equal(report.native.usage.cost_usd.reported_total, null)
  assert.equal(existsSync('production'), false)
})

test('incomparable workloads, duplicate IDs, mixed replay data and invalid measurements fail closed', (t) => {
  fixture(t)
  for (const patch of [
    { baseline: 'other' },
    { story_id: 'other' },
    { acceptance: ['changed'] },
    { kind: 'replay' },
    { mode: 'native' },
    { elapsed_ms: 0 },
    { interventions: 0.5 },
    { conflicts: -1 },
    { usage: { cost_usd: -1 } },
    { usage: { output_tokens: 'unknown' } },
    { run_id: 'native1' },
    { builds: [] },
  ]) {
    const input = dataset()
    Object.assign(input.pairs[0].hybrid, patch)
    assert.throws(() => calibrate(input))
  }
  assert.throws(() => calibrate({ kind: 'live', pairs: [] }))
  const input = dataset()
  input.pairs.push({ native: sample('native', 2, 10), hybrid: sample('hybrid', 2, 10) })
  input.pairs[1].native.baseline = 'other'
  assert.throws(() => calibrate(input), /mismatch/)
})

test('stale, incomplete, duplicate and missing build evidence cannot inflate results', (t) => {
  const cli = fixture(t)
  const input = dataset()
  const builds = input.pairs[0].native.builds
  const path = builds[0].evidence
  const record = JSON.parse(readFileSync(path))
  builds.push(builds[0])
  assert.throws(() => calibrate(input), /duplicate revision/)
  builds.pop()
  for (const patch of [
    { kind: 'replay' },
    { mode: 'hybrid' },
    { revision: 'other' },
    { run_id: 'other' },
    { checks: [] },
    { built: false },
    { checks: [{ criterion: 'other', passed: true }] },
    { checks: [{ criterion: 'reward once', passed: 'yes' }] },
  ]) {
    write(path, { ...record, ...patch })
    assert.throws(() => calibrate(input))
  }
  rmSync(path)
  const result = cli('calibrate', input)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /BLOCKED/)
})

test('stage timing separates execution from the rest of the check', (t) => {
  fixture(t)
  const data = dataset()
  const path = data.pairs[0].hybrid.builds[0].evidence
  const record = JSON.parse(readFileSync(path))
  const build = { agent: 'coordinator', operation_ms: 4, elapsed_ms: 7 }
  write(path, { ...record, build })
  assert.deepEqual(calibrate(data).hybrid.stages.build, {
    samples: 1,
    routes: ['coordinator'],
    median_operation_ms: 4,
    median_elapsed_ms: 7,
    median_overhead_ms: 3,
  })
  write(path, { ...record, build: { ...build, elapsed_ms: 3 } })
  assert.throws(() => calibrate(data), /timing/)
})

const check = {
  run_id: 'r',
  story_id: 'S',
  job_id: 'test',
  role: 'qa-tester',
  revision: 'v1',
  objective: 'Build',
  acceptance: ['built'],
  allowed_paths: [],
  context: ['example'],
  task_type: 'scripted_check',
  risk: 'low',
  local_only: true,
  changes_contract: false,
  example: 'example',
  check: 'touch must-not-run',
  expected: 'success',
  previous_check_ms: 10,
}
test('hybrid short check returns a local instruction without executing, reserving or dispatching', (t) => {
  const cli = fixture(t)
  mkdirSync('.studio')
  write('.studio/orchestration.yaml', defaults)
  write('example', true)
  for (const action of ['plan', 'dispatch']) {
    const result = cli(action, check)
    assert.equal(result.status, 0, result.stderr)
    const answer = JSON.parse(result.stdout)
    assert.equal(answer.status, 'LOCAL')
    assert.equal(answer.executed, false)
    assert.equal(answer.plan.agent, 'coordinator')
  }
  assert.equal(existsSync('must-not-run'), false)
  assert.equal(existsSync('production'), false)
  const writer = 'production/orchestration/other-run/writer'
  mkdirSync(writer, { recursive: true })
  write(writer + '/assignment.json', { placement: 'current', task: { allowed_paths: ['example'] } })
  assert.match(cli('dispatch', check).stderr, /Pending writer/)
  write(writer + '/result.json', {})
  assert.equal(cli('plan', check).status, 0)
})
test('local threshold preserves write, risk, independence, explicit routing and backend policies', (t) => {
  fixture(t)
  write('example', true)
  for (const patch of [
    { previous_check_ms: undefined },
    { previous_check_ms: 10.1 },
    { previous_check_ms: 0 },
    { previous_check_ms: '1' },
    { workspace: 'new-child' },
    { agent: 'claude' },
    { role: 'ui-programmer' },
    { task_type: 'fixture_fill', allowed_paths: ['data'] },
  ])
    assert.equal(route(defaults, { ...check, ...patch }).agent, 'claude')
  for (const patch of [
    { allowed_paths: ['data'] },
    { risk: 'unknown' },
    { changes_contract: true },
    { role: 'qa-lead', implementers: ['codex'] },
    { agent: 'codex' },
    { expected: '' },
  ])
    assert.throws(() => route(defaults, { ...check, ...patch }))
  const c = structuredClone(defaults)
  c.orchestration.backend = 'orca'
  assert.equal(route(c, check).agent, 'claude')
  c.orchestration.backend = 'hybrid'
  for (const limit of [0, undefined]) {
    c.routing.hybrid_local_check_max_ms = limit
    assert.equal(route(c, check).agent, 'claude')
  }
})
