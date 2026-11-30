/* Bundled Qwen3 topic classifier. The calculator renders the answer from its current data. */
(() => {
  'use strict';
  const assetBase = new URL('.', document.currentScript.src);
  let engine = null;
  let active = null;
  let busy = false;
  let currentRun;

  function abortError() {
    return new DOMException('질문을 취소했습니다.', 'AbortError');
  }

  function checkSignal(signal) {
    if (signal && signal.aborted) throw abortError();
  }

  function loadScript(filename) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(filename, assetBase).href;
      const digest = globalThis.CompostRuntimeCache?.assets.get(script.src);
      if (digest) script.integrity = digest;
      script.onload = () => { script.remove(); resolve(); };
      script.onerror = () => {
        script.remove();
        reject(new Error('내장 모델 파일을 열 수 없습니다. ZIP 전체를 풀고 다시 여세요.'));
      };
      document.head.append(script);
    });
  }

  function decodeBase64(encoded) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(encoded);
    const chars = atob(encoded);
    const bytes = new Uint8Array(chars.length);
    for (let i = 0; i < chars.length; i++) bytes[i] = chars.charCodeAt(i);
    return bytes;
  }

  async function readPiece(filename, signal) {
    checkSignal(signal);
    let piece;
    globalThis.__compostBinaryPart = encoded => { piece = new Blob([decodeBase64(encoded)]); };
    try { await loadScript(filename); }
    finally { delete globalThis.__compostBinaryPart; }
    checkSignal(signal);
    if (!piece) throw new Error('내장 모델 조각이 손상되었습니다. ZIP을 다시 풀어 주세요.');
    return piece;
  }

  async function readBundledWeights(inventory, signal, report) {
    const parts = [];
    let size = 0;
    for (const name of inventory.parts) {
      const part = await readPiece(name, signal);
      parts.push(part);
      size += part.size;
      report('내장 모델 읽는 중 ' + Math.round(100 * size / inventory.bytes) + '%');
    }
    if (size !== inventory.bytes) throw new Error('내장 모델 크기가 다릅니다. ZIP을 다시 풀어 주세요.');
    return new Blob(parts);
  }

  let modulePromise;
  function runtimeModule() {
    if (!globalThis.WebAssembly || !globalThis.Worker || !globalThis.Worker.prototype.terminate) {
      return Promise.resolve({supported:false});
    }
    if (!modulePromise) {
      modulePromise = readPiece('wasm.js').then(async blob => ({
        blob, supported:WebAssembly.validate(await blob.arrayBuffer())
      })).catch(error => {
        modulePromise = undefined;
        throw error;
      });
    }
    return modulePromise;
  }

  async function checkSupport() {
    // Probe SIMD support without transferring or compiling the model runtime on the calculator home.
    const simd = new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]);
    return Boolean(globalThis.Worker?.prototype.terminate && globalThis.WebAssembly?.validate(simd));
  }

  function terminateModel(model) {
    // This uses the worker proxy of the pin-checked wllama 2.4.0 bundle. Its public
    // exit() queues behind inference. A user cancellation must also stop CPU work.
    const proxy = model && model.proxy;
    if (proxy) {
      proxy.abort('cancelled');
      if (proxy.worker) proxy.worker.terminate();
    }
  }

  function stopInference() {
    terminateModel(active);
    engine = null;
    active = null;
  }

  async function loadEngine(signal, report) {
    checkSignal(signal);
    if (engine) return engine;
    report('내장 실행 엔진을 확인하고 있습니다…');
    const {blob:wasm, supported} = await runtimeModule();
    checkSignal(signal);
    if (!supported) throw new Error('이 브라우저는 내장 언어모델 실행을 지원하지 않습니다. 빠른 질문을 이용해 주세요.');
    if (!globalThis.CompostEmbeddedInventory) await loadScript('inventory.js');
    if (!globalThis.CompostWllama) await loadScript('engine.js');
    const inventory = globalThis.CompostEmbeddedInventory;
    if (!globalThis.CompostTopicVectors) await loadScript('prototypes.js');
    if (globalThis.CompostTopicVectors.sha256 !== inventory.sha256) throw new Error('모델과 주제 자료의 버전이 다릅니다. ZIP을 다시 풀어 주세요.');
    const modelBlob = globalThis.CompostMobileModel
      ? await globalThis.CompostMobileModel.getBlob({signal, onProgress: (_percent, text) => report(text)})
      : await readBundledWeights(inventory, signal, report);
    checkSignal(signal);
    report('모델을 메모리에 준비하고 있습니다…');
    const logger = {debug() {}, log() {}, warn() {}, error: console.error.bind(console)};
    const instance = new globalThis.CompostWllama({'single-thread/wllama.wasm':'data:application/wasm,'},
      {logger, suppressNativeLog: true});
    active = instance;
    globalThis.__compostWasm = wasm;
    try {
      await instance.loadModel([modelBlob], {
        embeddings:true, pooling_type:'LLAMA_POOLING_TYPE_MEAN', n_ctx:512, n_batch:512, n_threads:1
      });
      checkSignal(signal);
      engine = instance;
      return engine;
    } catch (error) {
      terminateModel(instance);
      active = null;
      throw error;
    } finally {
      delete globalThis.__compostWasm;
    }
  }

  function referenceVector(base64) {
    const bytes = decodeBase64(base64);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const values = new Float32Array(bytes.length / 4);
    for (let i = 0; i < values.length; i++) values[i] = view.getFloat32(i * 4, true);
    return values;
  }

  let classifier;
  function score(vector) {
    const data = globalThis.CompostTopicVectors;
    if (!classifier) {
      classifier = {center:referenceVector(data.center), means:referenceVector(data.centers)};
    }
    const {center, means} = classifier;
    if (vector.length !== data.dimension || center.length !== data.dimension ||
        means.length !== data.dimension * data.topics.length) throw new Error('질문 벡터의 크기가 다릅니다.');
    let squared = 0;
    for (const value of vector) squared += value * value;
    if (!Number.isFinite(squared) || squared === 0) throw new Error('질문의 뜻을 구별할 수 없습니다.');
    const norm = Math.sqrt(squared);
    const centered = Float64Array.from(vector, (value, i) => value / norm - center[i]);
    const centeredNorm = Math.hypot(...centered);
    if (!Number.isFinite(centeredNorm) || centeredNorm === 0) throw new Error('질문의 뜻을 구별할 수 없습니다.');
    const ranked = data.topics.map((topic, row) => {
      let dot = 0;
      for (let i = 0; i < data.dimension; i++) dot += centered[i] * means[row * data.dimension + i];
      return {topic, similarity:dot / centeredNorm};
    }).sort((a, b) => b.similarity - a.similarity);
    // A difference in mean cosine similarities, not a probability.
    return {topic:ranked[0].topic, alternatives:ranked.slice(0, 2).map(item => item.topic),
      margin:ranked[0].similarity - ranked[1].similarity};
  }

  async function classify(question, previousTopic, options = {}) {
    if (busy) throw new Error('다른 질문의 답을 기다리고 있습니다.');
    if (typeof question !== 'string' || !question.trim()) throw new Error('질문을 입력해 주세요.');
    if (question.length > 260) throw new Error('질문을 260자 이내로 줄여 주세요.');
    checkSignal(options.signal);
    const run = new AbortController();
    const signal = run.signal;
    const cancelFromCaller = () => run.abort();
    const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    busy = true;
    currentRun = run;
    options.signal?.addEventListener('abort', cancelFromCaller, {once:true});
    signal.addEventListener('abort', stopInference, {once:true});
    try {
      const model = await loadEngine(signal, report);
      checkSignal(signal);
      report('질문의 뜻을 확인하고 있습니다…');
      const vector = await model.createEmbedding(question.trim(), {skipBOS:true, skipEOS:true});
      checkSignal(signal);
      return {...score(vector), method:'model', model:globalThis.CompostEmbeddedInventory.modelName};
    } catch (error) {
      checkSignal(signal);
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', cancelFromCaller);
      signal.removeEventListener('abort', stopInference);
      currentRun = undefined;
      busy = false;
    }
  }

  function unload() {
    if (currentRun) currentRun.abort();
    else stopInference();
  }

  globalThis.CompostEmbedded = {classify, checkSupport, unload,
    get modelName() { return globalThis.CompostEmbeddedInventory?.modelName || 'Qwen3-0.6B Q3_K_M'; }};
})();
