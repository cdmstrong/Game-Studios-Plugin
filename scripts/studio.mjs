#!/usr/bin/env node
import fs from 'node:fs';
import { inspectTarget } from '../engines/hgf-web/tools/scaffold.mjs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { edit, resolve, save, templates } from './config.mjs';
import { state, stories, section, snapshot } from './workflow.mjs';
import { verify, evidence } from './verify.mjs';
import { replay, tune, applyTune } from './game.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [cmd, ...args] = process.argv.slice(2);
const preview = cmd === 'new' && ['--check', '--dry-run'].includes(args.at(-1));
const [a, b, c, mode = 'quick', automation = 'interactive'] = preview ? args.slice(0, -1) : args;
function create() {
    if (
        args.length > (preview ? 6 : 5) ||
        !templates.includes(a) ||
        !b ||
        !c?.trim() ||
        !['quick', 'standard', 'studio'].includes(mode) ||
        !['interactive', 'guided', 'autonomous'].includes(automation)
    )
        throw Error('Expected new TEMPLATE DIRECTORY TITLE [MODE] [AUTOMATION] [--check]');
    const target = path.resolve(b);
    if (target === path.resolve(root) || target.startsWith(root))
        throw Error('Use a directory outside the plugin');
    const opts = { stdio: ['ignore', 2, 2] };
    const init = path.join(root, 'skills/game-studios-init/scripts/init_workspace.sh');
    const kind = inspectTarget(target, a);
    const reuse = kind === 'hgf' || kind === 'project';
    const configured = fs.existsSync(path.join(target, 'project.yaml'));
    const legacy = ['production/stage.txt', 'production/review-mode.txt'].some((f) =>
        fs.existsSync(path.join(target, f)),
    );
    execFileSync('bash', [init, target, '--check'], { stdio: ['ignore', preview ? 2 : 'ignore', 2] });
    if (kind !== 'empty') {
        process.chdir(target);
        const current = resolve();
        if (
            !reuse &&
            current.engine &&
            (current.engine.name !== 'hgf-web' || (current.engine.template && current.engine.template !== a))
        )
            throw Error('Requested template conflicts with existing engine settings; use game-studios-init');
    }
    if (!reuse) {
        execFileSync(
            process.execPath,
            [
                path.join(root, 'engines/hgf-web/tools/new-game.mjs'),
                '--template',
                a,
                '--out',
                target,
                '--name',
                c,
                '--no-git',
                ...(preview ? ['--check'] : []),
            ],
            opts,
        );
    }
    if (preview) return { dryRun: true, target, reused: reuse, willCreateTemplate: !reuse };
    process.chdir(target);
    execFileSync('bash', [init, target], { ...opts, env: { ...process.env, STUDIO_DEFER_CONFIG: '1' } });
    if (configured || reuse || legacy) {
        const saved = configured ? { file: 'project.yaml', config: resolve() } : edit([], { migrate: true });
        return { ...saved, reused: reuse, templateCreated: !reuse };
    }
    const saved = edit([
        'project.name=' + c,
        'workflow.mode=' + mode,
        'workflow.automation=' + automation,
        'project.stage=' + (mode === 'quick' ? 'Prototype' : 'Concept'),
    ]);
    return { ...saved, reused: false, templateCreated: true };
}
async function main() {
    switch (cmd) {
        case 'new':
            return create();
        case 'summary': {
            const {
                config: { workflow, project },
                next,
                pending,
            } = state();
            return (
                workflow.mode +
                '/' +
                workflow.automation +
                ' · review ' +
                workflow.review +
                ' · ' +
                project.stage +
                ' · ' +
                (pending ?? 'review') +
                ' → ' +
                next +
                ' · follow docs/workflow-modes.md'
            );
        }
        case 'config':
            return resolve();
        case 'migrate':
            if (args.some((x) => x !== '--apply')) throw Error('Use migrate [--apply]');
            return edit([], { dry: !args.includes('--apply'), migrate: true });
        case 'set':
            if (!args.some((x) => x.includes('='))) throw Error('Expected key=value');
            return edit(
                args.filter((x) => !['--local', '--dry-run'].includes(x)),
                { local: args.includes('--local'), dry: args.includes('--dry-run') },
            );
        case 'state':
        case 'artifact-check':
            return state();
        case 'story-status':
            return stories();
        case 'read-section':
            return section(a, b);
        case 'verify-game':
            return verify();
        case 'evidence-check': {
            const result = evidence();
            if (result.status !== 'PASS') process.exitCode = 1;
            return result;
        }
        case 'replay': {
            if (args.length && (a !== '--record' || args.length !== 1))
                throw Error('Expected replay [--record]');
            const status = await replay(a === '--record');
            if (status === 'NOT_ASSESSED') process.exitCode = 1;
            return { status };
        }
        case 'tune':
            return tune();
        case 'apply-tune':
            return applyTune(a);
        case 'snapshot':
            return snapshot(a);
        case 'restore':
            if (!b) throw Error('Expected restore NAME NEW_DIRECTORY');
            return snapshot(a, b);
        case 'checkpoint': {
            if (!a || !b || !fs.statSync(b).isFile() || !fs.statSync(b).size)
                throw Error('Expected checkpoint STEP EVIDENCE_FILE');
            const item = {
                mode: resolve().workflow.mode,
                step: a,
                evidence: b,
                at: new Date().toISOString(),
            };
            save('production/studio-checkpoint.json', item);
            return item;
        }
        case '--help':
        case undefined:
            return 'new TEMPLATE DIR TITLE [MODE] [AUTOMATION] [--check] | config | summary | migrate [--apply] | set [--local] [--dry-run] KEY=VALUE... | state | artifact-check | story-status | read-section FILE HEADING | verify-game | evidence-check | replay [--record] | tune | apply-tune FILE | snapshot NAME | restore NAME NEW_DIR | checkpoint STEP FILE';
        default:
            throw Error('Unknown command. See --help');
    }
}
try {
    const result = await main();
    if (result !== undefined)
        console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
} catch (err) {
    console.error('studio: ' + err.message);
    process.exitCode = 2;
}
