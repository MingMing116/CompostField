'use strict';
importScripts('./runtime-cache.js');

// A distinct namespace protects new installs from an older worker's broad
// activation cleanup. Both generations remain available while old tabs are open.
const legacyPrefix = 'compost-phone-' + self.registration.scope + '-';
const prefix = 'compost-phone-shell:' + self.registration.scope + ':';
const name = prefix + '085dd72cd9024769e059';
const shell = new URL('index.html', self.registration.scope).href;
const retireList = new URL('.shell-predecessors', self.registration.scope).href;
const urls = ["assets/compost-mark.svg","assets/compost-touch.png","assets/fonts/FONT-NOTICE.txt","assets/fonts/OFL.txt","assets/fonts/field-font.css","assets/fonts/field-sans.woff2","assets/isak-farming.png","assets/quick-guide.pdf","chat.js","dialog.js","farm.js","index.html","knowledge-intents.js","lib/archive.js","lib/hash-wasm-LICENSE.txt","lib/model-store.js","lib/sha256.umd.min.js","llm/ENGINE-NOTICE.txt","llm/adapter.js","llm/inventory.js","llm/llama-LICENSE.txt","llm/model-LICENSE.txt","llm/wllama-LICENSE.txt","runtime-cache.js","phone.js","purchase-intents.js","style.css"].map(file => new URL(file, self.registration.scope).href);
const fixed = new Set(urls);
const assetIntegrity = new Map(Object.entries({"assets/compost-mark.svg":"sha256-9MeyJUBbv4GdNAhneBF8dp5KVtZLZSE4U18vU+dSy/s=","assets/compost-touch.png":"sha256-/okUJTAOxg9xaV7lgbeCPcA0y7+W1SuL+xWMrn+Xewc=","assets/fonts/FONT-NOTICE.txt":"sha256-BYlF8MgYARi/ULSHiId1uWjg1bHLCedvjEFC2wqOh+M=","assets/fonts/OFL.txt":"sha256-0x3dnyvtMv1+MCogXPI4C6DeZSkVLSOe+Zz7byYb/AQ=","assets/fonts/field-font.css":"sha256-xbaKSt2f/HT8CPL3Hw7lzOfT6obggJFOqMLbi1bh8u4=","assets/fonts/field-sans.woff2":"sha256-3IyYi3R4xL3EsLd+7t9hq+LVLwazBLhQrVVWMcab4Zk=","assets/isak-farming.png":"sha256-RyKjr9zVr20oOfWecjnMeqKC4sRqLAHPDyatfU1XsS0=","assets/quick-guide.pdf":"sha256-NsAw3oyk9lUMG2lPMfIvag3t/r4Fl6AgoJCjrCee1v4=","chat.js":"sha256-8jPPe4glCPKFrhUyQyOoUEctVOg9lP7klRIwBmHGlEU=","dialog.js":"sha256-gR8BhAjamS4UeKZVRkDhMe/Q7/jPDo9kkHKkPa3rg0o=","farm.js":"sha256-h2U8exYwvrVKGxQcFlnSzh+8Grr8Vc8e6yEBlOGtWT8=","index.html":"sha256-WlpaR2enCNaclCJwFzeP00hAVdOmVNwmTjefuehELi0=","knowledge-intents.js":"sha256-aDHQn1OCQ8K1un4MhM7vrTL1VgDboeUaa3P1xwjHDZw=","lib/archive.js":"sha256-qChQSi2UMRSvfJC4FxckBtPi/BSeLQy+r/Ue3I0bZm4=","lib/hash-wasm-LICENSE.txt":"sha256-FIq/6WqRf14ixG62ken99X+SG0LyWvU34gwKwpXhRDA=","lib/model-store.js":"sha256-xRdpPNU0Mv/Nq1wYMqB6u2i+bS82qL7OqTOsVYLoz0s=","lib/sha256.umd.min.js":"sha256-7X9YlrQaupiQmrFDJkxbKuXIGr8uR/CN0tHA0CzmI94=","llm/ENGINE-NOTICE.txt":"sha256-3zV6hAV0XcTY2uwBW10X1lDOaasYCxZds9eQKNYj7YU=","llm/adapter.js":"sha256-jnEvI0J7yaHSc02oI2n8ii07wEQL8Gcue7iI05TeVKY=","llm/inventory.js":"sha256-zL7i3+cAQ/h+vYpaF/fo9yd4E5Wc1b32zxR3UnRpLVE=","llm/llama-LICENSE.txt":"sha256-5WKi3fr4KAU3eVrF7NNOMBK2WCoUfvabpqalwIyEdX0=","llm/model-LICENSE.txt":"sha256-XeNllMEIOXiKjFiUQ6jvnYuNF8ZaG1gHIGrgN/w2xr0=","llm/wllama-LICENSE.txt":"sha256-WGbjvX48vT98i+pu/Yoef6fMjeaMMPQor/fGWEoPtyA=","runtime-cache.js":"sha256-1El+cKK6+dh0JoD9lZKRsXbbOoZw1fW9YEY+3cJxDu8=","phone.js":"sha256-ihpYcZykx/xi2TiJP2iZvAo51WrQIXMHoSU2JLE3Yjk=","purchase-intents.js":"sha256-hlE3CPOJJW3iYzkB2yVUUVFYjhTu8DUGY1vPpw+Wq34=","style.css":"sha256-dFUl2T1R4a04SbHXTz7NTNgu/OAjZZtg3NA7Tqf0fy8="}).map(
  ([path, sha]) => [new URL(path, self.registration.scope).href, sha]
));

function isPredecessor(key) {
  return typeof key === 'string' && key !== name && (key.startsWith(prefix) || key.startsWith(legacyPrefix));
}

async function cacheAsset(cache, url) {
  const request = new Request(url, {integrity:assetIntegrity.get(url), credentials:'same-origin', redirect:'error'});
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    response = await fetch(request, {cache:'reload'});
  }
  if (!response.ok || response.redirected) throw new Error('Offline file is unavailable');
  const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
  if (url === shell) {
    const text = await response.clone().text();
    if (!contentType.startsWith('text/html') || !text.includes('name="compost-phone-standalone" content="1"')) {
      throw new Error('Expected the mobile calculator');
    }
  } else if (contentType.includes('text/html')) {
    throw new Error('Received a different page instead of an app file');
  }
  await cache.put(request,response);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Only caches already present at the start of this update can be retired
    // later. Never enumerate and delete a subsequently installing worker's cache.
    const previous = self.registration.active ? (await caches.keys()).filter(isPredecessor) : [];
    const cache = await caches.open(name);
    try {
      for (let i=0; i<urls.length; i+=4) {
        // Include body consumption in the limit. A failed batch must drain
        // its outstanding writes before deletion to avoid a partial shell.
        const done = await Promise.allSettled(urls.slice(i,i+4).map(url=>cacheAsset(cache,url)));
        const failure = done.find(result=>result.status === 'rejected');
        if (failure) throw failure.reason;
      }
      for (const key of previous) await self.CompostRuntimeCache.restore(key);
      if (previous.length) {
        await cache.put(retireList,new Response(JSON.stringify(previous),{headers:{'Content-Type':'application/json'}}));
      }
      if (!self.registration.active) await self.skipWaiting();
    } catch (error) {
      await caches.delete(name);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name);
    const recorded = await cache.match(retireList);
    if (recorded) {
      const previous = await recorded.json();
      for (const key of previous) {
        // An identical earlier build could be installed again during rollback.
        if (self.registration.installing || self.registration.waiting) break;
        if (isPredecessor(key)) await caches.delete(key);
      }
      await cache.delete(retireList);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  url.hash = '';
  url.search = '';
  const key = url.href === self.registration.scope ? shell : url.href;
  const runtime = self.CompostRuntimeCache;
  if (runtime.assets.has(key)) {
    event.respondWith((async () => {
      const cache = await caches.open(runtime.name);
      const hit = await cache.match(key);
      // The page explicitly persists these files before it stores the model.
      return hit || runtime.fetchAsset(key, event.request.signal);
    })());
    return;
  }
  if (fixed.has(key)) {
    event.respondWith(caches.open(name).then(cache => cache.match(key)).then(hit => hit || fetch(event.request)));
  }
});
