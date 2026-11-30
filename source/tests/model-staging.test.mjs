import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
test('Pages places verified raw shards in the mobile folder and exposes nothing from an invalid file', () => {
  execFileSync(process.env.PYTHON || 'python3', ['-c', `
import hashlib, os, sys, tempfile
from pathlib import Path
sys.path.insert(0, 'scripts')
from stage_phone_model import CHUNK_BYTES, stage_chunks
def sha(data): return hashlib.sha256(data).hexdigest()
with tempfile.TemporaryDirectory() as work:
    tmp=Path(work)
    blocks=[b'A'*CHUNK_BYTES,b'last']
    model=b''.join(blocks)
    path=tmp/'sample.gguf'
    path.write_bytes(model)
    target=tmp/'repo/mobile/model-parts'
    lock={'bytes':len(model),'sha256':sha(model)}
    hashes=[sha(block) for block in blocks]
    try:
        stage_chunks(path, target, lock, [hashes[0], '1'*64])
    except ValueError:
        assert not target.exists()
    else:
        raise AssertionError('Expected a mismatched SHA-256 to fail before publish')
    stage_chunks(path, target, lock, hashes)
    assert sorted(p.name for p in target.iterdir())==['000.bin','001.bin']
    assert (target/'000.bin').read_bytes()==blocks[0]
    assert (target/'001.bin').read_bytes()==blocks[1]
`], {cwd:root, env:{...process.env, PYTHONDONTWRITEBYTECODE:'1'}});
});
