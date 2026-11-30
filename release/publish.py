"""Publish the three verified v3.8.2 files; never overwrite a public asset."""
import hashlib
import json
import os
from pathlib import Path
import subprocess

REPO = "MingMing116/CompostField"
TAG = "v3.8.2"
TITLE = "퇴비비교실 v3.8.2"
MARK = "<!-- CompostField:verified-release:v3.8.2 -->"
NOTES = """퇴비의 인산 투입량을 비교하는 퇴비비교실입니다.

- **Windows PC**에서 `compost-standalone-v3.8.2.zip`(약 361 MB)을 받아 압축을 풀고 `퇴비비교실.exe`를 실행하세요.
- 모바일 웹을 HTTPS 서버에 배포하는 운영자는 `compost-mobile-web-v3.8.2.zip`을 받으세요.
- 프로그램 소스와 이용조건은 `compost-github-v3.8.2.zip`에 들어 있습니다.
""" + MARK
EXPECTED = {
    "compost-standalone-v3.8.2.zip": (361436860, "b09a64a29eaa2af87acf5e422aa2a89458ae609d559d02da378e06f5b04270f5"),
    "compost-mobile-web-v3.8.2.zip": (342698975, "3440c5c0e22b7fcdf7f603d82ce2ad7422b310f97f9fcaf0d49825e2d2b2c932"),
    "compost-github-v3.8.2.zip": (823928, "68823de4126044cfb37b8451fc22f7a4f58e4cd08881b1e5e7784d6f2577cea0"),
}
ROOT = "repos/" + REPO


def api(path):
    return json.loads(subprocess.check_output(["gh", "api", path], text=True))


def release_id():
    result = subprocess.check_output(["gh", "api", "--paginate", ROOT + "/releases?per_page=100",
                                      "--jq", '.[] | select(.tag_name=="v3.8.2") | .id'], text=True).strip()
    return int(result) if result else None


def missing_assets(release):
    seen = set()
    for item in release["assets"]:
        name = item["name"]
        if name not in EXPECTED:
            raise RuntimeError(f"Unexpected file in the release: {name}")
        size, digest = EXPECTED[name]
        if item["state"] != "uploaded" or item["size"] != size:
            raise RuntimeError(f"Asset incomplete or size mismatch: {name}")
        remote_digest = item.get("digest")
        if remote_digest is None:
            with subprocess.Popen(["gh","api","-H","Accept: application/octet-stream",
                                   ROOT + "/releases/assets/" + str(item["id"])], stdout=subprocess.PIPE) as process:
                remote_digest = "sha256:" + hashlib.file_digest(process.stdout, "sha256").hexdigest()
                if process.wait():
                    raise RuntimeError(f"Could not verify uploaded bytes: {name}")
        if remote_digest.lower() != "sha256:" + digest:
            raise RuntimeError(f"Remote SHA-256 mismatch: {name}")
        seen.add(name)
    return set(EXPECTED) - seen


def main():
    if os.environ["GITHUB_REPOSITORY"].casefold() != REPO.casefold():
        raise RuntimeError("Unexpected repository")
    sha = os.environ["GITHUB_SHA"]
    folder = Path(os.environ["RUNNER_TEMP"]) / "compost-release"
    for name, (size, digest) in EXPECTED.items():
        path = folder/name
        with path.open("rb") as file:
            if hashlib.file_digest(file,"sha256").hexdigest() != digest or path.stat().st_size != size:
                raise RuntimeError(f"Local SHA-256/size mismatch: {name}")
    rid = release_id()
    if rid is None:
        refs = api(ROOT + "/git/matching-refs/tags/" + TAG)
        for ref in refs:
            if ref["ref"] == "refs/tags/" + TAG and (ref["object"]["sha"] != sha or ref["object"]["type"] != "commit"):
                raise RuntimeError("Release tag already refers to another revision")
        subprocess.run(["gh", "release", "create", TAG, "--draft", "--repo", REPO, "--target", sha,
                        "--title", TITLE, "--notes", NOTES], check=True)
        rid = release_id()
    if rid is None:
        raise RuntimeError("The draft release could not be located")
    endpoint = ROOT + "/releases/" + str(rid)
    release = api(endpoint)
    missing = missing_assets(release)
    if not release["draft"]:
        if missing:
            raise RuntimeError("Existing public release has missing files")
        print(release["html_url"])
        return
    if release["name"] != TITLE or MARK not in (release["body"] or ""):
        raise RuntimeError("Existing unrelated draft will be preserved")
    for name in sorted(missing):
        subprocess.run(["gh","release","upload",TAG,str(folder/name),"--repo",REPO],check=True)
    if missing_assets(api(endpoint)):
        raise RuntimeError("Incomplete draft after upload")
    subprocess.run(["gh","api","-X","PATCH",endpoint,"-F","draft=false","--jq",".html_url"],check=True)
    published = api(endpoint)
    if published["draft"] or missing_assets(published):
        raise RuntimeError("Could not verify published release")

if __name__ == "__main__":
    main()
