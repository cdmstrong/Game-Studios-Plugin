#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(engine, 'framework/hgf');
const release = path.resolve(engine, '../../skills/phaser-h5-release/scripts');
const base = 'src/framework/hgf/';
const lock = 'hgf_modules.json';
const providers = ['platform/ads.ts', 'platform/iap.ts', 'platform/providers/leyuan233.ts'];
const modules = {
    ads: [...providers, 'platform/providers/taptap.ts', 'platform/rewarded.ts'],
    save: ['core/save.ts', 'platform/storage.ts', 'platform/save-service.ts'],
    iap: providers,
    i18n: ['core/i18n.ts'],
    core: ['core/clock.ts', 'core/number-format.ts', 'core/result.ts', 'core/text-guard.ts',
        'app/game-runtime.ts', 'app/game-state.ts', 'app/game-store.ts'],
    ui: ['ui-react/hooks.ts', 'ui-react/runtime-store.ts'],
    three: ['render-three/three-input.ts', 'render-three/three-runtime.ts', 'render-three/three-fallback.ts'],
    babylon: ['input', 'runtime', 'disposal', 'diagnostics', 'fallback'].map(n => 'render-babylon/babylon-' + n + '.ts'),
};
const bundles = { framework: ['core', 'save', 'i18n', 'ads', 'iap'] };
const usage = 'hgf add <' + [...Object.keys(modules), 'framework'].join('|') +
    '> ... [--dir 项目目录] [--dry-run] 或 hgf upgrade [--dir 项目目录] [--check|--dry-run]';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const stat = p => lstatSync(p, { throwIfNoEntry: false });

function plan(names) {
    const selected = new Set();
    for (const name of names) {
        if (Object.hasOwn(bundles, name)) bundles[name].forEach(n => selected.add(n));
        else if (Object.hasOwn(modules, name)) selected.add(name);
        else throw Error('未知模块 ' + name + '\n' + usage);
    }
    if (selected.has('ui')) selected.add('core');
    const files = new Map();
    for (const name of [...selected].sort()) {
        for (const file of modules[name]) files.set(base + file, path.join(source, file));
    }
    if (selected.has('ads')) {
        for (const file of ['pack-taptap.mjs', 'pack-233.mjs', 'compat.js'])
            files.set('tools/hgf-release/' + file, path.join(release, file));
    }
    if (selected.has('ui') && selected.has('three'))
        files.set(base + 'ui-react/three-host.tsx', path.join(source, 'ui-react/three-host.tsx'));
    if (Object.keys(modules).filter(n => bundles.framework.includes(n)).every(n => selected.has(n)))
        files.set(base + 'platform/platform.ts', path.join(source, 'platform/platform.ts'));
    return { selected, files };
}

// Only manifest paths may be written. Never follow an existing project symlink.
function inspect(file) {
    let current = '';
    for (const part of file.split('/')) {
        current = path.join(current, part);
        const s = stat(current);
        if (!s) return;
        if (current === file ? !s.isFile() : !s.isDirectory()) throw Error('拒绝覆盖链接或异常路径 ' + current);
    }
    return readFileSync(file);
}

function replace(file, data) {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + randomUUID();
    writeFileSync(tmp, data, { flag: 'wx' });
    try { renameSync(tmp, file); }
    catch (error) { unlinkSync(tmp); throw error; }
}

function main([command, ...args]) {
    let dir = '.', check = false, preview = false;
    const names = [];
    while (args.length) {
        const arg = args.shift();
        if (arg === '--dir' && args[0] && !args[0].startsWith('-')) dir = args.shift();
        else if (arg === '--check') check = true;
        else if (arg === '--dry-run') preview = true;
        else if (arg === '--help') return console.log(usage);
        else if (arg.startsWith('-')) throw Error(usage);
        else names.push(arg);
    }
    if (command === 'add' ? !names.length : command !== 'upgrade' || names.length) throw Error(usage);
    process.chdir(realpathSync(dir));
    if (stat('hgf_lock.json')) throw Error('模板项目已由 hgf-sync.mjs 管理，请先用 hgf-sync.mjs <项目目录> --check 检查。');
    const raw = inspect(lock);
    if (!raw && command === 'upgrade') throw Error('当前目录没有 ' + lock + '，请先 hgf add');
    const old = raw ? JSON.parse(raw) : { schema: 1, modules: [], files: {} };
    if (old?.schema !== 1 || !Array.isArray(old.modules) || !old.modules.every(n => typeof n === 'string') ||
        !old.files || typeof old.files !== 'object' || Array.isArray(old.files)) throw Error('无法识别 ' + lock);
    const { selected, files } = plan([...old.modules, ...names]);
    const changes = new Map();
    const hashes = {};
    for (const [file, src] of files) {
        const next = readFileSync(src);
        hashes[file] = hash(next);
        const current = inspect(file);
        if (current && hash(current) !== hashes[file] && hash(current) !== old.files[file])
            throw Error('发现同名文件或本地修改，未写入任何文件：' + file);
        if (!current || hash(current) !== hashes[file]) changes.set(file, next);
    }
    const obsolete = Object.keys(old.files).filter(file => !files.has(file));
    if (obsolete.length) throw Error('锁文件包含未识别的路径，请先核对：' + obsolete.join(', '));
    const version = readFileSync(path.join(source, 'HGF_VERSION.txt'), 'utf8').trim();
    const nextLock = JSON.stringify({ schema: 1, version, modules: [...selected].sort(), files: hashes }, null, 2) + '\n';
    if (raw?.toString() !== nextLock) changes.set(lock, nextLock);
    console.log(process.cwd(), 'HGF', version, [...selected].sort().join(', '));
    if (selected.has('ui')) console.log('UI 依赖 react、zustand、@types/react，请在项目中配置 JSX');
    if (selected.has('three')) console.log('Three 依赖 three、@types/three');
    if (selected.has('babylon')) console.log('Babylon 依赖 @babylonjs/core');
    if (selected.has('ads')) console.log('广告入口 src/framework/hgf/platform/rewarded.ts，打包器 tools/hgf-release/');
    if (!changes.size) return console.log('无漂移');
    console.log([...changes.keys()].join('\n'));
    if (check || preview) {
        if (check) process.exitCode = 1;
        return console.log('预览，未写入');
    }
    for (const [file, data] of changes) replace(file, data);
    console.log('已写入 ' + changes.size + ' 个文件');
}
try { main(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
