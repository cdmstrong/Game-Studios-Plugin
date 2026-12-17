import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { executable, defaults } from '../preflight.mjs'
import { route, modelArgs } from '../router.mjs'
import { jobDir, verdict } from '../ledger.mjs'

const task = {
  run_id: 'run_test',
  story_id: 'S1',
  job_id: 'edit',
  revision: 'v1',
  objective: 'Apply only one reward',
  role: 'gameplay-programmer',
  context: [],
  allowed_paths: ['reward.js'],
  acceptance: ['no duplicates'],
}
const review = { ...task, role: 'qa-lead', implementers: ['codex'], allowed_paths: [] }
const expert = {
  ...review,
  task_type: 'expert_review',
  issue_id: 'bug42',
  reason: 'blocked_diagnosis',
  attempts: 'Reproduced after changing the event listener',
  decision: 'Which interface must change?',
  severity: 'major',
  context: ['sample.txt'],
}
const report = {
  ...task,
  task_id: 'task_1',
  dispatch_id: 'ctx_1',
  changed_files: ['reward.js'],
  execution_status: 'succeeded',
  quality_verdict: 'passed',
  findings: [],
  blockers: [],
  evidence: ['sample.txt'],
  checks: [{ criterion: 'no duplicates', passed: true, evidence: 'sample.txt' }],
}

function project(t) {
  const old = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'studio-p0-'))
  process.chdir(dir)
  t.after(() => {
    process.chdir(old)
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync('sample.txt', 'example')
  const git = (...args) => execFileSync('git', args, { stdio: 'pipe' })
  git('init', '-q')
  git('add', 'sample.txt')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'base',
  )
  mkdirSync('production/orchestration', { recursive: true })
  const cli = join(dir, 'mock-orca')
  writeFileSync(
    cli,
    `#!/usr/bin/env node
const fs = require('node:fs')
const a = process.argv.slice(2)
const get = k=>a[a.indexOf(k)+1]
const agent=get('--agent')
let result
switch(a[1]) {
  case 'get': console.log('worker-start');process.exit(0)
  case 'installed': result={agents:['claude','codex','antigravity'].map(id=>({id}))};break
  case 'current': result={worktree:{path:process.cwd()}};break
  case 'models': result={agent,models:['deepseek-v4','gemini-4-neon','claude-sonnet-5-5'].map(id=>({id,isDefault:id.startsWith('claude'),efforts:[{value:'medium'}]}))};break
  case 'worker-start':
    fs.appendFileSync('production/orchestration/mock.log',JSON.stringify(a)+'\\n')
    if(process.env.FAIL_START)process.exit(1)
    result={dispatchId:'ctx_1',taskId:'task_1'};break
  default:process.exit(2)
}
console.log(JSON.stringify({ok:true,result}))`,
    { mode: 0o755 },
  )
  return (name, args, env = {}) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../' + name + '.mjs', import.meta.url)), ...args],
      { encoding: 'utf8', env: { ...process.env, ORCA_CLI_COMMAND: cli, ...env } },
    )
}

test('resolver and native path never need Orca, setup is idempotent', (t) => {
  const cli = project(t)
  assert.equal(executable({}, 'linux'), 'orca-ide')
  assert.equal(executable({ ORCA_DEV_REPO_ROOT: 'yes' }), 'orca-dev')
  assert.equal(executable({ ORCA_CLI_COMMAND: 'custom' }), 'custom')
  assert.equal(
    JSON.parse(cli('preflight', ['--backend'], { ORCA_CLI_COMMAND: 'missing' }).stdout),
    'native',
  )
  assert.equal(cli('preflight', ['--init']).status, 0)
  assert.equal(JSON.parse(cli('preflight', ['--init']).stdout).created, undefined)
})

test('host and risk gates deny ambiguous work, stale Sonnet and self-review', (t) => {
  project(t)
  const fixture = {
    ...task,
    role: 'qa-tester',
    task_type: 'fixture_fill',
    example: 'sample.txt',
    context: ['sample.txt'],
    risk: 'low',
    local_only: true,
    changes_contract: false,
    check: 'compare',
    expected: 'same',
  }
  assert.equal(route(defaults, fixture).agent, 'claude')
  for (const patch of [
    { changes_contract: true },
    { example: undefined },
    { expected: '' },
    { risk: 'unknown' },
    { allowed_paths: ['package.json'] },
    { allowed_paths: ['../other'] },
    { allowed_paths: ['src/**'] },
  ])
    assert.throws(() => route(defaults, { ...fixture, ...patch }))
  assert.equal(route(defaults, task).agent, 'codex')
  assert.throws(() => route(defaults, { ...task, agent: 'claude' }))
  assert.throws(() => route(defaults, { ...review, implementers: ['antigravity'] }))
  const plan = route(defaults, review)
  assert.equal(plan.model, 'gemini-4-neon')
  const sonnet = { id: 'claude-sonnet-5-5', isDefault: true, efforts: [{ value: 'medium' }] }
  assert.throws(() => modelArgs(plan, [sonnet]))
  assert.deepEqual(modelArgs(plan, [sonnet, { ...sonnet, id: 'gemini-4-neon' }]), [
    '--model',
    'gemini-4-neon',
    '--effort',
    'medium',
  ])
  const config = structuredClone(defaults)
  config.agents.antigravity.model_label = 'Claude Sonnet 5.5 Medium'
  assert.throws(() => route(config, review))
  config.agents.antigravity.enabled = false
  assert.throws(() => route(config, review))
  assert.throws(() => route(defaults, expert))
})

test('missing, stale, unverified, failed and out-of-scope evidence blocks acceptance', (t) => {
  project(t)
  assert.equal(verdict(task, report, ['reward.js']).verdict, 'PASS')
  for (const change of [
    { evidence: ['unknown'] },
    { revision: 'v2' },
    { checks: [] },
    { execution_status: 'failed' },
    { quality_verdict: 'failed' },
    { findings: ['bug'] },
    { changed_files: [] },
    { blockers: ['pending'] },
  ])
    assert.equal(verdict(task, { ...report, ...change }, ['reward.js']).verdict, 'BLOCKED')
  assert.equal(
    verdict(task, { ...report, changed_files: ['other.js'] }, ['other.js']).verdict,
    'BLOCKED',
  )
})

function runner(t, c = defaults) {
  const cli = project(t)
  mkdirSync('.studio')
  writeFileSync('.studio/orchestration.yaml', JSON.stringify(c))
  return (action, data, expected = 0, env = {}) => {
    const path = 'production/orchestration/input.json'
    writeFileSync(path, JSON.stringify(data))
    const result = cli('studio', [action, path], env)
    assert.equal(result.status, expected, result.stderr + result.stdout)
    return result
  }
}

test('mock dispatch uses explicit Gemini and captures QA failure, scope drift and duplicate receipts', (t) => {
  const run = runner(t)
  run('dispatch', review)
  assert.match(readFileSync('production/orchestration/mock.log', 'utf8'), /gemini-4-neon/)
  writeFileSync('leak.js', 'unexpected')
  run('validate', { ...report, dispatch_id: 'ctx_other' }, 1)
  const outcome = JSON.parse(run('validate', { ...report, quality_verdict: 'failed' }, 2).stdout)
  assert.ok(outcome.reasons.includes('Out of scope: leak.js'))
  assert.match(run('validate', report, 1).stderr, /Duplicate/)
})

test('story passes independent QA only after a scoped repair and a new build', (t) => {
  const c = structuredClone(defaults)
  c.agents.claude.model_id = 'deepseek-v4'
  const run = runner(t, c)
  const fixture = {
    ...task,
    job_id: 'data',
    task_type: 'fixture_fill',
    role: 'qa-tester',
    risk: 'low',
    local_only: true,
    changes_contract: false,
    context: ['sample.txt'],
    example: 'sample.txt',
    check: 'compare',
    expected: 'one reward',
    allowed_paths: ['data.json'],
  }
  run('dispatch', fixture)
  writeFileSync('data.json', '{"expected":1}')
  run('validate', { ...report, job_id: 'data', changed_files: ['data.json'] })
  for (const fixed of [false, true]) {
    const revision = fixed ? 'v2' : 'v1'
    const job_id = 'edit-' + revision
    run('dispatch', { ...task, job_id, revision })
    writeFileSync('reward.js', fixed ? 'if (open) coins++' : 'coins++')
    run('validate', { ...report, job_id, revision })
    const qa = { ...review, revision, job_id: 'qa-' + revision }
    run('dispatch', qa)
    run(
      'validate',
      {
        ...report,
        revision,
        job_id: qa.job_id,
        changed_files: [],
        quality_verdict: fixed ? 'passed' : 'failed',
        findings: fixed ? [] : ['duplicate reward'],
      },
      fixed ? 0 : 2,
    )
  }
  const log = readFileSync('production/orchestration/mock.log', 'utf8')
  assert.match(log, /deepseek-v4/)
  assert.doesNotMatch(log, /claude-(opus|sonnet)/)
  assert.equal(log.match(/gemini-4-neon/g).length, 2)
})

test('expert quota persists across coordinator restarts and never retries an uncertain launch', (t) => {
  const c = structuredClone(defaults)
  const policy = c.agents.antigravity.expert_policy
  policy.selected_model = 'Claude Sonnet 5.5 Medium'
  policy.unattended_dispatches_per_run = 1
  const run = runner(t, c)
  run('dispatch', { ...expert, severity: 'minor' }, 1)
  run('dispatch', expert)
  run('validate', { ...report, changed_files: [] })
  run('dispatch', { ...expert, job_id: 'again' }, 1)
  run('dispatch', { ...expert, job_id: 'extra', issue_id: 'bug43' }, 1)
  const unknown = { ...expert, run_id: 'run2' }
  run('dispatch', unknown, 1, { FAIL_START: '1' })
  assert.ok(existsSync(jobDir(unknown) + '/receipt.json'))
  run('dispatch', { ...unknown, job_id: 'retry' }, 1)
  assert.equal(readFileSync('production/orchestration/mock.log', 'utf8').trim().split('\n').length, 2)
})

test('validation rejects unrelated receipts, worker outcomes and model drift', (t) => {
  const run = runner(t)
  run('dispatch', review)
  const dir = jobDir(review)
  const receipt = JSON.parse(readFileSync(dir + '/receipt.json'))
  const result = { ...report, changed_files: [] }
  const write = (name, data) => writeFileSync(dir + '/' + name + '.json', JSON.stringify(data))
  for (const patch of [{ runId: 'other' }, { agent: 'claude' }, { model: 'claude-sonnet-5-5' }]) {
    write('receipt', { ...receipt, result: { ...receipt.result, ...patch } })
    assert.match(run('validate', result, 1).stderr, /mismatch/)
  }
  write('receipt', { ...receipt, result: { ...receipt.result, mode: 'structured' } })
  assert.match(run('validate', result, 1).stderr, /Missing worker_done/)
  const done = { type: 'worker_done', run_id: task.run_id, to_handle: 'run:' + task.run_id }
  const payload = { taskId: report.task_id, dispatchId: report.dispatch_id, outcome: 'succeeded' }
  for (const patch of [
    { dispatchId: 'other' },
    { taskId: 'other' },
    { workerSettings: { runtime: { model: 'claude-sonnet-5-5' } } },
    { workerSettings: { configured: { effort: 'high' } } },
  ]) {
    write('worker-done', { ...done, payload: { ...payload, ...patch } })
    assert.match(run('validate', result, 1).stderr, /Worker/)
  }
  write('worker-done', { ...done, payload: { ...payload, outcome: 'failed' } })
  assert.equal(JSON.parse(run('validate', result, 2).stdout).verdict, 'BLOCKED')
})
