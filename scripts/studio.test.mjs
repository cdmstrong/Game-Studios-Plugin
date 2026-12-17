import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('./studio.mjs', import.meta.url));
function project(t) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'studio integration '));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const file = (f) => path.join(cwd, f);
    const put = (f, s) => {
        fs.mkdirSync(path.dirname(file(f)), { recursive: true });
        fs.writeFileSync(file(f), s);
    };
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
    const ok = (...args) => {
        const r = run(...args);
        assert.equal(r.status, 0, r.stderr);
        return JSON.parse(r.stdout);
    };
    return { file, put, ok, run };
}
test('legacy migration preview, project defaults and personal scope', (t) => {
    const { file, put, ok, run } = project(t);
    put('production/stage.txt', 'Production\n');
    put('production/review-mode.txt', 'lean');
    put('.studio/technical-preferences.md', '- **Engine**: Godot 4.7');
    assert.equal(ok('migrate').config.workflow.mode, 'studio');
    assert.equal(fs.existsSync(file('project.yaml')), false);
    assert.equal(ok('migrate', '--apply').config.engine.name, 'godot');
    assert.equal(run('migrate', '--apply').status, 2);
    ok('set', '--local', 'workflow.review=solo');
    assert.equal(ok('set', 'project.name=小镇 #2').config.workflow.review, 'solo');
    assert.equal(fs.readFileSync(file('production/review-mode.txt'), 'utf8').trim(), 'lean');
    assert.equal(run('set', '--local', 'workflow.mode=quick').status, 2);
    assert.equal(run('set', 'quality.score_threshold=10').status, 2);
    assert.equal(ok('config').project.stage, 'Production');
});
test('grow in place, preserve game, exclude epic metadata and reject template mismatch', (t) => {
    const { file, put, ok, run } = project(t);
    put('hgf_lock.json', '{"template":"ui_flat"}');
    put('src/game/main.ts', '// user game');
    put('.studio/technical-preferences.md', '- **Engine**: HGF-Web');
    put('design/game-brief.md', '# Game\n## 首分钟\nPlay');
    ok('set', 'workflow.mode=quick', 'workflow.automation=autonomous');
    assert.equal(ok('state').pending, 'playable');
    ok('snapshot', 'v1');
    put('src/game/main.ts', '// new');
    assert.equal(run('restore', 'v1', '.').status, 2);
    ok('restore', 'v1', 'copy');
    assert.equal(fs.readFileSync(file('copy/src/game/main.ts'), 'utf8'), '// user game');
    assert.equal(ok('set', 'workflow.mode=standard').config.workflow.review, 'lean');
    assert.equal(ok('state').pending, 'market-research');
    assert.equal(run('set', 'engine.template=three_ui').status, 2);
    put('production/epics/a/EPIC.md', 'test');
    put('production/epics/b/EPIC.md', 'test');
    assert.deepEqual(ok('story-status'), []);
    put('production/epics/a/story-001-test.md', '> **Status**: In Progress');
    assert.equal(ok('story-status')[0].closed, false);
    put('production/epics/a/story-001-test.md', '> **Status**: Complete');
    assert.equal(ok('story-status')[0].closed, true);
    const studio = ok('set', 'workflow.mode=studio').config;
    assert.equal(studio.workflow.review, 'full');
    assert.equal(studio.project.stage, 'Concept');
    assert.equal(fs.readFileSync(file('src/game/main.ts'), 'utf8'), '// new');
});
test('unrelated YAML and invalid input are never overwritten', (t) => {
    const { file, put, run } = project(t);
    for (const s of [
        'other: thing\n',
        'schema_version: 1\nworkflow: [',
        'schema_version: 1\nworkflow: {mode: typo}',
    ]) {
        put('project.yaml', s);
        assert.equal(run('set', 'workflow.review=full').status, 2);
        assert.equal(fs.readFileSync(file('project.yaml'), 'utf8'), s);
    }
});
test('new initializes a populated repository and preserves progress on repeated setup', (t) => {
    const { file, put, ok } = project(t);
    put('game dir/README.md', 'do not replace {{GAME_NAME}}');
    const args = ['new', 'text_idle', 'game dir', '测试游戏', 'quick', 'guided'];
    assert.equal(ok(...args, '--check').willCreateTemplate, true);
    assert.deepEqual(fs.readdirSync(file('game dir')), ['README.md']);
    assert.equal(ok(...args).config.workflow.automation, 'guided');
    assert.equal(fs.existsSync(file('game dir/.studio/technical-preferences.md')), true);
    const yaml = fs.readFileSync(file('game dir/project.yaml'), 'utf8');
    assert.equal(ok(...args).reused, true);
    assert.equal(fs.readFileSync(file('game dir/project.yaml'), 'utf8'), yaml);
    assert.equal(fs.readFileSync(file('game dir/README.md'), 'utf8'), 'do not replace {{GAME_NAME}}');
});
test('new adopts a legacy app without mixing in demo files or resetting its stage', (t) => {
    const { file, put, ok } = project(t);
    put('old/package.json', '{}');
    put('old/production/stage.txt', 'Production');
    assert.equal(ok('new', 'ui_flat', 'old', 'ignored', '--dry-run').willCreateTemplate, false);
    assert.equal(fs.existsSync(file('old/.studio')), false);
    const current = ok('new', 'ui_flat', 'old', 'ignored');
    assert.equal(current.templateCreated, false);
    assert.equal(fs.existsSync(file('old/hgf_lock.json')), false);
    assert.equal(fs.existsSync(file('old/.studio/technical-preferences.md')), true);
    assert.equal(fs.readFileSync(file('old/production/stage.txt'), 'utf8'), 'Production');
});
test('official v1.3 settings round-trip with original key names and project-specific data', (t) => {
    const { file, put, ok } = project(t);
    put('hgf_lock.json', '{"template":"three_ui"}');
    put(
        'project.yaml',
        'schema_version: 1\nframework:\n  version: 1.3.0\nengine:\n  name: Web\nmodes:\n  rigor: minimal\n  automation: collaborative\ncommands:\n  build: npm run build\n',
    );
    const current = ok('config');
    assert.equal(current.workflow.mode, 'quick');
    assert.equal(current.engine.name, 'hgf-web');
    assert.equal(current.workflow.automation, 'interactive');
    ok('set', 'workflow.mode=studio', 'workflow.automation=guided');
    const text = fs.readFileSync(file('project.yaml'), 'utf8');
    assert.match(text, /rigor: full/);
    assert.match(text, /build: npm run build/);
    assert.equal(ok('config').workflow.review, 'full');
});
test('standard route requires a real accepted decision and fresh feedback', (t) => {
    const { put, ok } = project(t);
    put('hgf_lock.json', '{"template":"text_idle"}');
    ok('set', 'workflow.mode=standard');
    put('docs/architecture/adr-001.md', '## Status\n\n[Proposed | Accepted | Deprecated]');
    const status = (id) => ok('state').checks.find((c) => c.id === id).status;
    assert.equal(status('decisions'), 'MISSING');
    put('docs/architecture/adr-001.md', '## Status\n\nAccepted');
    assert.equal(status('decisions'), 'PRESENT');
    put('production/qa/playable-review.md', 'Verdict: PROCEED\nRun: yesterday');
    assert.equal(status('feedback'), 'STALE');
});
test('a new file or replaced screenshot invalidates existing evidence', async (t) => {
    const { put, ok, run, file } = project(t);
    const { createHash } = await import('node:crypto');
    const hash = (s) => createHash('sha256').update(s).digest('hex');
    put('src/a.ts', 'initial');
    put('shots/s.png', 'old');
    put(
        'production/qa/studio-verify.json',
        JSON.stringify({
            status: 'PASS',
            build: 'PASS',
            browser: 'PASS',
            finished: 'today',
            files: { 'src/a.ts': hash('initial') },
            screenshots: { 'shots/s.png': hash('old') },
        }),
    );
    assert.equal(ok('evidence-check').status, 'PASS');
    put('src/b.ts', 'extra');
    assert.equal(JSON.parse(run('evidence-check').stdout).status, 'STALE');
    fs.unlinkSync(file('src/b.ts'));
    put('shots/s.png', 'new');
    assert.deepEqual(JSON.parse(run('evidence-check').stdout).stale, ['shots/s.png']);
});
