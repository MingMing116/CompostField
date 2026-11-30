"""Exercise the published GUI on Windows with a real display-station window and offline data."""
import ctypes
from ctypes import wintypes
import hashlib
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from urllib.request import ProxyHandler, build_opener

TITLE = "퇴비비교실"
STARTING = "프로그램을 실행하고 있습니다"
READY = "퇴비비교실이 실행 중입니다"
FAILED = "프로그램을 열 수 없습니다"
ENGINE_SHA = "e024e222812eaf04398b2545234472c6678ddaeaff7429d9c07c448497ba0148"
LOCAL = build_opener(ProxyHandler({}))

# Windows sends WM_GETTEXT across process boundaries using a marshalled buffer.
# GetWindowText on its own cannot read another process's child text boxes.
user = ctypes.WinDLL("user32", use_last_error=True)
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
sizeptr = ctypes.c_size_t


def api(lib, name, result, *args):
    fn = getattr(lib, name)
    fn.restype = result
    fn.argtypes = list(args)
    return fn


enum_windows = api(user, "EnumWindows", wintypes.BOOL, callback_type, wintypes.LPARAM)
enum_children = api(user, "EnumChildWindows", wintypes.BOOL, wintypes.HWND, callback_type, wintypes.LPARAM)
owner = api(user, "GetWindowThreadProcessId", wintypes.DWORD, wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
visible = api(user, "IsWindowVisible", wintypes.BOOL, wintypes.HWND)
class_name = api(user, "GetClassNameW", ctypes.c_int, wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
send = api(user, "SendMessageTimeoutW", sizeptr, wintypes.HWND, wintypes.UINT, sizeptr,
           ctypes.c_void_p, wintypes.UINT, wintypes.UINT, ctypes.POINTER(sizeptr))
post = api(user, "PostMessageW", wintypes.BOOL, wintypes.HWND, wintypes.UINT, sizeptr, wintypes.LPARAM)
open_process = api(kernel, "OpenProcess", wintypes.HANDLE, wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
wait_process = api(kernel, "WaitForSingleObject", wintypes.DWORD, wintypes.HANDLE, wintypes.DWORD)
close_handle = api(kernel, "CloseHandle", wintypes.BOOL, wintypes.HANDLE)


def enumerate_windows(parent=None):
    result = []

    @callback_type
    def collect(handle, _):
        result.append(handle)
        return True

    if parent is None:
        enum_windows(collect, 0)
    else:
        enum_children(parent, collect, 0)
    return result


def ui_text(handle):
    buf = ctypes.create_unicode_buffer(800)
    count = sizeptr()
    if send(handle, 0x000D, len(buf), ctypes.byref(buf), 0x0002, 250, ctypes.byref(count)):
        return buf.value
    return ""


def form_window(pid):
    for h in enumerate_windows():
        proc_id = wintypes.DWORD()
        owner(h, ctypes.byref(proc_id))
        if proc_id.value == pid and visible(h) and ui_text(h) == TITLE:
            return h
    return None


def controls(handle):
    values = []
    classes = []
    for h in enumerate_windows(handle):
        if visible(h):
            buf = ctypes.create_unicode_buffer(256)
            class_name(h, buf, len(buf))
            classes.append(buf.value.lower())
            values.append(ui_text(h))
    return "\n".join(values), classes


def await_state(proc, expected, timeout, cold_progress=False):
    until = time.monotonic() + timeout
    last = ""
    saw_progress = False
    while time.monotonic() < until:
        if proc.poll() is not None:
            raise RuntimeError(f"GUI exited before {expected}: {proc.returncode}; {last}")
        handle = form_window(proc.pid)
        if handle is not None:
            last, classes = controls(handle)
            if STARTING in last and any("progress" in c for c in classes):
                saw_progress = True
            if expected in last:
                if cold_progress and not saw_progress:
                    raise RuntimeError("The starting message and visible progress bar were not observed")
                return handle, last
        time.sleep(0.04)
    raise TimeoutError(f"GUI did not reach {expected!r}; last visible text: {last}")


def console_probe(pid):
    # Run this in a disposable, detached process, keeping the CI log process attached.
    free_console = api(kernel, "FreeConsole", wintypes.BOOL)
    attach = api(kernel, "AttachConsole", wintypes.BOOL, wintypes.DWORD)
    console_window = api(kernel, "GetConsoleWindow", wintypes.HWND)
    free_console()
    if not attach(pid):
        err = ctypes.get_last_error()
        if err != 6:  # ERROR_INVALID_HANDLE means target has no console.
            raise OSError(err, f"Could not inspect console for PID {pid}")
        return
    try:
        h = console_window()
        if h and visible(h):
            raise RuntimeError(f"PID {pid} owns a visible console window")
    finally:
        free_console()


def assert_no_console(pid):
    subprocess.run([sys.executable, __file__, "--probe-console", str(pid)], check=True,
                   creationflags=subprocess.CREATE_NO_WINDOW, timeout=12)


def engine_pid(gui_pid):
    query = (f"Get-CimInstance Win32_Process -Filter 'ParentProcessId = {gui_pid}' | "
             "Where-Object Name -eq 'runtime-v3.8.2.exe' | Select-Object -ExpandProperty ProcessId")
    result = subprocess.check_output(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", query],
                                     text=True, timeout=22, creationflags=subprocess.CREATE_NO_WINDOW)
    return int(result.strip())


def file_sha(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def check_gui_subsystem(exe):
    with exe.open("rb") as f:
        f.seek(0x3C)
        header = struct.unpack("<I", f.read(4))[0]
        f.seek(header)
        assert f.read(4) == b"PE\0\0"
        f.seek(header + 24 + 68)
        assert struct.unpack("<H", f.read(2))[0] == 2, "Launcher must be a WINDOWS_GUI executable"


def browser_view(url):
    edge = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe"
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        args = [str(edge), "--headless", "--disable-gpu", "--no-first-run", "--disable-extensions",
                f"--user-data-dir={profile}", "--dump-dom", url]
        response = subprocess.run(args, capture_output=True, timeout=50, creationflags=subprocess.CREATE_NO_WINDOW)
        dom = response.stdout.decode("utf-8", errors="replace")
        if response.returncode or "예시로 먼저 체험하기" not in dom or "두 퇴비 비교하기" not in dom:
            raise RuntimeError(f"Edge failed to render the real calculator. Exit {response.returncode}, "
                               f"output {len(dom)} characters; diagnostic: "
                               f"{response.stderr.decode('utf-8', errors='replace')[-400:]}")


def close_gui(proc, handle):
    assert post(handle, 0x0010, 0, 0), "Could not post WM_CLOSE"
    assert proc.wait(timeout=20) == 0, "GUI close failed"


def force_cleanup(proc):
    if proc.poll() is None:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True,
                       timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)


def run_ready(exe, cold):
    proc = subprocess.Popen([str(exe)], cwd=str(exe.parent))
    engine_handle = None
    try:
        h, text = await_state(proc, READY, 180, cold_progress=cold)
        match = re.search(r"http://127\.0\.0\.1:\d+/?", text)
        if not match:
            raise RuntimeError(f"Ready window did not show its local address: {text}")
        url = match[0]
        assert "브라우저 열기" in text and "프로그램 종료" in text, text
        child = engine_pid(proc.pid)
        engine_handle = open_process(0x00100000, False, child)  # SYNCHRONIZE
        assert engine_handle and wait_process(engine_handle, 0) == 258, "Runtime did not stay alive"
        assert_no_console(proc.pid)
        assert_no_console(child)
        with LOCAL.open(url, timeout=7) as r:
            page = r.read().decode("utf-8")
            assert r.status == 200 and "compost-native-chat" in page and "예시로 먼저 체험하기" in page
        if cold:
            browser_view(url)
            dupe = subprocess.Popen([str(exe)], cwd=str(exe.parent))
            try:
                assert dupe.wait(timeout=12) == 0
                assert form_window(proc.pid) == h and engine_pid(proc.pid) == child
            finally:
                force_cleanup(dupe)
        close_gui(proc, h)
        assert wait_process(engine_handle, 10000) == 0, "Local runtime survived app exit"
        print(f"{'Cold' if cold else 'Warm'} launch OK; real local HTTP, Korean controls, windowed "
              f"launcher and hidden runtime, clean shutdown" + (", Edge DOM and second launch" if cold else ""), flush=True)
    finally:
        force_cleanup(proc)
        if engine_handle:
            close_handle(engine_handle)


def run(package):
    exe = package / "퇴비비교실.exe"
    assert exe.is_file() and not list(package.glob("*.cmd")), "Expected one-click EXE and no CMD"
    check_gui_subsystem(exe)
    cached = package / "data" / "runtime-v3.8.2.exe"
    assert not cached.exists(), "The CI stage must begin from a fresh download"
    session_id = wintypes.DWORD()
    session_for_pid = api(kernel, "ProcessIdToSessionId", wintypes.BOOL, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD))
    assert session_for_pid(os.getpid(), ctypes.byref(session_id))
    interrupted = cached.parent / f".preparing-session-{session_id.value}.tmp"
    interrupted.write_bytes(b"incomplete preparation")
    run_ready(exe, True)
    assert not interrupted.exists(), "The interrupted restoration file was left on disk"
    assert file_sha(cached) == ENGINE_SHA
    modified = cached.stat().st_mtime_ns
    run_ready(exe, False)
    assert cached.stat().st_mtime_ns == modified, "Warm launch rewrote the verified runtime"
    # Repair a damaged cache from the shipped offline parts, using no network.
    with cached.open("r+b") as damaged:
        damaged.write(b"X")
    run_ready(exe, False)
    assert file_sha(cached) == ENGINE_SHA, "The damaged runtime was not restored"
    with tempfile.TemporaryDirectory() as testdir:
        copy = Path(testdir) / exe.name
        shutil.copy2(exe, copy)
        proc = subprocess.Popen([str(copy)], cwd=testdir)
        try:
            handle, text = await_state(proc, FAILED, 35)
            assert "추출" in text or "압축" in text, text
            assert_no_console(proc.pid)
            close_gui(proc, handle)
        finally:
            force_cleanup(proc)
    print("SHA-256 of restored program matches v3.8.2; missing-data error confirmed", flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--probe-console":
        console_probe(int(sys.argv[2]))
    else:
        run(Path(sys.argv[1]).resolve())
