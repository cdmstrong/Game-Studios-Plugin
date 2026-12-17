// Local Vite build only. Accept public placements for this app, never credentials.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [prefix, dest, mode, ...extra] = process.argv.slice(2);
function check(condition, message) { if (!condition) throw Error(message); }
check(/^[a-z][a-z0-9-]*$/.test(prefix || '') && /^[a-zA-Z0-9_-]+\.zip$/.test(basename(dest || '')) &&
  ['off', 'ads'].includes(mode) && !extra.length, '用法 node pack-taptap.mjs 前缀 offline/game-v1.zip ads|off');
check(!existsSync(dest), '目标已存在，请保留旧包并更换文件名。');
const tags = { rewarded: mode === 'ads' ? 'taptap' : 'off' };
if (mode === 'ads') {
  for (const orientation of ['portrait','landscape']) {
    const id = process.env['TAP_' + orientation.toUpperCase()]?.trim();
    if (!id) continue;
    check(/^[a-zA-Z0-9_-]+$/.test(id), '请检查广告位格式');
    tags['tap-' + orientation] = id;
  }
  check(Object.keys(tags).length > 1, '广告版至少需要一个当前应用已核验的广告位。');
}
const req = createRequire(resolve('package.json'));
const { build } = await import(pathToFileURL(req.resolve('vite')));
const temp = mkdtempSync(join(tmpdir(), 'tap-h5-'));
const outDir = join(temp, 'game');
try {
  await build({
    base: './', build: { outDir, sourcemap: false, emptyOutDir: false },
    plugins: [{
      name: 'tap-h5-channel',
      transformIndexHtml(html) {
        check(!new RegExp('name\\s*=\\s*["\x27]?' + prefix + '-', 'i').test(html), '源 HTML 已设置渠道，请先核对。');
        return Object.entries(tags).map(([key, content]) => ({
          tag: 'meta', attrs: { name: prefix + '-' + key, content }, injectTo: 'head-prepend',
        }));
      },
    }],
  });
  let bridge = false;
  for (const file of readdirSync(outDir, { recursive: true, withFileTypes: true })) {
    const path = join(file.parentPath, file.name);
    check(!file.isSymbolicLink() && !/^\.|^(node_modules|src)$|\.(map|tsx?|pem|key)$/i.test(file.name), '检查非运行时文件 ' + path);
    if (file.isFile() && /\.m?js$/.test(file.name)) {
      const js = readFileSync(path, 'utf8');
      bridge ||= js.includes('createRewardedVideoAd');
      check(!/test-portrait|test-landscape|channel-fixture/.test(js), '检查测试代码 ' + path);
    }
  }
  check(mode !== 'ads' || bridge, '未找到 TapTap 激励视频接口，不能只注入参数。');
  const zip = join(temp, 'release.zip');
  execFileSync('zip', ['-qr', zip, 'game'], {cwd:temp});
  execFileSync('unzip', ['-tq',zip]);
  const html = execFileSync('unzip', ['-p',zip,'game/index.html'], {encoding:'utf8'});
  const meta = html.match(/<meta\b[^>]*>/gi) || [];
  const channel = meta.filter(tag => /\bname\s*=\s*['"]?[^'"\s>]*-(rewarded|tap-portrait|tap-landscape|iap|app-key|cp-id|price-fen)\b/i.test(tag));
  check(channel.length === Object.keys(tags).length && Object.entries(tags).every(([k,v]) =>
    channel.some(tag => tag.includes('name="' + prefix + '-' + k + '"') && tag.includes('content="' + v + '"'))),
    'ZIP 中的渠道、广告位或支付配置与目标不符。');
  mkdirSync(dirname(dest), {recursive:true});
  copyFileSync(zip, dest, constants.COPYFILE_EXCL);
  const bytes = readFileSync(dest);
  console.log(JSON.stringify({dest, mode, entry:'game/index.html', bytes:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex')}));
} finally { rmSync(temp, {recursive:true, force:true}); }
