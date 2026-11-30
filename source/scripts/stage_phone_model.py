"""Publish hash-verified mobile model bytes after a release's Pages shell is built."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent.parent
CHUNK_BYTES = 6 * 1024 * 1024


def stage_chunks(source, destination, model, hashes):
    """Validate every shard and the entire GGUF before exposing the directory."""
    count = (model['bytes'] + CHUNK_BYTES - 1) // CHUNK_BYTES
    if len(hashes) != count or not all(re.fullmatch(r'[0-9a-f]{64}', value) for value in hashes):
        raise ValueError('Invalid mobile shard hash list')
    if destination.exists():
        raise FileExistsError(f'{destination} already exists; start from a clean Pages build')
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as temp:
        output = Path(temp) / 'parts'
        output.mkdir()
        total = 0
        digest = hashlib.sha256()
        with source.open('rb') as data:
            for i, expected in enumerate(hashes):
                chunk = data.read(CHUNK_BYTES)
                if not chunk or hashlib.sha256(chunk).hexdigest() != expected:
                    raise ValueError(f'Model part {i:03d} failed SHA-256 verification')
                total += len(chunk)
                digest.update(chunk)
                (output / f'{i:03d}.bin').write_bytes(chunk)
            if data.read(1) or total != model['bytes'] or digest.hexdigest() != model['sha256']:
                raise ValueError('Model length or SHA-256 differs from the pinned release')
        os.replace(output, destination)
    print(f'Prepared {count} mobile model files, {total:,} bytes, SHA-256 {digest.hexdigest()}')


def stage_release(site, supplied, cache):
    if not (site / 'mobile/index.html').is_file() or not (site / 'mobile/sw.js').is_file():
        raise ValueError('Build the mobile Pages shell first with npm run pages')
    lock = json.loads((ROOT / 'standalone/assets.json').read_text(encoding='utf-8'))['model']
    hashes = json.loads((ROOT / 'standalone/part-hashes.json').read_text(encoding='utf-8'))
    dest = site / 'mobile/model-parts'
    if supplied:
        stage_chunks(supplied, dest, lock, hashes)
        return
    cache.mkdir(parents=True, exist_ok=True)
    pinned = cache / lock['sha256']
    if pinned.exists():
        try:
            stage_chunks(pinned, dest, lock, hashes)
            return
        except ValueError:
            # Recover a corrupt persistent cache from the pinned source.
            pinned.unlink()
    with TemporaryDirectory(dir=cache) as temp:
        partial = Path(temp) / 'model.gguf'
        request = Request(lock['url'], headers={'User-Agent':'compost-pages-release-builder'})
        with urlopen(request, timeout=180) as response, partial.open('wb') as output:
            shutil.copyfileobj(response, output, length=1024 * 1024)
        stage_chunks(partial, dest, lock, hashes)
        os.replace(partial, pinned)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site', type=Path, default=ROOT / 'public-site')
    parser.add_argument('--model', type=Path, help='optional local GGUF with the exact pinned hash')
    parser.add_argument('--cache', type=Path, default=ROOT / 'release-build/pages-model-cache')
    args = parser.parse_args()
    stage_release(args.site, args.model, args.cache)
