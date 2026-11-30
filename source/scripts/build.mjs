import {access, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
const resolve = (...parts) => path.join(root,...parts);
const pages = process.argv.includes('--pages');
const bundledPhoneModel = pages && process.env.COMPOST_BUNDLED_PHONE_MODEL === '1';
const version = JSON.parse(await readFile(resolve('package.json'),'utf8')).version;
const sourceName = `compost-github-v${version}.zip`;
const farmerName = `compost-standalone-v${version}.zip`;
const aliases = [farmerName,'compost-offline.zip','compost-standalone.zip'];
const out = resolve(pages ? 'public-site' : 'dist');
const types = {'.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8',
  '.txt':'text/plain; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg',
  '.md':'text/plain; charset=utf-8','.woff2':'font/woff2','.pdf':'application/pdf','.zip':'application/zip'};
const binary = new Set(['.png','.jpg','.woff2','.pdf','.zip']);
const site = new Map();
const python = process.env.PYTHON || 'python3';
const hash = data => createHash('sha256').update(data).digest('hex');
const escapeAttr = text => text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');

function downloadUrl(value) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Expected a plain HTTPS download URL.');
  return url.href;
}
const fullUrl = downloadUrl(process.env.COMPOST_STANDALONE_URL);
// The hosted hub advertises only the Windows release already available in its bucket.
const availableWindowsVersion = !pages && !fullUrl ? '3.6.0' : version;
const availableWindowsName = `compost-standalone-v${availableWindowsVersion}.zip`;
const downloadTarget = pages ? fullUrl : '/downloads/' + availableWindowsName;
const mobileDir = pages ? 'mobile/' : 'phone/';
const publicBase = downloadUrl(process.env.COMPOST_PUBLIC_BASE);
const publicPhone = publicBase ? new URL(mobileDir+'#model',publicBase).href : '';
function buildIndex(template, mobile) {
  const hub = mobile ? '../get/' : './get/';
  const fullLink = `<a class="standalone-download" href="${hub}">프로그램 다운로드</a>`;
  const mobileLink = mobile
    ? '<button type="button" class="mobile-entry" data-phone-model data-open-chat="model" aria-controls="compostChat" aria-haspopup="dialog">휴대폰 모델 받기</button>'
    : `<a class="mobile-entry" href="./${mobileDir}#model">휴대폰 모델 받기</a>`;
  let result = template.replaceAll('<!--STANDALONE_DOWNLOAD-->',fullLink)
    .replaceAll('<!--MOBILE_ENTRY-->',mobileLink)
    .replaceAll('<!--PHONE_ZIP-->',mobile && downloadTarget
      ? `<a class="phone-zip" id="phoneZipPage" href="${hub}">Windows ZIP 파일 받기</a>` : '');
  if (mobile && publicPhone) result = result.replace('</head>',`<meta name="compost-public-mobile-url" content="${escapeAttr(publicPhone)}">\n</head>`);
  if (mobile && pages && !fullUrl && !bundledPhoneModel) result = result.replace('</head>','<meta name="compost-file-only" content="1">\n</head>');
  if (mobile) {
    const tag = '<script defer src="./chat.js"></script>';
    if (!result.includes(tag)) throw new Error('Missing chat.js entry in farmer HTML.');
    const scripts = ['lib/sha256.umd.min.js','lib/archive.js','lib/model-store.js','llm/inventory.js','llm/adapter.js','phone.js'];
    result = result.replace('</head>','<meta name="compost-phone-standalone" content="1">\n</head>')
      .replace(tag,scripts.map(name=>`<script defer src="./${name}"></script>`).join('')+tag);
  }
  return result;
}
function buildHub(template) {
  const zipAddress = pages ? fullUrl : publicBase && new URL(downloadTarget,publicBase).href;
  const versionNote = availableWindowsVersion === version ? '' :
    `<p>웹과 휴대폰에서는 v${version}을 사용합니다. 이 사이트에서 받을 수 있는 Windows 실행본은 v${availableWindowsVersion}입니다.</p>`;
  const zip = downloadTarget ? `${versionNote}<p>약 361 MB입니다. ZIP 압축을 풀고 안에 있는 퇴비비교실.exe를 실행하세요.</p>
    <a class="btn" id="zipLink" href="${escapeAttr(downloadTarget)}" download="${availableWindowsName}">Windows v${availableWindowsVersion} ZIP 내려받기</a><span class="status" id="zipStatus" role="status"></span>
    <details><summary>주소로 다운로드</summary><p class="note">다운로드 창이 열리지 않으면 아래 주소를 복사해서 일반 브라우저에 붙여넣으세요.</p>
    <label for="zipAddress">ZIP 파일 주소</label><div class="row"><input type="url" id="zipAddress" readonly value="${escapeAttr(zipAddress || '')}"><button type="button" data-copy="zipAddress">주소 복사</button></div><span class="status" role="status"></span></details>`
    : '<p>이 사이트에 등록된 실행 파일이 아직 없습니다.</p>';
  return template.replace('__PHONE__','../'+mobileDir+'#model')
    .replace('__PHONE_LABEL__',(downloadTarget || bundledPhoneModel) ? '휴대폰 모델 받기' : '휴대폰 도우미 열기')
    .replace('__PHONE_DETAILS__',(downloadTarget || bundledPhoneModel)
      ? '휴대폰용 화면에서 질문 모델을 한 번 받으면 됩니다. 약 347 MB이며, 저장한 브라우저에서 사용합니다.'
      : '기본 질문을 바로 사용하거나, 이미 가지고 있는 모델 내장 ZIP을 모바일 화면에서 가져올 수 있습니다.')
    .replace('__PHONE_PUBLIC__',escapeAttr(publicPhone)).replace('__ZIP_SECTION__',zip);
}
function add(name, data) {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  site.set(name,{bytes,type:types[path.extname(name)]});
}
async function buildFiles(temp) {
  const dir = resolve('app/assets');
  const entries = await readdir(dir,{recursive:true,withFileTypes:true});
  const files = entries.filter(e=>e.isFile() && types[path.extname(e.name)])
    .map(e=>path.relative(resolve('app'),path.join(e.parentPath,e.name)).split(path.sep).join('/'));
  const template = await readFile(resolve('app/index.html'),'utf8');
  add('get/index.html',buildHub(await readFile(resolve('app/download.html'),'utf8')));
  add('index.html',buildIndex(template,false));
  add('mobile/index.html',buildIndex(template,true));
  for (const file of ['style.css','farm.js','dialog.js','purchase-intents.js','knowledge-intents.js','chat.js',...files]) {
    const bytes = await readFile(resolve('app',file));
    add(file,bytes);
    add('mobile/'+file,bytes);
  }
  for (const file of ['phone.js','lib/sha256.umd.min.js','lib/hash-wasm-LICENSE.txt','lib/archive.js','lib/model-store.js']) {
    add('mobile/'+file, await readFile(resolve('app',file)));
  }
  const llm = path.join(temp,'llm');
  execFileSync(python,[resolve('scripts/mobile_engine.py'),llm]);
  for (const name of ['engine.js','wasm.js']) add('mobile/llm/'+name,await readFile(path.join(llm,name)));
  for (const name of ['adapter.js','prototypes.js']) add('mobile/llm/'+name,await readFile(resolve('standalone',name)));
  for (const name of ['wllama-LICENSE.txt','llama-LICENSE.txt','ENGINE-NOTICE.txt']) {
    add('mobile/llm/'+name,await readFile(resolve('standalone/mobile-licenses',name)));
  }
  add('mobile/llm/model-LICENSE.txt',await readFile(resolve('standalone/licenses/model-LICENSE.txt')));
  const {model} = JSON.parse(await readFile(resolve('standalone/assets.json'),'utf8'));
  const partHashes = JSON.parse(await readFile(resolve('standalone/part-hashes.json'),'utf8'));
  const count = Math.ceil(model.bytes/(6*1024*1024));
  if (!Array.isArray(partHashes) || count !== partHashes.length || partHashes.some(v=>!/^[a-f0-9]{64}$/.test(v))) {
    throw new Error('Unexpected mobile model hash manifest');
  }
  const parts = partHashes.map((value,i)=>'model-'+String(i).padStart(3,'0')+'.js');
  add('mobile/llm/inventory.js','globalThis.CompostEmbeddedInventory='+
    JSON.stringify({modelName:model.name,bytes:model.bytes,sha256:model.sha256,parts,partHashes})+';\n');
  const phoneAssets = [...site.keys()].filter(name=>name.startsWith('mobile/')).sort();
  const buildHash = createHash('sha256');
  for (const file of phoneAssets) buildHash.update(file).update(site.get(file).bytes);
  const sw = await readFile(resolve('scripts/phone-sw.js'),'utf8');
  buildHash.update(sw);
  add('mobile/sw.js',sw.replace('__BUILD_ID__',version+'-'+buildHash.digest('hex').slice(0,16))
    .replace('__PRECACHE_FILES__',JSON.stringify(phoneAssets.map(file=>file.slice('mobile/'.length)))));
  const source = path.join(temp,sourceName);
  execFileSync(python,[resolve('scripts/pack_source.py'),source]);
  add('downloads/'+sourceName,await readFile(source));
}

async function publishPages() {
  for (const [name,{bytes}] of site) {
    const dest = path.join(out,name);
    await mkdir(path.dirname(dest),{recursive:true});
    await writeFile(dest,bytes);
  }
  if (fullUrl) {
    // GitHub Pages has no server redirects. Old bookmarks go through its 404 page.
    const fallback = JSON.stringify(fullUrl).replaceAll('<','\\u003c');
    const names = JSON.stringify(aliases);
    const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>퇴비 비교실</title><p>페이지를 찾을 수 없습니다.</p><a href="${escapeAttr(downloadTarget)}">모델 내장 실행본 v${version} ZIP 받기</a><script>if(${names}.includes(location.pathname.split('/').pop())&&location.pathname.includes('/downloads/')) location.replace(${fallback});</script></html>`;
    await writeFile(path.join(out,'404.html'),html);
  }
  await writeFile(path.join(out,'.nojekyll'),'');
}
async function publishWorker() {
  // Deduplicate shared phone/desktop assets before serializing the Worker.
  const definitions = [];
  const keys = new Map();
  const rows = [];
  for (const [name,{type,bytes}] of site) {
    const id = type+' '+hash(bytes);
    if (!keys.has(id)) {
      const key='a'+keys.size;
      keys.set(id,key);
      const body = binary.has(path.extname(name))
        ? 'get body(){return decodeAsset('+JSON.stringify(bytes.toString('base64'))+')}'
        : 'body:'+JSON.stringify(bytes.toString('utf8'));
      definitions.push('const '+key+'={type:'+JSON.stringify(type)+','+body+'};');
    }
    rows.push(JSON.stringify('/'+name)+':'+keys.get(id));
  }
  const source = keys.get(site.get('downloads/'+sourceName).type+' '+hash(site.get('downloads/'+sourceName).bytes));
  rows.push('"/downloads/compost-github.zip":'+source);
  const handler = await readFile(resolve('worker/server.mjs'),'utf8');
  const download = await readFile(resolve('worker/download.mjs'),'utf8');
  const modelWorker = await readFile(resolve('worker/model-parts.mjs'),'utf8');
  const partPins = JSON.parse(await readFile(resolve('standalone/part-hashes.json'),'utf8'));
  const tokenHash = process.env.COMPOST_SEED_TOKEN_SHA || '';
  const modelTokenHash = process.env.COMPOST_MODEL_SEED_TOKEN_SHA || '';
  for (const value of [tokenHash,modelTokenHash]) {
    if (value && !/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid seeding token digest.');
  }
  const seed = tokenHash || modelTokenHash ? await readFile(resolve('worker/release-seed.mjs'),'utf8') : '';
  const uploadPins = modelTokenHash ? await readFile(resolve('worker/model-seed-hashes.mjs'),'utf8') : '';
  const zipSeedRoute = tokenHash
    ? 'const staged=await releaseSeed(request,env.BUCKET,'+JSON.stringify(tokenHash)+',standaloneZip,zipObjectKey(standaloneZip));if(staged)return staged;'
    : '';
  const modelSeedRoute = modelTokenHash
    ? 'const seeded=await releaseSeed(request,env.BUCKET,'+JSON.stringify(modelTokenHash)+',mobileRawModel,mobileModelObjectKey,mobileModelSeedHashes,"/_model-seed/","application/octet-stream");if(seeded)return seeded;'
    : '';
  const route = 'export default {async fetch(request,env={}){'+zipSeedRoute+modelSeedRoute+
    'const part=await modelPartDownload(request,env.BUCKET,phoneServingHashes);if(part)return part;'+
    'const result=await releaseDownload(request,env.BUCKET,'+JSON.stringify(fullUrl)+');return result || handleRequest(request,siteAssets);}};';
  const code = handler+'\n'+download+'\n'+modelWorker+'\nconst phoneServingHashes='+JSON.stringify(partPins)+';\n'+seed+'\n'+uploadPins+
    '\nfunction decodeAsset(s){return typeof Uint8Array.fromBase64==="function"?Uint8Array.fromBase64(s):Uint8Array.from(atob(s),c=>c.charCodeAt(0))}\n'
    +definitions.join('\n')+'\nconst siteAssets={'+rows.join(',\n')+'};\n'+route+'\n';
  await mkdir(path.join(out,'server'),{recursive:true});
  await writeFile(path.join(out,'server/index.js'),code);
  try {await access(resolve('.openai/hosting.json'));} catch {return;}
  await mkdir(path.join(out,'.openai'),{recursive:true});
  await cp(resolve('.openai/hosting.json'),path.join(out,'.openai/hosting.json'));
}
const temp = await mkdtemp(path.join(tmpdir(),'compost-build-'));
try {
  await buildFiles(temp);
  await rm(out,{recursive:true,force:true});
  await mkdir(out,{recursive:true});
  if (pages) await publishPages(); else await publishWorker();
  console.log('Built '+(pages?'GitHub Pages':'Worker')+' with the offline phone interface.');
} finally {await rm(temp,{recursive:true,force:true});}
