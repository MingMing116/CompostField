"""Publish the Windows package after its native smoke test on GitHub Actions."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

REPO = "MingMing116/CompostField"
ORIGINAL = "e0f14205b5850512c6746c8263364a4a499b8a1b"
FIRST_GUI = "f3bafff38e5c0507c7bb65324b202245471471ec"
DATA_TREE = "d1de02b70300494277a9000b393d86908b24d34e"
BRANCH = "windows-gui-v3.8.2"
DOWNLOAD = f"https://codeload.github.com/{REPO}/zip/refs/heads/{BRANCH}"
TAG = "v3.8.2"
EXE = "퇴비비교실.exe"
GUIDE = "사용법.txt"


def api(path, payload=None, method=None, allow_missing=False):
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = Request(f"https://api.github.com/repos/{REPO}/{path}", data=data, method=method, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + os.environ["GH_TOKEN"],
        "Content-Type": "application/json",
        "User-Agent": "CompostField-Windows-publisher",
    })
    try:
        with urlopen(request, timeout=75) as response:
            return json.load(response)
    except HTTPError as error:
        if allow_missing and error.code == 404:
            return None
        detail = error.read().decode("utf-8", "replace")[:600]
        raise RuntimeError(f"{method or ('POST' if data else 'GET')} {path}: HTTP {error.code}: {detail}") from error


def upload_blob(path):
    data = path.read_bytes()
    sha = hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()
    blob = api("git/blobs", {"encoding": "base64", "content": base64.b64encode(data).decode("ascii")})
    if blob["sha"] != sha:
        raise RuntimeError(f"Git blob checksum differs for {path.name}")
    return {"path": path.name, "mode": "100644", "type": "blob", "sha": sha}


def publish_package(folder):
    # Reference the original 11 verified Git blobs by their immutable tree. Runtime
    # caches that the smoke test created are intentionally outside the manifest.
    entries = [{"path": "data", "mode": "040000", "type": "tree", "sha": DATA_TREE}]
    for filename in [EXE, GUIDE]:
        entries.append(upload_blob(folder / filename))
    tree = api("git/trees", {"tree": entries})["sha"]
    ref = "heads/" + BRANCH
    branch = api("git/ref/" + ref, allow_missing=True)
    source = os.environ["GITHUB_SHA"]
    if not re.fullmatch(r"[0-9a-f]{40}", source):
        raise RuntimeError("Unexpected build revision")
    message = f"Publish the tested Windows GUI from {source}"
    if branch is None:
        commit = api("git/commits", {
            "message": message, "parents": [ORIGINAL], "tree": tree,
        })
        api("git/refs", {"ref": "refs/" + ref, "sha": commit["sha"]})
    else:
        head = branch["object"]["sha"]
        previous = api("git/commits/" + head)
        if previous["tree"]["sha"] != tree:
            # Preserve unrelated branch edits and prevent an older CI run from
            # overwriting a newer build if two pushes finish out of order.
            if head != FIRST_GUI:
                match = re.fullmatch(r"Publish the tested Windows GUI from ([0-9a-f]{40})", previous["message"])
                if not match or api(f"compare/{match[1]}...{source}")["status"] not in ("ahead", "identical"):
                    raise RuntimeError("The download branch changed independently of this build")
            commit = api("git/commits", {"message": message, "parents": [head], "tree": tree})
            api("git/refs/" + ref, {"sha": commit["sha"], "force": False}, method="PATCH")
    published = api("git/ref/" + ref)["object"]["sha"]
    actual = api("git/commits/" + published)
    if actual["tree"]["sha"] != tree:
        raise RuntimeError(f"Existing branch {BRANCH} has different contents; no branch was replaced")
    print("Verified download tree:", tree, flush=True)


def update_release_notes():
    release = api("releases/tags/" + TAG)
    if release["tag_name"] != TAG or release["draft"]:
        raise RuntimeError("Official release is missing")
    body = release.get("body") or ""
    new_line = (
        f"- **Windows PC**에서 [그래픽 실행본 ZIP 받기]({DOWNLOAD})를 선택하세요. "
        "ZIP을 모두 추출한 뒤 `퇴비비교실.exe`를 더블클릭하면 준비 상태가 표시됩니다."
    )
    if new_line in body:
        return
    old = "- **Windows PC**에서 `compost-standalone-v3.8.2.zip`(약 361 MB)을 받아 압축을 풀고 `퇴비비교실.exe`를 실행하세요."
    if old in body:
        updated = body.replace(old, new_line, 1)
    else:
        updated = new_line + "\n\n" + body
    result = api("releases/" + str(release["id"]), {"body": updated}, method="PATCH")
    if result["body"] != updated:
        raise RuntimeError("Could not verify the release description")


if __name__ == "__main__":
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise SystemExit("Publication is restricted to the designated repository and branch")
    publish_package(Path(sys.argv[1]))
    update_release_notes()
    print(DOWNLOAD)
