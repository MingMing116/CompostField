import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';

const files = ['index.html','chat.js','llm/wasm.js'];
const html = '<html><meta name="compost-phone-standalone" content="1"></html>';
const scope='https://example.invalid/farm/mobile/';
const source=readFileSync(new URL('../scripts/phone-sw.js',import.meta.url),'utf8')
  .replace('__BUILD_ID__','v').replace('__PRECACHE_FILES__',JSON.stringify(files));

async function install(serve) {
  const handlers = new Map(); const stored = new Map(); let deleted=false;
  const cache = {put:async(key,value)=>stored.set(key.url,await value.text())};
  const self = {registration:{scope},addEventListener:(name,fn)=>handlers.set(name,fn),skipWaiting:async()=>{}};
  runInNewContext(source,{self,URL,Request,
    caches:{open:async()=>cache, delete:async()=>{deleted=true; stored.clear();}},
    fetch:async request=>{
      assert.equal(request.redirect,'error');
      assert.equal(request.credentials,'same-origin');
      return serve(new URL(request.url).pathname.split('/').pop());
    }});
  let promise;handlers.get('install')({waitUntil:p=>{promise=p;}});
  try { await promise; } catch (error) { assert.ok(deleted); assert.equal(stored.size,0); throw error; }
  return stored;
}
const good = name=>name==='index.html'
  ? new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}})
  : new Response('void 0',{headers:{'Content-Type':'text/javascript'}});
test('phone caches the calculator page and refuses login HTML returned for a shell or script', async () => {
  const files=await install(good);
  assert.equal(files.get(scope+'index.html'),html);
  for (const blocked of ['index.html','chat.js']) {
    await assert.rejects(install(name=>name===blocked
      ? new Response('<html>로그인</html>',{headers:{'Content-Type':'text/html'}}) : good(name)));
  }
});
