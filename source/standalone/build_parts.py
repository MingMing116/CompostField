"""Build the offline wllama engine and local GGUF scripts. Uses the standard library."""
import argparse
import base64
import hashlib
import json
from pathlib import Path

CHUNK_BYTES = 6 * 1024 * 1024
JS_HASH = "552e0b48704fe7d407ee4c9cf44177e34cbf46f78f63711cf65d7a3e3c6f5537"
WASM_HASH = "aced0c759f668e17d618114b8688bf55b32289dbdbd08b6e3254b0bc75838ad5"


def checked_bytes(path, expected_digest):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected_digest:
        raise ValueError(f"Unexpected upstream file: {path}")
    return data


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f"Unexpected wllama source around {old!r}")
    return source.replace(old, new)


def classic_engine(upstream, version="2.4.0"):
    source, separator, exports = upstream.rpartition("export{")
    if not separator or not exports.startswith("LoggerWithoutDebug,"):
        raise ValueError("Unexpected wllama module export")

    # Chrome file:// pages cannot start the upstream module-mode blob worker.
    # This project only runs the single-thread build. Its code has no imports.
    source = replace_once(source,
        'createWorker=e=>{const r=URL.createObjectURL(isString(e)?new Blob([e],{type:"text/javascript"}):e);return new Worker(r,{type:"module"})}',
        'createWorker=e=>new Worker("data:text/javascript;charset=utf-8,"+encodeURIComponent(e))')
    # Transfer the WASM as a Blob in the worker's init message. Emscripten accepts
    # Module.wasmBinary; this works even in an opaque file origin with no network.
    source = replace_once(source,
        'args:[new Blob([r],{type:"text/javascript"})],callbackId',
        'args:[new Blob([r],{type:"text/javascript"}),globalThis.__compostWasm],callbackId')
    source = replace_once(source, 'Module = getWModuleConfig(argMainScriptBlob);',
        'Module = getWModuleConfig(argMainScriptBlob); Module.wasmBinary = new Uint8Array(await args[1].arrayBuffer());')
    # Upstream logs a worker start failure, leaving the pending inference Promise.
    source = replace_once(source,'this.worker.onerror=this.logger.error;',
        'this.worker.onerror=e=>this.abort(e.message||"Worker failed to start");')
    return (f'/*! wllama {version} | MIT | wllama-LICENSE.txt and llama-LICENSE.txt */\n'
            + '(()=>{' + source + 'globalThis.CompostWllama=Wllama;})();\n')


def write_part(path, data):
    path.write_bytes(b'globalThis.__compostBinaryPart("' + base64.b64encode(data) + b'");\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="extracted @wllama/wllama 2.4.0 npm package")
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path, help="standalone-only llm directory")
    parser.add_argument("--model-name", required=True)
    parser.add_argument("--model-sha256", required=True)
    args = parser.parse_args()
    if json.loads((args.package / "package.json").read_text())["version"] != "2.4.0":
        parser.error("requires @wllama/wllama 2.4.0")
    js = checked_bytes(args.package / "esm/index.min.js", JS_HASH).decode()
    wasm = checked_bytes(args.package / "esm/single-thread/wllama.wasm", WASM_HASH)
    with args.model.open("rb") as model:
        digest = hashlib.sha256()
        while chunk := model.read(CHUNK_BYTES):
            digest.update(chunk)
    if digest.hexdigest() != args.model_sha256.lower():
        parser.error("model SHA-256 differs")
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "engine.js").write_text(classic_engine(js), encoding="utf-8")
    (args.output / "wllama-LICENSE.txt").write_bytes((args.package / "LICENCE").read_bytes())
    (args.output / "llama-LICENSE.txt").write_bytes((Path(__file__).parent / "licenses" / "llama-LICENSE.txt").read_bytes())
    write_part(args.output / "wasm.js", wasm)
    parts = []
    with args.model.open("rb") as model:
        while chunk := model.read(CHUNK_BYTES):
            name = f"model-{len(parts):03d}.js"
            write_part(args.output / name, chunk)
            parts.append(name)
    manifest = {"modelName": args.model_name, "bytes": args.model.stat().st_size,
                "sha256": digest.hexdigest(), "parts": parts}
    inventory = "globalThis.CompostEmbeddedInventory=" + json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (args.output / "inventory.js").write_text(inventory, encoding="utf-8")
    print(f"{args.model_name}: {manifest['bytes']} bytes, {len(parts)} chunks, SHA-256 {digest.hexdigest()}")


if __name__ == "__main__":
    main()
