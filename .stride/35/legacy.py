"""Windows legacy upgrade drill: old v2.4.8 profile upgraded to this build.

This never installs, publishes, prompts a model or joins the real phone relay.
It uses one fresh directory at the root of D: as the whole world for both apps.

Run only after the parent has unpacked the v2.4.8 installer to
%TEMP%\\opencode\\bean-legacy-248\\app and built .stride/35/preview/win-unpacked.

Sequence:
  old app starts in the isolated home, seeds a project and a session through its
  own loopback service, then quits; an offline pairing record is added to the old
  profile; the new build starts in the same home and must still see the settings,
  the session and that record. Every started process is verified by executable
  path and PID before it is closed or stopped.
"""
import argparse
import ctypes
import inspect
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import preview
from build_tree import plain

OLD_VERSION = "2.4.8"
OLD_APP = Path(tempfile.gettempdir()) / "opencode" / "bean-legacy-248" / "app"
SESSION_TITLE = "黑豆升级演练 · 旧版会话"
REPORT_NAME = "升级演练样例.txt"
REPORT_TEXT = "旧版样例：项目、会话和偏好会在升级后保留。\n"
LEGACY = preview.ROOT / "legacy.json"
WM_CLOSE = 0x0010

# Non-default values from the settings fields this source tree already reads.
SETTINGS = {
    "firstLaunchOnboardingComplete": True,
    "backgroundNoticeShown": True,
    "keepServiceRunning": False,
    "pinchZoomEnabled": True,
    "zoomLevel": 1.1,
    "spellcheckEnabled": False,
    "spellcheckLanguages": ["zh-CN"],
    "smoothScrollingEnabled": False,
}

# v2.4.8 pairing knew only the relay switch. The device list is the current
# offline inventory shape, stored in the same namespace so the new build reads
# it. No device key and no visitor grant are synthesized.
PAIRING_DEVICES = [{"id": "legacy-248-offline", "name": "旧版离线配对记录"}]


def version_tuple(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+(?:\.\d+){1,3}", value.strip()):
        raise ValueError(f"版本格式无效：{value!r}")
    return tuple(int(part) for part in value.strip().split("."))


def old_build():
    root = Path(os.path.abspath(OLD_APP))
    for item in reversed((root, *root.parents)):
        plain(item)
    if not root.is_dir() or root.name.lower() != "app":
        raise RuntimeError(f"旧版解包目录不存在或不是 app 目录：{root}")
    exe = root / "OpenCode.exe"
    cli = root / "resources" / "opencode-cli.exe"
    version_file = root / "resources" / "opencode-cli.version"
    for path in (exe, cli, version_file):
        plain(path)
        if not path.is_file():
            raise RuntimeError(f"旧版解包目录缺少文件：{path}")
    version = version_file.read_text(encoding="utf-8").strip()
    if version != OLD_VERSION:
        raise RuntimeError(f"旧版必须是 {OLD_VERSION}，实际为 {version or '未知'}")
    return {
        "version": version,
        "root": str(root),
        "exe": str(exe),
        "cli": str(cli),
        "exe_sha256": preview.digest(exe),
        "cli_sha256": preview.digest(cli),
    }


def new_build():
    build = preview.checked_build()
    if version_tuple(build["version"]) <= version_tuple(OLD_VERSION):
        raise RuntimeError("试用构建版本必须高于旧版")
    if not preview.EXE.is_file():
        raise RuntimeError(f"试用程序不存在：{preview.EXE}")
    return build


def trial_base():
    base = Path(os.environ.get("BEAN35_LEGACY_DRIVE", "D:\\"))
    if not base.is_absolute() or base != Path(base.anchor) or base.drive.upper() != "D:":
        raise RuntimeError("BEAN35_LEGACY_DRIVE 必须是 D 盘根目录，例如 D:\\")
    for item in reversed((base, *base.parents)):
        plain(item)
    for name in ("opencode.json", "opencode.jsonc", ".opencode", ".agents", ".claude", ".git"):
        if (base / name).exists():
            raise RuntimeError(f"D 盘根目录含配置入口 {name}，请换一个干净的 D 盘根目录")
    return base


def validate_inputs():
    if LEGACY.exists():
        raise RuntimeError(f"{LEGACY} 已存在；请先复核并清理该文件与对应演练目录")
    if "unpacked" not in inspect.signature(preview.check_service).parameters:
        raise RuntimeError("preview.check_service 尚未提供 unpacked 参数")
    return trial_base(), old_build(), new_build()


def fresh_home(base):
    home = Path(tempfile.mkdtemp(prefix="bean35-legacy-", dir=str(base)))
    for folder in ("desktop", "project", "temp"):
        (home / folder).mkdir()
    (home / "desktop" / "opencode.settings").write_text(
        json.dumps(SETTINGS, ensure_ascii=False, indent="\t"), encoding="utf-8")
    return home


def launch(exe, home):
    return subprocess.Popen(
        [str(exe), "--force-renderer-accessibility"], cwd=str(home),
        env=preview.clean_environment(home), stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW)


def require_desktop(child, exe):
    info = preview.process(child.pid)
    if not info or not info["path"] or not preview.same_path(info["path"], exe):
        raise RuntimeError("无法核实本次启动的桌面进程；保留现场")
    return info


def wait_file(path, child, seconds, label):
    deadline = time.monotonic() + seconds
    while not path.exists():
        if child.poll() is not None:
            raise RuntimeError(f"{label}提前退出")
        if time.monotonic() >= deadline:
            raise RuntimeError(f"{label}未在时限内注册")
        time.sleep(0.2)


def wait_service(state, build, deadline, unpacked=preview.BUILD):
    # Registration can precede listening readiness.
    while True:
        try:
            return preview.check_service(state, build, first=True, unpacked=unpacked)
        except (OSError, subprocess.CalledProcessError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)


def start_old(home, build):
    child = launch(build["exe"], home)
    desktop = require_desktop(child, build["exe"])
    state = {"home": str(home), "desktop": desktop}
    registration_file = home / "state" / "opencode" / "service.json"
    wait_file(registration_file, child, 120, "旧版专属后台")
    registration, owner = wait_service(
        state, build, time.monotonic() + 120, unpacked=Path(build["root"]))
    state.update({"service": owner, "service_id": registration["id"]})
    return state, registration


def start_new(home, build, old_service):
    child = launch(preview.EXE, home)
    desktop = require_desktop(child, preview.EXE)
    state = {"home": str(home), "desktop": desktop}
    registration_file = home / "state" / "opencode" / "service.json"
    deadline = time.monotonic() + 120
    while True:
        if child.poll() is not None:
            raise RuntimeError("新版桌面提前退出")
        try:
            registration = json.loads(registration_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            registration = {}
        pid = registration.get("pid")
        current = preview.process(pid) if isinstance(pid, int) else None
        # Comparing the full record accepts a reused PID whose start time differs.
        if current and current != old_service:
            break
        if time.monotonic() >= deadline:
            raise RuntimeError("新版专属后台未在时限内替换旧后台")
        time.sleep(0.2)
    registration, owner = wait_service(state, build, time.monotonic() + 120)
    state.update({"service": owner, "service_id": registration["id"]})
    return state, registration


def verify_session(registration, project, session_id):
    data = preview.request(registration, project, f"/api/session/{session_id}")["data"]
    if data.get("id") != session_id or data.get("title") != SESSION_TITLE:
        raise RuntimeError("会话编号或标题与旧版创建时不一致")
    directory = data.get("location", {}).get("directory")
    if not directory or not preview.same_path(directory, project):
        raise RuntimeError("会话目录与旧版项目不一致")
    listing = preview.request(registration, project, "/api/session")["data"]
    if not any(item.get("id") == session_id for item in listing):
        raise RuntimeError("会话未出现在同一份会话列表中")
    return data


def seed_old(registration, home):
    project = home / "project"
    report = project / REPORT_NAME
    report.write_text(REPORT_TEXT, encoding="utf-8")
    session = preview.request(registration, project, "/api/session", {
        "title": SESSION_TITLE,
        "location": {"directory": str(project)},
    })["data"]
    session_id = session["id"]
    verify_session(registration, project, session_id)
    return {
        "session": session_id,
        "title": SESSION_TITLE,
        "project": str(project),
        "report": str(report),
        "report_sha256": preview.digest(report),
    }


def close_windows(expected, seconds):
    # A splash window can appear before the main one. Keep closing only this
    # process's visible windows until the process itself exits.
    user32 = ctypes.windll.user32
    user32.PostMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p]
    user32.PostMessageW.restype = ctypes.c_bool
    seen = set()
    posted = 0
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        current = preview.process(expected["pid"])
        if current is None:
            return posted
        if current != expected:
            raise RuntimeError(f"桌面编号 {expected['pid']} 已被其他进程复用；停止")
        for hwnd in preview.window_pids(expected["pid"]):
            if hwnd in seen:
                continue
            seen.add(hwnd)
            if not user32.PostMessageW(hwnd, WM_CLOSE, 0, 0):
                # The window can disappear between enumeration and the call.
                if preview.process(expected["pid"]) is None:
                    return posted
                continue
            posted += 1
        time.sleep(0.3)
    raise RuntimeError(f"桌面进程 {expected['pid']} 未在时限内退出；保留现场")


def wait_exit(expected, seconds, label):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        current = preview.process(expected["pid"])
        if current is None:
            return
        if current != expected:
            raise RuntimeError(f"{label}编号 {expected['pid']} 已被其他进程复用；停止")
        time.sleep(0.2)
    raise RuntimeError(f"{label}进程 {expected['pid']} 未在时限内退出；保留现场")


def stop_service(state, registration):
    service = state["service"]
    _, port = preview.endpoint(registration)
    try:
        wait_exit(service, 45, "专属后台")
        forced = False
    except RuntimeError:
        current = preview.process(service["pid"])
        if current != service:
            raise
        taskkill = Path(os.environ["SystemRoot"]) / "System32" / "taskkill.exe"
        completed = subprocess.run(
            [str(taskkill), "/PID", str(service["pid"]), "/F"],
            capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        # 128 means it exited between the check and the call, which is the outcome we wanted.
        if completed.returncode not in (0, 128):
            raise RuntimeError(f"无法停止本次创建的专属后台，taskkill 返回 {completed.returncode}")
        wait_exit(service, 15, "专属后台")
        forced = True
    try:
        listeners = preview.listener(port)
    except (OSError, subprocess.CalledProcessError):
        listeners = []
    if service["pid"] in listeners:
        raise RuntimeError("专属后台退出后端口仍由该进程占用")
    return forced


def close_owned(state, registration):
    desktop = state["desktop"]
    current = preview.process(desktop["pid"])
    if current != desktop:
        raise RuntimeError("桌面进程编号已变化，不会关闭其他窗口")
    closed = close_windows(desktop, 90)
    forced = stop_service(state, registration)
    return {
        "windowsClosed": closed,
        "desktopExited": True,
        "serviceExited": True,
        "serviceForced": forced,
    }


def database(home):
    path = Path(home) / "desktop" / "drafts.sqlite"
    if not path.is_file():
        raise RuntimeError("旧版未创建桌面状态数据库")
    return path


def connect(path):
    connection = sqlite3.connect(str(path), timeout=10)
    connection.execute("PRAGMA busy_timeout=10000")
    return connection


def inject_pairing(home):
    device_key = Path(home) / ".local" / "share" / "opencode-phone" / "device.key"
    if device_key.exists():
        raise RuntimeError("隔离目录中出现设备密钥，拒绝继续")
    rows = {
        "phoneRelay": "true",
        "computers": json.dumps(PAIRING_DEVICES, ensure_ascii=False),
    }
    now = int(time.time() * 1000)
    connection = connect(database(home))
    try:
        tables = {row[0] for row in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'")}
        if "state" not in tables:
            raise RuntimeError("旧版状态数据库缺少 state 表")
        connection.executemany(
            "INSERT OR REPLACE INTO state(name, key, value, updated_at) VALUES(?, ?, ?, ?)",
            [("plugin.pairing", key, value, now) for key, value in rows.items()])
        connection.commit()
        stored = dict(connection.execute(
            "SELECT key, value FROM state WHERE name = 'plugin.pairing'").fetchall())
    finally:
        connection.close()
    if stored != rows:
        raise RuntimeError("写入后的旧版配对记录与预期不一致")
    if device_key.exists():
        raise RuntimeError("配对记录处理期间出现了设备密钥")
    return stored


def pairing_rows(home):
    connection = connect(database(home))
    try:
        return dict(connection.execute(
            "SELECT key, value FROM state WHERE name = 'plugin.pairing'").fetchall())
    finally:
        connection.close()


def wait_pairing(home, seconds=30):
    # The new build reads the old switch, cannot start without a device key, and
    # writes false back. The offline device list must survive as the same records.
    deadline = time.monotonic() + seconds
    while True:
        rows = {}
        try:
            rows = pairing_rows(home)
            if rows.get("phoneRelay") == "false" and json.loads(rows.get("computers", "null")) == PAIRING_DEVICES:
                return rows
        except (sqlite3.Error, json.JSONDecodeError):
            pass
        if time.monotonic() >= deadline:
            raise RuntimeError(f"新版未按预期处理旧配对记录：{rows}")
        time.sleep(0.3)


def verify_settings(home):
    path = Path(home) / "desktop" / "opencode.settings"
    saved = json.loads(path.read_text(encoding="utf-8"))
    for key, value in SETTINGS.items():
        if saved.get(key) != value:
            raise RuntimeError(f"设置 {key} 在升级后发生变化：{saved.get(key)!r}")
    return saved


def write_result(value):
    LEGACY.parent.mkdir(parents=True, exist_ok=True)
    with LEGACY.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)


def run():
    # Preflight problems write no result: nothing has started, and the unpacked
    # old app may not exist yet.
    base, old, build = validate_inputs()
    context = {"old": old, "new": build, "home": None}
    state = {}
    active = {}
    try:
        home = fresh_home(base)
        context["home"] = str(home)

        state, old_registration = start_old(home, old)
        active = state
        seed = seed_old(old_registration, home)
        preview.wait_window(state["desktop"])
        old_close = close_owned(state, old_registration)

        pairing_before = inject_pairing(home)

        new_state, new_registration = start_new(
            home, build, state["service"])
        active = new_state
        preview.wait_window(new_state["desktop"])
        settings = verify_settings(home)
        session = verify_session(new_registration, Path(seed["project"]), seed["session"])
        pairing_after = wait_pairing(home)
        report = Path(seed["report"])
        if not report.is_file() or preview.digest(report) != seed["report_sha256"]:
            raise RuntimeError("旧版样例文件在升级后缺失或内容变化")
        new_close = close_owned(new_state, new_registration)

        write_result({
            "checkedAt": datetime.now(timezone.utc).isoformat(),
            "result": "passed",
            "old": {
                "version": old["version"],
                "app": old["root"],
                "exeSha256": old["exe_sha256"],
                "cliSha256": old["cli_sha256"],
            },
            "new": {"version": build["version"], "build": str(preview.BUILD)},
            "home": str(home),
            "isolation": {
                "drive": base.drive,
                "installerRun": False,
                "realRelayConnected": False,
                "deviceKeyCreated": False,
            },
            "oldRun": {
                "desktopPid": state["desktop"]["pid"],
                "servicePid": state["service"]["pid"],
                "session": seed,
            },
            "oldClose": old_close,
            "pairing": {
                "namespace": "plugin.pairing",
                "before": pairing_before,
                "after": pairing_after,
                "note": ("旧版 2.4.8 只保存中转开关；这里仅合成离线设备清单并把开关设为 true。"
                         "没有设备密钥，新版按源码在连接前失败并把开关归零，未连接真实中转；"
                         "需要 safeStorage 的访问授权没有合成。"),
            },
            "newRun": {
                "desktopPid": new_state["desktop"]["pid"],
                "servicePid": new_state["service"]["pid"],
                "sessionID": session["id"],
                "sessionTitle": session["title"],
                "sessionDirectory": session["location"]["directory"],
                "settings": {key: settings[key] for key in SETTINGS},
            },
            "newClose": new_close,
            "checks": {
                "settingsPreserved": True,
                "sessionPreserved": True,
                "sampleFilePreserved": True,
                "offlinePairingRecordPreserved": True,
                "oldReadKeepServiceRunning": not old_close["serviceForced"],
                "oldServiceReplaced": True,
            },
            "notes": [
                "旧版与新版都只启动了解包目录中的程序；没有运行安装器，也没有发布或打包。",
                "没有发送消息或发起模型请求，避免连接真实提供商；会话延续以编号、标题、位置和样例文件校验。",
                "配对只使用离线数据；没有创建设备密钥或读取其内容、没有使用用户授权、没有连接真实中转。",
            ],
        })
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError, sqlite3.Error) as error:
        attempt = {"home": context.get("home"), "result": "failed", "error": str(error),
                   "old": context["old"], "new": context["new"]}
        desktop = active.get("desktop")
        if desktop:
            attempt["desktopPid"] = desktop["pid"]
            try:
                current = preview.process(desktop["pid"])
                if current == desktop:
                    attempt["windowsClosed"] = close_windows(desktop, 20)
            except (RuntimeError, OSError, subprocess.SubprocessError):
                attempt["windowCloseRequested"] = False
        if not LEGACY.exists():
            write_result(attempt)
        raise SystemExit(f"未通过：{error}") from error
    print(f"旧版 {old['version']} 到新版 {build['version']} 的隔离升级演练已通过。")
    print(f"演练目录：{home}")
    print(f"结果：{LEGACY}")


def check():
    base, old, build = validate_inputs()
    print("预检通过。")
    print(f"旧版：{old['version']} · {old['root']}")
    print(f"新版：{build['version']} · {preview.BUILD}")
    print(f"隔离根目录：{base}（将新建 bean35-legacy-* 演练目录）")
    print("未启动程序，未连接网络，未写入 legacy.json。")
    print(f"结果文件：{LEGACY}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", nargs="?", default="run", choices=["run", "check"])
    args = parser.parse_args()
    if sys.platform != "win32":
        raise SystemExit("仅支持 Windows")
    try:
        {"run": run, "check": check}[args.action]()
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as error:
        raise SystemExit(f"未通过：{error}") from error


if __name__ == "__main__":
    main()
