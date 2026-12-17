import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, existsSync, readFileSync, lstatSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { requireThat } from './router.mjs'

export const digest = (data) => createHash('sha256').update(data).digest('hex')
export function gitAt(cwd, args, env = {}, input) {
  return execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd,
    env: { ...process.env, LC_ALL: 'C', ...env },
    maxBuffer: 64 * 1024 * 1024,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}
export function cleanInputs(task, head) {
  for (const file of new Set([...task.context, ...task.allowed_paths])) {
    const tracked = readFileInTree(head, file)
    if (!existsSync(file) && !tracked) continue
    requireThat(
      tracked && !gitAt('.', ['diff', '--name-only', '-z', head, '--', file]).length,
      'Child needs committed input: ' + file,
    )
  }
}
function readFileInTree(head, file) {
  return gitAt('.', ['ls-tree', '-z', head, '--', file]).length > 0
}

// Resolve only an exact registered child of this Git repository, from the Orca receipt.
export function childPath(workspace, head) {
  const trees = gitAt('.', ['worktree', 'list', '--porcelain', '-z'])
    .toString()
    .split('\0')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice(9))
  const path = trees.find((p) => workspace === p || workspace?.endsWith('::' + p))
  requireThat(
    path && realpathSync(path) !== realpathSync('.'),
    'Receipt does not identify a child checkout',
  )
  requireThat(
    gitAt(path, ['rev-parse', 'HEAD']).toString().trim() === head,
    'Child HEAD differs from pinned base',
  )
  return path
}
export function blobs(paths, cwd = '.') {
  return Object.fromEntries(
    paths.map((file) => {
      let path = cwd
      for (const part of file.split('/')) {
        path = join(path, part)
        requireThat(
          !lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink(),
          'Symlink in integration path: ' + file,
        )
      }
      const stat = lstatSync(path, { throwIfNoEntry: false })
      requireThat(!stat || stat.isFile(), 'Expected a regular file: ' + file)
      return [
        file,
        stat ? [stat.mode & 0o111 ? 'executable' : 'file', digest(readFileSync(path))] : null,
      ]
    }),
  )
}
export function binaryPatch(cwd, head, paths) {
  const temp = mkdtempSync(join(tmpdir(), 'studio-patch-'))
  const env = { GIT_INDEX_FILE: resolve(temp, 'index') }
  try {
    gitAt(cwd, ['read-tree', head], env)
    gitAt(cwd, ['add', '-f', '-A', '--', ...paths], env)
    return gitAt(
      cwd,
      [
        'diff',
        '--cached',
        '--binary',
        '--full-index',
        '--no-renames',
        '--no-ext-diff',
        '--no-textconv',
        head,
        '--',
        ...paths,
      ],
      env,
    )
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
