"""Build the Windows distribution ZIP containing only the offline application EXE."""
import argparse
import base64
import hashlib
import os
from pathlib import Path
import shutil
import stat
import struct
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_STORED, ZipFile, ZipInfo


SOURCE = Path(__file__).resolve().parent
FILENAME = "퇴비비교실.exe"
MAGIC = b"COMPOST-SFX-V1!!"
BLOCK = 1024 * 1024


def stream_hash(file):
    digest = hashlib.sha256()
    while chunk := file.read(BLOCK):
        digest.update(chunk)
    return digest.digest()


def inspect_payload(payload):
    entry_hashes = bytearray()
    with ZipFile(payload) as archive:
        infos = archive.infolist()
        if not (1 <= len(infos) <= 4096):
            raise ValueError("Unexpected number of payload members")
        total = 0
        for item in infos:
            if item.filename.casefold() == FILENAME.casefold():
                raise ValueError("The app executable may not be duplicated in the payload. Use --payload-only.")
            if item.is_dir() or not item.filename or item.file_size > 2**31:
                raise ValueError("Unexpected payload member")
            total += item.file_size
            if total > 2**31:
                raise ValueError("Payload exceeds the supported extracted size")
            with archive.open(item) as file:
                entry_hashes.extend(stream_hash(file))
    with payload.open("rb") as file:
        sha = stream_hash(file)
    return sha, base64.b64encode(entry_hashes).decode("ascii").rstrip("=")


def build_launcher(go, source, target_os, stub, digest, members):
    args = [go, "build", "-p", "3", "-trimpath", "-buildvcs=false",
            "-ldflags", "-s -w -X main.expectedPayloadSHA=" + digest.hex() +
                        " -X main.expectedFileHashes=" + members,
            "-o", str(stub), "."]
    subprocess.run(args, cwd=source, check=True, env={
        **os.environ, "GOOS": target_os, "GOARCH": "amd64",
        "CGO_ENABLED": "0", "GOTOOLCHAIN": "local",
    })


def write_executable(out, stub, payload, digest):
    for path in (stub, payload):
        with path.open("rb") as data:
            shutil.copyfileobj(data, out, length=BLOCK)
    out.write(struct.pack("<Q32s16s", payload.stat().st_size, digest, MAGIC))


def pack(payload, archive, go="go", source=None):
    """Stream directly into an outer ZIP stored member, with reproducible metadata."""
    source = source or SOURCE / "launcher"
    archive.parent.mkdir(parents=True, exist_ok=True)
    digest, members = inspect_payload(payload)
    with TemporaryDirectory(dir=archive.parent) as work:
        temp = Path(work)
        stub = (temp / "app.exe").resolve()
        build_launcher(go, source, "windows", stub, digest, members)
        out = temp / "release.zip"
        with ZipFile(out, "w", compression=ZIP_STORED) as wrapper:
            item = ZipInfo(FILENAME, date_time=(1980,1,1,0,0,0))
            item.create_system = 3
            item.compress_type = ZIP_STORED
            item.external_attr = (stat.S_IFREG | 0o755) << 16
            item.file_size = stub.stat().st_size + payload.stat().st_size + 56
            with wrapper.open(item, "w") as dest:
                write_executable(dest, stub, payload, digest)
        os.replace(out, archive)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--payload", required=True, type=Path, help="Completed data-only inner ZIP")
    parser.add_argument("--archive", required=True, type=Path, help="Windows download ZIP")
    parser.add_argument("--go", default="go")
    args = parser.parse_args()
    if args.payload.resolve() == args.archive.resolve():
        parser.error("Choose a separate output ZIP.")
    pack(args.payload.resolve(), args.archive.resolve(), args.go)


if __name__ == "__main__":
    main()
