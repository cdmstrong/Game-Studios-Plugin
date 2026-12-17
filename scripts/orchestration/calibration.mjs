import { json } from './ledger.mjs'
import { id, readable, requireThat } from './router.mjs'

const sum = (values) => values.reduce((a, b) => a + b, 0)
const round = (n) => Number(n.toFixed(3))
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return round((sorted[middle] + sorted[sorted.length - 1 - middle]) / 2)
}

const counts = ['conflicts', 'rework', 'interventions']
const meters = ['input_tokens', 'output_tokens', 'cost_usd']
const nonempty = (s) => typeof s === 'string' && s.trim().length > 0

function measure(sample, seen) {
  const { run_id, story_id, baseline, acceptance, builds, elapsed_ms, usage } = sample
  id(story_id)
  requireThat(!seen.has(id(run_id)), 'Duplicate run: ' + run_id)
  seen.add(run_id)
  requireThat(nonempty(baseline), 'Missing baseline')
  requireThat(
    Array.isArray(acceptance) &&
      acceptance.length &&
      acceptance.every(nonempty) &&
      new Set(acceptance).size === acceptance.length,
    'Invalid acceptance cases',
  )
  requireThat(Number.isFinite(elapsed_ms) && elapsed_ms > 0, 'Invalid elapsed_ms')
  for (const key of counts)
    requireThat(Number.isSafeInteger(sample[key]) && sample[key] >= 0, 'Invalid ' + key)
  requireThat(
    usage === null ||
      (usage &&
        typeof usage === 'object' &&
        !Array.isArray(usage) &&
        Object.keys(usage).every((key) => meters.includes(key))),
    'Invalid usage',
  )
  for (const key of meters) {
    const value = usage?.[key]
    if (value != null)
      requireThat(
        value >= 0 && (key === 'cost_usd' ? Number.isFinite(value) : Number.isSafeInteger(value)),
        'Invalid ' + key,
      )
  }
  requireThat(Array.isArray(builds) && builds.length, 'Missing builds')
  const revisions = new Set()
  const results = builds.map(({ revision, evidence }) => {
    requireThat(nonempty(revision) && !revisions.has(revision), 'Missing or duplicate revision')
    revisions.add(revision)
    const record = json(readable(evidence, true))
    requireThat(
      record.run_id === run_id &&
        record.kind === sample.kind &&
        record.mode === sample.mode &&
        record.revision === revision &&
        record.baseline === baseline &&
        record.story_id === story_id,
      'Stale or unrelated evidence: ' + evidence,
    )
    const { built, checks } = record
    requireThat(typeof built === 'boolean', 'Missing build result')
    let playtest = null
    if (checks !== null) {
      requireThat(
        built &&
          Array.isArray(checks) &&
          checks.length === acceptance.length &&
          checks.every((c, i) => c?.criterion === acceptance[i] && typeof c.passed === 'boolean'),
        'Incomplete or inconsistent playtest: ' + evidence,
      )
      playtest = checks.every((c) => c.passed)
    }
    return { built, playtest, build: record.build, qa: record.qa }
  })
  return { ...sample, builds: results }
}

// Optional timings let a replay distinguish work from ledger/validation overhead.
function stageTimings(runs) {
  const timings = {}
  for (const stage of ['build', 'qa']) {
    const rows = runs.flatMap((run) => run.builds.map((b) => b[stage])).filter(Boolean)
    if (!rows.length) continue
    for (const row of rows)
      requireThat(
        nonempty(row.agent) &&
          Number.isFinite(row.operation_ms) &&
          row.operation_ms >= 0 &&
          Number.isFinite(row.elapsed_ms) &&
          row.elapsed_ms >= row.operation_ms,
        'Invalid ' + stage + ' timing',
      )
    timings[stage] = {
      samples: rows.length,
      routes: [...new Set(rows.map((r) => r.agent))],
      median_operation_ms: median(rows.map((r) => r.operation_ms)),
      median_elapsed_ms: median(rows.map((r) => r.elapsed_ms)),
      median_overhead_ms: median(rows.map((r) => r.elapsed_ms - r.operation_ms)),
    }
  }
  return timings
}

function summarize(runs) {
  const total = (key) => sum(runs.map((r) => r[key]))
  const passed = (fn) => runs.filter(fn).length
  const usage = {}
  for (const key of meters) {
    const values = runs.map((r) => r.usage?.[key]).filter((v) => v != null)
    usage[key] = { reported_runs: values.length, reported_total: values.length ? sum(values) : null }
  }
  const playtest = (index) => ({
    passed: passed((r) => r.builds.at(index).playtest === true),
    failed: passed((r) => r.builds.at(index).playtest === false),
    unverified: passed((r) => r.builds.at(index).playtest === null),
  })
  const first = passed((r) => r.builds[0].built)
  return {
    runs: runs.length,
    median_ms: median(runs.map((r) => r.elapsed_ms)),
    total_ms: round(total('elapsed_ms')),
    usage,
    first_build_passes: first,
    first_build_pass_rate: first / runs.length,
    ...Object.fromEntries(counts.map((key) => [key, total(key)])),
    first_playtest: playtest(0),
    final_playtest: playtest(-1),
    stages: stageTimings(runs),
  }
}

// Pair by construction. Never pool live runs with a replay or different workloads.
export function calibrate({ kind, pairs }) {
  requireThat(['live', 'replay'].includes(kind), 'Specify live or replay')
  requireThat(Array.isArray(pairs) && pairs.length, 'Missing native/hybrid pairs')
  const seen = new Set()
  const runs = { native: [], hybrid: [] }
  let workload
  const comparisons = pairs.map((pair) => {
    for (const mode of ['native', 'hybrid']) {
      const sample = pair?.[mode]
      requireThat(sample?.mode === mode && sample.kind === kind, 'Expected ' + kind + ' ' + mode)
      const key = JSON.stringify([sample.story_id, sample.baseline, sample.acceptance])
      workload ??= key
      requireThat(key === workload, 'Story, baseline or acceptance mismatch')
      runs[mode].push(measure(sample, seen))
    }
    const { native, hybrid } = pair
    return {
      native: native.run_id,
      hybrid: hybrid.run_id,
      hybrid_minus_native_ms: round(hybrid.elapsed_ms - native.elapsed_ms),
    }
  })
  const { story_id, baseline, acceptance } = runs.native[0]
  return {
    kind,
    story_id,
    baseline,
    acceptance,
    native: summarize(runs.native),
    hybrid: summarize(runs.hybrid),
    median_paired_delta_ms: median(comparisons.map((p) => p.hybrid_minus_native_ms)),
    comparisons,
  }
}
