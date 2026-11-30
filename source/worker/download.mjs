// Retain immutable coordinates for this exact, model-included distribution.
export const standaloneZip = Object.freeze({
  filename:'compost-standalone-v3.8.2.zip',
  sha256:'b09a64a29eaa2af87acf5e422aa2a89458ae609d559d02da378e06f5b04270f5',
  bytes:361436860
});

const v381StandaloneZip = Object.freeze({
  filename:'compost-standalone-v3.8.1.zip',
  sha256:'60d5c2538de5699e98193f3737578009739c8de695b6aea250377925a7ba848e',
  bytes:361432481
});

const v38StandaloneZip = Object.freeze({
  filename:'compost-standalone-v3.8.0.zip',
  sha256:'bb7d40ff8fe8224bf6be8f9e5634486c23b4eec87ee61d7c388c69bbf6dc1f1a',
  bytes:361428425
});

const v37StandaloneZip = Object.freeze({
  filename:'compost-standalone-v3.7.0.zip',
  sha256:'4fc2b58922bf0ec530b38cb61bd7400cf0501ee161bc80b444f4e9af8de4a097',
  bytes:361408025
});

const v36StandaloneZip = Object.freeze({
  filename:'compost-standalone-v3.6.0.zip',
  sha256:'a77e47b3d8297f24681390742687101e33a62fda54c690052c5396843b65f5f9',
  bytes:361386282
});

const priorStandaloneZip = Object.freeze({
  filename:"compost-standalone-v3.5.0.zip",
  sha256:"beb35f04daf37553f7e94ae5157b5fc73b4d0b3eb1bd11530273963906d797b6",
  bytes:356509901
});

export function zipObjectKey(release) {
  return 'releases/' + release.sha256 + '/' + release.filename;
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const length = BigInt(size);
  if (!match[1]) {
    const suffix = BigInt(match[2]);
    if (!suffix) return null;
    const start = suffix >= length ? 0 : Number(length - suffix);
    return {offset:start, length:size-start};
  }
  const first = BigInt(match[1]);
  const last = match[2] ? BigInt(match[2]) : length - 1n;
  if (first >= length || last < first) return null;
  const end = last < length ? Number(last) : size - 1;
  return {offset:Number(first), length:end - Number(first) + 1};
}

function ifRangeMatches(value, tag, uploaded) {
  if (!value || value === tag) return true;
  if (!uploaded || value.startsWith('"') || value.startsWith('W/')) return false;
  const since = Date.parse(value);
  return Number.isFinite(since) && Math.floor(uploaded.getTime() / 1000) <= Math.floor(since / 1000);
}

export async function releaseDownload(request, bucket, fallback, release = standaloneZip) {
  const path = new URL(request.url).pathname;
  const alias = path === '/downloads/compost-standalone.zip' || path === '/downloads/compost-offline.zip';
  const archive = [v381StandaloneZip,v38StandaloneZip,v37StandaloneZip,v36StandaloneZip, priorStandaloneZip].find(item=>path === '/downloads/' + item.filename);
  if (archive) {
    release = archive;
    fallback = '';
  }
  if (![release.filename, 'compost-standalone.zip', 'compost-offline.zip'].some(name=>path === '/downloads/' + name)) return null;
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, {status:405,headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
  }
  const key = zipObjectKey(release);
  const object = bucket && await bucket.head(key);
  if (!object) {
    if (alias && release === standaloneZip && bucket) {
      const previous = await bucket.head(zipObjectKey(v36StandaloneZip));
      if (previous?.size === v36StandaloneZip.bytes && previous.customMetadata?.sha256 === v36StandaloneZip.sha256) {
        return new Response(null,{status:302,headers:{Location:'/downloads/'+v36StandaloneZip.filename,'Cache-Control':'no-store'}});
      }
    }
    const versionedMirror = fallback && new URL(fallback, request.url).pathname.endsWith('/' + release.filename);
    if (fallback && (alias || release !== standaloneZip || versionedMirror)) {
      return new Response(null,{status:302,headers:{Location:fallback,'Cache-Control':'no-store'}});
    }
    return new Response(method === 'HEAD' ? null : '다운로드 파일을 준비하고 있습니다.',{
      status:503,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8','Retry-After':'60'}
    });
  }
  if (object.size !== release.bytes || object.customMetadata?.sha256 !== release.sha256) {
    return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'60'}});
  }
  const tag = '"sha256-' + release.sha256 + '"';
  const headers = new Headers({
    'Content-Type':'application/zip','Content-Disposition':'attachment; filename="' + release.filename + '"',
    'Content-Length':String(release.bytes),'Accept-Ranges':'bytes','Cache-Control':'private, no-cache',
    'Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','ETag':tag
  });
  if (object.uploaded) headers.set('Last-Modified',object.uploaded.toUTCString());
  const validator = request.headers.get('If-None-Match');
  if (validator && validator.split(',').some(t=>t.trim() === '*' || t.trim().replace(/^W\//,'') === tag)) {
    headers.delete('Content-Length');
    return new Response(null,{status:304,headers});
  }
  let range;
  const requested = request.headers.get('Range');
  if (method === 'GET' && requested !== null && ifRangeMatches(request.headers.get('If-Range'),tag,object.uploaded)) {
    range = requested.length <= 256 && byteRange(requested,release.bytes);
    if (!range) {
      headers.set('Content-Range','bytes */' + release.bytes);
      headers.set('Content-Length','0');
      return new Response(null,{status:416,headers});
    }
    headers.set('Content-Range','bytes ' + range.offset + '-' + (range.offset+range.length-1) + '/' + release.bytes);
    headers.set('Content-Length',String(range.length));
  }
  if (method === 'HEAD') return new Response(null,{headers});
  const data = await bucket.get(key, range ? {range} : undefined);
  if (!data || !data.body) return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
  let body = data.body;
  // Workers derives Content-Length from the stream even when a header is set.
  if (typeof FixedLengthStream === 'function') {
    const fixed = new FixedLengthStream(range ? range.length : release.bytes);
    body.pipeTo(fixed.writable).catch(()=>{}); // A cancelled download closes its R2 read.
    body = fixed.readable;
  }
  return new Response(body,{status:range ? 206 : 200,headers,encodeBody:'manual'});
}
