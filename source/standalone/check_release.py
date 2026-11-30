"""Check the single-entry distribution and its embedded model before publishing."""
import argparse
import base64
import hashlib
from pathlib import Path
import struct
from tempfile import TemporaryFile
from zipfile import ZIP_STORED, ZipFile


def check(path):
    footer = struct.Struct('<Q32s16s')
    with ZipFile(path) as outer:
        entries = outer.infolist()
        if len(entries) != 1 or entries[0].filename != '퇴비비교실.exe' or entries[0].compress_type != ZIP_STORED:
            raise ValueError('Expected exactly one stored Windows executable')
        entry = entries[0]
        with outer.open(entry) as executable:
            if executable.read(2) != b'MZ':
                raise ValueError('Expected PE launcher')
            executable.seek(-footer.size, 2)
            size, expected, magic = footer.unpack(executable.read(footer.size))
            offset = entry.file_size - size - footer.size
            if offset < 64 or size < 22 or magic != b'COMPOST-SFX-V1!!':
                raise ValueError('Invalid one-file payload coordinates')
            executable.seek(offset)
            digest = hashlib.sha256()
            with TemporaryFile() as payload:
                remaining = size
                while remaining:
                    chunk = executable.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise ValueError('Truncated resources')
                    digest.update(chunk)
                    payload.write(chunk)
                    remaining -= len(chunk)
                if digest.digest() != expected:
                    raise ValueError('Payload SHA-256 mismatch')
                with ZipFile(payload) as inner:
                    names = inner.namelist()
                    required = {'index.html','chat.js','dialog.js','purchase-intents.js','knowledge-intents.js','llm/inventory.js','llm/prototypes.js',
                                'weights/model.json','engine/llama-server.exe','engine/llama-server-baseline.exe'}
                    if not required <= set(names) or '퇴비비교실.exe' in names or len(names) != len(set(names)):
                        raise ValueError('Unexpected internal app layout')
                    model = [name for name in names if name.startswith('llm/model-') and name.endswith('.js')]
                    if sorted(model) != [f'llm/model-{i:03d}.js' for i in range(56)]:
                        raise ValueError('Unexpected model shard list')
                    model_hash = hashlib.sha256()
                    prefix, suffix = b'globalThis.__compostBinaryPart("', b'");\n'
                    for shard in sorted(model):
                        script = inner.read(shard)
                        if not script.startswith(prefix) or not script.endswith(suffix):
                            raise ValueError(f'Unexpected model encoding in {shard}')
                        model_hash.update(base64.b64decode(script[len(prefix):-len(suffix)], validate=True))
                    if model_hash.hexdigest() != '30bb9f9222cf58c076277879881a24e7127a10be32076d76d8c70f8defc01f5d':
                        raise ValueError('Reassembled model differs from the pinned Qwen3 release')
                    invalid = inner.testzip()
                    if invalid:
                        raise ValueError('Failed internal ZIP CRC: ' + invalid)
                print(f'{path.name}: 1 Windows application, {len(names)} verified internal files, 56 model shards')
                print('Resource SHA-256', digest.hexdigest())


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('archive', type=Path)
    check(args.parse_args().archive)
