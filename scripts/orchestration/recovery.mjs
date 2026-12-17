import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { assignments, json, save, withLock, recoverLock } from './ledger.mjs'
import { readOrca } from './preflight.mjs'
import { id, requireThat } from './router.mjs'

const sleepDir = 'production/auto-game-in-sleep'
const stateFile = sleepDir + '/state.json'
function optional(path) {
  if (!existsSync(path)) return null
  try {
    return json(path)
  } catch {
    return null
  }
}
function receipt(job) {
  const raw = optional(job.path + '/recovered-receipt.json') ?? optional(job.path + '/receipt.json')
  return raw?.ok === false ? null : (raw?.result ?? null)
}
function local(job) {
  const r = receipt(job)
  const result = optional(job.path + '/result.json')
  const done = optional(job.path + '/worker-done.json')
  const integrated = optional(job.path + '/integrated.json')
  const conflict = !integrated && optional(job.path + '/integration-conflict.json')
  const t = job.task
  return {
    run_id: t.run_id,
    story_id: t.story_id,
    job_id: t.job_id,
    revision: t.revision,
    agent: job.plan.agent,
    attempt: t.attempt ?? 1,
    task_id: r?.taskId ?? null,
    dispatch_id: r?.dispatchId ?? null,
    workspace: r?.workspace ?? job.placement ?? 'current',
    placement: job.placement ?? 'current',
    status: integrated
      ? 'integrated'
      : result?.delivery
        ? 'awaiting_integration'
        : result
          ? 'settled'
          : done
            ? 'awaiting_validation'
            : r
              ? 'dispatched'
              : 'unknown_launch',
    quality: result?.outcome?.verdict ?? null,
    gate_verdict: result?.report?.gate_verdict ?? null,
    blockers: [...(result?.outcome?.reasons ?? []), ...(conflict ? [conflict.reason] : [])],
    evidence: result?.report?.evidence ?? [],
    ...(done ? { worker_report: job.path + '/worker-done.json' } : {}),
    ...(result?.delivery ? { patch: job.path + '/delivery.patch' } : {}),
  }
}
export const status = (run) => assignments(run && id(run)).map(local)
export function liveStatus(run, read = readOrca) {
  const rows = status(id(run))
  const workers = read(
    'orchestration',
    'worker-list',
    '--environment',
    'local',
    '--run',
    run,
    '--json',
  ).workers
  return rows.map((row) => {
    const worker = workers.find((w) => w.taskId === row.task_id && w.dispatchId === row.dispatch_id)
    return { ...row, worker_state: worker?.state ?? 'unknown', liveness: worker?.liveness ?? 'unknown' }
  })
}
export function bind(run) {
  id(run)
  return withLock(() => {
    const state = json(stateFile)
    requireThat(
      !state.orchestration?.run_id || state.orchestration.run_id === run,
      'Sleep state already bound to another Run',
    )
    checkpoint(state, run, status(run))
  })
}
function checkpoint(state, run, jobs) {
  const next = { ...state.orchestration, run_id: run, jobs }
  const line = JSON.stringify({
    run_id: run,
    jobs: jobs.map((j) => [j.job_id, j.status, j.quality, j.worker_report]),
  })
  const journal = sleepDir + '/journal.md'
  if (JSON.stringify(next) !== JSON.stringify(state.orchestration)) {
    const temp = stateFile + '.' + randomUUID() + '.tmp'
    writeFileSync(temp, JSON.stringify({ ...state, orchestration: next }, null, 2) + '\n', {
      flag: 'wx',
    })
    renameSync(temp, stateFile)
  }
  if (!existsSync(journal) || !readFileSync(journal, 'utf8').includes(line + '\n'))
    appendFileSync(journal, '\nOrca checkpoint ' + line + '\n')
}
export function checkpointBound(run) {
  if (!existsSync(stateFile)) return
  return withLock(() => {
    const state = json(stateFile)
    if (state.orchestration?.run_id === run) checkpoint(state, run, status(run))
  })
}
export function resume(run, read = readOrca) {
  run = id(run ?? json(stateFile).orchestration?.run_id)
  recoverLock()
  const jobs = assignments(run)
  const pending = jobs.filter((job) => !job.settled)
  if (pending.length) {
    const args = ['--environment', 'local', '--run', run]
    const workers = read('orchestration', 'worker-list', ...args, '--json').workers
    const messages = read(
      'orchestration',
      'inbox',
      '--environment',
      'local',
      '--terminal',
      'run:' + run,
      '--limit',
      '200',
      '--full',
      '--json',
    ).messages
    let tasks
    for (const job of pending) {
      let r = receipt(job)
      if (!r?.dispatchId && job.launchTitle) {
        tasks ??= read('orchestration', 'task-list', ...args, '--json').tasks
        const matches = tasks.filter((t) => t.title === job.launchTitle)
        const candidates = matches.length === 1 ? workers.filter((w) => w.taskId === matches[0].id) : []
        if (candidates.length === 1) {
          const w = read(
            'orchestration',
            'worker-show',
            '--environment',
            'local',
            '--dispatch',
            candidates[0].dispatchId,
            '--json',
          )
          if (
            w.runId === run &&
            w.taskId === matches[0].id &&
            w.dispatchId === candidates[0].dispatchId
          ) {
            save(job.path + '/recovered-receipt.json', { ok: true, result: w })
            r = w
          }
        }
      }
      const worker = workers.find((w) => w.dispatchId === r?.dispatchId && w.taskId === r?.taskId)
      if (!worker) continue
      for (const message of messages) {
        if (
          message.type !== 'worker_done' ||
          message.run_id !== run ||
          message.to_handle !== 'run:' + run
        )
          continue
        const p = typeof message.payload === 'string' ? JSON.parse(message.payload) : message.payload
        if (p?.taskId !== worker.taskId || p.dispatchId !== worker.dispatchId) continue
        if (!existsSync(job.path + '/worker-done.json')) save(job.path + '/worker-done.json', message)
        break
      }
      job.remote = worker
    }
  }
  const rows = jobs.map((job) => {
    const row = local(job)
    if (job.remote) {
      row.worker_state = job.remote.state
      row.liveness = job.remote.liveness
      if (row.status === 'dispatched' && (row.liveness === 'unverifiable' || row.liveness === 'exited'))
        row.blockers.push('Inspect worker-show and worker-read; retain assignment until reconciled')
    }
    return row
  })
  if (existsSync(stateFile))
    withLock(() => {
      const state = json(stateFile)
      if (state.orchestration?.run_id === run) checkpoint(state, run, rows)
    })
  return rows
}
