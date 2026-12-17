import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { defaults } from '../preflight.mjs'
import { resume, bind, status } from '../recovery.mjs'
import { route } from '../router.mjs'
const studio = fileURLToPath(new URL('../studio.mjs', import.meta.url))
const data = (p) => JSON.parse(readFileSync(p))
const write = (p, v) => writeFileSync(p, JSON.stringify(v))
const task = {
  run_id: 'run1',
  job_id: 'left',
  story_id: 'story',
  role: 'gameplay-programmer',
  revision: 'v1',
  objective: 'Update reward',
  acceptance: ['checked'],
  context: ['story.md'],
  allowed_paths: ['reward'],
  workspace: 'new-child',
}

function fixture(t) {
  const old = process.cwd(),
    dir = mkdtempSync(join(tmpdir(), 'studio-p1-'))
  const repo = join(dir, 'repo')
  mkdirSync(repo)
  process.chdir(repo)
  t.after(() => {
    process.chdir(old)
    rmSync(dir, { recursive: true, force: true })
  })
  const git = (...a) => execFileSync('git', a, { stdio: 'pipe' })
  git('init', '-q')
  writeFileSync('reward', 'base\n')
  writeFileSync('story.md', 'description')
  git('add', '.')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture',
  )
  mkdirSync('.studio')
  write('.studio/orchestration.yaml', defaults)
  const cli = join(dir, 'fake-orca')
  writeFileSync(
    cli,
    `#!/usr/bin/env node
const fs=require('node:fs'),cp=require('node:child_process'),p=require('node:path')
const a=process.argv.slice(2),get=k=>a[a.indexOf(k)+1]
let result
switch(a[1]){
case 'get': console.log('worker-start');process.exit(0)
case 'installed': result={agents:[{id:'codex'}]};break
case 'current': result={worktree:{path:process.cwd()}};break
case 'worker-start': {
const job=p.basename(p.dirname(get('--spec-file')))
let path=process.cwd()
if(get('--worktree')==='new-child'){
 path=p.join(p.dirname(process.cwd()),job)
 cp.execFileSync('git',['worktree','add','--detach',path,get('--base-branch')],{stdio:'pipe'})
}
result={dispatchId:'ctx_'+job,taskId:'task_'+job,runId:get('--run'),workspace:'repo::'+path}
break
}
default:throw Error(a.join(' '))
}
console.log(JSON.stringify({ok:true,result}))`,
    { mode: 0o755 },
  )
  return (action, o, expected = 0) => {
    const input = join(dir, 'input.json')
    write(input, o)
    const r = spawnSync(process.execPath, [studio, action, input], {
      encoding: 'utf8',
      env: { ...process.env, ORCA_CLI_COMMAND: cli },
    })
    assert.equal(r.status, expected, r.stderr + r.stdout)
    return r.stdout ? JSON.parse(r.stdout) : r.stderr
  }
}
function report(t) {
  const p = 'production/orchestration/' + t.run_id + '/' + t.job_id + '/evidence'
  mkdirSync(p, { recursive: true })
  writeFileSync(p + '/qa', 'checked')
  return {
    ...t,
    task_id: 'task_' + t.job_id,
    dispatch_id: 'ctx_' + t.job_id,
    execution_status: 'succeeded',
    quality_verdict: 'passed',
    findings: [],
    blockers: [],
    evidence: [p + '/qa'],
    checks: [{ criterion: 'checked', passed: true, evidence: p + '/qa' }],
    changed_files: ['reward'],
  }
}
test('two real child checkouts isolate conflicting writes and preserve coordinator edits', (t) => {
  const run = fixture(t)
  const right = { ...task, job_id: 'right' }
  run('dispatch', task)
  run('dispatch', right)
  assert.match(run('dispatch', { ...task, job_id: 'over-limit' }, 1), /slots/)
  writeFileSync('../left/reward', 'left\n')
  writeFileSync('../right/reward', 'right\n')
  assert.equal(readFileSync('reward', 'utf8'), 'base\n')
  for (const job of [task, right]) assert.equal(run('validate', report(job)).verdict, 'PASS')
  writeFileSync('other', 'user edit')
  assert.equal(run('integrate', task).status, 'integrated')
  assert.match(run('integrate', right, 1), /conflict/)
  assert.equal(readFileSync('reward', 'utf8'), 'left\n')
  assert.equal(readFileSync('other', 'utf8'), 'user edit')
  // Simulate interruption after git apply and before saving the integration marker.
  unlinkSync('production/orchestration/run1/left/integrated.json')
  assert.equal(run('integrate', task).status, 'integrated')
  assert.deepEqual(
    status('run1').map((j) => j.status),
    ['integrated', 'awaiting_integration'],
  )
})
test('resume repairs a lost receipt from an exact match and recovers completed worker evidence once', (t) => {
  const run = fixture(t)
  mkdirSync('production/auto-game-in-sleep', { recursive: true })
  const state = 'production/auto-game-in-sleep/state.json'
  write(state, { current_step: 'test', steps: [1] })
  bind('run1')
  run('dispatch', task)
  const dir = 'production/orchestration/run1/left/'
  const worker = { ...data(dir + 'receipt.json').result, state: 'succeeded', liveness: 'exited' }
  const title = data(dir + 'assignment.json').launchTitle
  unlinkSync(dir + 'receipt.json')
  let matched = false
  const read = (family, operation) => {
    assert.equal(family, 'orchestration')
    switch (operation) {
      case 'worker-list':
        return { workers: [worker] }
      case 'task-list':
        return { tasks: matched ? [{ title, id: worker.taskId }] : [] }
      case 'worker-show':
        return worker
      case 'inbox':
        return {
          messages: [
            {
              type: 'worker_done',
              run_id: 'run1',
              to_handle: 'run:run1',
              body: 'OK',
              payload: JSON.stringify({
                taskId: worker.taskId,
                dispatchId: worker.dispatchId,
                outcome: 'succeeded',
              }),
            },
          ],
        }
      default:
        throw Error('Unexpected mutation ' + operation)
    }
  }
  assert.equal(resume('run1', read)[0].status, 'unknown_launch')
  assert.ok(!existsSync(dir + 'recovered-receipt.json'))
  matched = true
  assert.equal(resume('run1', read)[0].status, 'awaiting_validation')
  const journal = 'production/auto-game-in-sleep/journal.md'
  const log = readFileSync(journal, 'utf8')
  resume('run1', read)
  assert.equal(readFileSync(journal, 'utf8'), log)
  assert.deepEqual(data(state).steps, [1])
  assert.equal(data(state).orchestration.jobs[0].dispatch_id, worker.dispatchId)
  assert.equal(data(dir + 'worker-done.json').body, 'OK')
  writeFileSync('../left/reward', 'done\n')
  assert.equal(run('validate', report(task)).verdict, 'PASS')
  assert.equal(data(state).orchestration.jobs[0].status, 'awaiting_integration')
})
test('auto isolates a second writer, dirty input blocks child launch and unapproved child edits fail', (t) => {
  const run = fixture(t)
  run('dispatch', { ...task, workspace: 'auto' })
  const child = { ...task, job_id: 'right', workspace: 'auto' }
  writeFileSync('story.md', 'not committed')
  run('dispatch', child, 1)
  assert.ok(!existsSync('../right'))
  writeFileSync('story.md', 'description')
  run('dispatch', child)
  writeFileSync('../right/reward', 'right\n')
  writeFileSync('../right/offscope', 'unexpected')
  assert.equal(run('validate', report(child), 2).verdict, 'BLOCKED')
  assert.match(run('integrate', child, 1), /in use|No validated patch/)
})
test('director roles follow solo, lean, full and independent routine reviewer availability', (t) => {
  const run = fixture(t)
  const gate = {
    ...task,
    allowed_paths: [],
    role: 'technical-director',
    gate_id: 'TD-ADR',
    implementers: ['codex'],
  }
  for (const review_mode of ['solo', 'lean'])
    assert.equal(run('dispatch', { ...gate, review_mode }).status, 'SKIPPED')
  const full = run('plan', { ...gate, review_mode: 'full' })
  assert.equal(full.plan.agent, 'antigravity')
  assert.equal(full.plan.expert, null)
  assert.match(full.body, /TD-ADR — Architecture Decision Review/)
  mkdirSync('production', { recursive: true })
  writeFileSync('production/review-mode.txt', 'solo')
  assert.equal(run('plan', { ...gate, gate_id: 'TD-PHASE-GATE' }).status, 'SKIPPED')
  assert.equal(
    run('plan', { ...gate, gate_id: 'TD-PHASE-GATE', review_mode: 'lean' }).plan.agent,
    'antigravity',
  )
  assert.throws(
    () => route(defaults, { ...gate, review_mode: 'full', implementers: ['codex', 'antigravity'] }),
    /review gap/,
  )
  assert.throws(
    () => route(defaults, { ...gate, review_mode: 'full', role: 'qa-lead' }),
    /requires technical-director/,
  )
  assert.throws(
    () => route(defaults, { ...gate, review_mode: 'full', task_type: 'expert_review' }),
    /standard/,
  )
})

test('plain folder keeps conflicting writers serial and validates a scoped edit', (t) => {
  const run = fixture(t)
  rmSync('.git', { recursive: true })
  run('dispatch', { ...task, workspace: 'auto' })
  assert.match(run('dispatch', { ...task, job_id: 'right', workspace: 'auto' }, 1), /Pending assignment/)
  writeFileSync('reward', 'done')
  assert.equal(run('validate', report(task)).verdict, 'PASS')
  assert.match(run('dispatch', { ...task, job_id: 'right' }, 1), /Git baseline/)
})

test('child evidence and binary additions survive checkout removal before integration', (t) => {
  const run = fixture(t)
  const job = { ...task, allowed_paths: ['reward', 'art.bin'] }
  run('dispatch', job)
  const bytes = Buffer.from([0, 255, 1, 2])
  const evidenceDir = 'production/orchestration/run1/left/evidence'
  mkdirSync('../left/' + evidenceDir, { recursive: true })
  writeFileSync('../left/' + evidenceDir + '/review', 'reviewed build v1')
  unlinkSync('../left/reward')
  writeFileSync('../left/art.bin', bytes)
  const result = {
    ...report(job),
    changed_files: ['art.bin', 'reward'],
    evidence: [evidenceDir + '/review'],
    checks: [{ criterion: 'checked', passed: true, evidence: evidenceDir + '/review' }],
  }
  assert.equal(run('validate', result).verdict, 'PASS')
  assert.equal(readFileSync(evidenceDir + '/review', 'utf8'), 'reviewed build v1')
  execFileSync('git', ['worktree', 'remove', '--force', '../left'], { stdio: 'pipe' })
  assert.equal(run('integrate', job).status, 'integrated')
  assert.deepEqual(readFileSync('art.bin'), bytes)
  assert.ok(!existsSync('reward'))
})
