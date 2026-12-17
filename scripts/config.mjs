import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseDocument } from './vendor/yaml.mjs';

export const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
export function write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + randomUUID();
    try {
        fs.writeFileSync(tmp, text, { flag: 'wx' });
        fs.renameSync(tmp, file);
    } finally {
        fs.rmSync(tmp, { force: true });
    }
}
export const json = (f) => (fs.existsSync(f) ? JSON.parse(read(f)) : null);
export const save = (f, data) => write(f, JSON.stringify(data, null, 2) + '\n');
export const templates = ['ui_flat', 'text_idle', 'three_ui', 'three_wave'];
const files = ['project.yaml', 'project.local.yaml'];
const fields = {
    'project.name': String,
    'project.goal': String,
    'project.stage': [
        'Prototype',
        'Concept',
        'Systems Design',
        'Technical Setup',
        'Pre-Production',
        'Production',
        'Polish',
        'Release',
        'Live',
    ],
    'workflow.mode': ['quick', 'standard', 'studio'],
    'workflow.review': ['solo', 'lean', 'full'],
    'workflow.automation': ['interactive', 'guided', 'autonomous'],
    'engine.name': ['hgf-web', 'godot', 'unity', 'unreal', 'web'],
    'engine.template': templates,
    'engine.language': String,
    'art.style': String,
    'quality.score_threshold': Number,
    'art.generation': ['svg', 'generate', 'auto'],
    'platform.input': String,
    'platform.orientation': String,
    'platform.targets': Array,
    'language.game': Array,
    'language.documents': String,
};
const localAllowed = /^(workflow\.(review|automation)|language\.documents)$/;
function check(k, v, local = false) {
    if (local && !localAllowed.test(k)) throw Error('Project-wide key cannot be local: ' + k);
    const spec = fields[k];
    const ok =
        spec === String
            ? typeof v === 'string' && v.trim() && !/[\n\r]/.test(v)
            : spec === Number
              ? Number.isFinite(v) && v >= 0 && v < 10
              : spec === Array
                ? Array.isArray(v) && v.length && v.every((i) => typeof i === 'string' && i.trim())
                : Array.isArray(spec) && spec.includes(v);
    if (!ok) throw Error('Invalid setting ' + k + ' = ' + JSON.stringify(v));
    return v;
}
// Optional CCGS installation: read and write upstream keys without flattening its YAML.
const upstreamKeys = {
    'workflow.mode': ['modes.rigor', { minimal: 'quick', standard: 'standard', full: 'studio' }],
    'workflow.review': ['modes.review_mode', {}],
    'workflow.automation': [
        'modes.automation',
        { collaborative: 'interactive', guided: 'guided', autonomous: 'autonomous' },
    ],
    'engine.name': ['engine.name', { Web: 'web', Unity: 'unity', Godot: 'godot', Unreal: 'unreal' }],
};
function get(doc, k, compat) {
    if (compat && Object.hasOwn(upstreamKeys, k)) {
        const [key, map] = upstreamKeys[k];
        const raw = doc.getIn(key.split('.'));
        if (k === 'engine.name' && raw === 'Web' && fs.existsSync('hgf_lock.json')) return 'hgf-web';
        return Object.hasOwn(map, raw) ? map[raw] : raw;
    }
    return doc.getIn(k.split('.'));
}
function document(file) {
    const doc = parseDocument(read(file));
    if (doc.errors.length || doc.warnings.length)
        throw Error(file + ': ' + [...doc.errors, ...doc.warnings].join(' '));
    const obj = doc.toJS({ maxAliasCount: 0 });
    if (
        fs.existsSync(file) &&
        (!obj ||
            (file === files[0] && obj.schema_version !== 1) ||
            typeof obj !== 'object' ||
            Array.isArray(obj))
    )
        throw Error('Unrecognized ' + file + '; check schema before editing.');
    if (doc.getIn(['framework', 'version']) || (file === files[1] && doc.has('modes'))) return doc;
    for (const [section, values] of Object.entries(obj ?? {})) {
        if (section === 'schema_version' && values === 1) continue;
        if (!values || typeof values !== 'object' || Array.isArray(values))
            throw Error('Invalid section: ' + section);
        for (const [key, v] of Object.entries(values)) check(section + '.' + key, v, file === files[1]);
    }
    return doc;
}
function legacy() {
    const prefs = read('.studio/technical-preferences.md');
    const engine = prefs
        .match(/^\s*-\s*\*\*Engine\*\*:\s*(HGF-Web|Godot|Unity|Unreal|Web)\b/im)?.[1]
        ?.toLowerCase();
    const lock = json('hgf_lock.json');
    const oldStage = read('production/stage.txt').trim();
    const normalized = oldStage.toLowerCase().replace(/[ _-]/g, '');
    const stage =
        fields['project.stage'].find((s) => s.toLowerCase().replace(/[ -]/g, '') === normalized) ?? oldStage;
    const review = read('production/review-mode.txt').trim();
    const old = !!(
        stage ||
        review ||
        engine ||
        fs.globSync('design/gdd/*.md').length ||
        fs.globSync('production/epics/*/story-*.md').length ||
        fs.existsSync('docs/architecture/architecture.md') ||
        fs.existsSync('production/auto-game-in-sleep/state.json')
    );
    return {
        'workflow.mode': old || (lock && !fs.existsSync('project.yaml')) ? 'studio' : 'quick',
        ...(stage && { 'project.stage': stage }),
        ...(review && { 'workflow.review': review }),
        ...(engine && { 'engine.name': engine }),
        ...(lock && {
            'engine.name': 'hgf-web',
            'engine.template': lock.template,
            'engine.language': 'TypeScript',
        }),
    };
}
export function resolve(shared = document(files[0]), local = document(files[1])) {
    const fallback = legacy(),
        out = {};
    const compat = shared.getIn(['framework', 'version']);
    const mode = get(shared, 'workflow.mode', compat) ?? (compat ? 'quick' : fallback['workflow.mode']);
    if (compat && mode !== 'quick' && fallback['project.stage'] === 'Prototype')
        fallback['project.stage'] = 'Concept';
    const defaults = {
        'project.stage': mode === 'quick' ? 'Prototype' : 'Concept',
        'workflow.review': { quick: 'solo', standard: 'lean', studio: 'full' }[mode],
        'workflow.automation': 'interactive',
        'quality.score_threshold': 9,
    };
    for (const k of Object.keys(fields)) {
        const [s, f] = k.split('.');
        const value =
            (localAllowed.test(k) ? get(local, k, compat) : undefined) ??
            get(shared, k, compat) ??
            ((compat || shared.hasIn(['workflow', 'mode'])) && k === 'workflow.review'
                ? undefined
                : k === 'workflow.mode'
                  ? mode
                  : fallback[k]) ??
            defaults[k];
        if (value !== undefined) (out[s] ??= {})[f] = check(k, value);
    }
    const lock = json('hgf_lock.json');
    if (lock && (out.engine?.name !== 'hgf-web' || lock.template !== out.engine.template))
        throw Error('Engine conflicts with hgf_lock.json');
    if (out.engine?.template && out.engine.name !== 'hgf-web')
        throw Error('Templates require engine.name=hgf-web');
    return out;
}
export function ensureIgnores() {
    const content = read('.gitignore');
    const add = ['/project.local.yaml', '/.studio/iterations/'].filter(
        (x) => !content.split(/\r?\n/).includes(x),
    );
    if (add.length) fs.appendFileSync('.gitignore', '\n' + add.join('\n') + '\n');
}
export function edit(args, { local = false, dry = false, migrate = false } = {}) {
    const docs = files.map(document);
    const target = docs[+local],
        compat = docs[0].getIn(['framework', 'version']);
    if (migrate && fs.existsSync(files[0])) throw Error('project.yaml already exists; use set');
    if (!local && !fs.existsSync(files[0])) {
        target.set('schema_version', 1);
        for (const [k, v] of Object.entries(legacy())) target.setIn(k.split('.'), v);
    }
    for (const arg of args) {
        const i = arg.indexOf('=');
        if (i < 1) throw Error('Expected key=value');
        const k = arg.slice(0, i),
            raw = arg.slice(i + 1);
        const v =
            fields[k] === Array
                ? raw.split(',').map((s) => s.trim())
                : fields[k] === Number && raw.trim()
                  ? Number(raw)
                  : raw;
        check(k, v, local);
        if (compat && Object.hasOwn(upstreamKeys, k)) {
            const [key, map] = upstreamKeys[k];
            const value = k === 'engine.name' && v === 'hgf-web' ? 'web' : v;
            target.setIn(key.split('.'), Object.keys(map).find((x) => map[x] === value) ?? value);
        } else target.setIn(k.split('.'), v);
    }
    if (!local && !compat && !target.hasIn(['project', 'stage']))
        target.setIn(
            ['project', 'stage'],
            target.getIn(['workflow', 'mode']) === 'quick' ? 'Prototype' : 'Concept',
        );
    if (
        !local &&
        !compat &&
        target.getIn(['project', 'stage']) === 'Prototype' &&
        target.getIn(['workflow', 'mode']) !== 'quick'
    )
        target.setIn(['project', 'stage'], 'Concept');
    const config = resolve(...docs);
    if (!dry) {
        ensureIgnores();
        write(files[+local], String(target));
        if (!local) {
            if (!migrate || !fs.existsSync('production/stage.txt'))
                write('production/stage.txt', config.project.stage + '\n');
            if (!migrate || !fs.existsSync('production/review-mode.txt'))
                write(
                    'production/review-mode.txt',
                    resolve(docs[0], parseDocument('')).workflow.review + '\n',
                );
        }
    }
    return { file: files[+local], dryRun: dry, config };
}
