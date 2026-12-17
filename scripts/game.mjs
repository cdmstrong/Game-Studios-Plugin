import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { json, save, read, write, templates } from './config.mjs';

export function template() {
    const id = json('hgf_lock.json')?.template;
    if (!templates.includes(id)) throw Error('Run from an HGF game root with hgf_lock.json');
    return id;
}
export async function server(plugins = []) {
    const project = createRequire(path.resolve('package.json'));
    const vite = await import(
        pathToFileURL(path.join(path.dirname(project.resolve('vite/package.json')), 'dist/node/index.js'))
    );
    return vite.createServer({
        root: process.cwd(),
        logLevel: 'error',
        plugins,
        server: { host: '127.0.0.1', port: 0, open: false, strictPort: false },
    });
}
const base = 'tests/studio/replay.json';
const fixtures = {
    ui_flat: ['tycoon', 'TycoonState', { type: 'buy', payload: { id: 'apple', amount: 3 } }],
    text_idle: ['mayor', 'MayorState', { type: 'enact', payload: { id: 'tax_cut' } }],
    three_ui: ['shop', 'ShopState', { type: 'buy', payload: { id: 'bread', amount: 3 } }],
    three_wave: ['highway', 'HighwayState', { type: 'begin-game' }],
};
export async function replay(record = false) {
    const id = template();
    const [domain, klass, first] = fixtures[id];
    const fixture = json('tests/studio/input.json') ?? {
        domain,
        klass,
        seed: 42,
        actions: [first, { steps: 5 }],
    };
    if (
        !fixture.domain ||
        !/^[\w-]+$/.test(fixture.domain) ||
        !Number.isInteger(fixture.seed) ||
        !fixture.actions?.length
    )
        throw Error('Invalid replay fixture');
    const vite = await server();
    try {
        const { GameRuntime } = await vite.ssrLoadModule('/src/framework/hgf/app/game-runtime.ts');
        const mod = await vite.ssrLoadModule('/src/game/domain/' + fixture.domain + '-state.ts');
        const { BALANCE } = await vite.ssrLoadModule('/src/game/data/game-data.ts');
        function simulate() {
            let seed = fixture.seed;
            const random = Math.random,
                now = Date.now;
            try {
                Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
                Date.now = () => 1700000000000;
                const runtime = new GameRuntime({
                    state: new mod[fixture.klass](),
                    toSnapshot: (s) => s.toSnapshot(),
                    clock: { secondsPerStep: BALANCE.tickSeconds ?? BALANCE.secondsPerMonth ?? 1 },
                });
                return fixture.actions.map((action) => {
                    if (Number.isInteger(action.steps) && action.steps >= 0) runtime.runSteps(action.steps);
                    else if (!runtime.dispatch(action).ok)
                        throw Error('Rejected replay input: ' + JSON.stringify(action));
                    return JSON.parse(JSON.stringify(runtime.getSnapshot()));
                });
            } finally {
                Math.random = random;
                Date.now = now;
            }
        }
        const result = { template: id, fixture, frames: simulate() };
        if (!isDeepStrictEqual(result.frames, simulate()))
            throw Error('Non-deterministic replay; inspect project clock and RNG');
        if (record) {
            if (!fs.existsSync('tests/studio/input.json')) save('tests/studio/input.json', fixture);
            save(base, result);
            return 'RECORDED';
        }
        if (!fs.existsSync(base)) return 'NOT_ASSESSED';
        if (!isDeepStrictEqual(json(base), result)) {
            save('production/qa/replay-actual.json', result);
            throw Error('Replay changed. Compare ' + base + ' with production/qa/replay-actual.json');
        }
        return 'PASS';
    } finally {
        await vite.close();
    }
}

// Only numeric literals in the top-level BALANCE table. Expressions and nested fields stay untouched.
export function balance(values = {}) {
    const file = 'src/game/data/' + (template() === 'three_wave' ? 'balance-core' : 'balance') + '.ts';
    const source = read(file),
        knobs = {};
    const updated = source.replace(/^export const BALANCE = \{[\s\S]*?^\}/m, (block) =>
        block.replace(/^(    )(\w+): +(-?\d+(?:\.\d+)?),[ \t]*$/gm, (line, indent, key, n) => {
            if (Number(n) <= 0) return line;
            const val = Number(n);
            knobs[key] = {
                val,
                min: val / 4,
                max: val * 3,
                step: Number.isInteger(val) ? 1 : 10 ** -n.split('.')[1].length,
            };
            if (!Object.hasOwn(values, key)) return line;
            const v = values[key];
            if (
                !Number.isFinite(v) ||
                v < knobs[key].min ||
                v > knobs[key].max ||
                (Number.isInteger(val) && !Number.isInteger(v))
            )
                throw Error('Out of range: ' + key);
            return indent + key + ': ' + v + ',';
        }),
    );
    if (!Object.keys(knobs).length || Object.keys(values).some((k) => !Object.hasOwn(knobs, k)))
        throw Error('No matching BALANCE fields');
    return { file, updated, knobs };
}
export function applyTune(file) {
    const values = json(file);
    if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length)
        throw Error('Expected a JSON map of values');
    const result = balance(values);
    write(result.file, result.updated);
    return { changed: Object.keys(values) };
}
// Sent only by the dedicated local Vite session, never copied into a project or a build.
function panel(knobs) {
    if (!new URLSearchParams(location.search).has('tune')) return;
    const storageKey = 'studio:' + location.pathname;
    const values = JSON.parse(sessionStorage.getItem(storageKey) || '{}');
    const valid = {};
    for (const [k, { min, max, step }] of Object.entries(knobs)) {
        if (
            Number.isFinite(values[k]) &&
            values[k] >= min &&
            values[k] <= max &&
            (step !== 1 || Number.isInteger(values[k]))
        )
            valid[k] = values[k];
    }
    window.__studioTune = valid;
    window.addEventListener('DOMContentLoaded', () => {
        const root = document.body
            .appendChild(document.createElement('aside'))
            .attachShadow({ mode: 'open' });
        root.innerHTML =
            '<style>details{position:fixed;z-index:2147483647;right:8px;top:8px;padding:12px;background:#11202efa;color:white;font:14px/1.6 system-ui;max-height:78vh;overflow:auto;border-radius:12px}label,input{display:block}input{width:100%;accent-color:#72e5b3}button,summary{cursor:pointer}button{margin:10px 5px 0 0;padding:6px}</style><details open><summary>数值预览 · 仅本机</summary><main></main><button>应用并重载</button><button>恢复</button><button>导出改动</button></details>';
        const pending = { ...valid };
        for (const [key, { min, max, step, val }] of Object.entries(knobs)) {
            const row = root.querySelector('main').appendChild(document.createElement('label'));
            const name = row.appendChild(document.createElement('span'));
            const input = row.appendChild(document.createElement('input'));
            Object.assign(input, {
                type: 'range',
                min: Math.ceil(min / step) * step,
                max,
                step,
                value: valid[key] ?? val,
            });
            input.oninput = () => {
                name.textContent = key + '  ' + input.value;
                if (+input.value === val) delete pending[key];
                else pending[key] = +input.value;
            };
            input.oninput();
        }
        const [apply, reset, download] = root.querySelectorAll('button');
        apply.onclick = () => {
            sessionStorage.setItem(storageKey, JSON.stringify(pending));
            location.reload();
        };
        reset.onclick = () => {
            sessionStorage.removeItem(storageKey);
            location.reload();
        };
        download.onclick = () => {
            const link = document.createElement('a');
            link.href =
                'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(pending, null, 2));
            link.download = 'tuning.json';
            link.click();
        };
    });
}
export async function tune() {
    const { file, knobs } = balance();
    const vite = await server([
        {
            name: 'studio-tune',
            enforce: 'pre',
            transformIndexHtml() {
                return [
                    {
                        tag: 'script',
                        injectTo: 'head-prepend',
                        children: '(' + panel.toString() + ')(' + JSON.stringify(knobs) + ')',
                    },
                ];
            },
            transform(code, id) {
                if (path.resolve(id) !== path.resolve(file)) return;
                return code.replace(
                    /^(export const BALANCE = \{[\s\S]*?)^\}/m,
                    '$1    ...globalThis.__studioTune,\n}',
                );
            },
        },
    ]);
    await vite.listen();
    console.log(vite.resolvedUrls.local[0] + '?tune');
}
