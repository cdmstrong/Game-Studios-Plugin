import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { config, discover, catalog, executable, readOrca } from './preflight.mjs'
import { calibrate } from './calibration.mjs'
import { assignments, json, reserve, settle, integrate } from './ledger.mjs'
import { status, liveStatus, resume, bind, checkpointBound } from './recovery.mjs'
import { route, modelArgs, spec, requireThat } from './router.mjs'

function main(action, file) {
  if (action === 'status') return status(file)
  if (action === 'live-status') return liveStatus(file)
  if (action === 'resume') return resume(file)
  if (action === 'bind') {
    bind(file)
    return status(file)
  }
  requireThat(
    ['plan', 'dispatch', 'validate', 'integrate', 'calibrate'].includes(action) && file,
    'Usage: studio.mjs plan|dispatch|validate|integrate|calibrate file.json; status|live-status [run]; bind|resume run',
  )
  const task = json(file)
  if (action === 'calibrate') return calibrate(task)
  if (action === 'integrate') {
    try {
      return integrate(task)
    } finally {
      checkpointBound(task.run_id)
    }
  }
  if (action === 'validate') {
    const outcome = settle(task)
    checkpointBound(task.run_id)
    if (outcome.verdict !== 'PASS') process.exitCode = 2
    return outcome
  }
  return assign(action, task, config())
}

// The live integration pilot supplies its own scoped config, never the project's settings.
export function assign(action, task, c) {
  requireThat(['plan', 'dispatch'].includes(action), 'Unknown assignment action')
  const plan = route(c, task)
  if (plan.skip) return { status: 'SKIPPED', gate: task.gate_id, mode: plan.gate.mode }
  if (plan.local) {
    requireThat(
      !assignments().some(
        (r) => !r.settled && r.placement !== 'new-child' && r.task.allowed_paths.length,
      ),
      'Pending writer on current workspace. Wait before running the local check.',
    )
    return { status: 'LOCAL', plan, executed: false, check: task.check, expected: task.expected }
  }
  const body = spec(task, plan)
  if (action === 'plan') return { plan, body }
  requireThat(
    discover().includes(plan.agent),
    plan.gate ? 'Independent review gap: reviewer host unavailable' : 'Requested host is not installed',
  )
  const workspace = readOrca('worktree', 'current', '--environment', 'local', '--json').worktree
  requireThat(workspace.path === process.cwd(), 'Orca current workspace mismatch')
  const flags = modelArgs(plan, plan.agent === 'codex' ? [] : catalog(plan.agent))
  const { path: dir, placement, launchTitle, head } = reserve(c, task, plan)
  const path = dir + '/spec.md'
  writeFileSync(path, body, { flag: 'wx' })
  // A failed or ambiguous launch keeps its immutable assignment and quota reservation.
  const child = spawnSync(
    executable(),
    [
      'orchestration',
      'worker-start',
      '--environment',
      'local',
      '--worktree',
      placement,
      ...(placement === 'new-child'
        ? ['--name', 'studio-' + launchTitle.slice(-36), '--base-branch', head]
        : []),
      '--task-title',
      launchTitle,
      '--run',
      task.run_id,
      '--agent',
      plan.agent,
      ...flags,
      '--spec-file',
      resolve(path),
      '--json',
    ],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  )
  writeFileSync(dir + '/receipt.json', child.stdout ?? '', { flag: 'wx' })
  writeFileSync(dir + '/stderr.log', child.stderr ?? '', { flag: 'wx' })
  // On resume the journal can also be rebuilt from this durable assignment.
  checkpointBound(task.run_id)
  if (child.stderr) process.stderr.write(child.stderr)
  if (child.stdout) process.stdout.write(child.stdout)
  if (child.error) throw child.error
  if (child.status !== 0 || !child.stdout)
    throw Error('Inspect ' + dir + ' and follow Orca recovery instructions. Do not retry.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = main(process.argv[2], process.argv[3])
    if (result) console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    console.error('BLOCKED:', error.message)
    process.exitCode = 1
  }
}
