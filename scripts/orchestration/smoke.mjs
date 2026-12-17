// Explicit live integration check. No project config writes, no expert fallback.
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config, defaults, inspect, executable, readOrca } from './preflight.mjs'
import { modelArgs, requireThat } from './router.mjs'

async function start(plan, dir, run) {
  const name = dir + '/' + plan.agent
  const nonce = randomUUID().slice(0, 8)
  const file = fileURLToPath(new URL('../../plugin.json', import.meta.url))
  const body = [
    'Read-only Game Studios P0 integration smoke test. Do not edit files, run tests, start workers or change any settings.',
    'Read only the name and version in ' + file + '.',
    'Follow your Orca worker preamble. In worker_done report the name, version and nonce ' + nonce + '.',
    'Placement: this machine (local), local plugin integration test.',
  ].join('\n')
  writeFileSync(name + '.md', body, { flag: 'wx' })
  const args = [
    'orchestration',
    'worker-start',
    '--environment',
    'local',
    '--worktree',
    'current',
    '--run',
    run,
    '--agent',
    plan.agent,
    ...plan.flags,
    '--spec-file',
    resolve(name + '.md'),
    '--json',
  ]
  const child = spawn(executable(), args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = '',
    stderr = ''
  child.stdout.setEncoding('utf8').on('data', (s) => (stdout += s))
  child.stderr.setEncoding('utf8').on('data', (s) => (stderr += s))
  child.on('error', (e) => (stderr += e.message))
  const status = await new Promise((done) => child.on('close', done))
  writeFileSync(name + '.json', stdout, { flag: 'wx' })
  writeFileSync(name + '.err', stderr, { flag: 'wx' })
  console.log({ agent: plan.agent, nonce, status }, stdout, stderr)
  if (status !== 0 || !stdout) process.exitCode = 1
}

async function smoke() {
  const c = config()
  const cfg = c.orchestration.backend === 'native' ? defaults : c
  const catalogs = {}
  const { hosts } = inspect(catalogs)
  const workspace = readOrca('worktree', 'current', '--environment', 'local', '--json').worktree
  requireThat(workspace.path === process.cwd(), 'Orca current workspace mismatch')
  const ids = hosts.claude.models ?? []
  const deepseek =
    cfg.agents.claude.model_id ??
    ids.find((v) => /:deepseek-v4\.1-flash$/i.test(v)) ??
    (ids.length === 1 ? ids[0] : null)
  const plans = [
    { agent: 'claude', model: deepseek },
    { agent: 'codex' },
    { agent: 'antigravity', model: 'gemini-4-neon' },
  ]
  for (const plan of plans) {
    const host = hosts[plan.agent]
    requireThat(host.installed && cfg.agents[plan.agent].enabled, 'Unavailable: ' + plan.agent)
    plan.flags = modelArgs(plan, catalogs[plan.agent] ?? [])
  }
  const metadata = JSON.parse(readFileSync(new URL('../../plugin.json', import.meta.url)))
  const dir = 'production/orchestration/smoke-' + randomUUID()
  mkdirSync(dir, { recursive: true })
  console.log({ dir, expected: [metadata.name, metadata.version] })
  const run = readOrca(
    'orchestration',
    'run-create',
    '--environment',
    'local',
    '--objective',
    'Game Studios P0 read-only smoke',
    '--json',
  )
  writeFileSync(dir + '/run.json', JSON.stringify(run), { flag: 'wx' })
  const runId = run.runId ?? run.run?.id ?? run.id
  requireThat(typeof runId === 'string' && runId.length > 0, 'Check the run receipt in ' + dir)
  console.log({ runId })
  await Promise.all(plans.map((plan) => start(plan, dir, runId)))
}
smoke().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
