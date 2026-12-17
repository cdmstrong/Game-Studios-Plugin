import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.env.STUDIO_TEST_ROOT || fileURLToPath(new URL('../../', import.meta.url))
const init = join(root, 'skills/game-studios-init/scripts/init_workspace.sh')
const hgf = join(root, 'engines/hgf-web/skills/h5-game-factory/scripts/hgf.sh')
function workspace(t) {
  const base = mkdtempSync(join(tmpdir(), 'gs-init-'))
  t.after(() => rmSync(base, { force: true, recursive: true }))
  const dir = join(base, '现有 game')
  const path = (f) => join(dir, f)
  const put = (f, body) => {
    mkdirSync(dirname(path(f)), { recursive: true })
    writeFileSync(path(f), body)
  }
  const read = (f) => readFileSync(path(f), 'utf8')
  const run = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd: base,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, H5_FACTORY: '' },
    })
  const studio = (...opts) => run('bash', [init, dir, ...opts])
  const create = (template, ...opts) => run('bash', [hgf, 'new', template, dir, '示例', ...opts])
  const git = (...args) => run('git', ['-C', dir, ...args])
  return { dir, path, put, read, studio, create, git, base }
}

test('preview leaves nonexistent and populated targets unchanged', (t) => {
  const { dir, studio, create, put, read } = workspace(t)
  studio('--check')
  create('ui_flat', '--dry-run')
  assert.ok(!existsSync(dir))
  put('README.md', 'keep')
  studio('--dry-run')
  create('ui_flat', '--check')
  assert.deepEqual(readdirSync(dir), ['README.md'])
  assert.equal(read('README.md'), 'keep')
})

test('an existing game gets plugin files without demo code, reset settings or duplicate markers', (t) => {
  const { create, studio, path, put, read } = workspace(t)
  const files = {
    'src/main.ts': 'const x = "{{GAME_NAME}}"',
    'package.json': '{"name":"original"}',
    '.studio/technical-preferences.md': '# Own preferences',
    '.claude/settings.json': '{"custom":true}',
    'docs/registry/architecture.yaml': 'custom: true',
    'production/stage.txt': 'Production',
    'production/review-mode.txt': 'lean',
    'project.yaml': 'schema_version: 1\n',
  }
  for (const [key, value] of Object.entries(files)) put(key, value)
  for (const file of ['AGENTS.md', 'CLAUDE.md', '.gitignore']) put(file, 'my rules\r\n\r\n')
  create('ui_flat')
  const anchors = ['AGENTS.md', 'CLAUDE.md', '.gitignore'].map(read)
  studio()
  assert.deepEqual(['AGENTS.md', 'CLAUDE.md', '.gitignore'].map(read), anchors)
  for (const value of anchors) assert.ok(value.startsWith('my rules\r\n\r\n'))
  for (const [key, value] of Object.entries(files)) assert.equal(read(key), value)
  assert.ok(existsSync(path('.studio/statusline.sh')))
  assert.ok(!existsSync(path('hgf_lock.json')) && !existsSync(path('index.html')))
})

test('refresh preserves CRLF notes and a final line with no newline', (t) => {
  const { put, studio, read } = workspace(t)
  const begin = '<!-- GAME-STUDIOS:BEGIN -->'
  const end = '<!-- GAME-STUDIOS:END -->'
  put('AGENTS.md', `intro\r\n${begin}\r\nold\r\n${end}\r\ntail\r\nlast line`)
  put('CLAUDE.md', `${begin}\nold\n${end}`)
  studio()
  const agents = read('AGENTS.md')
  const claude = read('CLAUDE.md')
  assert.ok(agents.startsWith('intro\r\n' + begin))
  assert.ok(agents.endsWith('tail\r\nlast line'))
  assert.equal(claude.split(end).length, 2)
  assert.ok(!agents.includes('\nold\r') && !claude.includes('\nold\n'))
  studio()
  assert.equal(read('AGENTS.md'), agents)
  assert.equal(read('CLAUDE.md'), claude)
})

test('a new target still supports --no-git and subsequent plugin setup', (t) => {
  const { path, create, studio, read } = workspace(t)
  create('ui_flat', '--no-git')
  const game = read('index.html')
  studio()
  assert.equal(read('index.html'), game)
  assert.ok(!existsSync(path('.git')))
  assert.ok(existsSync(path('.studio/statusline.sh')))
})

test('unbalanced markers and symbolic links fail before unrelated files are created', (t) => {
  const { base, put, path, studio, create, dir } = workspace(t)
  put('CLAUDE.md', '<!-- GAME-STUDIOS:BEGIN -->\nmy notes')
  assert.throws(() => studio(), /managed markers/)
  assert.deepEqual(readdirSync(dir), ['CLAUDE.md'])
  put('CLAUDE.md', 'safe')
  symlinkSync(base, path('.studio'), 'junction')
  assert.throws(() => studio(), /unsafe directory/)
  assert.ok(!existsSync(join(base, 'technical-preferences.md')))
  symlinkSync(base, path('public'), 'junction')
  assert.throws(() => create('ui_flat'), /public/)
  assert.ok(!existsSync(path('package.json')))
})

test('a template collision stops before copying any of the other files', (t) => {
  const { put, read, dir, create } = workspace(t)
  put('tsconfig.json', '../../tsconfig.base.json')
  assert.throws(() => create('text_idle'), /tsconfig.json/)
  assert.equal(read('tsconfig.json'), '../../tsconfig.base.json')
  assert.deepEqual(readdirSync(dir), ['tsconfig.json'])
})

for (const template of ['ui_flat', 'three_ui', 'three_wave', 'text_idle']) {
  test(template + ' initializes in place without staging, committing or editing user files', (t) => {
    const { put, path, read, git, create } = workspace(t)
    put('notes.md', '{{GAME_NAME}} ui-flat-template ../../tsconfig.base.json')
    put('.gitignore', 'private/')
    put('.npmrc', 'audit=false')
    put('AGENTS.md', 'existing instructions')
    git('init', '-q')
    git('add', 'notes.md')
    const staged = git('ls-files', '--stage')
    create(template)
    assert.equal(git('ls-files', '--stage'), staged)
    assert.equal(read('notes.md'), '{{GAME_NAME}} ui-flat-template ../../tsconfig.base.json')
    assert.equal(read('AGENTS.md'), 'existing instructions')
    assert.equal(read('.gitignore'), 'private/')
    assert.equal(read('.npmrc'), 'audit=false')
    assert.ok(existsSync(path('tsconfig.base.json')))
    assert.equal(JSON.parse(read('tsconfig.json')).extends, './tsconfig.base.json')
    const lock = read('hgf_lock.json')
    assert.equal(JSON.parse(lock).template, template)
    put('index.html', 'user edit')
    create(template)
    assert.equal(read('index.html'), 'user edit')
    assert.equal(read('hgf_lock.json'), lock)
    assert.throws(() => create(template === 'ui_flat' ? 'text_idle' : 'ui_flat'), /不一致/)
  })
}
