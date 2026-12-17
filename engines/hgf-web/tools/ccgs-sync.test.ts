import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const NEW_GAME = path.join(ROOT, 'tools', 'new-game.mjs');
const CCGS_SYNC = path.join(ROOT, 'tools', 'ccgs-sync.mjs');
const CCGS_DIR = process.env.CCGS_SOURCE || path.join(ROOT, 'ccgs');
const CCGS_GIT = path.join(CCGS_DIR, '.git');

// A plugin install does not ship a nested Git repo. Exercise the same Git-object
// path offline; CCGS_SOURCE selects a real checkout for release checks.
let fixture: string | undefined;
beforeAll(async () => {
    if (process.env.CCGS_SOURCE || existsSync(CCGS_GIT)) return;
    fixture = await mkdtemp(path.join(os.tmpdir(), 'ccgs-source-'));
    const seed = {
        'project.yaml': 'schema_version: 1\nframework:\n  version: 1.3.0\n',
        'CLAUDE.md': '# Studio\n',
        'studio-tests/catalog.yaml': 'skills: []\n',
        '.claude/skills/dev-story/SKILL.md': '# Dev Story\n',
    };
    for (const [name, text] of Object.entries(seed)) {
        await mkdir(path.dirname(path.join(fixture, name)), { recursive: true });
        await writeFile(path.join(fixture, name), text);
    }
    const git = (...args: string[]) => execFileAsync('git', args, { cwd: fixture });
    await git('init', '-q');
    await git('add', '.');
    await git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'fixture');
    process.env.CCGS_SOURCE = fixture;
});
afterAll(async () => {
    if (fixture) {
        delete process.env.CCGS_SOURCE;
        await rm(fixture, { recursive: true, force: true });
    }
});

describe('ccgs harness integration', () => {
    it('new-game --ccgs installs harness and writes framework lock', async () => {
        const base = await mkdtemp(path.join(os.tmpdir(), 'hgf-ccgs-test-'));
        const out = path.join(base, 'game');

        await execFileAsync(process.execPath, [
            NEW_GAME,
            '--template', 'text_idle',
            '--out', out,
            '--name', 'Harness 测试',
            '--ccgs',
            '--profile', 'minimal',
            '--no-git',
        ]);

        expect(existsSync(path.join(out, '.claude', 'skills', 'dev-story', 'SKILL.md'))).toBe(true);
        expect(existsSync(path.join(out, 'studio-tests', 'catalog.yaml'))).toBe(true);
        expect(existsSync(path.join(out, 'CLAUDE.md'))).toBe(true);
        expect(existsSync(path.join(out, 'docs', 'framework-lock.json'))).toBe(true);

        const lock = JSON.parse(await readFile(path.join(out, 'docs', 'framework-lock.json'), 'utf8'));
        expect(lock.schema).toBe(1);
        expect(lock.ccgs.version).toBeTruthy();
        expect(lock.ccgs.commit).toMatch(/^[0-9a-f]{40}$/);
        expect(lock.project.language).toBe('zh-CN');

        const claude = await readFile(path.join(out, 'CLAUDE.md'), 'utf8');
        expect(claude).toContain('<!-- HGF:BEGIN -->');
        expect(claude).toContain('<!-- CCGS:BEGIN -->');
        expect(claude).toContain('简体中文');
    }, 30000);

    it('ccgs-sync --check is clean immediately after install', async () => {
        const base = await mkdtemp(path.join(os.tmpdir(), 'hgf-ccgs-check-'));
        const out = path.join(base, 'game');

        await execFileAsync(process.execPath, [
            NEW_GAME,
            '--template', 'text_idle',
            '--out', out,
            '--name', 'Harness Check 测试',
            '--ccgs',
            '--no-git',
        ]);

        const { stdout } = await execFileAsync(process.execPath, [CCGS_SYNC, out, '--check']);
        expect(stdout).toContain('计划变更：0 项');
    }, 30000);

    it('first install into a plain existing project creates harness without generating AGENTS.md', async () => {
        const base = await mkdtemp(path.join(os.tmpdir(), 'hgf-ccgs-first-install-'));
        const out = path.join(base, 'plain-project');
        await mkdir(out, { recursive: true });
        await writeFile(path.join(out, 'package.json'), JSON.stringify({
            name: 'plain-project',
            scripts: { build: 'vite build', dev: 'vite' },
        }));

        await execFileAsync(process.execPath, [CCGS_SYNC, out]);

        expect(existsSync(path.join(out, '.claude', 'skills', 'dev-story', 'SKILL.md'))).toBe(true);
        expect(existsSync(path.join(out, 'studio-tests', 'catalog.yaml'))).toBe(true);
        expect(existsSync(path.join(out, 'docs', 'framework-lock.json'))).toBe(true);
        expect(existsSync(path.join(out, 'AGENTS.md'))).toBe(false);
        expect(existsSync(path.join(out, 'project.yaml'))).toBe(true);

        const claude = await readFile(path.join(out, 'CLAUDE.md'), 'utf8');
        expect(claude).toContain('<!-- HGF:BEGIN -->');
        expect(claude).toContain('<!-- CCGS:BEGIN -->');
    }, 30000);

    it('managed markers preserve project-owned content', async () => {
        const base = await mkdtemp(path.join(os.tmpdir(), 'hgf-ccgs-marker-'));
        const out = path.join(base, 'game');
        await mkdir(out, { recursive: true });
        await writeFile(path.join(out, 'package.json'), JSON.stringify({ scripts: { build: 'vite build' } }));

        const custom = '# 项目自定义\n\n这段内容必须保留。\n';
        await writeFile(path.join(out, 'CLAUDE.md'), custom);
        await writeFile(path.join(out, '.gitignore'), 'node_modules/\n');

        await execFileAsync(process.execPath, [CCGS_SYNC, out]);

        const claude = await readFile(path.join(out, 'CLAUDE.md'), 'utf8');
        const ignore = await readFile(path.join(out, '.gitignore'), 'utf8');

        expect(claude).toContain('# 项目自定义');
        expect(claude).toContain('这段内容必须保留。');
        expect(claude).toContain('<!-- HGF:BEGIN -->');
        expect(claude).toContain('<!-- CCGS:BEGIN -->');
        expect(ignore).toContain('node_modules/');
        expect(ignore).toContain('# >>> CCGS:BEGIN');
    }, 30000);
});
