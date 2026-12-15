"""Dedicated Windows trial. Never connects to the ordinary desktop service."""
import argparse
import base64
import ctypes
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from build_tree import inventory, plain
from requests_check import check_pending

HERE = Path(__file__).resolve().parent
SLOT = os.environ.get("BEAN35_BUILD_SLOT", "preview-ship5")
if not re.fullmatch(r"preview(?:-[a-z0-9]+)*", SLOT):
    raise ValueError("试用构建目录名称无效")
ROOT = HERE / SLOT
BUILD = ROOT / "win-unpacked"
EXE = BUILD / "OpenCode.exe"
STATE = ROOT / "trial.json"
SEED = ROOT / "seed.json"
STARTED = ROOT / "seed-started"
PREPARING = ROOT / "trial-started"


def write_new(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def checked_build():
    build = json.loads((ROOT / "build.json").read_text(encoding="utf-8"))
    recorded = json.loads((ROOT / "source-tree.json").read_text(encoding="utf-8"))
    if inventory(BUILD) != recorded:
        raise RuntimeError("试用程序与构建清单不一致")
    if (BUILD / "resources" / "opencode-cli.version").read_text(encoding="utf-8").strip() != build["version"]:
        raise RuntimeError("试用命令行版本不一致")
    return build


def clean_environment(home):
    # A whitelist avoids inherited credentials, alternate service settings and proxies.
    env = {key: os.environ[key] for key in ("SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "NUMBER_OF_PROCESSORS",
           "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "PROCESSOR_REVISION")
           if key in os.environ}
    env["PATH"] = str(Path(env["SystemRoot"]) / "System32")
    env.update({
        "HOME": str(home), "USERPROFILE": str(home), "APPDATA": str(home / "roaming"),
        "LOCALAPPDATA": str(home / "local"), "TEMP": str(home / "temp"), "TMP": str(home / "temp"),
        "ProgramData": str(home / "programdata"),
        "XDG_STATE_HOME": str(home / "state"), "XDG_DATA_HOME": str(home / "data"),
        "XDG_CONFIG_HOME": str(home / "config"), "XDG_CACHE_HOME": str(home / "cache"),
        "OPENCODE_DESKTOP_TEST_ROOT": str(home),
        "OPENCODE_DISABLE_PROJECT_CONFIG": "1",
    })
    return env


def powershell(script):
    exe = Path(os.environ["SystemRoot"]) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    result = subprocess.run([str(exe), "-NoProfile", "-NonInteractive", "-Command", script],
                            capture_output=True, text=True, encoding="utf-8", errors="replace", check=True,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    return json.loads(result.stdout)


def process(pid):
    if not isinstance(pid, int) or pid <= 0:
        raise ValueError("进程编号无效")
    return powershell(
        f"$p=Get-CimInstance Win32_Process -Filter 'ProcessId={pid}';"
        "if (!$p) { 'null'; exit };"
        "$o=@{pid=[int]$p.ProcessId;parent=[int]$p.ParentProcessId;"
        "path=$p.ExecutablePath;started=$p.CreationDate.ToUniversalTime().ToString('o')};"
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $o|ConvertTo-Json -Compress"
    )


def listener(port):
    return powershell(
        f"$x=@(Get-NetTCPConnection -State Listen -LocalPort {int(port)} -ErrorAction Stop | "
        "Select-Object -ExpandProperty OwningProcess -Unique);"
        "ConvertTo-Json -Compress -InputObject $x"
    )


def same_path(left, right):
    return os.path.normcase(os.path.abspath(left)) == os.path.normcase(os.path.abspath(right))


def endpoint(registration):
    url = urlsplit(registration["url"])
    if (url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port
            or url.username or url.password or url.path not in ("", "/") or url.query or url.fragment):
        raise ValueError("后台地址不是独立的本机地址")
    if not registration.get("password"):
        raise ValueError("独立后台未启用认证")
    return f"http://127.0.0.1:{url.port}", url.port


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("拒绝后台重定向")


def request(registration, project, route, body=None):
    base, _ = endpoint(registration)
    headers = {
        "content-type": "application/json",
        "authorization": "Basic " + base64.b64encode(("opencode:" + registration["password"]).encode()).decode(),
        "x-opencode-directory": quote(str(project), safe=""),
    }
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = Request(base + route, data=data, headers=headers, method="GET" if body is None else "POST")
    with build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=10) as response:
        return None if response.status == 204 else json.load(response)


def check_service(state, build, first=False, *, unpacked=BUILD):
    home = Path(state["home"])
    registration_file = home / "state" / "opencode" / "service.json"
    registration = json.loads(registration_file.read_text(encoding="utf-8"))
    _, port = endpoint(registration)
    if registration.get("version") != build["version"]:
        raise RuntimeError("后台版本不一致")
    owner = process(registration["pid"])
    if not owner or not owner["path"]:
        raise RuntimeError("专属后台进程已退出或无法核验")
    image = Path(owner["path"])
    stage = home / "desktop" / "cli"
    if not image.is_relative_to(stage) or image.name.lower() != "opencode-cli.exe":
        raise RuntimeError("后台不是独立目录中的随包命令行程序")
    for item in (image, *image.parents):
        plain(item)
    if digest(image) != digest(unpacked / "resources" / "opencode-cli.exe"):
        raise RuntimeError("后台程序与试用构建不一致")
    if first and owner["parent"] != state["desktop"]["pid"]:
        raise RuntimeError("新后台不是本次启动的桌面进程创建")
    if not first and (owner != state["service"] or registration["id"] != state["service_id"]):
        raise RuntimeError("原后台已更换；不会启动新后台或重建请求")
    if listener(port) != [registration["pid"]]:
        raise RuntimeError("后台监听端口不属于专属进程")
    info = request(registration, home / "project", "/api/info")
    if info.get("pid") != registration["pid"] or info.get("version") != build["version"]:
        raise RuntimeError("后台应答身份不一致")
    return registration, owner


def window_pids(pid):
    user32 = ctypes.windll.user32
    user32.IsWindowVisible.argtypes = [ctypes.c_void_p]
    user32.GetWindowThreadProcessId.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong)]
    found = []
    callback_type = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    @callback_type
    def callback(hwnd, _):
        owner = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True

    user32.EnumWindows(callback, 0)
    return found


def launch(home, *args):
    return subprocess.Popen([str(EXE), "--force-renderer-accessibility", *args], cwd=str(home),
                            env=clean_environment(home), stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def seed(registration, home):
    STARTED.open("x").close()
    saved = create_requests(registration, home, "黑豆试用 · 问题与权限")
    write_new(SEED, saved)
    return saved


def create_requests(registration, home, title):
    project = home / "project"
    report = project / "示例周报.txt"
    report.write_text("试用周报：本周完成示例工作，下周关注风险。\n", encoding="utf-8")

    def post(route, body):
        return request(registration, project, route, body)["data"]

    session = post("/api/session", {
        "title": title, "location": {"directory": str(project)},
        "permissions": [{"action": "read", "resource": "*", "effect": "ask"}],
    })
    sid = session["id"]
    form = post(f"/api/session/{sid}/form", {
        "title": "问题", "metadata": {"kind": "question"},
        "fields": [{"key": "q0", "type": "multiselect", "title": "周报重点",
                    "description": "这份周报想突出哪些内容？",
                    "options": [{"value": "进展", "label": "进展"}, {"value": "风险", "label": "风险"}],
                    "custom": True}],
    })
    permission = post(f"/api/session/{sid}/permission", {
        "action": "read", "resources": [str(report)], "metadata": {"input": {"filePath": str(report)}},
    })
    if permission.get("effect") != "ask":
        raise RuntimeError("读取权限没有进入待确认状态")
    saved = {"session": sid, "form": form["id"], "permission": permission["id"]}
    verify_requests(registration, home, saved)
    return saved


def verify_requests(registration, home, seed_data):
    sid = seed_data["session"]
    project = home / "project"
    forms = request(registration, project, f"/api/session/{sid}/form")["data"]
    permissions = request(registration, project, f"/api/session/{sid}/permission")["data"]
    check_pending(sid, seed_data["form"], seed_data["permission"], str(project / "示例周报.txt"),
                  forms, permissions)


def first_start():
    if STATE.exists() or STARTED.exists() or SEED.exists() or PREPARING.exists():
        raise RuntimeError("试用已开始或上次未完成；不会再次播种")
    PREPARING.open("x").close()
    build = checked_build()
    state, registration = start_isolated(build, STATE, "bean35-trial-")
    home = Path(state["home"])
    saved = seed(registration, home)
    wait_window(state["desktop"])
    open_session(state, saved)
    print(f"已准备独立试用会话。试用目录：{home}")


def start_isolated(build, record, prefix, recording=None):
    # A project beneath the real profile would discover its parent .opencode,
    # .agents and .claude directories. Use a fresh directory at a drive root.
    base = Path(os.environ.get("BEAN35_TRIAL_DRIVE", Path(tempfile.gettempdir()).anchor))
    if not base.is_absolute() or base != Path(base.anchor):
        raise RuntimeError("BEAN35_TRIAL_DRIVE 必须是本机盘符根目录，例如 D:\\")
    plain(base)
    for name in ("opencode.json", "opencode.jsonc", ".opencode", ".agents", ".claude", ".git"):
        if (base / name).exists():
            raise RuntimeError(f"盘符根目录含配置入口 {name}，请选择其他空盘符根目录")
    home = Path(tempfile.mkdtemp(prefix=prefix, dir=base))
    for folder in ("desktop", "project", "temp"):
        (home / folder).mkdir()
    write_new(home / "desktop" / "opencode.settings", {
        "firstLaunchOnboardingComplete": True, "keepServiceRunning": True, "backgroundNoticeShown": True,
        "windowIds": ["blackbean"],
    })
    # Saved bounds are only used with a position that fits a current display.
    write_new(home / "desktop" / "window-state-blackbean.json", {"x": 120, "y": 80, "width": 1286, "height": 852})
    child = launch(home)
    if recording:
        recording.stdin.write(f"{child.pid}\n")
        recording.stdin.close()
    desktop = process(child.pid)
    if not desktop or not same_path(desktop["path"], EXE):
        raise RuntimeError("无法核实新启动的桌面进程；保留现场")
    state = {"home": str(home), "desktop": desktop}
    write_new(record, state)
    deadline = time.monotonic() + 90
    registration_file = home / "state" / "opencode" / "service.json"
    while not registration_file.exists() and time.monotonic() < deadline:
        if child.poll() is not None:
            raise RuntimeError("桌面程序提前退出")
        time.sleep(0.2)
    if not registration_file.exists():
        raise RuntimeError("专属后台未在时限内注册")
    # Registration can precede listening readiness.
    while True:
        try:
            registration, owner = check_service(state, build, first=True)
            break
        except (OSError, subprocess.CalledProcessError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)
    state.update({"service": owner, "service_id": registration["id"]})
    record.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    return state, registration


def open_session(state, seed_data):
    sid = seed_data["session"]
    if not re.fullmatch(r"ses[A-Za-z0-9._-]+", sid) or ".." in sid:
        raise ValueError("会话编号无效")
    launch(Path(state["home"]), "opencode://session/" + sid)


def wait_window(desktop):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        if process(desktop["pid"]) != desktop:
            raise RuntimeError("试用桌面进程已退出或身份变化")
        if window_pids(desktop["pid"]):
            return
        time.sleep(0.3)
    raise RuntimeError("试用窗口未出现，保留现场")


def reopen():
    build = checked_build()
    state = json.loads(STATE.read_text(encoding="utf-8"))
    saved = json.loads(SEED.read_text(encoding="utf-8"))
    check_service(state, build)
    current = process(state["desktop"]["pid"])
    if current and current != state["desktop"]:
        raise RuntimeError("原桌面进程编号已被复用；保留现场")
    home = Path(state["home"])
    if current is None:
        child = launch(home)
        current = process(child.pid)
        if not current or not same_path(current["path"], EXE):
            raise RuntimeError("无法核实重新打开的桌面进程")
        state["desktop"] = current
        STATE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    elif not window_pids(current["pid"]):
        # The supported task asks the existing app to create a window.
        launch(home, "--opencode-task=new-window")
    wait_window(current)
    check_service(state, build)
    open_session(state, saved)
    print("已向专属试用程序发送会话深链；没有修改试用请求。")


def verify():
    build = checked_build()
    state = json.loads(STATE.read_text(encoding="utf-8"))
    saved = json.loads(SEED.read_text(encoding="utf-8"))
    registration, _ = check_service(state, build)
    verify_requests(registration, Path(state["home"]), saved)
    current = process(state["desktop"]["pid"])
    if current != state["desktop"] or not window_pids(current["pid"]):
        raise RuntimeError("原桌面窗口未显示；如已关闭请用重开入口")
    print("原试用窗口和后台存在，两项请求仍待处理；当前会话及卡片可操作性需在窗口人工核对。")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["start", "reopen", "verify"])
    args = parser.parse_args()
    if sys.platform != "win32":
        raise SystemExit("仅支持 Windows")
    {"start": first_start, "reopen": reopen, "verify": verify}[args.action]()


if __name__ == "__main__":
    main()
