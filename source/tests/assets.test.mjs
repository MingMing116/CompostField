import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../',import.meta.url));
const version = JSON.parse(readFileSync(path.join(root,'package.json'))).version;
const farmerName = `compost-standalone-v${version}.zip`;
const sourceName = `compost-github-v${version}.zip`;

test('desktop and phone publish one versioned model package and an offline mobile shell', async t => {
  const work = mkdtempSync(path.join(tmpdir(),'compost-check-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  const ignored = new Set(['.git','.openai','.env','.dev.vars','dist','public-site','node_modules','.wrangler','release-build','__pycache__']);
  cpSync(root,work,{recursive:true,filter:file=>!ignored.has(path.basename(file))});
  const url='https://example.invalid/releases/'+farmerName+'?v=3&t=5';
  const env={...process.env,COMPOST_STANDALONE_URL:url};
  const local=path.join(root,'release-build/mobile-runtime/wllama-2.3.7.tgz');
  if (!env.COMPOST_MOBILE_WLLAMA_TGZ && existsSync(local)) env.COMPOST_MOBILE_WLLAMA_TGZ=local;
  execFileSync(process.execPath,['scripts/build.mjs','--pages'],{cwd:work,env});
  const pub = path.join(work,'public-site');
  const read = name=>readFileSync(path.join(pub,name),'utf8');
  assert.ok(read('get/index.html').includes(url.replaceAll('&','&amp;')));
  for (const base of ['','mobile/']) {
    const html = read(base+'index.html');
    assert.ok(html.includes(base ? 'href="../get/"' : 'href="./get/"'));
    assert.ok(!html.includes('기본 계산기 ZIP'));
    for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
      const uri = match[1];
      if (!uri.startsWith('./')) continue;
      assert.ok(existsSync(path.resolve(pub,base,uri.split('#')[0])),base+uri+' must be published');
    }
  }
  assert.ok(read('index.html').includes('href="./mobile/#model"'));
  const phone=read('mobile/index.html');
  assert.ok(phone.includes('name="compost-phone-standalone"'));
  let end=-1;
  for (const entry of ['lib/sha256.umd.min.js','lib/archive.js','lib/model-store.js','llm/inventory.js','llm/adapter.js','phone.js','chat.js']) {
    const pos=phone.indexOf('src="./'+entry+'"');
    assert.ok(pos>end,entry+' must be ordered before chat.js');
    end=pos;
  }
  const sw = read('mobile/sw.js');
  assert.ok(!sw.includes('__PRECACHE_FILES__'));
  for (const file of ['llm/engine.js','llm/wasm.js','llm/prototypes.js','lib/archive.js','index.html','assets/quick-guide.pdf']) {
    assert.ok(sw.includes(JSON.stringify(file)),file+' must be precached');
  }
  assert.ok(!existsSync(path.join(pub,'mobile/llm/model-000.js')));
  for (const name of ['compost-offline.zip','compost-standalone.zip',farmerName]) {
    assert.ok(!existsSync(path.join(pub,'downloads',name)),name+' must never return a lightweight archive');
  }
  const python = process.env.PYTHON || 'python3';
  execFileSync(python,['-c',`
from pathlib import Path
from zipfile import ZipFile
import sys
with ZipFile(Path("public-site/downloads") / sys.argv[1]) as z:
    paths=set(z.namelist())
    for name in ["00_처음_열기.txt", "app/phone.js", "app/download.html", "app/lib/archive.js", "app/lib/model-store.js",
                 "worker/download.mjs", "worker/release-seed.mjs", "scripts/mobile_engine.py", "scripts/phone-sw.js", "standalone/part-hashes.json", "standalone/phone-start.html",
                 "standalone/adapter.js", "standalone/prototypes.js", "standalone/build_parts.py", "standalone/evaluation/build_topic_vectors.py",
                 "standalone/native/launcher/cpuid_windows_amd64.s", "standalone/native/launcher/phone-qr.js",
                 "standalone/native/NOTICE/COPYING", ".github/workflows/release.yml", ".github/workflows/pages.yml"]:
        assert name in paths, name
    assert not any(n.endswith((".zip",".exe",".gguf",".wasm")) or n.startswith(("release-build/",".git/","dist/",".openai/")) for n in paths)
    assert b"example.invalid/releases" not in z.read("app/index.html")
    assert len(z.read("app/assets/quick-guide.pdf"))>1000
`,sourceName],{cwd:work});
  execFileSync(process.execPath,['scripts/build.mjs'],{cwd:work,env});
  const {default:worker} = await import(pathToFileURL(path.join(work,'dist/server/index.js')).href);
  const get=(name,method='GET')=>worker.fetch(new Request('https://example.invalid/'+name,{method}),{});
  const index=await get('mobile/');
  const hostedPhone=await index.text();
  assert.ok(hostedPhone.includes('id="phoneDownload"'));
  assert.ok(hostedPhone.includes('data-phone-model'));
  assert.equal(await (await get('phone/')).text(),hostedPhone);
  assert.equal((await get('phone')).headers.get('Location'),'/phone/');
  assert.equal((await get('get')).headers.get('Location'),'/get/');
  assert.ok((await (await get('get/')).text()).includes('/downloads/'+farmerName));
  assert.equal((await get('phone/model-parts/000.bin')).status,503);
  assert.equal((await get('phone/model-parts/056.bin')).status,404);
  assert.equal((await get('mobile')).headers.get('Location'),'/mobile/');
  const workerSw=await (await get('mobile/sw.js')).text();
  const pagesSw=readFileSync(path.join(pub,'mobile/sw.js'),'utf8');
  const normalizeBuildId = text => text.replace(/(const name = prefix \+ ')[^']+/, "$1BUILD");
  assert.equal(normalizeBuildId(workerSw),normalizeBuildId(pagesSw));
  for (const file of ['mobile/llm/wasm.js','mobile/assets/quick-guide.pdf','downloads/'+sourceName]) {
    const result=await get(file);
    assert.equal(result.status,200);
    assert.ok(Buffer.from(await result.arrayBuffer()).equals(readFileSync(path.join(pub,file))));
  }
  for (const alias of ['compost-offline.zip','compost-standalone.zip',farmerName]) {
    for (const method of ['GET','HEAD']) {
      const res=await get('downloads/'+alias,method);
      assert.equal(res.status,302);
      assert.equal(res.headers.get('location'),url);
      assert.equal(res.headers.get('cache-control'),'no-store');
    }
  }
  assert.equal((await get('mobile/llm/model-000.js')).status,404);
});
