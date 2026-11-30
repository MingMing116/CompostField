'use strict';

// A distinct namespace protects new installs from an older worker's broad
// activation cleanup. Both generations remain available while old tabs are open.
const legacyPrefix = 'compost-phone-' + self.registration.scope + '-';
const prefix = 'compost-phone-shell:' + self.registration.scope + ':';
const name = prefix + '3.8.2-phone-aefe60f66954b01b';
const shell = new URL('index.html', self.registration.scope).href;
const retireList = new URL('.shell-predecessors', self.registration.scope).href;
const urls = ["assets/compost-mark.svg","assets/compost-touch.png","assets/fonts/FONT-NOTICE.txt","assets/fonts/OFL.txt","assets/fonts/field-font.css","assets/fonts/field-sans.woff2","assets/isak-farming.png","assets/quick-guide.pdf","chat.js","dialog.js","farm.js","index.html","knowledge-intents.js","lib/archive.js","lib/hash-wasm-LICENSE.txt","lib/model-store.js","lib/sha256.umd.min.js","llm/ENGINE-NOTICE.txt","llm/adapter.js","llm/engine.js","llm/inventory.js","llm/llama-LICENSE.txt","llm/model-LICENSE.txt","llm/prototypes.js","llm/wasm.js","llm/wllama-LICENSE.txt","phone.js","purchase-intents.js","style.css"].map(file => new URL(file, self.registration.scope).href);
const fixed = new Set(urls);

function isPredecessor(key) {
  return typeof key === 'string' && key !== name && (key.startsWith(prefix) || key.startsWith(legacyPrefix));
}

async function cacheAsset(cache, url) {
  const request = new Request(url, {cache:'reload', credentials:'same-origin', redirect:'error'});
  const response = await fetch(request);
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
  if (fixed.has(key)) {
    event.respondWith(caches.open(name).then(cache => cache.match(key)).then(hit => hit || fetch(event.request)));
  }
});
