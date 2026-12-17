import { createHash, randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { join, dirname, resolve, sep } from 'node:path'
import { blobs, binaryPatch, childPath, cleanInputs, digest, gitAt } from './workspace.mjs'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  linkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { id, readable, requireThat } from './router.mjs'

const root = 'production/orchestration'
export const runDir = (run) => root + '/' + id(run)
export const jobDir = (t) => runDir(t.run_id) + '/' + id(t.job_id)
export const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
export function save(path, data) {
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
  try {
    linkSync(temp, path)
  } finally {
    unlinkSync(temp)
  }
}
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
function folderFiles(cwd, dir = '') {
  const names = []
  for (const entry of readdirSync(join(cwd, dir), { withFileTypes: true })) {
    const name = dir ? dir + '/' + entry.name : entry.name
    if (name === root || ['node_modules', '.git', '.godot'].includes(entry.name)) continue
    if (entry.isDirectory()) names.push(...folderFiles(cwd, name))
    else names.push(name)
  }
  return names
}

// Include dirty and untracked work present before launch. Runtime receipts are not project edits.
export function snapshot(assigned = [], cwd = '.') {
  const git = (...args) => gitAt(cwd, args).toString().trimEnd()
  let head = null
  try {
    requireThat(!git('rev-parse', '--show-prefix'), 'Start from the Git project root')
    head = git('rev-parse', '--verify', 'HEAD')
  } catch (error) {
    if (error.code !== 'ENOENT' && !error.stderr?.toString().includes('not a git repository'))
      throw error
  }
  const names = head
    ? (
        git('diff', '--name-only', '--no-renames', '-z', head, '--') +
        git('ls-files', '-z', '--others', '--exclude-standard')
      )
        .split('\0')
        .filter(Boolean)
    : folderFiles(cwd)
  const files = Object.create(null)
  // QA deliverables often live in ignored production/ directories.
  for (const f of new Set([...names, ...assigned])) {
    if (
      f.startsWith(root + '/') ||
      ['production/auto-game-in-sleep/state.json', 'production/auto-game-in-sleep/journal.md'].includes(
        f,
      )
    )
      continue
    const path = join(cwd, f)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    files[f] = !stat
      ? 'deleted'
      : stat.isSymbolicLink()
        ? 'link:' + readlinkSync(path)
        : stat.isFile()
          ? stat.mode + ':' + hash(path)
          : 'directory'
  }
  return { head, index: head ? git('diff', '--cached', '--raw', '--no-abbrev', head) : '', files }
}
export function changed(before, after) {
  requireThat(before.head === after.head && before.index === after.index, 'HEAD or staged files changed')
  return [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])]
    .filter((f) => before.files[f] !== after.files[f])
    .sort()
}

export function assignments(runId) {
  const jobs = []
  if (!existsSync(root)) return jobs
  for (const run of readdirSync(root, { withFileTypes: true })) {
    if (!run.isDirectory() || run.name.startsWith('.') || (runId && run.name !== runId)) continue
    for (const job of readdirSync(root + '/' + run.name, { withFileTypes: true })) {
      const path = root + '/' + run.name + '/' + job.name
      if (job.isDirectory() && existsSync(path + '/assignment.json'))
        jobs.push({
          path,
          ...json(path + '/assignment.json'),
          settled: existsSync(path + '/result.json'),
        })
    }
  }
  return jobs
}
export function withLock(action) {
  mkdirSync(root, { recursive: true })
  const lock = root + '/.reserve'
  const owner = root + '/.owner-' + randomUUID()
  writeFileSync(owner, JSON.stringify({ pid: process.pid, host: hostname() }), { flag: 'wx' })
  try {
    const deadline = Date.now() + 10000
    for (;;) {
      try {
        linkSync(owner, lock)
        break
      } catch (error) {
        if (error.code !== 'EEXIST' || Date.now() >= deadline) throw error
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
      }
    }
    try {
      return action()
    } finally {
      unlinkSync(lock)
    }
  } finally {
    unlinkSync(owner)
  }
}
// Called by the single resuming coordinator only. Normal dispatchers never steal a lock.
export function recoverLock() {
  const lock = root + '/.reserve'
  if (!lstatSync(lock, { throwIfNoEntry: false })?.isFile()) return
  const { pid, host } = json(lock)
  if (host !== hostname() || !Number.isSafeInteger(pid) || pid <= 0) return
  try {
    process.kill(pid, 0)
  } catch (e) {
    if (e.code === 'ESRCH') unlinkSync(lock)
  }
}
export function reserve(c, task, plan) {
  return withLock(() => {
    let before = snapshot(task.allowed_paths)
    const records = assignments()
    const active = records.filter((r) => !r.settled)
    const conflict = active.some(
      (r) => r.placement !== 'new-child' && (r.task.allowed_paths.length || task.allowed_paths.length),
    )
    let placement = task.workspace ?? 'current'
    if (placement === 'auto') placement = conflict && before.head ? 'new-child' : 'current'
    requireThat(!conflict || placement === 'new-child', 'Pending assignment on current workspace')
    requireThat(placement !== 'new-child' || before.head, 'New-child requires a Git baseline')
    if (placement === 'new-child') cleanInputs(task, before.head)
    if (plan.expert) {
      const used = records.filter((r) => r.plan.expert && r.task.run_id === task.run_id)
      requireThat(!used.some((r) => r.plan.expert.issue === plan.expert.issue), 'Issue already reserved')
      requireThat(used.length < plan.expert.limit, 'Run expert budget exhausted')
    }
    requireThat(
      active.length < c.orchestration.max_workers &&
        active.filter((r) => r.plan.agent === plan.agent).length < c.agents[plan.agent].max_workers,
      'No worker slots',
    )
    const path = jobDir(task)
    mkdirSync(runDir(task.run_id), { recursive: true })
    mkdirSync(path)
    // A fresh child starts clean at head, without the parent's unrelated edits.
    if (placement === 'new-child')
      before = {
        ...before,
        index: '',
        files: Object.fromEntries(task.allowed_paths.map((f) => [f, before.files[f]])),
      }
    const launchTitle = 'Game Studios ' + randomUUID()
    save(path + '/assignment.json', {
      reserved_at: new Date().toISOString(),
      task,
      plan,
      before,
      placement,
      launchTitle,
      ...(placement === 'new-child' ? { original: blobs(task.allowed_paths) } : {}),
    })
    return { path, placement, launchTitle, head: before.head }
  })
}

export function verdict(t, r, actual) {
  const reasons = []
  if (r.execution_status !== 'succeeded') reasons.push('Execution did not succeed')
  if (r.quality_verdict !== 'passed') reasons.push('Quality not passed')
  if (r.revision !== t.revision) reasons.push('Stale revision')
  if (!Array.isArray(r.blockers) || r.blockers.length) reasons.push('Missing or unresolved blockers')
  if (!Array.isArray(r.findings) || r.findings.length) reasons.push('Missing or unresolved findings')
  if (
    !Array.isArray(r.changed_files) ||
    JSON.stringify([...r.changed_files].sort()) !== JSON.stringify(actual)
  )
    reasons.push('Changed files do not match workspace')
  for (const file of actual) if (!t.allowed_paths.includes(file)) reasons.push('Out of scope: ' + file)
  if (t.allowed_paths.length && !actual.length) reasons.push('No changes for a write task')
  if (!Array.isArray(r.evidence) || !r.evidence.length) reasons.push('No evidence')
  else
    for (const file of r.evidence) {
      try {
        if (file.startsWith(root + '/'))
          requireThat(file.startsWith(jobDir(t) + '/evidence/'), 'Wrong evidence directory')
        readable(file, true)
      } catch {
        reasons.push('Missing evidence: ' + file)
      }
    }
  for (const ac of t.acceptance) {
    const checks = Array.isArray(r.checks) ? r.checks.filter((item) => item?.criterion === ac) : []
    if (
      checks.length !== 1 ||
      checks[0].passed !== true ||
      !Array.isArray(r.evidence) ||
      !r.evidence.includes(checks[0].evidence)
    )
      reasons.push('Unverified: ' + ac)
  }
  return { verdict: reasons.length ? 'BLOCKED' : 'PASS', reasons, actual }
}

export function settle(report) {
  const dir = jobDir(report)
  requireThat(!existsSync(dir + '/result.json'), 'Duplicate receipt')
  const { task, plan, before, placement, original } = json(dir + '/assignment.json')
  const receipt = json(
    dir + (existsSync(dir + '/recovered-receipt.json') ? '/recovered-receipt.json' : '/receipt.json'),
  )
  const result = receipt.result ?? receipt
  const dispatch = result.dispatchId ?? result.dispatch?.id ?? result.worker?.dispatchId
  const taskId = result.taskId ?? result.task?.id ?? result.worker?.taskId
  requireThat(
    receipt.ok !== false &&
      (!result.runId || result.runId === task.run_id) &&
      (!result.agent || result.agent === plan.agent) &&
      (!result.model || !plan.model || result.model === plan.model) &&
      id(report.dispatch_id) === dispatch &&
      id(report.task_id) === taskId &&
      report.story_id === task.story_id &&
      task.run_id === report.run_id &&
      task.job_id === report.job_id,
    'Receipt or assignment mismatch',
  )
  // A launch acknowledgement is not proof of completion. Legacy local fixtures
  // lack a terminal and mode; real Orca receipts must be reconciled first.
  if (result.terminal || result.mode)
    requireThat(
      existsSync(dir + '/worker-done.json'),
      'Missing worker_done. Run studio.mjs resume ' + task.run_id + ' after the worker reports.',
    )
  const cwd = placement === 'new-child' ? childPath(result.workspace, before.head) : '.'
  if (placement === 'new-child' && Array.isArray(report.evidence)) {
    const prefix = dir + '/evidence/'
    for (const file of report.evidence) {
      if (typeof file !== 'string' || !file.startsWith(prefix) || existsSync(file)) continue
      const suffix = file.slice(prefix.length)
      requireThat(
        suffix.split('/').every((s) => s && s !== '.' && s !== '..' && !s.includes('\\')),
        'Invalid evidence path',
      )
      const source = join(cwd, file)
      if (!existsSync(source)) continue
      requireThat(
        realpathSync(source).startsWith(resolve(cwd, prefix) + sep),
        'Evidence outside child job',
      )
      mkdirSync(dirname(file), { recursive: true })
      requireThat(
        realpathSync(dirname(file)) + sep === resolve(dirname(file)) + sep,
        'Unexpected evidence symlink',
      )
      writeFileSync(file, readFileSync(source), { flag: 'wx' })
    }
  }
  const actual = changed(before, snapshot(task.allowed_paths, cwd))
  const outcome = verdict(task, report, actual)
  if (existsSync(dir + '/worker-done.json')) {
    const message = json(dir + '/worker-done.json')
    const payload = message.payload
    const official = typeof payload === 'string' ? JSON.parse(payload) : payload
    requireThat(
      message.type === 'worker_done' &&
        message.run_id === task.run_id &&
        message.to_handle === 'run:' + task.run_id &&
        official?.taskId === taskId &&
        official.dispatchId === dispatch,
      'Worker report does not match dispatch',
    )
    const settings = official.workerSettings
    for (const actual of [settings?.runtime, settings?.configured]) {
      if (plan.model && actual?.model)
        requireThat(actual.model === plan.model, 'Worker model differs from assignment')
      if (plan.agent === 'antigravity' && actual?.effort)
        requireThat(actual.effort === 'medium', 'Worker effort differs from assignment')
    }
    if (official.outcome !== 'succeeded') {
      outcome.verdict = 'BLOCKED'
      outcome.reasons.push('Worker reported ' + official.outcome)
    }
  }
  if (
    task.gate_id &&
    !['APPROVE', 'READY', 'CONCERNS', 'REJECT', 'NOT READY'].includes(report.gate_verdict)
  ) {
    outcome.verdict = 'BLOCKED'
    outcome.reasons.push('Missing director verdict')
  } else if (task.gate_id && ['CONCERNS', 'REJECT', 'NOT READY'].includes(report.gate_verdict)) {
    outcome.verdict = 'BLOCKED'
    outcome.reasons.push('Director verdict: ' + report.gate_verdict)
  }
  let delivery
  if (placement === 'new-child' && actual.length && outcome.verdict === 'PASS') {
    const patch = binaryPatch(cwd, before.head, actual)
    writeFileSync(dir + '/delivery.patch', patch)
    delivery = {
      sha256: digest(patch),
      before: Object.fromEntries(actual.map((f) => [f, original[f]])),
      after: blobs(actual, cwd),
    }
  }
  save(dir + '/result.json', { settled_at: new Date().toISOString(), report, outcome, delivery })
  return outcome
}

// A coordinator can run this again after a crash between applying and recording.
export function integrate(task) {
  return withLock(() => {
    const dir = jobDir(task)
    const marker = dir + '/integrated.json'
    if (existsSync(marker)) return json(marker)
    requireThat(
      !assignments().some((r) => !r.settled && r.placement !== 'new-child'),
      'Shared workspace in use',
    )
    const { delivery, outcome } = json(dir + '/result.json')
    requireThat(delivery && outcome.verdict === 'PASS', 'No validated patch')
    const patch = readFileSync(dir + '/delivery.patch')
    requireThat(digest(patch) === delivery.sha256, 'Patch checksum mismatch')
    const current = () => JSON.stringify(blobs(outcome.actual))
    if (current() !== JSON.stringify(delivery.after)) {
      if (current() !== JSON.stringify(delivery.before)) {
        const reason = 'Integration conflict: target changed since dispatch'
        const record = dir + '/integration-conflict.json'
        if (!existsSync(record)) save(record, { reason, files: outcome.actual })
        throw Error(reason)
      }
      gitAt('.', ['apply', '--check', '--binary', '-'], {}, patch)
      gitAt('.', ['apply', '--binary', '-'], {}, patch)
    }
    requireThat(
      current() === JSON.stringify(delivery.after),
      'Integration contents differ from reviewed patch',
    )
    const result = { status: 'integrated', sha256: delivery.sha256, files: outcome.actual }
    save(marker, result)
    return result
  })
}
