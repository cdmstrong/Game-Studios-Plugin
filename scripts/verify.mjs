import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { server, template, replay } from './game.mjs';
import { json, save } from './config.mjs';

const reportPath = 'production/qa/studio-verify.json';
const engine = fileURLToPath(new URL('../engines/hgf-web/', import.meta.url));
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function files(dir) {
    if (!fs.existsSync(dir)) return [];
    if (fs.lstatSync(dir).isSymbolicLink()) return [];
    if (fs.statSync(dir).isFile()) return [dir];
    return fs.readdirSync(dir).flatMap((f) => files(path.join(dir, f)));
}
function inputs() {
    return [
        'src',
        'tests',
        'public',
        'scripts',
        'index.html',
        'package.json',
        'package-lock.json',
        'hgf_lock.json',
        'vite.config.ts',
        'tsconfig.json',
        'tsconfig.base.json',
        'design/game-brief.md',
    ].flatMap(files);
}
const stamp = (list) => Object.fromEntries(list.map((f) => [f, hash(f)]));
function changed(a, b) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]);
}
export function evidence() {
    const report = json(reportPath);
    if (!report || report.status !== 'PASS') return { status: report?.status ?? 'NOT_ASSESSED' };
    if (
        !report.finished ||
        !report.files ||
        !Object.keys(report.screenshots ?? {}).length ||
        report.browser !== 'PASS' ||
        report.build !== 'PASS'
    )
        return { status: 'NOT_ASSESSED' };
    const stale = changed(report.files, stamp(inputs()));
    const shots = stamp(files('shots').filter((f) => f.endsWith('.png')));
    for (const [f, h] of Object.entries(report.screenshots)) if (shots[f] !== h) stale.push(f);
    return {
        status: stale.length ? 'STALE' : 'PASS',
        stale,
        replay: report.replay,
        unit: report.unit,
        touch: report.touch,
        finished: report.finished,
    };
}
function run(args, env = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, args, {
            env: { ...process.env, ...env },
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        let out = '';
        child.stdout.setEncoding('utf8').on('data', (s) => {
            out += s;
            process.stderr.write(s);
        });
        child.on('error', reject);
        child.on('close', (code) => (code === 0 ? resolve(out) : reject(Error(args[0] + ' exited ' + code))));
    });
}
export async function verify() {
    const id = template();
    const na = 'NOT_ASSESSED';
    const report = {
        status: 'RUNNING',
        template: id,
        started: new Date().toISOString(),
        architecture: na,
        build: na,
        unit: na,
        browser: na,
        replay: na,
        touch: na,
        visual: na,
        checks: [],
        screenshots: {},
    };
    save(reportPath, report);
    let step;
    try {
        report.files = stamp(inputs());
        step = 'architecture';
        await run([path.join(engine, 'tools/validate-architecture.mjs'), process.cwd()]);
        report.architecture = 'PASS';
        step = 'build';
        await run(['node_modules/typescript/bin/tsc', '--noEmit']);
        await run(['node_modules/vite/bin/vite.js', 'build']);
        report.build = 'PASS';
        if (files('tests/unit').some((f) => f.endsWith('.test.ts'))) {
            step = 'unit';
            const bin = 'node_modules/vitest/vitest.mjs';
            await run([fs.existsSync(bin) ? bin : path.join(engine, bin), 'run', 'tests/unit']);
            report.unit = 'PASS';
        }
        step = 'replay';
        report.replay = await replay();
        step = 'browser';
        const vite = await server();
        try {
            await vite.listen();
            const url = vite.resolvedUrls.local[0];
            const env = { MAYOR_URL: url, UI_FLAT_URL: url, THREE_UI_URL: url, THREE_WAVE_URL: url };
            const before = new Map(files('shots').map((f) => [f, fs.statSync(f).mtimeMs]));
            for (const f of [
                'scripts/verify.cjs',
                ...(id === 'ui_flat' ? ['scripts/verify-save.cjs'] : []),
            ]) {
                const output = await run([f], env);
                const line = output.split('\n').find((l) => l.startsWith('STUDIO_VERIFY '));
                if (!line)
                    throw Error(
                        'Missing browser error counters in ' +
                            f +
                            '. Update the verifier, preserving game assertions.',
                    );
                const counters = JSON.parse(line.slice(14));
                if (
                    !(counters.checks > 0) ||
                    counters.failed !== 0 ||
                    counters.pageErrors !== 0 ||
                    counters.consoleErrors !== 0
                )
                    throw Error('Invalid or failed checks in ' + f);
                report.checks.push({ file: f, ...counters });
                if (counters.touch === true) report.touch = 'PASS';
            }
            const fresh = files('shots').filter(
                (f) => f.endsWith('.png') && fs.statSync(f).size && fs.statSync(f).mtimeMs !== before.get(f),
            );
            if (!fresh.length) throw Error('No new screenshot');
            report.screenshots = stamp(fresh);
            report.browser = 'PASS';
        } finally {
            await vite.close();
        }
        step = 'inputs';
        if (changed(report.files, stamp(inputs())).length) throw Error('Project changed during verification');
        report.status = 'PASS';
    } catch (error) {
        if (step) report[step] = 'FAIL';
        report.status = 'FAIL';
        report.error = error.message;
        process.exitCode = 1;
    }
    report.finished = new Date().toISOString();
    save(reportPath, report);
    const { files: ignored, ...summary } = report;
    return summary;
}
