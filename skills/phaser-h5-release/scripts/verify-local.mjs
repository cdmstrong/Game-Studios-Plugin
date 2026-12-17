// Run from the target game root. Fail fast. Never upload, bind, or edit publish.json.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const root = process.cwd();
const req = createRequire(resolve('package.json'));
const tests = ['verify', 'verify-save', 'verify-rewarded', 'verify-channels'];
const found = tests.filter(n => existsSync('scripts/' + n + '.cjs'));
const missing = tests.filter(n => !found.includes(n));
if (missing.length) console.warn('本项目没有以下检查，需记录缺口', missing);
if (!found.includes('verify') || !found.includes('verify-save')) throw Error('缺少基础试玩或存档脚本，请先适配。');
const base = resolve('production/qa');
mkdirSync(base, {recursive:true});
const report = mkdtempSync(join(base,'local-'));
console.log('报告目录',report);
function run(name, args, env = {}, cwd = root) {
  const r = spawnSync(process.execPath, args, {
    cwd, env:{...process.env, ...env}, encoding:'utf8', maxBuffer:16*1024*1024,
  });
  const details = (r.stdout || '') + (r.stderr || '');
  writeFileSync(join(report,name+'.log'), details);
  if (r.error || r.status !== 0) throw r.error || Error(name+' 未通过\n'+details.slice(-1600));
  console.log(name,'通过',details.match(/STUDIO_VERIFY .*/)?.[0] || '');
}
function bin(packageName, command) {
  const file = req.resolve(packageName + '/package.json');
  const { bin } = JSON.parse(readFileSync(file,'utf8'));
  return resolve(file, '..', typeof bin === 'string' ? bin : bin[command]);
}
run('types',[bin('typescript','tsc'),'--noEmit']);
run('unit',[bin('vitest','vitest'),'run']);
const { createServer } = await import(pathToFileURL(req.resolve('vite')));
const server = await createServer({server:{host:'127.0.0.1',port:5276,strictPort:false,open:false}});
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  // Keep the in-process Vite server responsive while each browser check runs.
  for (const name of found) {
    const dir = join(report,name);
    mkdirSync(join(dir,'production/qa'),{recursive:true});
    const source = readFileSync('scripts/'+name+'.cjs','utf8');
    const acceptsUrl = source.includes('UI_FLAT_URL') || (source.includes('./verify-utils.cjs') &&
      readFileSync('scripts/verify-utils.cjs','utf8').includes('UI_FLAT_URL'));
    if (!acceptsUrl)
      throw Error('请让 verify 脚本读取 UI_FLAT_URL，避免误测其他项目。');
    const child = spawn(process.execPath,[resolve('scripts/'+name+'.cjs')],{
      cwd:dir,env:{...process.env,UI_FLAT_URL:url},stdio:['ignore','pipe','pipe'],
    });
    let log='';
    for (const stream of [child.stdout,child.stderr]) stream.on('data',data=>{log+=data});
    const status = await new Promise((ok,fail)=>{child.once('error',fail);child.once('close',ok)});
    writeFileSync(join(report,name+'.log'),log);
    if(status!==0) throw Error(name+' 未通过\n'+log.slice(-1400));
    console.log(name,log.match(/STUDIO_VERIFY .*/)?.[0] || '通过');
  }
} finally { await server.close(); }
run('build',[bin('vite','vite'),'build','--outDir',join(report,'web')]);
