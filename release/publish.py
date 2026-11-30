"""Publish the three verified v3.8.2 files; never overwrite a public asset."""
import hashlib
import json
import http.client
import os
import re
from pathlib import Path
import subprocess
from urllib.parse import urlencode, urlsplit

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


def api(path, method="GET", fields=None):
    args = ["gh", "api", "--method", method, path]
    if fields is not None:
        args.extend(["--input", "-"])
    return json.loads(subprocess.check_output(args, input=json.dumps(fields) if fields is not None else None, text=True))


def find_release():
    pages = json.loads(subprocess.check_output(
        ["gh", "api", "--paginate", "--slurp", ROOT + "/releases?per_page=100"], text=True))
    matches = []
    for page in pages:
        for release in page:
            marked = release.get("name") == TITLE and MARK in (release.get("body") or "")
            tag = release["tag_name"]
            if tag == TAG:
                if release["draft"] and not marked:
                    raise RuntimeError("Existing unrelated draft uses the requested tag")
                matches.append(release)
            elif release["draft"] and marked:
                if not tag or tag.startswith("untagged-"):
                    matches.append(release)
                else:
                    raise RuntimeError("A marked draft uses a different tag")
    if len(matches) > 1:
        raise RuntimeError("Multiple matching releases require review")
    return matches[0] if matches else None


def release_target(sha, release):
    refs = api(ROOT + "/git/matching-refs/tags/" + TAG)
    for ref in refs:
        if ref["ref"] != "refs/tags/" + TAG:
            continue
        obj = ref["object"]
        while obj["type"] == "tag":
            obj = api(ROOT + "/git/tags/" + obj["sha"])["object"]
        existing = obj["sha"]
        if obj["type"] != "commit" or existing not in (sha, (release or {}).get("target_commitish")):
            raise RuntimeError("Release tag refers to a different revision")
        return existing
    previous = (release or {}).get("target_commitish") or ""
    return previous if re.fullmatch(r"[0-9a-f]{40}", previous) else sha


def upload_file(release, path):
    target = urlsplit(release["upload_url"].split("{", 1)[0])
    expected = f"/repos/{REPO}/releases/{int(release['id'])}/assets"
    if target.scheme != "https" or target.netloc != "uploads.github.com" or target.path.casefold() != expected.casefold():
        raise RuntimeError("Unexpected upload URL")
    conn = http.client.HTTPSConnection("uploads.github.com", timeout=360)
    headers = {
        "Authorization": "Bearer " + os.environ["GH_TOKEN"],
        "Content-Type": "application/zip",
        "Content-Length": str(path.stat().st_size),
        "Accept": "application/vnd.github+json",
        "User-Agent": "CompostField-release",
    }
    try:
        with path.open("rb") as file:
            conn.request("POST", target.path + "?" + urlencode({"name": path.name}), body=file, headers=headers)
            response = conn.getresponse()
            data = response.read()
            if response.status != 201:
                raise RuntimeError(f"Upload failed for {path.name}: HTTP {response.status}, {data[:250]!r}")
            if json.loads(data)["name"] != path.name:
                raise RuntimeError("Upload response filename mismatch")
    finally:
        conn.close()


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
    release = find_release()
    if release and not release["draft"]:
        if release["tag_name"] != TAG or release["prerelease"] or missing_assets(release):
            raise RuntimeError("Existing public release differs from the expected distribution")
        print(release["html_url"])
        return
    target = release_target(sha, release)
    if release is None:
        release = api(ROOT + "/releases", "POST", {
            "tag_name": TAG, "target_commitish": target, "draft": True, "name": TITLE, "body": NOTES
        })
    endpoint = ROOT + "/releases/" + str(int(release["id"]))
    release = api(endpoint)
    if not release["draft"] or release["prerelease"] or release["name"] != TITLE or MARK not in (release["body"] or ""):
        raise RuntimeError("Existing unrelated release will be preserved")
    for name in sorted(missing_assets(release)):
        upload_file(release, folder / name)
    if missing_assets(api(endpoint)):
        raise RuntimeError("Incomplete draft after upload")
    verified_target = release_target(sha, release)
    if verified_target != target:
        raise RuntimeError("Release tag changed during upload")
    api(endpoint, "PATCH", {"tag_name": TAG, "target_commitish": target, "draft": False})
    published = api(endpoint)
    if published["draft"] or published["prerelease"] or published["tag_name"] != TAG or missing_assets(published):
        raise RuntimeError("Could not verify published release")
    print(published["html_url"])

if __name__ == "__main__":
    main()
