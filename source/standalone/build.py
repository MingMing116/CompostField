"""Build the Windows one-file distribution with the offline model and a phone-importable payload."""
import argparse
import hashlib
from html import escape
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

SOURCE = Path(__file__).resolve().parent
ROOT = SOURCE.parent
TAG = '<script defer src="./chat.js"></script>'
ADAPTER = ('<script defer src="./llm/inventory.js"></script>'
           '<script defer src="./llm/adapter.js"></script>')


def digest(path):
    with path.open('rb') as stream:
        result = hashlib.sha256()
        while block := stream.read(1024 * 1024):
            result.update(block)
    return result.hexdigest()


def asset(spec, supplied, temp):
    path = supplied or temp / spec['filename']
    if not supplied:
        print(f"Downloading {spec['filename']}", flush=True)
        request = Request(spec['url'], headers={'User-Agent': 'compost-standalone-builder/3.6'})
        with urlopen(request, timeout=180) as response, path.open('wb') as out:
            shutil.copyfileobj(response, out)
    if path.stat().st_size != spec['bytes'] or digest(path) != spec['sha256']:
        raise ValueError(f"Size or SHA-256 mismatch for {path.name}")
    return path


def unpack_runtime(bundle, target):
    wanted = ['package.json', 'LICENCE', 'esm/index.min.js', 'esm/single-thread/wllama.wasm']
    with tarfile.open(bundle, 'r:gz') as archive:
        for name in wanted:
            entry = archive.getmember('package/' + name)
            if not entry.isfile():
                raise ValueError(f'Unexpected npm package entry: {name}')
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(entry) as source, path.open('wb') as dest:
                shutil.copyfileobj(source, dest)


def phone_guide(stage, url):
    template = (SOURCE / 'phone-start.html').read_text(encoding='utf-8')
    if url:
        parsed = urlsplit(url)
        if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError('The mobile address must be a public-facing HTTPS page without credentials or query parameters')
        safe = escape(url, quote=True)
        address = f'<p><a class="action" href="{safe}">휴대폰 챗봇 열기</a></p><p>링크가 열리지 않으면 브라우저 주소창에 다음 주소를 입력하세요.<br><a href="{safe}">{safe}</a></p>'
        with (stage / '00_처음_열기.txt').open('a',encoding='utf-8') as guide:
            guide.write('\n이 배포본의 휴대폰 모바일 주소   ' + url + '\n')
    else:
        address = '<p>모바일용 정적 웹 ZIP을 설치한 HTTPS 사이트에서 <strong>휴대폰 모델 받기</strong>를 누르세요. 같은 Wi-Fi로 연결할 때는 아래 PC의 QR 초대장을 이용하세요.</p>'
    (stage / '휴대폰_시작.html').write_text(template.replace('<!--MOBILE_ADDRESS-->',address),encoding='utf-8')


def make_zip(directory, output):
    # Stream large model files and use fixed metadata for deterministic archives.
    with ZipFile(output, 'w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
        for item in sorted(p for p in directory.rglob('*') if p.is_file()):
            entry = ZipInfo(item.relative_to(directory).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            entry.file_size = item.stat().st_size
            with item.open('rb') as reader, archive.open(entry, 'w') as writer:
                shutil.copyfileobj(reader, writer, length=1024*1024)


def build(args):
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    lock = json.loads((SOURCE / 'assets.json').read_text('utf-8'))
    with TemporaryDirectory(dir=output.parent) as staging:
        temp = Path(staging)
        stage = temp / 'site'
        model = asset(lock['model'], args.model, temp)
        runtime = asset(lock['runtime'], args.runtime, temp)
        unpack_runtime(runtime, temp / 'runtime')
        # Share farmer assets with the web build, keeping the end-user ZIP complete.
        sys.path.insert(0, str(ROOT / 'scripts'))
        from pack_source import farmer_entries
        for name, data in farmer_entries():
            file = stage / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        index = stage / 'index.html'
        html = index.read_text('utf-8')
        if html.count(TAG) != 1:
            raise ValueError('chat.js must appear exactly once on the farmer page')
        index.write_text(html.replace(TAG, ADAPTER + TAG).replace('<!--STANDALONE_DOWNLOAD-->', '').replace('<!--MOBILE_ENTRY-->', '').replace('<!--PHONE_ZIP-->', ''), encoding='utf-8')
        llm = stage / 'llm'
        subprocess.run([sys.executable, SOURCE / 'build_parts.py', temp / 'runtime', model, llm,
                        '--model-name', lock['model']['name'], '--model-sha256', lock['model']['sha256']], check=True)
        for name in ('adapter.js', 'prototypes.js'):
            shutil.copyfile(SOURCE / name, llm / name)
        for file in sorted((SOURCE / 'licenses').iterdir()):
            if file.is_file():
                shutil.copyfile(file, llm / file.name)
        shutil.copyfile(SOURCE / 'assets.json', llm / 'assets.json')
        native = [sys.executable, SOURCE / 'native/add-to-release.py', '--stage', stage,
                  '--payload-only', '--engine', args.windows_engine.resolve(), '--baseline', args.windows_baseline.resolve(),
                  '--model-tag', 'qwen3:0.6b-q3_k_m', '--vectors', llm / 'prototypes.js', '--go', args.go]
        if args.rebuilt_engines:
            native.append('--rebuilt-engines')
        subprocess.run(native, check=True)
        phone_guide(stage, args.mobile_url)
        payload = temp / 'resources.zip'
        make_zip(stage, payload)
        # The launcher holds a compile-time SHA of these exact resources. The outer
        # entry is stored, allowing phones to seek directly to its embedded model.
        packed = temp / 'standalone.zip'
        subprocess.run([sys.executable, SOURCE / 'native/onefile.py', '--payload', payload,
                        '--archive', packed, '--go', args.go], check=True)
        checksum = digest(packed)
        os.replace(packed, output)
    output.with_name(output.name + '.sha256').write_text(f'{checksum}  {output.name}\n', encoding='utf-8')
    print(f'{output} ({output.stat().st_size:,} bytes) SHA-256 {checksum}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'release-build/compost-standalone-v3.8.2.zip')
    parser.add_argument('--mobile-url', default=os.environ.get('COMPOST_MOBILE_URL'), help='verified HTTPS phone interface for this distribution')
    parser.add_argument('--model', type=Path, help='existing GGUF that exactly matches assets.json')
    parser.add_argument('--windows-engine', required=True, type=Path, help='accelerated Windows x64 llama-server.exe')
    parser.add_argument('--windows-baseline', required=True, type=Path, help='companion CPU build for older x64 PCs')
    parser.add_argument('--rebuilt-engines', action='store_true', help='package engines rebuilt from pinned source')
    parser.add_argument('--go', default='go', help='Go compiler for the Windows launcher')
    parser.add_argument('--runtime', type=Path, help='existing npm tarball that exactly matches assets.json')
    build(parser.parse_args())
