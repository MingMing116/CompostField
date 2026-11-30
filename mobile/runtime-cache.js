// Shared by the mobile page and its service worker. Fetch the model runtime only on demand.
(() => {
  'use strict';
  const scope = self.registration?.scope || new URL('.', document.currentScript.src).href;
  const name = 'compost-phone-runtime:' + scope + ':0e719da9aa0004fe';
  const assets = new Map(Object.entries({"llm/wasm.js":"sha256-yNRM3GhjQwQrPbJ61xE7oGSRDQlI1c+HbhuCZfeyVrA=","llm/engine.js":"sha256-bOMIBX2WWz3azAv9HkopnngfzrtuI1HCSHoet24fT6k=","llm/prototypes.js":"sha256-qVjKCjN+OAnjlZ2EXPKzncEWJ7oS9OD59ejr+GiKe6Y="}).map(
    ([path, digest]) => [new URL(path, scope).href, digest]
  ));
  async function fetchAsset(url, signal) {
    const response = await fetch(new Request(url, {
      integrity: assets.get(url), redirect: 'error', credentials: 'omit', signal
    }));
    if (!response.ok || !(response.headers.get('Content-Type') || '').toLowerCase().includes('javascript')) {
      throw new Error('질문 모델 실행 파일을 받지 못했습니다. 연결을 확인하고 다시 시도하세요.');
    }
    return response;
  }
  async function prepare(signal) {
    // Embedded browsers can disable CacheStorage. Online or session-only use still works.
    let cache;
    try { cache = await caches.open(name); } catch { /* No offline cache. */ }
    for (const url of assets.keys()) {
      if (signal?.aborted) throw new DOMException('중단했습니다.', 'AbortError');
      if (cache && await cache.match(url)) continue;
      const response = await fetchAsset(url, signal);
      if (cache) await cache.put(url, response);
      else await response.arrayBuffer();
    }
  }
  async function restore(cacheName) {
    // Keep a saved model usable offline when upgrading an older all-in-one shell.
    const cache = await caches.open(name);
    const old = await caches.open(cacheName);
    for (const [url, integrity] of assets) {
      if (await cache.match(url)) continue;
      const hit = await old.match(url);
      if (!hit) continue;
      const digest = await crypto.subtle.digest('SHA-256', await hit.clone().arrayBuffer());
      if ('sha256-' + btoa(String.fromCharCode(...new Uint8Array(digest))) === integrity) {
        await cache.put(url, hit);
      }
    }
  }
  self.CompostRuntimeCache = {assets, name, fetchAsset, prepare, restore};
})();
