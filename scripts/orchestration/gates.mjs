import { existsSync, readFileSync } from 'node:fs'
const roles = {
  CD: 'creative-director',
  TD: 'technical-director',
  PR: 'producer',
  AD: 'art-director',
  LP: 'lead-programmer',
  QL: 'qa-lead',
  ND: 'narrative-director',
}
export function gatePolicy(t, c) {
  if (!t.gate_id) return null
  const guide = readFileSync(new URL('../../docs/director-gates.md', import.meta.url), 'utf8')
  const section = guide
    .split(/^### /m)
    .slice(1)
    .find((s) => s.startsWith(t.gate_id + ' — '))
  if (!section) throw Error('Unknown director gate: ' + t.gate_id)
  const role = roles[t.gate_id.split('-')[0]]
  if (t.role !== role) throw Error('Gate requires ' + role)
  const mode =
    t.review_mode ??
    (existsSync('production/review-mode.txt')
      ? readFileSync('production/review-mode.txt', 'utf8').trim()
      : 'lean')
  if (!['full', 'lean', 'solo'].includes(mode)) throw Error('Unknown review mode')
  if (mode === 'solo' || (mode === 'lean' && !t.gate_id.endsWith('-PHASE-GATE')))
    return { skip: true, mode }
  if (t.allowed_paths.length || (t.task_type && t.task_type !== 'standard'))
    throw Error('Director gate requires a read-only standard task')
  if (
    !Array.isArray(t.implementers) ||
    !t.implementers.length ||
    !t.implementers.every((host) => Object.hasOwn(c.agents, host))
  )
    throw Error('Independent review gap: identify implementers')
  const preferred =
    c.routing.roles[role] ??
    (['technical-director', 'lead-programmer'].includes(role) ? 'codex' : 'antigravity')
  const agent = [preferred, 'antigravity', 'codex'].find(
    (host) =>
      ['antigravity', 'codex'].includes(host) &&
      c.agents[host]?.enabled &&
      !t.implementers.includes(host),
  )
  if (!agent) throw Error('Independent review gap for ' + t.gate_id)
  return { mode, agent, brief: section.split(/^## /m)[0].trim() }
}
