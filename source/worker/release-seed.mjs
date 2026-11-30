// SHA-256 of each ordered 8 MiB segment of the pinned release ZIP.
export const releasePartHashes = [
  '127257e33b556b163115e12582caaa4dd32559034c8163724ca3bcdacdd03d6a',
  '8f71bd1a0011b81bc800ef67b6dc0618eaabbb8aed460dc2a14ea9d4da0f7051',
  '47733a0d895e3679396c3524d1ccbeedbeefd8ebee9ee900006637011f69dd95',
  '68738b8f91c482955c8be1bbc1212b294abcd5007223d0a44e5533a6481ead31',
  '3c2e0f2e38e0f7daed5a07266181053dfbaa8f3602b42a5d0d434a49c32ad3a1',
  '81bcce6f3d72d4c4e541aad3e92e35263fabac432454ffd589e1a47dcf6a3205',
  '05dcc1dab2a6de9b2d03228cb52b4a8915dfeead511a23682c0262e15ee13fc5',
  'e349736f181e2702df93c0c56adc6368670a2cbb09646fb34ab398c80eefacc9',
  '2dcf4c13f2be897487ab29d380c3c4fdcfb199c178bbce3993beaff486e4db5b',
  '7a3aa5a8cd9c2b5015304e86c657df3a6854bb879b828f80e7510f9cb402c3a7',
  '3bc69cb61f80e471defe5816a8da9bfb55fc3e16bae397eb30e06a03e5db5ad0',
  '7b3181b6ee46e5326fa9d6dd3ae2e99a0b8acf918bf92dfba63bd92e60601e71',
  'e63cdbf8f47095c90889780d0f7990c5d978161049aeee38fd025f8707c42608',
  '6c8156ce5358d359857542e158cb3ee6f6256740ef0bf4cd8e731396fc00d523',
  'da4f3ba45d7ee811d8e4927b4e48439d7b95d2820f0fa916cbd361ededa72712',
  '53e049c9bc737dfe7e40db4998e92d4186dd4ce53a1aa7ce9b373ef23688eee9',
  'd4d76dea8d95f5de2f8df5cb47ad0e3713bdff6d6877b6b22b8382ad39673751',
  'c98d0a7a31eb441946ca4d4eae13e15b23f0c92bf15309e9addc67ddf92b8f4a',
  'ec879dbceb30fc0fcb3dc78712a2cf3fc7a4ccc99ff2b86c87732f9617c5279c',
  'b262fd2f7fd790896f7177731b6e97af01b9d37b82dd78421a60e5fe09b073b7',
  'bd7dd7196a66526b0bea404a3d6ade6f0bbe7a08039c2a5d72c2144488f44d9d',
  '86b0e13fdabbb379c0e8fc95fdc0c3e06084df6c5ebcc263576924d0da5bc587',
  '7c9daf0788ff0362cd70f59828a134fcf8e365ceaedfc7a9d8a43b4d810db50d',
  '7e6e3b7ed3c538979343ecbf9ebde9ac553afd90c56f78cf970339f6084044a7',
  '6e6dc34d7cd36808a9c8fff4d33b29ba0b301256ab15f1b98ca1ce8d81b4bc15',
  '8b4f4700ae7fb4a63316610cc8eb9a06f851449c6a3b29306aaa9d582410c1af',
  '93fbc6235f2d7d9a6a250ba6d127be8e8a81b950d88011fc916aa423e929c150',
  'd762fa1b9a3a74eaddf083f08060fd1b6f94c8b1fc16ceb3b8f404b430ff264c',
  'd591f3c7d67efdc6a1f037bdd01dbf44aa7521c0588a6a806fe81e14c4d5c5ae',
  '6f0e291eb74fbd18c8b9cf26166b87a713d6259f28c3f261aacb22141e0e9ce4',
  '259991a4f90d19e2493dec5f4b48ef0ae7f5f61646e189896412e9cdd310ac6c',
  'e5e7240ed5991e5b53177a08109f3c3bc839fe777d693d8336f1c727d4bb0c13',
  '9c3703fec779991bc9f8d3e4a711a6c841bbc6e5073e8e55df375605fa36f3a3',
  '3442d63655e10f69f250d48828e454311563b334834f219044bfe345fd1bdbe1',
  '648eff92c5dd01dd84a0952a727282956ebf96189f5dcd44158ab7af1009d16b',
  'b9d9b7eb8d10cf907125b763f1f92e48d62ea06320d094af886da70b1f203903',
  '47f44d6f4d2ca12a1d6b5e60234297c975e791c18b18e3f7c07ffb8947153dd1',
  '0aa464a7c5c8d1fc336629abe3e465318886842279b15ac331ae43d696171e86',
  '48814bd8d61621a2ff5e7bd565ba63c9de1faf0df6ba04a3cc29528952c08af9',
  '95bac85c0d26d83319f7a229f9e523828b45473a5a279405012074e094e70bfb',
  '93b57e2dcdfbf3f1fe708428837fcf46b35d51ce2877b16db0ee6da529d81d40',
  '1c102fbcf1013e3f4d9d2de0682fe0fd9f1099ea73a063a64227094d1ec5f822',
  '00aea0d4044194b698cd95d5e317ab6451a5956f85ba999b6c2a14e689478f23',
  '94e4ef6925cb476ddd7aac0946853c454a0c50a6a587434d795e4618dbec41b2'
];

const releasePartBytes = 8 * 1024 * 1024;
const seedReply = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

async function matchingSeedToken(request, expectedHex) {
  if (!/^[a-f0-9]{64}$/.test(expectedHex)) return false;
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ') || header.length <= 7 || header.length > 2048) return false;
  const supplied = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(header.slice(7))));
  const target = Uint8Array.from(expectedHex.match(/../g),v=>parseInt(v,16));
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(supplied,target);
  let difference = 0;
  for (let i=0;i<target.length;i++) difference |= supplied[i] ^ target[i];
  return difference === 0;
}

async function seedBytes(request, limit, exact) {
  const supplied = request.headers.get('Content-Length');
  if (supplied !== null && (!/^\d+$/.test(supplied) || Number(supplied) > limit || (exact && Number(supplied) !== limit))) return null;
  if (!request.body) return null;
  const bytes = new Uint8Array(limit);
  const reader = request.body.getReader();
  let length = 0;
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      if (value.byteLength > limit - length) {
        await reader.cancel().catch(()=>{});
        return null;
      }
      bytes.set(value,length);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  if (exact && length !== limit) return null;
  return bytes.subarray(0,length);
}

const seedUploadId = value => typeof value === 'string' && /^[A-Za-z0-9+/._=~:-]{1,1024}$/.test(value);

export async function releaseSeed(request,bucket,tokenHash,release,key,hashes=releasePartHashes,base='/_release-seed/',mime='application/zip') {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(base)) return null;
  const op = url.pathname.slice(base.length);
  if (!['begin','part','complete'].includes(op)) return seedReply({error:'not found'},404);
  if (!await matchingSeedToken(request,tokenHash)) return seedReply({error:'unauthorized'},401);
  if (request.method !== (op === 'part' ? 'PUT' : 'POST')) return seedReply({error:'incorrect method'},405);
  if (!bucket) return seedReply({error:'storage unavailable'},503);
  const ready = () => seedReply({ready:true,bytes:release.bytes,sha256:release.sha256});
  try {
    if (op !== 'part') {
      const object = await bucket.head(key);
      if (object) {
        if (object.size !== release.bytes || object.customMetadata?.sha256 !== release.sha256) {
          return seedReply({error:'existing object mismatch'},409);
        }
        return ready();
      }
    }
    if (op === 'begin') {
      const pending = await bucket.createMultipartUpload(key,{
        customMetadata:{sha256:release.sha256},
        httpMetadata:{contentType:mime,contentDisposition:'attachment; filename="' + release.filename + '"'}
      });
      return seedReply({uploadId:pending.uploadId});
    }
    if (op === 'part') {
      const id = url.searchParams.get('uploadId');
      const rawNum = url.searchParams.get('partNumber') || '';
      const num = Number(rawNum);
      if (!seedUploadId(id) || !/^[1-9]\d*$/.test(rawNum) || !Number.isSafeInteger(num) || num>hashes.length) {
        return seedReply({error:'invalid part'},400);
      }
      const length = Math.min(releasePartBytes,release.bytes-(num-1)*releasePartBytes);
      const bytes = await seedBytes(request,length,true);
      if (!bytes) return seedReply({error:'incorrect part length'},400);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      const hex = Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
      if (hex !== hashes[num-1]) return seedReply({error:'incorrect part digest'},422);
      const part = await bucket.resumeMultipartUpload(key,id).uploadPart(num,bytes);
      return seedReply({partNumber:part.partNumber,etag:part.etag});
    }
    const body = await seedBytes(request,20*1024,false);
    if (!body) return seedReply({error:'invalid receipt list'},400);
    let receipt;
    try { receipt = JSON.parse(new TextDecoder().decode(body)); }
    catch { return seedReply({error:'invalid JSON'},400); }
    if (!receipt || !seedUploadId(receipt.uploadId) || !Array.isArray(receipt.parts) || receipt.parts.length !== hashes.length ||
        receipt.parts.some((part,i)=>!part || part.partNumber !== i+1 || typeof part.etag !== 'string' ||
            !/^[\x21-\x7e]{1,160}$/.test(part.etag))) return seedReply({error:'invalid receipt list'},400);
    const uploaded = await bucket.resumeMultipartUpload(key,receipt.uploadId).complete(
      receipt.parts.map(({partNumber,etag})=>({partNumber,etag})));
    if (uploaded.size !== release.bytes) return seedReply({error:'stored length mismatch'},409);
    return ready();
  } catch { return seedReply({error:'storage operation failed or upload no longer exists'},409); }
}
