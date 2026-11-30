"""Prepare the versioned, fully offline Windows archive for GitHub source downloads."""
import argparse
import hashlib
import zipfile
from pathlib import Path

VERSION = "v3.8.2"
NAME = "퇴비비교실.exe"
SIZE = 361436724
EXE_SHA = "e024e222812eaf04398b2545234472c6678ddaeaff7429d9c07c448497ba0148"
ZIP_SHA = "b09a64a29eaa2af87acf5e422aa2a89458ae609d559d02da378e06f5b04270f5"
CHUNK = 32 * 1024 * 1024

# Pass the commands as a single PowerShell program. Quoted cmd.exe arguments
# protect PowerShell's pipe, redirection, parentheses and other shell punctuation.
POWERSHELL = r"""
$ErrorActionPreference='Stop'
$root=$env:COMPOST_HOME
$name=(-join [char[]](0xD1F4,0xBE44,0xBE44,0xAD50,0xC2E4))+'.exe'
$exe=[IO.Path]::Combine($root,$name)
$expected='EXE_SHA'
function Test-Program([string]$path) { ([IO.File]::Exists($path)) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -eq $expected) }
if (-not ([IO.File]::Exists($exe))) {
    Write-Host 'Preparing CompostField for first use...'
    $tmp=[IO.Path]::Combine($root,('compost-'+[guid]::NewGuid().ToString('N')+'.tmp'))
    try {
        $target=[IO.File]::Open($tmp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try {
            foreach ($i in 0..LAST_PART) {
                $part=[IO.Path]::Combine($root,'data',('part.{0:000}' -f $i))
                $inputFile=[IO.File]::OpenRead($part)
                try { $inputFile.CopyTo($target) } finally { $inputFile.Dispose() }
            }
        } finally { $target.Dispose() }
        if (-not (Test-Program $tmp)) { throw 'Archive verification failed. Extract the full ZIP into a new folder.' }
        try { [IO.File]::Move($tmp,$exe) } catch [IO.IOException] { if (-not (Test-Program $exe)) { throw } }
    } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
} elseif (-not (Test-Program $exe)) { throw 'The existing program differs from v3.8.2. Extract the ZIP into a new folder.' }
Start-Process -FilePath $exe -WorkingDirectory $root
""".strip()


def write_launcher(folder, last_part):
    ps = POWERSHELL.replace("EXE_SHA", EXE_SHA).replace("LAST_PART", str(last_part))
    # Semicolons end simple statements when PowerShell joins its -Command args.
    lines = []
    for raw in ps.splitlines():
        statement = raw.strip()
        if not statement.endswith("{"):
            statement += ";"
        lines.append('  "' + statement + '"')
    cmd = [
        "@echo off", "setlocal EnableExtensions DisableDelayedExpansion",
        'set "COMPOST_HOME=%~dp0"', "powershell.exe -NoLogo -NoProfile -Command ^",
        " ^\n".join(lines), "if not errorlevel 1 exit /b 0",
        "echo.", "echo CompostField could not start. Please read the instructions in the extracted folder.",
        "pause", "exit /b 1",
    ]
    (folder / "퇴비비교실_시작.cmd").write_bytes(("\n".join(cmd) + "\n").replace("\n","\r\n").encode("ascii"))
    guide = (
        "퇴비비교실 v3.8.2 · Windows 10·11 64비트\n\n"
        "1. 다운로드한 ZIP을 마우스 오른쪽 버튼으로 누르고 ‘압축 풀기’ 또는 ‘모두 추출’을 선택합니다.\n"
        "2. 압축을 푼 폴더에서 ‘퇴비비교실_시작.cmd’를 더블클릭합니다.\n"
        "3. 처음에는 프로그램 파일을 복원하고 확인한 뒤 기본 브라우저에 퇴비비교실이 열립니다. "
        "이후에는 같은 폴더의 ‘퇴비비교실.exe’를 직접 실행할 수 있습니다.\n\n"
        "전체 ZIP을 받은 후에는 인터넷 연결 없이 실행할 수 있습니다. data 폴더는 처음 실행할 때 필요합니다. "
        "압축을 푼 위치에는 실행 파일을 만들 약 362 MB, 시스템 드라이브에는 앱의 최초 실행에 필요한 약 1 GB의 여유 공간을 준비하세요.\n\n"
        "원본 실행 파일 SHA-256\n" + EXE_SHA + "\n\n"
        "프로그램 설명과 배포 안내 https://github.com/MingMing116/CompostField\n"
    )
    (folder / "사용법.txt").write_bytes(guide.replace("\n","\r\n").encode("utf-8-sig"))


def prepare(archive, folder):
    with archive.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != ZIP_SHA:
            raise ValueError("Unexpected Windows v3.8.2 archive")
    folder.mkdir(exist_ok=False, parents=True)
    data = folder / "data"
    data.mkdir()
    with zipfile.ZipFile(archive) as z:
        if z.namelist() != [NAME] or z.getinfo(NAME).file_size != SIZE:
            raise ValueError("Unexpected executable")
        h = hashlib.sha256()
        with z.open(NAME) as f:
            count = 0
            while chunk := f.read(CHUNK):
                (data / f"part.{count:03}").write_bytes(chunk)
                h.update(chunk)
                count += 1
        if h.hexdigest() != EXE_SHA:
            raise ValueError("Executable checksum mismatch")
    write_launcher(folder, count - 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare(args.archive, args.output)
