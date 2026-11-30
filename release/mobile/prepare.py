"""Build a static phone app from the verified CompostField mobile v3.8.2 ZIP."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import shutil
from zipfile import ZipFile

RELEASE_SHA = "3440c5c0e22b7fcdf7f603d82ce2ad7422b310f97f9fcaf0d49825e2d2b2c932"
WINDOWS = "https://codeload.github.com/MingMing116/CompostField/zip/refs/heads/windows-gui-v3.8.2"
ROOT_PAGE = """<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0; url=./mobile/"><title>퇴비비교실</title></head>
<body><p><a href="./mobile/">퇴비비교실 열기</a></p></body></html>
"""


def replace_once(body, old, new):
    if body.count(old) != 1:
        raise ValueError(f"Unexpected mobile v3.8.2 markup: {old}")
    return body.replace(old, new, 1)


def build(archive, output):
    with archive.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != RELEASE_SHA:
            raise ValueError("Unexpected mobile ZIP SHA-256")
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Supply an empty output folder")

    with ZipFile(archive) as z:
        for name in z.namelist():
            if not name.startswith("mobile/") or name.endswith("/"):
                continue
            dest = output / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with z.open(name) as reader, dest.open("wb") as writer:
                shutil.copyfileobj(reader, writer)

        with ZipFile(io.BytesIO(z.read("downloads/compost-github-v3.8.2.zip"))) as source:
            notice = source.read("NOTICE.md").decode().replace("app/assets/", "mobile/assets/")
            (output / "NOTICE.md").write_text(notice, encoding="utf-8")
        hub = z.read("get/index.html").decode().replace("../assets/", "../mobile/assets/")
        hub = replace_once(hub, "휴대폰에서 질문하기", "휴대폰에서 퇴비 비교하기")
        hub = replace_once(hub, "휴대폰용 화면에서 질문 모델을 한 번 받으면 됩니다. 약 347 MB이며, 저장한 브라우저에서 사용합니다.",
                           "휴대폰 브라우저에서 바로 예제와 계산기를 사용할 수 있습니다. 자유롭게 질문하려면 필요한 경우 화면에서 질문 모델(약 347 MB)을 받을 수 있습니다.")
        hub = replace_once(hub, 'href="../mobile/#model">휴대폰 모델 받기', 'href="../mobile/">휴대폰에서 바로 실행')
        hub = replace_once(hub, "<p>이 사이트에 등록된 실행 파일이 아직 없습니다.</p>",
                           f'<p>ZIP을 모두 추출하고 퇴비비교실.exe를 실행하세요.</p><a class="btn" href="{WINDOWS}">Windows 프로그램 받기 · 357 MB</a>')

    (output / "get").mkdir()
    (output / "get/index.html").write_text(hub, encoding="utf-8")
    (output / "index.html").write_text(ROOT_PAGE, encoding="utf-8")
    (output / ".nojekyll").touch()

    mobile = output / "mobile"
    page = mobile / "index.html"
    html = replace_once(page.read_text(encoding="utf-8"), "공공데이터를 활용한 경진대회 연구 시제품", "공공데이터를 활용한 퇴비 구매 비교 도구")
    page.write_text(html, encoding="utf-8")
    phone = mobile / "phone.js"
    phone_js = replace_once(phone.read_text(encoding="utf-8"),
                            "!location.hash || location.hash === '#home' || location.hash === '#model'",
                            "location.hash === '#model'")
    phone.write_text(phone_js, encoding="utf-8")
    sw = mobile / "sw.js"
    worker = replace_once(sw.read_text(encoding="utf-8"), "3.8.2-9877012124034727",
                          "3.8.2-phone-" + hashlib.sha256((html + phone_js).encode()).hexdigest()[:16])
    sw.write_text(worker, encoding="utf-8")

    inventory = json.loads((mobile / "llm/inventory.js").read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
    parts = sorted((mobile / "model-parts").glob("*.bin"))
    if len(parts) != len(inventory["partHashes"]):
        raise ValueError("Missing mobile model fragments")
    model = hashlib.sha256()
    for i, part in enumerate(parts):
        chunk = part.read_bytes()
        if part.name != f"{i:03d}.bin" or hashlib.sha256(chunk).hexdigest() != inventory["partHashes"][i]:
            raise ValueError(f"Model verification failed for {part.name}")
        model.update(chunk)
    if model.hexdigest() != inventory["sha256"]:
        raise ValueError("Complete model SHA-256 mismatch")
    print(f"Prepared {len(parts)} verified optional model parts and the mobile app at {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release_zip", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    build(args.release_zip, args.output_dir)
