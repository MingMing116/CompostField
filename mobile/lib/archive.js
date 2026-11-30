/* Read locally selected model data. Archive members are never executed. */
(() => {
  'use strict';
  const CHUNK = 6 * 1024 * 1024;
  const MAX_ARCHIVE = 768 * 1024 * 1024;
  const MAX_DIRECTORY = 1024 * 1024;
  const executableName = '퇴비비교실.exe';
  const footerMagic = 'COMPOST-SFX-V1!!';
  const footerSize = 56;
  const crcTable = Uint32Array.from({length:256}, (_, i) => {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    return crc >>> 0;
  });
  function crcUpdate(state, bytes) {
    for (let i = 0; i < bytes.length; i++) state = (state >>> 8) ^ crcTable[(state ^ bytes[i]) & 255];
    return state;
  }
  function crcFinish(state) { return (state ^ 0xffffffff) >>> 0; }
  function hex(bytes) { return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join(''); }
  const decoder = new TextDecoder('utf-8', {fatal: true});
  const begin = 'globalThis.__compostBinaryPart("';
  const end = '");\n';
  const invalid = () => {throw new Error('모델 파일의 구성이나 무결성을 확인할 수 없습니다. 다운로드한 퇴비비교실 ZIP이나 실행 파일을 다시 선택해 주세요.');};
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (v, n) => v.getUint16(n, true);
  const u32 = (v, n) => v.getUint32(n, true);
  function checkAbort(signal) {
    if (signal && signal.aborted) throw new DOMException('가져오기를 취소했습니다.', 'AbortError');
  }
  function readBlob(file, start, end) {
    return file.readBlob ? file.readBlob(start, end) : file.slice(start, end);
  }
  async function get(file, start, count) {
    if (!Number.isSafeInteger(start) || count < 0 || start < 0 || start + count > file.size) invalid();
    const range = await readBlob(file, start, start + count);
    const bytes = new Uint8Array(await range.arrayBuffer());
    if (bytes.length !== count) invalid();
    return bytes;
  }
  function validate(inventory) {
    if (!inventory || !Number.isSafeInteger(inventory.bytes) || inventory.bytes < 8 ||
        inventory.bytes > MAX_ARCHIVE || !Array.isArray(inventory.parts) ||
        !Array.isArray(inventory.partHashes) || !/^[a-f0-9]{64}$/.test(inventory.sha256)) invalid();
    const total = Math.ceil(inventory.bytes / CHUNK);
    if (total !== inventory.parts.length || total !== inventory.partHashes.length) invalid();
    return inventory.parts.map((name, i) => {
      if (name !== 'model-' + String(i).padStart(3, '0') + '.js' ||
          typeof inventory.partHashes[i] !== 'string' || !/^[a-f0-9]{64}$/.test(inventory.partHashes[i])) invalid();
      return {name:'llm/' + name, size:Math.min(CHUNK, inventory.bytes - i * CHUNK), hash:inventory.partHashes[i]};
    });
  }
  async function directory(file) {
    // The ZIP comment is the only field allowed after an end-of-central-directory record.
    const tailLength = Math.min(file.size, 22 + 65535);
    const tail = view(await get(file, file.size - tailLength, tailLength));
    let at = tailLength - 22;
    while (at >= 0 && !(u32(tail, at) === 0x06054b50 && at + 22 + u16(tail, at + 20) === tailLength)) at--;
    if (at < 0 || u16(tail, at + 4) || u16(tail, at + 6)) invalid();
    const count = u16(tail, at + 10), length = u32(tail, at + 12), offset = u32(tail, at + 16);
    if (count !== u16(tail, at + 8) || count < 1 || count > 768 ||
        !length || length > MAX_DIRECTORY || offset + length !== file.size - tailLength + at) invalid();
    const bytes = await get(file, offset, length), v = view(bytes);
    const seen = new Set(), entries = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > length || u32(v, p) !== 0x02014b50 || u16(v, p + 34) !== 0) invalid();
      const n = u16(v, p + 28), extra = u16(v, p + 30), comment = u16(v, p + 32);
      const next = p + 46 + n + extra + comment;
      if (!n || n > 1024 || next > length) invalid();
      const name = decoder.decode(bytes.subarray(p + 46, p + 46 + n));
      if (seen.has(name) || /[\\:\u0000-\u001f]/.test(name) || name.startsWith('/') ||
          name.split('/').some(seg => seg === '.' || seg === '..')) invalid();
      seen.add(name);
      const entry = {offset:u32(v, p + 42), flags:u16(v, p + 8), method:u16(v, p + 10),
        crc:u32(v, p + 16), packed:u32(v, p + 20), plain:u32(v, p + 24), name};
      if (entry.offset + 30 + entry.packed > offset) invalid();
      entries.push(entry);
      p = next;
    }
    if (p !== length) invalid();
    entries.sort((a, b) => a.offset - b.offset);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      entry.limit = i + 1 < entries.length ? entries[i + 1].offset : offset;
      if (entry.offset + 30 + entry.packed > entry.limit) invalid();
    }
    return entries;
  }
  function modelEntries(entries, parts) {
    const targets = new Map(parts.map(part => [part.name, part]));
    const picked = new Map();
    for (const entry of entries) {
      const {name} = entry;
      const part = targets.get(name);
      if (part) {
        const wrapperLength = begin.length + 4 * Math.ceil(part.size / 3) + end.length;
        if (entry.plain !== wrapperLength || (entry.flags & ~0x0806) || ![0, 8].includes(entry.method) ||
            !entry.packed || entry.packed > wrapperLength + 65536 ||
            (entry.method === 0 && (entry.packed !== wrapperLength || (entry.flags & 6)))) invalid();
        picked.set(name, entry);
      } else if (/^llm\/model-.*\.js$/i.test(name)) invalid();
    }
    if (picked.size !== targets.size) invalid();
    return picked;
  }
  async function memberBlob(file, entry) {
    const h = view(await get(file, entry.offset, 30));
    if (u32(h, 0) !== 0x04034b50 || u16(h, 6) !== entry.flags || u16(h, 8) !== entry.method ||
        u32(h, 14) !== entry.crc || u32(h, 18) !== entry.packed || u32(h, 22) !== entry.plain) invalid();
    const nameLen = u16(h, 26), extraLen = u16(h, 28);
    const start = entry.offset + 30 + nameLen + extraLen;
    if (nameLen !== new TextEncoder().encode(entry.name).length || start + entry.packed > entry.limit ||
        decoder.decode(await get(file, entry.offset + 30, nameLen)) !== entry.name) invalid();
    return readBlob(file, start, start + entry.packed);
  }
  async function member(file, entry, signal) {
    const blob = await memberBlob(file, entry);
    if (entry.method === 0) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (crcFinish(crcUpdate(0xffffffff, bytes)) !== entry.crc) invalid();
      return bytes;
    }
    if (typeof DecompressionStream !== 'function') throw new Error('이 브라우저는 ZIP 압축 풀기를 지원하지 않습니다. GGUF 파일을 선택하거나 브라우저를 업데이트해 주세요.');
    let stream;
    try {stream = new DecompressionStream('deflate-raw');}
    catch {throw new Error('이 브라우저에서는 GGUF 파일을 선택하거나 브라우저를 업데이트해 주세요.');}
    const reader = blob.stream().pipeThrough(stream).getReader();
    const result = new Uint8Array(entry.plain);
    let used = 0;
    try {
      while (true) {
        checkAbort(signal);
        const {done, value} = await reader.read();
        if (done) break;
        if (value.length > result.length - used) invalid();
        result.set(value, used);
        used += value.length;
      }
      if (used !== result.length || crcFinish(crcUpdate(0xffffffff, result)) !== entry.crc) invalid();
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    return result;
  }
  function unwrap(wrapper, size) {
    if (decoder.decode(wrapper.subarray(0, begin.length)) !== begin ||
        decoder.decode(wrapper.subarray(wrapper.length - end.length)) !== end) invalid();
    const code = decoder.decode(wrapper.subarray(begin.length, wrapper.length - end.length));
    if (code.length !== 4 * Math.ceil(size / 3) || /[^A-Za-z0-9+/=]/.test(code)) invalid();
    const pad = (3 - size % 3) % 3;
    if (code.indexOf('=') !== (pad ? code.length - pad : -1) || !code.endsWith('='.repeat(pad))) invalid();
    let result;
    if (typeof Uint8Array.fromBase64 === 'function') {
      result = Uint8Array.fromBase64(code, {lastChunkHandling:'strict'});
    } else {
      const bin = atob(code);
      result = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) result[i] = bin.charCodeAt(i);
    }
    if (result.length !== size) invalid();
    return result;
  }
  function folderSource(files, parts) {
    if (files.length > 768) throw new Error('압축을 푼 실행본 안의 llm 폴더를 선택해 주세요.');
    const byName = new Map();
    for (const file of files) {
      if (!/^model-\d{3}\.js$/.test(file.name)) continue;
      if (byName.has(file.name)) invalid();
      byName.set(file.name, file);
    }
    if (byName.size !== parts.length) throw new Error('모델 조각이 모두 있는 llm 폴더를 선택해 주세요.');
    return async (_index, part) => {
      const selected = byName.get(part.name.slice(4));
      const expected = begin.length + 4 * Math.ceil(part.size / 3) + end.length;
      if (!(selected instanceof Blob) || selected.size !== expected) invalid();
      return unwrap(await get(selected, 0, expected), part.size);
    };
  }
  function splitRuntime(file, entries, signal) {
    // The GUI distribution stores the original runtime in 32 MiB volumes under data/.
    const first = entries.find(entry => /^(?:[^/]+\/)?data\/part\.000$/.test(entry.name));
    if (!first) return null;
    const prefix = first.name.slice(0, -3);
    const root = prefix.slice(0, -'data/part.'.length);
    if (!entries.some(entry => entry.name === root + executableName)) invalid();
    const volumes = entries.filter(entry => entry.name.startsWith(prefix));
    volumes.sort((a, b) => a.name < b.name ? -1 : 1);
    const volumeSize = 32 * 1024 * 1024;
    let size = 0;
    for (const [i, entry] of volumes.entries()) {
      if (entry.name !== prefix + String(i).padStart(3, '0') ||
          !entry.plain || entry.plain > volumeSize || (i < volumes.length - 1 && entry.plain !== volumeSize) ||
          (entry.flags & ~0x0806) || ![0, 8].includes(entry.method) ||
          !entry.packed || entry.packed > entry.plain + 65536 ||
          (entry.method === 0 && (entry.packed !== entry.plain || (entry.flags & 6)))) invalid();
      size += entry.plain;
      if (size > MAX_ARCHIVE) invalid();
    }
    let cachedIndex = -1, cached = null;
    return {size, async readBlob(start, end) {
      if (start < 0 || end > size || end < start || end - start > volumeSize) invalid();
      const slices = [];
      while (start < end) {
        checkAbort(signal);
        const index = Math.floor(start / volumeSize);
        if (index !== cachedIndex) {
          cached = null;
          cached = new Blob([await member(file, volumes[index], signal)]);
          cachedIndex = index;
        }
        const offset = start % volumeSize;
        const count = Math.min(end - start, cached.size - offset);
        slices.push(cached.slice(offset, offset + count));
        start += count;
      }
      return new Blob(slices);
    }};
  }
  async function extractPayload(exe, signal, expectedCrc) {
    // The launcher is inspected as a Blob. Its PE instructions are never loaded.
    if (exe.size < 64 + footerSize || exe.size > MAX_ARCHIVE) invalid();
    const dos = view(await get(exe, 0, 64));
    if (u16(dos, 0) !== 0x5a4d) invalid();
    const footerAt = exe.size - footerSize;
    const bytes = await get(exe, footerAt, footerSize);
    const trailer = view(bytes);
    if (decoder.decode(bytes.subarray(40)) !== footerMagic || u32(trailer, 4) !== 0) invalid();
    const payloadSize = u32(trailer, 0);
    const payloadAt = footerAt - payloadSize;
    const peAt = u32(dos, 60);
    if (peAt < 64 || peAt + 24 > payloadAt || payloadSize < 30 + 46 + 22 ||
        u32(view(await get(exe, peAt, 4)), 0) !== 0x00004550 ||
        u32(view(await get(exe, payloadAt, 4)), 0) !== 0x04034b50) invalid();
    if (!globalThis.hashwasm?.createSHA256) throw new Error('실행본 확인 도구를 열지 못했습니다. 모바일 페이지를 다시 열어 주세요.');
    const sha = await globalThis.hashwasm.createSHA256();
    let crc = 0xffffffff;
    // A single sequential pass checks the outer member CRC (when present) and
    // the footer digest of the inner ZIP. Only one 4 MiB buffer is live at a time.
    const from = expectedCrc === undefined ? payloadAt : 0;
    const until = expectedCrc === undefined ? footerAt : exe.size;
    for (let at = from; at < until; at += 4 * 1024 * 1024) {
      checkAbort(signal);
      const chunk = await get(exe, at, Math.min(4 * 1024 * 1024, until - at));
      if (expectedCrc !== undefined) crc = crcUpdate(crc, chunk);
      const left = Math.max(at, payloadAt), right = Math.min(at + chunk.length, footerAt);
      if (right > left) sha.update(chunk.subarray(left - at, right - at));
    }
    checkAbort(signal);
    if (sha.digest('hex') !== hex(bytes.subarray(8, 40)) ||
        (expectedCrc !== undefined && crcFinish(crc) !== expectedCrc)) invalid();
    if (!exe.readBlob) return exe.slice(payloadAt, footerAt);
    return {size:payloadSize, readBlob:(start, end) => exe.readBlob(payloadAt + start, payloadAt + end)};
  }
  function readArchiveParts(file, directoryEntries, parts, signal) {
    const entries = modelEntries(directoryEntries, parts);
    return async (_index, part) => unwrap(await member(file, entries.get(part.name), signal), part.size);
  }
  async function fileSource(file, inventory, parts, signal) {
    if (!file || !Number.isSafeInteger(file.size) || file.size < 8 || file.size > MAX_ARCHIVE) invalid();
    const signature = u32(view(await get(file, 0, 4)), 0);
    let payload;
    if (signature === 0x04034b50) {
      const entries = await directory(file);
      const runtime = splitRuntime(file, entries, signal);
      if (runtime) {
        payload = await extractPayload(runtime, signal);
      } else if (entries.length === 1 && entries[0].name === executableName) {
        const exe = entries[0];
        // The standalone release stores its single executable without outer compression.
        if (exe.method !== 0 || exe.flags !== 0x0800 || exe.packed !== exe.plain) invalid();
        payload = await extractPayload(await memberBlob(file, exe), signal, exe.crc);
      } else {
        return readArchiveParts(file, entries, parts, signal);
      }
    } else if ((signature & 0xffff) === 0x5a4d) {
      payload = await extractPayload(file, signal);
    } else {
      if (signature !== 0x46554747 || file.size !== inventory.bytes) invalid();
      return (index, part) => get(file, index * CHUNK, part.size);
    }
    return readArchiveParts(payload, await directory(payload), parts, signal);
  }
  async function* readParts(file, inventory, {signal} = {}) {
    const parts = validate(inventory);
    checkAbort(signal);
    if (!globalThis.crypto || !crypto.subtle) throw new Error('파일 검증을 위해 앱을 HTTPS 주소에서 열어 주세요.');
    const read = Array.isArray(file) ? folderSource(file, parts) : await fileSource(file, inventory, parts, signal);
    for (let i = 0; i < parts.length; i++) {
      checkAbort(signal);
      const part = parts[i];
      const bytes = await read(i, part);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hash = hex(digest);
      if (hash !== part.hash) invalid();
      checkAbort(signal);
      yield bytes;
    }
  }
  globalThis.CompostArchive = Object.freeze({readParts});
})();
