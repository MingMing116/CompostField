"""Apply the mobile web delivery and browser security settings to a prepared mobile directory."""
import base64
import hashlib
import json
from pathlib import Path
import re


def digest(data):
    return "sha256-" + base64.b64encode(hashlib.sha256(data).digest()).decode()


def apply(mobile):
    def read(name):
        return (mobile / name).read_text(encoding="utf-8")

    def write(name, content):
        (mobile / name).write_text(content, encoding="utf-8")

    def once(s, a, b):
        if s.count(a) != 1:
            raise ValueError(f"Unexpected mobile release source around {a[:60]}")
        return s.replace(a, b, 1)

    optional = ["llm/wasm.js", "llm/engine.js", "llm/prototypes.js"]
    assets = {p: digest((mobile / p).read_bytes()) for p in optional}
    compact = json.dumps(assets, separators=(",", ":"))
    runtime_tag = hashlib.sha256(compact.encode()).hexdigest()[:16]
    runtime = Path(__file__).with_name("runtime-cache.js").read_text(encoding="utf-8")
    write("runtime-cache.js", once(once(runtime, "RUNTIME_VERSION", runtime_tag), "RUNTIME_ASSETS", compact))

    page = read("index.html")
    page = once(page, "다운로드 폴더에서 실행본 ZIP을 그대로 선택하세요. EXE나 GGUF 파일도 사용할 수 있습니다.",
                "GitHub에서 받은 Windows ZIP을 압축된 상태로 선택하세요. 모델이 들어 있는 이전 단일 EXE나 같은 모델의 GGUF 파일도 사용할 수 있습니다.")
    policy = ("default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; "
              "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
              "style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'")
    page = once(page, '<meta charset="utf-8">', '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
                policy + '"><meta name="referrer" content="no-referrer">')
    js = '<script defer src="./llm/adapter.js"></script>'
    page = once(page, js, '<script defer src="./runtime-cache.js"></script>' + js)
    write("index.html", page)
    font = read("assets/fonts/field-font.css")
    embedded = re.search(r'url\("data:font/woff2;base64,([^"]+)"\)', font)
    if not embedded or base64.b64decode(embedded[1], validate=True) != (mobile / "assets/fonts/field-sans.woff2").read_bytes():
        raise ValueError("Unexpected bundled font")
    write("assets/fonts/field-font.css", font[font.index("@font-face"):].replace(embedded[0], 'url("./field-sans.woff2")'))

    adapter = read("llm/adapter.js")
    adapter = once(adapter, "      script.onload", """      const digest = globalThis.CompostRuntimeCache?.assets.get(script.src);
      if (digest) script.integrity = digest;
      script.onload""")
    adapter = once(adapter, "    return (await runtimeModule()).supported;", """    // Probe SIMD support without transferring or compiling the model runtime on the calculator home.
    const simd = new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]);
    return Boolean(globalThis.Worker?.prototype.terminate && globalThis.WebAssembly?.validate(simd));""")
    write("llm/adapter.js", adapter)

    phone = read("phone.js")
    phone = once(phone, "      const result = kind === 'download' ?", """      info.textContent = '질문 모델 실행 파일을 준비합니다.';
      await window.CompostRuntimeCache.prepare(controller.signal);
      const result = kind === 'download' ?""")
    write("phone.js", phone)

    worker = read("sw.js")
    worker = once(worker, "'use strict';", "'use strict';\nimportScripts('./runtime-cache.js');")
    worker = once(worker, '"phone.js","purchase-intents.js"', '"runtime-cache.js","phone.js","purchase-intents.js"')
    for item in optional:
        worker = once(worker, json.dumps(item) + ",", "")
    worker = once(worker, "      if (previous.length) {", """      for (const key of previous) await self.CompostRuntimeCache.restore(key);
      if (previous.length) {""")
    worker = once(worker, "  if (fixed.has(key)) {", """  const runtime = self.CompostRuntimeCache;
  if (runtime.assets.has(key)) {
    event.respondWith((async () => {
      const cache = await caches.open(runtime.name);
      const hit = await cache.match(key);
      // The page explicitly persists these files before it stores the model.
      return hit || runtime.fetchAsset(key, event.request.signal);
    })());
    return;
  }
  if (fixed.has(key)) {""")
    m = re.search(r"const urls = (\[[^\n]+?\])\.map",worker)
    if not m:
        raise ValueError("Shell list missing")
    shell_files = json.loads(m[1])
    shell_hash = {f:digest((mobile / f).read_bytes()) for f in shell_files}
    digests = json.dumps(shell_hash, separators=(",",":"))
    worker = once(worker, "const fixed = new Set(urls);", """const fixed = new Set(urls);
const assetIntegrity = new Map(Object.entries(""" + digests + """).map(
  ([path, sha]) => [new URL(path, self.registration.scope).href, sha]
));""")
    worker = once(worker, "cache:'reload', credentials:", "integrity:assetIntegrity.get(url), credentials:")
    # An update can race a fresh HTTP-cache entry from the previous release. Retry
    # once with revalidation before declaring the new offline shell unavailable.
    worker = once(worker, "  const response = await fetch(request);", """  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    response = await fetch(request, {cache:'reload'});
  }""")
    # Include both the worker's own behavior and every cached file in the namespace.
    normalized = re.sub(r"const name = prefix \+ '[^']+';", "const name = prefix + 'CACHE_TAG';", worker, count=1)
    tag = hashlib.sha256(normalized.encode()).hexdigest()[:20]
    write("sw.js", once(normalized, "CACHE_TAG", tag))


if __name__ == '__main__':
    import sys
    apply(Path(sys.argv[1]))
