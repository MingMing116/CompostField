"""Build the developer source ZIP. Shared farmer entries feed the full, model-included distribution."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent.parent
ASSET_SUFFIXES = {".css", ".txt", ".md", ".jpg", ".png", ".svg", ".woff2", ".pdf"}
FARM_FILES = ["index.html", "style.css", "farm.js", "dialog.js", "purchase-intents.js", "knowledge-intents.js", "chat.js"]
GUIDE = "챗봇_사용법.txt"
FIRST = "00_처음_열기.txt"


def assets():
    for file in (ROOT / "app" / "assets").rglob("*"):
        if file.is_file() and file.suffix in ASSET_SUFFIXES:
            yield file


def source_files():
    for name in (GUIDE, FIRST, "index.html", "README.md", "NOTICE.md", "package.json", ".gitignore",
                 "wrangler.example.jsonc"):
        yield ROOT / name
    yield from (ROOT / ".github" / "workflows").glob("*.yml")
    standalone = ROOT / "standalone"
    for directory, patterns in [
        (standalone, ["*.py", "adapter.js", "prototypes.js", "assets.json", "part-hashes.json", "phone-start.html"]),
        (standalone / "licenses", ["*.txt"]),
        (standalone / "mobile-licenses", ["*.txt"]),
        (standalone / "native", ["*.py", "*.sh", "*.md"]),
        (standalone / "native/NOTICE", ["*.txt", "COPYING"]),
        (standalone / "evaluation", ["*.py", "*.md", "*.json"]),
    ]:
        for pattern in patterns:
            yield from directory.glob(pattern)
    launcher = standalone / "native/launcher"
    suffixes = {".go", ".s", ".html", ".css", ".js", ".txt", ".md", ".mod", ".sum", ".png", ".svg"}
    for file in launcher.rglob("*"):
        rel = file.relative_to(launcher)
        if any(part.startswith(".") or part in {"node_modules", "__pycache__"} for part in rel.parts):
            continue
        if file.is_file() and (file.suffix in suffixes or file.name.startswith(("LICENSE", "COPYING"))):
            yield file
    yield ROOT / "app" / "download.html"
    yield ROOT / "app" / "phone.js"
    for pattern in ("*.js","*.txt"):
        yield from (ROOT / "app/lib").glob(pattern)
    for name in FARM_FILES:
        yield ROOT / "app" / name
    yield from assets()
    for directory, patterns in {"worker": ["*.mjs"], "scripts": ["*.mjs", "*.py", "phone-sw.js"],
                                "tests": ["*.mjs", "*.py"]}.items():
        for pattern in patterns:
            yield from (ROOT / directory).glob(pattern)


def farmer_entries():
    yield GUIDE, (ROOT / GUIDE).read_bytes()
    yield FIRST, (ROOT / FIRST).read_bytes()
    app = ROOT / "app"
    for file in [*(app / name for name in FARM_FILES), *assets()]:
        name = file.relative_to(app).as_posix()
        data = file.read_bytes()
        if name == "index.html":
            # Hide the download link in an already extracted copy, including on local HTTP.
            data = data.replace(b"</head>", b'<meta name="compost-offline" content="true">\n</head>')
        yield name, data
    notice = (ROOT / "NOTICE.md").read_text(encoding="utf-8")
    yield "NOTICE.md", notice.replace("app/assets/", "assets/").encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    args.archive.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(args.archive, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for file in sorted(source_files()):
            name = file.relative_to(ROOT).as_posix()
            data = file.read_bytes()
            entry = ZipInfo(name)
            entry.compress_type = ZIP_DEFLATED
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)


if __name__ == "__main__":
    main()
