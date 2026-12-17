// Only inspect paths the template needs. Never traverse or rewrite the user's tree.
import { constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const stat = (file) => lstatSync(file, { throwIfNoEntry: false });
const preserve = new Set(['.gitignore', '.npmrc', 'AGENTS.md', 'CLAUDE.md', 'README.md']);

export function inspectTarget(dir, template) {
    const root = stat(dir);
    if (!root) return 'empty';
    if (!root.isDirectory()) throw Error('目标必须是目录，不能是文件或符号链接：' + dir);
    const entries = readdirSync(dir);
    if (!entries.length) return 'empty';
    const lock = path.join(dir, 'hgf_lock.json');
    if (stat(lock)) {
        if (!stat(lock).isFile()) throw Error('hgf_lock.json 必须是普通文件');
        const current = JSON.parse(readFileSync(lock, 'utf8')).template;
        if (current !== template)
            throw Error('已有 HGF 模板 ' + current + ' 与请求的 ' + template + ' 不一致，保留原项目');
        return 'hgf';
    }
    if (
        entries.some(
            (name) =>
                [
                    'package.json',
                    'package-lock.json',
                    'yarn.lock',
                    'pnpm-lock.yaml',
                    'index.html',
                    'project.godot',
                    'ProjectSettings',
                    'game.project',
                    'game.json',
                    'Cargo.toml',
                    'pyproject.toml',
                ].includes(name) || /\.(uproject|csproj|gd|lua|py|[cm]?[jt]sx?)$/i.test(name),
        )
    )
        return 'project';
    const src = path.join(dir, 'src');
    if (stat(src)?.isDirectory() && readdirSync(src).some((name) => !name.startsWith('.'))) return 'project';
    return 'seed';
}

export function installTemplate(stage, target, check) {
    const files = [];
    const conflicts = [];
    function visit(rel) {
        for (const item of readdirSync(path.join(stage, rel), { withFileTypes: true })) {
            const name = path.join(rel, item.name);
            const existing = stat(path.join(target, name));
            if (item.isDirectory()) {
                if (existing && !existing.isDirectory()) conflicts.push(name);
                else visit(name);
            } else if (!existing) {
                files.push(name);
            } else if (existing.isFile() && preserve.has(name)) {
                console.log('[保留] ' + name);
            } else {
                conflicts.push(name);
            }
        }
    }
    visit('');
    if (conflicts.length)
        throw Error(
            '模板路径冲突，未写入项目：' +
                conflicts.join(', ') +
                '。若要接入已有工程，请直接运行 /game-studios-init。',
        );
    if (check) {
        console.log('[预览] 将新增 ' + files.length + ' 个文件，未写入项目');
        return;
    }
    // Write the lock last. Exclusive copies also protect files created since preflight.
    files.sort((a, b) => Number(a === 'hgf_lock.json') - Number(b === 'hgf_lock.json'));
    for (const name of files) {
        const dest = path.join(target, name);
        mkdirSync(path.dirname(dest), { recursive: true });
        copyFileSync(path.join(stage, name), dest, constants.COPYFILE_EXCL);
    }
    console.log('  已新增 ' + files.length + ' 个文件');
}
