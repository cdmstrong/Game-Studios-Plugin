import { describe, expect, it, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('hgf-modules.mjs', import.meta.url));
const sync = fileURLToPath(new URL('hgf-sync.mjs', import.meta.url));
const dirs: string[] = [];
function project() {
    const cwd = mkdtempSync(join(tmpdir(), 'hgf-add-'));
    dirs.push(cwd);
    const file = (name: string) => join(cwd, name);
    const run = (...args: string[]) => spawnSync(process.execPath, [tool, ...args], { cwd, encoding: 'utf8' });
    const lock = () => JSON.parse(readFileSync(file('hgf_modules.json'), 'utf8'));
    return { cwd, file, run, lock };
}
afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const reward = 'src/framework/hgf/platform/rewarded.ts';
describe('按需安装', () => {
    it('预览不写入，广告只带五份源码和打包器，可重复安装及叠加存档', () => {
        const { file, run, lock } = project();
        expect(run('add', 'ads', '--dry-run').status).toBe(0);
        expect(existsSync(file('src'))).toBe(false);
        expect(run('add', 'ads').status).toBe(0);
        expect(Object.keys(lock().files).filter(f => f.startsWith('src/'))).toHaveLength(5);
        expect(existsSync(file('tools/hgf-release/compat.js'))).toBe(true);
        expect(run('add', 'ads').stdout).toContain('无漂移');
        expect(run('add', 'save').status).toBe(0);
        expect(lock().modules).toEqual(['ads', 'save']);
        expect(run('upgrade', '--check').status).toBe(0);
        expect(existsSync(file('package.json'))).toBe(false);
    });
    it('本地冲突时不会先写其他文件，也不会覆盖业务代码', () => {
        const { file, run } = project();
        expect(run('add', 'ads').status).toBe(0);
        writeFileSync(file(reward), 'custom');
        expect(run('add', 'core').status).toBe(1);
        expect(run('upgrade').status).toBe(1);
        expect(existsSync(file('src/framework/hgf/app'))).toBe(false);
        expect(readFileSync(file(reward), 'utf8')).toBe('custom');
    });
    it('升级仅替换锁内未修改旧文件，检查不写盘', () => {
        const { file, run, lock } = project();
        expect(run('add', 'ads').status).toBe(0);
        const old = lock();
        writeFileSync(file(reward), 'old');
        old.files[reward] = createHash('sha256').update('old').digest('hex');
        writeFileSync(file('hgf_modules.json'), JSON.stringify(old));
        expect(run('upgrade', '--check').status).toBe(1);
        expect(readFileSync(file(reward), 'utf8')).toBe('old');
        expect(run('upgrade').status).toBe(0);
        expect(run('upgrade', '--check').status).toBe(0);
        expect(lock().modules).toEqual(['ads']);
    });
    it('全套通用框架默认不引入渲染库，选配 UI 和 Three 后才带宿主', () => {
        const { run, file } = project();
        expect(run('add', 'framework').status).toBe(0);
        expect(existsSync(file('src/framework/hgf/platform/platform.ts'))).toBe(true);
        expect(existsSync(file('src/framework/hgf/ui-react'))).toBe(false);
        expect(run('add', 'ui', 'three').status).toBe(0);
        expect(existsSync(file('src/framework/hgf/ui-react/three-host.tsx'))).toBe(true);
    });
    it('两种锁不能混装，拒绝跟随目标目录链接', () => {
        const a = project(), b = project();
        expect(a.run('add', 'save').status).toBe(0);
        expect(spawnSync(process.execPath, [sync, a.cwd]).status).toBe(1);
        expect(existsSync(a.file(reward))).toBe(false);
        symlinkSync(a.cwd, b.file('src'), 'dir');
        expect(b.run('add', 'ads').status).toBe(1);
        expect(existsSync(a.file('framework'))).toBe(false);
        writeFileSync(b.file('hgf_lock.json'), '{}');
        expect(b.run('add', 'ads').stderr).toContain('模板项目');
        expect(a.run('add', 'unknown').status).toBe(1);
    });
});
