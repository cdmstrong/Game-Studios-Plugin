// Local-only builder for a Vite H5 game that already reads a <prefix>-rewarded meta tag.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [prefix, dest, ...extra] = process.argv.slice(2);
function ensure(ok, message) { if (!ok) throw new Error(message); }
ensure(/^[a-z][a-z0-9-]*$/.test(prefix || '') && /^[a-zA-Z0-9_-]+\.zip$/.test(basename(dest || '')) && !extra.length,
  '用法 node pack-233.mjs 渠道前缀 offline/game-233-v1.zip');
ensure(!existsSync(dest), '目标包已存在，请换用新的文件名，以保留已验证的版本。');
ensure(existsSync('index.html') && existsSync('package.json'), '请在 Vite 游戏根目录运行。');
const req = createRequire(resolve('package.json'));
const { build } = await import(pathToFileURL(req.resolve('vite')));
const dir = mkdtempSync(join(tmpdir(), 'h5-release-'));
const outDir = join(dir, 'web');
try {
  await build({
    base: './',
    build: { outDir, target: ['chrome80', 'safari15'], sourcemap: false, emptyOutDir: false },
    plugins: [{
      name: '233-ads-only',
      transformIndexHtml(html) {
        ensure(!new RegExp('name\\s*=\\s*["\x27]?' + prefix + '-', 'i').test(html), '已有渠道参数，请勿重复注入。');
        return [
          { tag: 'meta', attrs: { name: prefix + '-rewarded', content: '233' }, injectTo: 'head-prepend' },
          { tag: 'script', attrs: { src: './compat.js' }, injectTo: 'head-prepend' },
        ];
      },
    }],
  });
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  ensure(html.includes('name="' + prefix + '-rewarded" content="233"') && html.includes('src="./compat.js"'), '缺少渠道或兼容脚本');
  ensure(!/<meta\b[^>]*\bname\s*=\s*["']?[^"'\s>]*-(?:iap|cp-id|app-key|price-fen|tap-portrait|tap-landscape)\b/i.test(html), '广告版混入支付或其他渠道参数');
  const files = readdirSync(outDir, { recursive: true });
  let sdk = false, channel = false;
  for (const name of files) {
    ensure(/^[a-zA-Z0-9_./@+-]+$/.test(name) && !/(^|\/)(\.|node_modules\b|src\/)|\.(map|tsx?|pem|key)$/i.test(name), '检查文件名或非运行时文件：' + name);
    if (!/\.m?js$/.test(name)) continue;
    const js = readFileSync(join(outDir, name), 'utf8');
    sdk ||= js.includes('cdn.233xyx.com/h5ad/') && js.includes('MetaH5Ad');
    channel ||= js.includes(prefix + '-');
    ensure(!/ad-fixture|window\.videoCallback|window\.MetaH5Ad\s*=\s*\{/.test(js), '发现测试广告标记：' + name);
  }
  ensure(sdk && channel, '未找到预期的 MetaH5Ad 或渠道前缀，请先核对实际 SDK 和渠道读取代码。');
  copyFileSync(new URL('./compat.js', import.meta.url), join(outDir, 'compat.js'), constants.COPYFILE_EXCL);
  const zip = join(dir, 'game.zip');
  execFileSync('zip', ['-qrD', zip, '.'], { cwd: outDir });
  execFileSync('unzip', ['-tq', zip]);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(zip, dest, constants.COPYFILE_EXCL);
  console.log(dest, 'SHA256', createHash('sha256').update(readFileSync(dest)).digest('hex'));
  console.log('本地构建完成。仍需 233 bundle-check、预览和客户端验证。');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
