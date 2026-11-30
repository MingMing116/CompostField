"""Add the small Windows launchers to an assembled, offline browser distribution."""
from argparse import ArgumentParser
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess


HERE = Path(__file__).resolve().parent
KNOWN_ENGINES = {
    "llama-server.exe": "b20f1bddffcc1867b834c5723ac529f798c8a249f7112017b55e0983968a4300",
    "llama-server-baseline.exe": "e6788634930cb8a19400f6d629a5da1073bdd1d31a5f79021dfd8a398a11d19b",
}


def unwrap(path, prefix):
    text = path.read_text(encoding="utf-8").strip()
    if not text.startswith(prefix) or not text.endswith(";"):
        raise ValueError(f"Unexpected file wrapper: {path}")
    return json.loads(text[len(prefix):-1])


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path, required=True)
    parser.add_argument("--engine", type=Path, required=True)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--model-tag", required=True)
    parser.add_argument("--vectors", type=Path)
    parser.add_argument("--go", default="go")
    parser.add_argument("--payload-only", action="store_true", help="Stage only resources that the single executable uses")
    parser.add_argument("--rebuilt-engines", action="store_true", help="Package freshly built, pinned-source engines with their actual binary digests")
    args = parser.parse_args()
    root = args.stage.resolve()
    if not (root / "index.html").is_file():
        parser.error("Provide a built staging folder with an index.html at its root.")
    if not re.fullmatch(r"[a-z0-9][a-z0-9:/._-]{0,63}", args.model_tag):
        parser.error("Invalid model tag")
    metadata = unwrap(root / "llm" / "inventory.js", "globalThis.CompostEmbeddedInventory=")
    if not re.fullmatch(r"[0-9a-f]{64}", metadata["sha256"]):
        parser.error("Invalid model hash")
    config = {"model": args.model_tag, "sharedSha256": metadata["sha256"]}
    vec = args.vectors or root / "llm" / "prototypes.js"
    data = unwrap(vec, "globalThis.CompostTopicVectors=")
    if data.get("sha256") != metadata["sha256"] or data.get("pooling") != "mean":
        parser.error("Expected matching model and mean-pooling topic vectors.")
    target = root / "llm" / vec.name
    if vec.resolve() != target.resolve():
        shutil.copyfile(vec, target)
    config["vectorFile"] = vec.name
    engines = {"llama-server.exe": args.engine}
    if args.baseline:
        engines["llama-server-baseline.exe"] = args.baseline
    hashes = {}
    for name, path in engines.items():
        digest = sha256(path.read_bytes()).hexdigest()
        if not args.rebuilt_engines and digest != KNOWN_ENGINES[name]:
            parser.error(f"Engine checksum did not match: {path}")
        hashes["engine/" + name] = digest
    if not args.payload_only:
        target_exe = root / "퇴비비교실.exe"
        subprocess.run([args.go, "build", "-p", "3", "-trimpath", "-buildvcs=false", "-ldflags=-s -w",
                        "-o", str(target_exe), "."], cwd=HERE / "launcher", check=True, env={
            **os.environ, "GOOS": "windows", "GOARCH": "amd64",
            "CGO_ENABLED": "0", "GOTOOLCHAIN": "local",
        })
        hashes[target_exe.name] = sha256(target_exe.read_bytes()).hexdigest()
    for name, path in engines.items():
        out = root / "engine" / name
        out.parent.mkdir(exist_ok=True)
        shutil.copyfile(path, out)
    (root / "weights").mkdir(exist_ok=True)
    (root / "weights" / "model.json").write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    docs = root / "licenses" / "native"
    shutil.copytree(HERE / "NOTICE", docs, dirs_exist_ok=True)
    (docs / "binary-sha256.json").write_text(json.dumps(hashes, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
