"""Prepare verified, same-origin browser runtime files for the phone interface."""
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'standalone'))
from build import asset, unpack_runtime
from build_parts import checked_bytes, classic_engine, replace_once, write_part


def main(destination):
    spec = json.loads((ROOT / 'standalone/assets.json').read_text())['mobileRuntime']
    cache = ROOT / 'release-build/mobile-runtime'
    cache.mkdir(parents=True, exist_ok=True)
    pinned = cache / spec['filename']
    supplied = os.environ.get('COMPOST_MOBILE_WLLAMA_TGZ')
    with TemporaryDirectory(dir=cache) as workspace:
        work = Path(workspace)
        existing = Path(supplied) if supplied else (pinned if pinned.is_file() else None)
        archive = asset(spec, existing, work)
        if existing is None:
            os.replace(archive, pinned)
            archive = pinned
        unpack_runtime(archive, work / 'npm')
        js = checked_bytes(work / 'npm/esm/index.min.js', spec['jsSha256']).decode('utf-8')
        wasm = checked_bytes(work / 'npm/esm/single-thread/wllama.wasm', spec['wasmSha256'])
        destination.mkdir(parents=True, exist_ok=True)
        # HTTPS workers share the site's origin, so WebKit can read the selected model Blob.
        mobile = replace_once(classic_engine(js, '2.3.7'),
            'createWorker=e=>new Worker("data:text/javascript;charset=utf-8,"+encodeURIComponent(e))',
            'createWorker=e=>new Worker(URL.createObjectURL(isString(e)?new Blob([e],{type:"text/javascript"}):e))')
        (destination / 'engine.js').write_text(mobile, encoding='utf-8')
        write_part(destination / 'wasm.js', wasm)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
