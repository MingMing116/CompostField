import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream, readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import test from 'node:test';
import {modelPartDownload,mobilePartBytes,mobileModelObjectKey,mobileRawModel} from '../worker/model-parts.mjs';
const hashes=JSON.parse(readFileSync(new URL('../standalone/part-hashes.json',import.meta.url)));
const meta={size:mobileRawModel.bytes,customMetadata:{sha256:mobileRawModel.sha256}};
const origin='https://fixture.invalid/mobile/model-parts/';
const req=(n,options)=>new Request(origin+n,options);
function bucketFor(read=()=>new ReadableStream({start(controller){controller.close();}})) {
  const seen=[];
  return {seen, async head(key){seen.push(['head',key]);return meta;},
    async get(key,{range}) {seen.push(['get',key,range]);return {...meta,range,body:read(range)};}
  };
}
test('each GET/HEAD is one pinned object slice, including the shorter final part',async()=>{
  for(const n of [0,23,55]){
    const name=String(n).padStart(3,'0')+'.bin';
    const bucket=bucketFor();
    const offset=n*mobilePartBytes;
    const length=Math.min(mobilePartBytes,mobileRawModel.bytes-offset);
    const head=await modelPartDownload(req(name,{method:'HEAD'}),bucket,hashes);
    assert.equal(head.status,200);assert.equal(head.body,null);assert.deepEqual(bucket.seen,[['head',mobileModelObjectKey]]);
    assert.equal(head.headers.get('content-type'),'application/octet-stream');
    assert.equal(Number(head.headers.get('content-length')),length);
    assert.equal(head.headers.get('etag'),'"sha256-'+hashes[n]+'"');
    assert.equal(head.headers.get('content-digest'),'sha-256=:'+Buffer.from(hashes[n],'hex').toString('base64')+':');
    assert.match(head.headers.get('cache-control'),/private,.*immutable/);
    const conditional=await modelPartDownload(req(name,{headers:{'If-None-Match':head.headers.get('etag')}}),bucket,hashes);
    assert.equal(conditional.status,304);assert.equal(conditional.body,null);
    const body=await modelPartDownload(req(name),bucket,hashes);
    assert.equal(body.status,200);assert.deepEqual(bucket.seen.at(-1),['get',mobileModelObjectKey,{offset,length}]);
    await body.body.cancel();
  }
});
test('only exact pinned chunks are exposed; missing or mismatched metadata fails closed',async()=>{
  const b=bucketFor();
  for(const path of ['056.bin','999.bin','00.bin','model.gguf','000.BIN','000.bin/other','%2e%2e%2fprivate']){
    assert.equal((await modelPartDownload(req(path),b,hashes)).status,404);
  }
  assert.equal((await modelPartDownload(req('000.bin',{method:'POST'}),b,hashes)).status,405);
  assert.equal(b.seen.length,0);
  assert.equal(await modelPartDownload(new Request('https://fixture.invalid/downloads/compost-standalone.zip'),b,hashes),null);
  assert.equal((await modelPartDownload(req('000.bin',{method:'HEAD'}),{},hashes)).status,503);
  assert.equal((await modelPartDownload(req('000.bin',{method:'HEAD'}),{head:()=>({...meta,customMetadata:{sha256:'bad'}})},hashes)).status,503);
});
test('all 56 streamed pieces reproduce the exact model', {skip:!process.env.COMPOST_QA_GGUF},async()=>{
  const b=bucketFor(({offset,length})=>Readable.toWeb(createReadStream(process.env.COMPOST_QA_GGUF,{start:offset,end:offset+length-1})));
  const total=createHash('sha256');let size=0;
  for(let i=0;i<hashes.length;i++){
    const body=await modelPartDownload(req(String(i).padStart(3,'0')+'.bin'),b,hashes);
    assert.equal(body.status,200);
    const hash=createHash('sha256');let count=0;
    for await(const data of body.body){hash.update(data);total.update(data);count+=data.length;}
    assert.equal(count,Number(body.headers.get('content-length')));assert.equal(hash.digest('hex'),hashes[i]);size+=count;
  }
  assert.equal(b.seen.length,56);assert.equal(size,mobileRawModel.bytes);assert.equal(total.digest('hex'),mobileRawModel.sha256);
});
