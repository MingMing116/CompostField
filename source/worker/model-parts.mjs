// The browser saves these fixed, SHA-256-checked ranges as one offline model.
// Neither the object key nor the R2 byte range comes from a client-supplied key.
export const mobileRawModel = Object.freeze({
  filename:'qwen3-0.6b-q3_k_m.gguf',
  bytes:347127488,
  sha256:'30bb9f9222cf58c076277879881a24e7127a10be32076d76d8c70f8defc01f5d'
});
export const mobileModelObjectKey = 'models/'+mobileRawModel.sha256+'/'+mobileRawModel.filename;
export const mobilePartBytes = 6*1024*1024;

function modelPartError(status, extra = {}) {
  return new Response(null, {status, headers:{'Cache-Control':'no-store',...extra}});
}

export async function modelPartDownload(request, bucket, hashes) {
  const name = new URL(request.url).pathname.replace(/^\/(?:ask|phone)\//,'/mobile/');
  if (!name.startsWith('/mobile/model-parts/')) return null;
  const route = /^\/mobile\/model-parts\/(\d{3})\.bin$/.exec(name);
  const number = route ? Number(route[1]) : -1;
  if (number < 0 || number >= Math.ceil(mobileRawModel.bytes / mobilePartBytes)) return modelPartError(404);
  if (request.method !== 'HEAD' && request.method !== 'GET') return modelPartError(405,{Allow:'GET, HEAD'});
  const sha = hashes?.[number];
  if (!bucket || !/^[a-f0-9]{64}$/.test(sha || '')) return modelPartError(503,{'Retry-After':'30'});
  const offset = number*mobilePartBytes;
  const length = Math.min(mobilePartBytes,mobileRawModel.bytes-offset);
  const tag = '"sha256-'+sha+'"';
  const noneMatch = request.headers.get('If-None-Match');
  const unchanged = noneMatch && noneMatch.split(',').some(t=>t.trim()==='*' || t.trim().replace(/^W\//,'')===tag);
  // A GET normally uses a single ranged R2 operation. Only metadata is needed
  // for HEAD and conditional 304, so neither reads the original 347 MB object.
  const metaOnly = request.method === 'HEAD' || unchanged;
  let object;
  try {
    object = metaOnly ? await bucket.head(mobileModelObjectKey) :
      await bucket.get(mobileModelObjectKey,{range:{offset,length}});
  } catch { return modelPartError(503,{'Retry-After':'30'}); }
  if (!object || object.size !== mobileRawModel.bytes || object.customMetadata?.sha256 !== mobileRawModel.sha256 ||
      (!metaOnly && (!object.body || (object.range && (object.range.offset !== offset || object.range.length !== length))))) {
    if (object?.body) void object.body.cancel().catch(()=>{});
    return modelPartError(503,{'Retry-After':'30'});
  }
  const digest = btoa(String.fromCharCode(...sha.match(/../g).map(byte=>parseInt(byte,16))));
  const headers = new Headers({
    'Content-Type':'application/octet-stream','Content-Digest':'sha-256=:'+digest+':','ETag':tag,
    'Cache-Control':'private, max-age=31536000, immutable, no-transform',
    'Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'
  });
  if (unchanged) return new Response(null,{status:304,headers});
  headers.set('Content-Length',String(length));
  if (request.method === 'HEAD') return new Response(null,{status:200,headers});
  let body = object.body;
  if (typeof FixedLengthStream === 'function') {
    const fixed = new FixedLengthStream(length);
    body.pipeTo(fixed.writable).catch(()=>{});  // Client cancellation also closes the R2 read.
    body = fixed.readable;
  }
  return new Response(body,{status:200,headers,encodeBody:'manual'});
}
