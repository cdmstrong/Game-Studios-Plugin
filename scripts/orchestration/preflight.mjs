// Node 18+. The registry and project file use the JSON subset of YAML 1.2.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const defaults = JSON.parse(
  readFileSync(new URL('../../docs/registry/agent-routing.yaml', import.meta.url)),
)
export const configPath = '.studio/orchestration.yaml'
export function config() {
  if (!existsSync(configPath)) return { orchestration: { backend: 'native' } }
  const c = JSON.parse(readFileSync(configPath))
  if (c.version !== 1 || !['native', 'hybrid', 'orca'].includes(c.orchestration.backend))
    throw Error('Unsupported .studio/orchestration.yaml version or backend')
  return c
}

export function executable(env = process.env, platform = process.platform) {
  return (
    env.ORCA_CLI_COMMAND ||
    (env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : platform === 'linux' ? 'orca-ide' : 'orca')
  )
}
export function readOrca(...args) {
  let out
  try {
    out = execFileSync(executable(), args, {
      encoding: 'utf8',
      timeout: 45000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    if (error.stdout) error.message += '\n' + error.stdout
    throw error
  }
  if (!args.includes('--json')) return out
  const response = JSON.parse(out)
  if (!response.ok) throw Error(JSON.stringify(response.error))
  return response.result
}

export function catalog(agent) {
  const result = readOrca('agent', 'models', '--environment', 'local', '--agent', agent, '--json')
  if (result.agent !== agent || !Array.isArray(result.models)) throw Error('Unexpected model catalog')
  return result.models
}
export function deepseekIds(models) {
  return models
    .filter(
      (m) =>
        /(?:^|[:/])deepseek[-.\w]+(?:\[1m\])?$/i.test(m.id) &&
        (!m.resolvedModel || m.resolvedModel === m.id),
    )
    .map((m) => m.id)
}
export function discover() {
  const guide = readOrca('skills', 'get', 'orchestration')
  if (!guide.includes('worker-start')) throw Error('Missing Orca orchestration guide')
  return readOrca('agent', 'installed', '--environment', 'local', '--json').agents.map((a) => a.id)
}

export function inspect(catalogs = {}) {
  const installed = discover()
  const hosts = {}
  for (const agent of Object.keys(defaults.agents)) {
    const host = (hosts[agent] = {
      installed: installed.includes(agent),
      launch: 'untested',
      callback: 'untested',
    })
    if (!host.installed || agent === 'codex') continue
    try {
      const models = (catalogs[agent] = catalog(agent))
      host.models =
        agent === 'claude'
          ? deepseekIds(models)
          : models.filter((m) => m.efforts?.some((e) => e.value === 'medium')).map((m) => m.id)
    } catch (error) {
      host.error = error.message
    }
  }
  let gitRoot = null
  try {
    gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim()
  } catch {}
  return { executable: executable(), gitRoot, hosts }
}
function main(action) {
  if (action === '--backend') return config().orchestration.backend
  if (!['--init', '--check'].includes(action)) throw Error('Use --check, --init or --backend')
  const info = inspect()
  if (action === '--init' && !existsSync(configPath)) {
    const c = structuredClone(defaults)
    const ids = info.hosts.claude.models ?? []
    c.agents.claude.model_id =
      ids.find((id) => /:deepseek-v4\.1-flash$/i.test(id)) ?? (ids.length === 1 ? ids[0] : null)
    mkdirSync('.studio', { recursive: true })
    writeFileSync(configPath, JSON.stringify(c, null, 2) + '\n', { flag: 'wx' })
    info.created = configPath
  }
  return { ...info, backend: config().orchestration.backend }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(main(process.argv[2] ?? '--check'), null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
