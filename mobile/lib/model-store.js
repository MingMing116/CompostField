/* Verified local files and same-origin model downloads share one resumable store. */
(() => {
  'use strict';
  const chunkBytes = 6 * 1024 * 1024;
  const modelHash = '30bb9f9222cf58c076277879881a24e7127a10be32076d76d8c70f8defc01f5d';
  const dbName = 'compost-offline-model-' + modelHash;
  const metadata = 'metadata';
  const parts = 'parts';
  let database, sessionModel;
  let revision = 0;
  const tabParts = new Map();
  let downloadController;

  function unavailable(message, cause) {
    const error = new Error(message);
    error.name = 'ModelStorageError';
    error.cause = cause;
    return error;
  }

  function storageFailure(error) {
    return error?.name === 'ModelStorageError' || error?.name === 'QuotaExceededError';
  }

  function inventory() {
    const config = globalThis.CompostEmbeddedInventory;
    if (!config || config.sha256 !== modelHash || config.bytes !== 347127488 ||
        !Array.isArray(config.partHashes) || config.partHashes.length !== Math.ceil(config.bytes / chunkBytes) ||
        config.partHashes.some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) {
      throw new Error('모델 확인 자료를 열지 못했습니다. 앱을 다시 열어 주세요.');
    }
    return config;
  }

  function openDatabase() {
    if (database) return database;
    database = new Promise((resolve, reject) => {
      let request;
      try {
        // Sandboxed WebViews may throw SecurityError on the getter itself.
        const storage = globalThis.indexedDB;
        if (!storage) throw new Error('IndexedDB unavailable');
        request = storage.open(dbName, 1);
      } catch (error) {
        reject(unavailable('기기 저장소를 열 수 없습니다.', error));
        return;
      }
      request.onupgradeneeded = () => {
        request.result.createObjectStore(metadata);
        request.result.createObjectStore(parts);
      };
      request.onsuccess = () => {
        const handle = request.result;
        handle.onversionchange = () => { handle.close(); database = null; };
        handle.onclose = () => { database = null; };
        resolve(handle);
      };
      request.onerror = () => reject(unavailable('기기 저장소를 열 수 없습니다.', request.error));
    }).catch(error => { database = null; throw error; });
    return database;
  }

  // All writes linearize against the current import token. A clear or newer import
  // invalidates older writers, including writers in a different tab.
  async function transact(stores, mode, operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(stores, mode); }
      catch (reason) { reject(unavailable('기기 저장소에 접근할 수 없습니다.', reason)); return; }
      let answer, error;
      tx.oncomplete = () => resolve(answer);
      tx.onabort = () => reject(error || unavailable('기기 저장소의 작업이 중단되었습니다.', tx.error));
      const fail = reason => { error = reason; tx.abort(); };
      try { operation(tx, value => { answer = value; }, fail); }
      catch (reason) { fail(reason); }
    });
  }

  function stateOperation(stores, mode, callback) {
    return transact(stores, mode, (tx, done, fail) => {
      const meta = tx.objectStore(metadata);
      const request = meta.get('model');
      request.onsuccess = () => {
        try { callback(request.result || {}, meta, tx, done, fail); }
        catch (reason) { fail(reason); }
      };
    });
  }

  function checkAbort(signal) {
    if (signal?.aborted) throw new DOMException('모델 가져오기를 취소했습니다.', 'AbortError');
  }

  function partSize(config, index) {
    return Math.min(chunkBytes, config.bytes - index * chunkBytes);
  }

  function describe(config, storage, cached, ready) {
    let savedBytes = 0;
    for (const index of cached.keys()) savedBytes += partSize(config, index);
    return {ready, storage, modelName:config.modelName, bytes:config.bytes,
      savedParts:ready ? config.partHashes.length : cached.size, totalParts:config.partHashes.length,
      savedBytes:ready ? config.bytes : savedBytes};
  }

  function checkRevision(value) {
    if (value !== revision) throw new DOMException('다른 작업으로 모델 받기가 중단되었습니다.', 'AbortError');
  }

  // Read handles, never all 347 MB of model bytes. The old schema already stored
  // each verified Blob under its numeric index, so no copying/migration is needed.
  function snapshot(config, owner, version) {
    return stateOperation([metadata, parts], owner ? 'readwrite' : 'readonly', (state, meta, tx, done) => {
      if (owner) checkRevision(version);
      const store = tx.objectStore(parts);
      const keys = store.getAllKeys();
      const values = store.getAll();
      values.onsuccess = () => {
        const saved = new Map();
        keys.result.forEach((index, offset) => {
          const value = values.result[offset];
          if (Number.isInteger(index) && index >= 0 && index < config.partHashes.length &&
              value instanceof Blob && value.size === partSize(config, index)) saved.set(index, value);
        });
        const ready = state.ready === true && saved.size === config.partHashes.length;
        if (owner && !ready) meta.put({ready:false, importToken:owner}, 'model');
        done({ready, saved});
      };
    });
  }

  async function status() {
    const config = inventory();
    if (sessionModel) return describe(config, 'session', tabParts, true);
    try {
      const {ready, saved} = await snapshot(config);
      if (ready || !tabParts.size) return describe(config, 'device', saved, ready);
      return describe(config, 'session', new Map([...saved, ...tabParts]), false);
    } catch (error) {
      if (storageFailure(error)) return describe(config, 'session', tabParts, false);
      throw error;
    }
  }

  function token() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('');
  }

  function requireOwner(state, owner) {
    if (state.importToken !== owner) throw new Error('다른 창에서 모델 저장 상태가 바뀌었습니다.');
  }

  async function persist(file, config, signal, report, version) {
    const owner = token();
    await stateOperation([metadata], 'readwrite', (state, meta) => {
      checkRevision(version);
      meta.put({ready:state.ready === true, importToken:owner}, 'model');
    });
    try {
      let index = 0, total = 0;
      report(0, '파일 형식을 확인하고 있습니다…');
      for await (const piece of CompostArchive.readParts(file, config, {signal})) {
        checkAbort(signal);
        const size = Math.min(chunkBytes, config.bytes - total);
        if (!(piece instanceof Uint8Array) || size <= 0 || piece.byteLength !== size) {
          throw new Error('모델 조각 크기가 올바르지 않습니다.');
        }
        const blob = new Blob([piece], {type:'application/octet-stream'});
        await stateOperation([metadata, parts], 'readwrite', (state, _meta, tx) => {
          requireOwner(state, owner);
          tx.objectStore(parts).put(blob, index);
        });
        total += piece.byteLength;
        index++;
        report(Math.min(99, Math.floor(100 * total / config.bytes)), '모델 검증 및 저장 중');
      }
      checkAbort(signal);
      if (total !== config.bytes || index !== config.partHashes.length) throw new Error('모델 조각이 부족합니다.');
      await stateOperation([metadata], 'readwrite', (state, meta) => {
        requireOwner(state, owner);
        meta.put({ready:true}, 'model');
      });
      report(100, '이 기기에 모델을 저장했습니다.');
      return describe(config, 'device', new Map(), true);
    } catch (error) {
      // A previously committed model remains intact. Every replacement above has
      // already matched its immutable per-index digest.
      try {
        await stateOperation([metadata], 'readwrite', (state, meta) => {
          if (state.importToken !== owner) return;
          meta.put({ready:state.ready === true}, 'model');
        });
      } catch { /* Preserve the underlying error if persistence is unavailable. */ }
      throw error;
    }
  }

  async function importFile(file, options = {}) {
    const config = inventory();
    if (!(file instanceof Blob) && !Array.isArray(file)) throw new Error('기기에서 실행본 ZIP 또는 모델 파일을 선택해 주세요.');
    if (!globalThis.crypto?.subtle || !globalThis.CompostArchive) {
      throw new Error('모델 검증 도구를 열 수 없습니다. HTTPS 앱을 다시 열어 주세요.');
    }
    const {signal} = options;
    const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    checkAbort(signal);
    const version = ++revision;
    downloadController?.abort();
    try {
      const result = await persist(file, config, signal, report, version);
      if (revision === version) { sessionModel = undefined; tabParts.clear(); }
      return result;
    } catch (error) {
      checkAbort(signal);
      if (!storageFailure(error)) throw error;
    }
    // Some private tabs or full devices reject IndexedDB. Keep verified bytes
    // only for this tab. There is no uploaded file or full-size JS ArrayBuffer.
    report(0, '기기에 계속 저장할 수 없어 이 탭에서 사용할 모델을 확인합니다…');
    const chunks = [];
    let total = 0;
    for await (const piece of CompostArchive.readParts(file, config, {signal})) {
      checkAbort(signal);
      if (revision !== version) throw new Error('다른 작업으로 모델 가져오기가 중단되었습니다.');
      chunks.push(new Blob([piece]));
      total += piece.byteLength;
      report(Math.min(99, Math.floor(100 * total / config.bytes)), '이 탭에서 사용할 모델 확인 중');
    }
    checkAbort(signal);
    if (total !== config.bytes || revision !== version) throw new Error('모델 가져오기가 완료되지 않았습니다.');
    sessionModel = new Blob(chunks, {type:'application/octet-stream'});
    report(100, '이 탭을 닫을 때까지 사용할 수 있습니다.');
    return describe(config, 'session', tabParts, true);
  }

  async function digestMatches(bytes, expected) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('') === expected;
  }

  function networkFailure(message) {
    const error = new Error(message);
    error.transient = true;
    return error;
  }

  async function fetchPart(index, config, signal, progress) {
    const path = './model-parts/' + String(index).padStart(3, '0') + '.bin';
    const url = new URL(path, document.baseURI);
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) {
      throw new Error('모바일 앱 주소에서 모델 받기를 열어 주세요.');
    }
    let response;
    const size = partSize(config, index);
    try {
      response = await fetch(url, {signal, mode:'same-origin', credentials:'same-origin', redirect:'error', cache:'no-store'});
    } catch {
      checkAbort(signal);
      throw networkFailure('모델 서버에 연결하지 못했습니다. 연결을 확인하고 이어받아 주세요.');
    }
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 404) {
        throw new Error('이 주소에는 다운로드할 모델 조각이 없습니다. 실행본 ZIP을 선택하거나 나중에 다시 시도해 주세요.');
      }
      if ([408, 500, 502, 503, 504].includes(response.status) && !response.headers.has('retry-after')) {
        throw networkFailure('모델 서버가 잠시 응답하지 않았습니다. 잠시 후 이어받아 주세요.');
      }
      throw new Error('모델을 받지 못했습니다. 잠시 후 이어받아 주세요.');
    }
    const length = response.headers.get('content-length');
    const encoding = response.headers.get('content-encoding');
    if (length !== null && (!encoding || encoding === 'identity') && Number(length) !== size) {
      await response.body.cancel().catch(() => {});
      throw new Error('받은 데이터의 크기가 다릅니다. 이어받기를 눌러 다시 확인해 주세요.');
    }

    const bytes = new Uint8Array(size);
    const reader = response.body.getReader();
    let received = 0, finished = false;
    try {
      for (;;) {
        checkAbort(signal);
        let next;
        try { next = await reader.read(); }
        catch { checkAbort(signal); throw networkFailure('연결이 끊겼습니다. 연결 후 이어받아 주세요.'); }
        if (next.done) { finished = true; break; }
        if (next.value.length > size - received) throw new Error('모델 조각의 크기가 잘못되었습니다. 다시 받아 주세요.');
        bytes.set(next.value, received);
        received += next.value.length;
        progress(received);
      }
    } finally {
      if (!finished) await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (received !== size || !await digestMatches(bytes, config.partHashes[index])) {
      throw new Error('모델 조각의 무결성을 확인할 수 없습니다. 이어받기를 눌러 다시 받아 주세요.');
    }
    checkAbort(signal);
    return new Blob([bytes], {type:'application/octet-stream'});
  }

  function retryDelay(signal) {
    checkAbort(signal);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', stop);
        resolve();
      }, 1000);
      function stop() {
        clearTimeout(timer);
        reject(new DOMException('모델 받기를 중단했습니다.', 'AbortError'));
      }
      signal.addEventListener('abort', stop, {once:true});
    });
  }

  async function receivePart(index, config, signal, progress, onRetry) {
    for (let attempt = 0; ; attempt++) {
      checkAbort(signal);
      const transfer = new AbortController();
      const stop = () => transfer.abort();
      signal.addEventListener('abort', stop, {once:true});
      // Backgrounded phones can suspend timers. Compare the time of last network
      // activity and cancel only this request when data has actually stopped.
      let lastActivity = Date.now(), timedOut = false;
      const watchdog = setInterval(() => {
        if (Date.now() - lastActivity >= 45000) { timedOut = true; stop(); }
      }, 5000);
      try {
        return await fetchPart(index, config, transfer.signal, bytes => {
          lastActivity = Date.now();
          progress(bytes);
        });
      } catch (error) {
        checkAbort(signal);
        if (timedOut) error = networkFailure('모델 전송이 멈췄습니다. 연결을 확인하고 이어받아 주세요.');
        if (!error.transient || attempt > 0 || navigator.onLine === false) throw error;
      } finally {
        clearInterval(watchdog);
        signal.removeEventListener('abort', stop);
      }
      progress(0);
      onRetry();
      await retryDelay(signal);
    }
  }

  async function download(options = {}) {
    const config = inventory();
    const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    checkAbort(options.signal);
    if (sessionModel) return describe(config, 'session', tabParts, true);
    if (!globalThis.crypto?.subtle) throw new Error('파일 검증을 위해 HTTPS 모바일 앱에서 열어 주세요.');
    const version = ++revision;
    downloadController?.abort();
    const controller = new AbortController(), signal = controller.signal;
    const forwardAbort = () => controller.abort();
    downloadController = controller;
    options.signal?.addEventListener('abort', forwardAbort, {once:true});
    const owner = token();
    let saved = new Map(), persistent = true;
    try {
      try {
        const state = await snapshot(config, owner, version);
        saved = state.saved;
        if (state.ready) return describe(config, 'device', saved, true);
      } catch (error) {
        if (!storageFailure(error)) throw error;
        persistent = false;
      }
      const available = new Map([...tabParts, ...saved]);
      let knownBytes = 0;
      for (const index of available.keys()) knownBytes += partSize(config, index);
      const initialBytes = knownBytes, started = performance.now();
      const inflight = new Map();
      let lastUpdate = -Infinity;
      function update(phase, force = false) {
        const now = performance.now();
        if (!force && now - lastUpdate < 450) return;
        lastUpdate = now;
        let received = knownBytes;
        for (const count of inflight.values()) received += count;
        const elapsed = (now - started) / 1000;
        // Do not project an ETA from the first few seconds or from old saved data.
        const rate = elapsed >= 3 ? Math.max(0, received - initialBytes) / elapsed : 0;
        const percent = Math.min(99, Math.floor(100 * received / config.bytes));
        report(percent, phase, {bytes:received, total:config.bytes, bytesPerSecond:rate});
      }
      update(knownBytes ? '저장한 조각 확인 및 이어받기' : '모델 받는 중');
      async function verifyOrReceive(index) {
        checkRevision(version); checkAbort(signal);
        let blob = available.get(index);
        let onDisk = saved.has(index);
        if (blob && !await digestMatches(await blob.arrayBuffer(), config.partHashes[index])) {
          // An interrupted older client or storage corruption must be repairable.
          checkRevision(version); checkAbort(signal);
          knownBytes -= partSize(config, index);
          available.delete(index); tabParts.delete(index);
          if (persistent && onDisk) {
            try {
              await stateOperation([metadata, parts], 'readwrite', (state, _meta, tx) => {
                requireOwner(state, owner); tx.objectStore(parts).delete(index);
              });
            } catch (error) {
              if (!storageFailure(error)) throw error;
              persistent = false;
              for (const [key, existing] of available) tabParts.set(key, existing);
            }
          }
          blob = undefined; onDisk = false;
        }
        if (!blob) {
          blob = await receivePart(index, config, signal, count => {
            inflight.set(index, count);
            update('모델 받는 중');
          }, () => update('일시적인 연결 문제로 다시 시도합니다', true));
          inflight.delete(index);
          knownBytes += blob.size;
        }
        checkRevision(version); checkAbort(signal);
        available.set(index, blob);
        if (persistent && !onDisk) {
          try {
            await stateOperation([metadata, parts], 'readwrite', (state, _meta, tx) => {
              checkRevision(version); requireOwner(state, owner);
              tx.objectStore(parts).put(blob, index);
            });
          } catch (error) {
            if (!storageFailure(error)) throw error;
            persistent = false;
            update('기기 저장 공간을 쓸 수 없어 이 탭에서 이어받습니다', true);
            for (const [key, existing] of available) tabParts.set(key, existing);
          }
        }
        if (!persistent) tabParts.set(index, blob);
        update(persistent ? '모델 조각 확인 및 저장 중' : '이 탭에서 사용할 모델을 받는 중');
      }

      let nextIndex = 0, firstError;
      const connection = navigator.connection;
      const workers = connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType) ? 1 : 3;
      async function worker() {
        try {
          while (nextIndex < config.partHashes.length) {
            await verifyOrReceive(nextIndex++);
          }
        } catch (error) {
          if (!firstError) firstError = error;
          controller.abort();
        }
      }
      // Drain all siblings before returning. A cancelled request may never write
      // further parts into this import or steal ownership from the next attempt.
      await Promise.all(Array.from({length:workers}, worker));
      if (firstError) throw firstError;
      checkRevision(version); checkAbort(signal);
      if (persistent) {
        try {
          await stateOperation([metadata], 'readwrite', (state, meta) => {
            checkRevision(version); requireOwner(state, owner); meta.put({ready:true}, 'model');
          });
        } catch (error) {
          if (!storageFailure(error)) throw error;
          persistent = false;
        }
      }
      checkRevision(version); checkAbort(signal);
      if (!persistent) sessionModel = new Blob(config.partHashes.map((_hash, index) => available.get(index)), {type:'application/octet-stream'});
      tabParts.clear();
      report(100, persistent ? '이 기기에 모델을 저장했습니다.' : '이 탭을 닫을 때까지 사용할 수 있습니다.');
      return describe(config, persistent ? 'device' : 'session', available, true);
    } finally {
      options.signal?.removeEventListener('abort', forwardAbort);
      if (downloadController === controller) downloadController = undefined;
    }
  }

  async function clear() {
    globalThis.CompostEmbedded?.unload?.();
    revision++;
    downloadController?.abort();
    sessionModel = undefined;
    tabParts.clear();
    try {
      await transact([metadata, parts], 'readwrite', tx => {
        tx.objectStore(metadata).clear();
        tx.objectStore(parts).clear();
      });
    } catch (error) {
      if (!storageFailure(error)) throw error;
      // A blocked read-write transaction does not prove a device copy is gone.
      const remaining = await status();
      if (remaining.ready || remaining.savedParts) throw new Error('기기에 저장된 모델을 지우지 못했습니다. 다시 시도해 주세요.');
    }
    return {ready:false};
  }

  async function getBlob({signal, onProgress} = {}) {
    const config = inventory();
    checkAbort(signal);
    if (sessionModel) return sessionModel;
    if (onProgress) onProgress(0, '기기에 저장한 모델을 열고 있습니다…');
    const model = await stateOperation([metadata, parts], 'readonly', (state, _meta, tx, done, fail) => {
      if (!state.ready) throw new Error('먼저 챗봇 모델을 받거나 이 기기에 있는 실행본을 선택해 주세요.');
      // Entries are Blob handles. Concatenating them keeps the original backing
      // stores; no whole-model ArrayBuffer is allocated on the JavaScript heap.
      const request = tx.objectStore(parts).getAll();
      request.onsuccess = () => {
        try {
          const blobs = request.result;
          if (blobs.length !== config.partHashes.length || blobs.some((p, index) =>
              !(p instanceof Blob) || p.size !== Math.min(chunkBytes, config.bytes - index * chunkBytes))) {
            throw new Error('저장된 모델이 완전하지 않습니다. 파일을 다시 선택해 주세요.');
          }
          done(new Blob(blobs, {type:'application/octet-stream'}));
        } catch (error) { fail(error); }
      };
    });
    checkAbort(signal);
    return model;
  }

  globalThis.CompostMobileModel = Object.freeze({status, download, importFile, clear, getBlob});
})();
