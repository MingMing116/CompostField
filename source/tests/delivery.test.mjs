import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {releaseDownload,zipObjectKey,standaloneZip} from '../worker/download.mjs';
import {releaseSeed,releasePartHashes} from '../worker/release-seed.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const bytes=Uint8Array.from([80,75,3,4,25,26,27,28,29,30]);
const release={filename:'one.zip',bytes:bytes.length,sha256:digest(bytes)};
const key=zipObjectKey(release);
const when=new Date('2026-11-29T12:34:56Z');
const makeRequest=(path,options) => new Request('https://example.test'+path,options);

function mockBucket() {
  let object, parts=new Map(), metadata;
  const checkKey=k=>assert.equal(k,key);
  const multipart={
    async uploadPart(partNumber,data) {
      const etag=digest(data); parts.set(partNumber,{data:new Uint8Array(data),etag}); return {partNumber,etag};
    },
    async complete(receipts) {
      if (receipts.some(r=>parts.get(r.partNumber)?.etag!==r.etag)) throw new Error('invalid receipts');
      object={size:Buffer.concat([...parts.values()].map(x=>x.data)).length,customMetadata:metadata,uploaded:when};
      return object;
    }
  };
  return {
    async head(k) {checkKey(k);return object;},
    async createMultipartUpload(k,opts) {checkKey(k);metadata=opts.customMetadata;return {uploadId:'test-in-progress'};},
    resumeMultipartUpload(k,id) {checkKey(k);assert.equal(id,'test-in-progress');return multipart;},
    async get(k,opts) {
      checkKey(k);let payload=bytes;
      if(opts?.range)payload=bytes.slice(opts.range.offset,opts.range.offset+opts.range.length);
      return {...object,body:new Response(payload).body};
    }
  };
}

test('pinned input segments cover the complete production ZIP',()=>{
  assert.equal(Math.ceil(standaloneZip.bytes/8388608),releasePartHashes.length);
  assert.ok(releasePartHashes.every(x=>/^[a-f0-9]{64}$/.test(x)));
});

test('pinned multipart upload, publication, ranges, conditional restart and HEAD', async()=>{
  const bucket=mockBucket(),token='test-only-credential',tokenHash=digest(token);
  const seed=(action,opts={})=>releaseSeed(makeRequest('/_release-seed/'+action,{
    method:action.startsWith('part')?'PUT':'POST',...opts,
    headers:{Authorization:'Bearer '+token,...opts.headers}
  }),bucket,tokenHash,release,key,[release.sha256]);
  const fetchZip=(headers={},method='GET',name=release.filename)=>releaseDownload(makeRequest('/downloads/'+name,{headers,method}),bucket,'https://fallback.invalid/file',release);
  assert.equal((await fetchZip()).status,302);
  assert.equal((await seed('begin',{headers:{Authorization:'Bearer wrong'}})).status,401);
  assert.equal((await seed('begin',{method:'PUT'})).status,405);
  assert.deepEqual(await (await seed('begin')).json(),{uploadId:'test-in-progress'});
  const path='part?uploadId=test-in-progress&partNumber=1';
  assert.equal((await seed(path,{body:new Uint8Array(5)})).status,400);
  assert.equal((await seed(path,{body:new Uint8Array(bytes.length+1)})).status,400);
  assert.equal((await seed(path,{body:new Uint8Array(bytes.length)})).status,422);
  assert.equal((await seed(path.replace('partNumber=1','partNumber=2'),{body:bytes})).status,400);
  const receipt=await (await seed(path,{body:bytes})).json();
  assert.equal(receipt.partNumber,1);
  assert.deepEqual(await (await seed(path,{body:bytes})).json(),receipt);
  assert.equal((await seed('complete',{body:JSON.stringify({uploadId:'test-in-progress',parts:[]})})).status,400);
  assert.equal((await seed('complete',{body:JSON.stringify({uploadId:'test-in-progress',parts:[{partNumber:1,etag:'incorrect'}]})})).status,409);
  const finished=await seed('complete',{body:JSON.stringify({uploadId:'test-in-progress',parts:[receipt]})});
  assert.deepEqual(await finished.json(),{ready:true,bytes:10,sha256:release.sha256});
  assert.equal((await (await seed('begin')).json()).ready,true);
  for(const name of [release.filename,'compost-offline.zip','compost-standalone.zip']) {
    const full=await fetchZip({},'GET',name),head=await fetchZip({},'HEAD',name);
    assert.equal(full.status,200);assert.equal(head.status,200);
    assert.equal(full.headers.get('content-length'),'10');
    assert.equal(full.headers.get('content-type'),'application/zip');
    assert.equal(full.headers.get('content-disposition'),'attachment; filename="one.zip"');
    assert.equal(full.headers.get('accept-ranges'),'bytes');
    assert.deepEqual(await full.bytes(),bytes);assert.equal(await head.text(),'');
  }
  for (const [input,start,stop] of [['0-3',0,3],['5-',5,9],['-2',8,9],['3-99',3,9],['-999',0,9]]) {
    const r=await fetchZip({Range:'bytes='+input});
    assert.equal(r.status,206);
    assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+stop+'/10');
    assert.equal(r.headers.get('content-length'),String(stop-start+1));
    assert.deepEqual(await r.bytes(),bytes.slice(start,stop+1));
  }
  for(const input of ['bytes=10-','bytes=-0','bytes=8-2','bytes=0-1,3-4']) {
    const r=await fetchZip({Range:input});
    assert.equal(r.status,416);assert.equal(r.headers.get('content-range'),'bytes */10');
  }
  const tag=(await fetchZip({},'HEAD')).headers.get('etag');
  assert.equal((await fetchZip({Range:'bytes=0-1','If-Range':tag})).status,206);
  assert.equal((await fetchZip({Range:'bytes=0-1','If-Range':when.toUTCString()})).status,206);
  for(const value of ['"old"','W/'+tag,new Date(0).toUTCString()]) {
    assert.equal((await fetchZip({Range:'bytes=0-1','If-Range':value})).status,200);
  }
  assert.equal((await fetchZip({'If-None-Match':tag})).status,304);
  assert.equal((await fetchZip({},'POST')).status,405);
  assert.equal(await releaseDownload(makeRequest('/unrelated'),bucket,'',release),null);
});

test('the 3.5.0 versioned URL still streams its own archived release', async () => {
  const sha = 'beb35f04daf37553f7e94ae5157b5fc73b4d0b3eb1bd11530273963906d797b6';
  const name = 'compost-standalone-v3.5.0.zip';
  const archive = {
    async head(key) {
      assert.equal(key, 'releases/' + sha + '/' + name);
      return {size:356509901,customMetadata:{sha256:sha}};
    }
  };
  const response = await releaseDownload(new Request('https://example.invalid/downloads/' + name, {method:'HEAD'}), archive);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), '356509901');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="' + name + '"');
});

test('the 3.6.0 versioned URL still resolves its original immutable release', async () => {
  const sha='a77e47b3d8297f24681390742687101e33a62fda54c690052c5396843b65f5f9';
  const name='compost-standalone-v3.6.0.zip';
  const bucket={ async head(key) {
    assert.equal(key,'releases/'+sha+'/'+name);
    return {size:361386282,customMetadata:{sha256:sha}};
  }};
  const response=await releaseDownload(makeRequest('/downloads/'+name,{method:'HEAD'}),bucket);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('etag'),'"sha256-'+sha+'"');
  assert.equal(response.headers.get('content-length'),'361386282');
});

test('aliases serve previous complete release during staging, exact names never drift',async()=>{
  const current=standaloneZip;
  assert.equal(current.filename,'compost-standalone-v3.8.2.zip');
  const sha='a77e47b3d8297f24681390742687101e33a62fda54c690052c5396843b65f5f9';
  let ready=false;
  const bucket={ async head(key) {
    if (key===zipObjectKey(current)) return ready ? {size:current.bytes,customMetadata:{sha256:current.sha256}} : null;
    assert.equal(key,'releases/'+sha+'/compost-standalone-v3.6.0.zip');
    return {size:361386282,customMetadata:{sha256:sha}};
  }};
  for(const name of ['compost-standalone.zip','compost-offline.zip']){
    const result=await releaseDownload(makeRequest('/downloads/'+name,{method:'HEAD'}),bucket);
    assert.equal(result.status,302);
    assert.equal(result.headers.get('location'),'/downloads/compost-standalone-v3.6.0.zip');
    assert.equal(result.headers.get('cache-control'),'no-store');
  }
  const during=await releaseDownload(makeRequest('/downloads/'+current.filename,{method:'HEAD'}),bucket,'https://example.invalid/wrong.zip');
  assert.equal(during.status,503);
  assert.equal(during.headers.get('location'),null);
  const sameVersion='https://mirror.invalid/releases/'+current.filename+'?download=1';
  const mirrored=await releaseDownload(makeRequest('/downloads/'+current.filename,{method:'HEAD'}),bucket,sameVersion);
  assert.equal(mirrored.status,302);
  assert.equal(mirrored.headers.get('location'),sameVersion);
  ready=true;
  for(const name of [current.filename,'compost-standalone.zip','compost-offline.zip']){
    const result=await releaseDownload(makeRequest('/downloads/'+name,{method:'HEAD'}),bucket);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('etag'),'"sha256-'+current.sha256+'"');
  }
});
