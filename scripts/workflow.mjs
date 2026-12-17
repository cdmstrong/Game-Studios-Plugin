import fs from 'node:fs';
import path from 'node:path';
import { parse } from './vendor/yaml.mjs';
import { read, resolve, json } from './config.mjs';
import { evidence } from './verify.mjs';

const catalog = parse(read(new URL('../docs/workflow-catalog.yaml', import.meta.url)));
const storyGlob = 'production/epics/*/story-*.md';
function matches(glob, pattern) {
    const regex = pattern && new RegExp(pattern, 'm');
    return fs
        .globSync(glob)
        .sort()
        .filter((f) => {
            if (!fs.lstatSync(f).isFile()) return false;
            const text = read(f).trim();
            return text && (!regex || regex.test(text));
        });
}
export function stories() {
    return matches(storyGlob).map((file) => {
        const status =
            read(file)
                .match(/^>?\s*(?:\*\*)?Status(?:\*\*)?:(?:\*\*)?[ \t]*(.+)$/im)?.[1]
                .trim() ?? 'Unknown';
        return { file, status, closed: /^(complete|done)$/i.test(status) };
    });
}
export function state() {
    const config = resolve(),
        mode = config.workflow.mode;
    const phase = config.project.stage.toLowerCase().replaceAll(' ', '-');
    const steps = mode === 'studio' ? catalog.phases[phase]?.steps : catalog.paths[mode].steps;
    const tasks = stories();
    const hgf = config.engine?.name === 'hgf-web';
    const verified = hgf ? evidence() : { status: 'NOT_ASSESSED' };
    const checks = (steps ?? [])
        .filter((step) => step.required)
        .map(({ id, command, artifact }) => {
            let status = 'REVIEW';
            if (artifact?.glob)
                status =
                    matches(artifact.glob, artifact.pattern).length >= (artifact.min_count ?? 1)
                        ? 'PRESENT'
                        : 'MISSING';
            if (id === 'playable' && hgf)
                status =
                    verified.status === 'PASS' && verified.replay !== 'PASS'
                        ? 'NEEDS_REPLAY'
                        : verified.status;
            if (id === 'playable' && status === 'PASS' && mode === 'standard' && verified.unit !== 'PASS')
                status = 'NEEDS_TESTS';
            if (
                id === 'playable' &&
                status === 'PASS' &&
                config.platform?.input?.includes('touch') &&
                verified.touch !== 'PASS'
            )
                status = 'NEEDS_TOUCH';
            if (id === 'feedback' && status === 'PRESENT' && hgf) {
                const report = json('production/qa/studio-verify.json');
                if (
                    verified.status !== 'PASS' ||
                    !read(artifact.glob)
                        .split(/\r?\n/)
                        .includes('Run: ' + report?.finished)
                )
                    status = 'STALE';
            }
            if (id === 'implement' && mode === 'standard')
                status = tasks.length && tasks.every((t) => t.closed) ? 'PRESENT' : 'OPEN';
            return { id, command, status };
        });
    const next = checks.find((c) => !['PRESENT', 'PASS'].includes(c.status));
    return {
        config,
        checks,
        stories: tasks,
        verification: verified,
        next: next?.command ?? '/gate-check',
        pending: next?.id ?? null,
        checkpoint: json('production/studio-checkpoint.json'),
    };
}
export function section(file, title) {
    if (!file || !title) throw Error('Expected a file and section title');
    const lines = read(file).split(/\r?\n/);
    let fence = '',
        level = 0,
        from = -1;
    for (const [i, line] of lines.entries()) {
        const mark = line.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
        if (mark) {
            if (!fence) fence = mark;
            else if (mark.startsWith(fence)) fence = '';
            continue;
        }
        if (fence) continue;
        const h = line.match(/^(#{1,6})\s+(.+?)\s*$/);
        if (!h) continue;
        if (level && h[1].length <= level) return lines.slice(from, i).join('\n');
        if (!level && h[2] === title) {
            from = i;
            level = h[1].length;
        }
    }
    if (from < 0) throw Error('Missing section: ' + title);
    return lines.slice(from).join('\n');
}

// Save the playable and its brief locally. Restore into a new directory for review.
export function snapshot(name, out) {
    if (!/^[a-zA-Z0-9][\w-]{0,60}$/.test(name ?? '') || !name)
        throw Error('Use a short alphanumeric snapshot name');
    const dir = path.resolve('.studio/iterations', name);
    if (!out && !fs.existsSync('hgf_lock.json')) throw Error('Not an HGF project');
    if (out && !fs.existsSync(path.join(dir, 'hgf_lock.json'))) throw Error('Missing snapshot');
    const to = out ? path.resolve(out) : dir;
    const from = out ? dir : process.cwd();
    const paths = [
        'src',
        'scripts',
        'public',
        'tests',
        'design',
        'index.html',
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'tsconfig.base.json',
        'vite.config.ts',
        'project.yaml',
        'hgf_lock.json',
        '.studio/technical-preferences.md',
    ];
    if (out && to.startsWith(dir + path.sep)) throw Error('Choose a directory outside this snapshot');
    if (fs.existsSync(to)) throw Error('Destination already exists: ' + to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.mkdirSync(to);
    for (const p of paths) {
        const src = path.join(from, p);
        if (fs.existsSync(src))
            fs.cpSync(src, path.join(to, p), {
                recursive: true,
                errorOnExist: true,
                force: false,
                filter: (f) =>
                    !fs.lstatSync(f).isSymbolicLink() &&
                    !['node_modules', 'dist', '.git'].includes(path.basename(f)),
            });
    }
    return { directory: to };
}
