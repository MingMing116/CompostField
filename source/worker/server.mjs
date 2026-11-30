const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin'
};

export function handleRequest(request, assets) {
  const {pathname} = new URL(request.url);
  if (['/ask','/phone','/mobile','/get'].includes(pathname) && ['GET','HEAD'].includes(request.method)) {
    return new Response(null, {status:308, headers:{...securityHeaders, Location:pathname+'/'}});
  }
  const route = pathname.replace(/^\/(?:ask|phone)\//,'/mobile/');
  const path = route.endsWith('/') ? route + 'index.html' : route;
  if (!Object.hasOwn(assets, path)) {
    return new Response(request.method === 'HEAD' ? null : '페이지를 찾을 수 없습니다.', {
      status: 404,
      headers: {...securityHeaders, 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8'}
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('지원하지 않는 요청입니다.', {
      status: 405,
      headers: {...securityHeaders, 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD'}
    });
  }

  const asset = assets[path];
  if (asset.redirect) {
    return new Response(null, {status:302, headers:{...securityHeaders, Location:asset.redirect, 'Cache-Control':'no-store'}});
  }
  return new Response(request.method === 'HEAD' ? null : asset.body, {
    headers: {...securityHeaders, 'Cache-Control': 'no-cache', 'Content-Type': asset.type}
  });
}
