"""Launch the isolated dual-key trial without changing an existing trial home."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

slot = Path(__file__).resolve().parent
os.environ["BEAN35_BUILD_SLOT"] = slot.name
os.environ["BEAN35_TRIAL_DRIVE"] = slot.anchor
sys.path.insert(0, str(slot.parent))
import preview

state_file = slot / "trial.json"
seed_file = slot / "seed.json"
started = slot / "trial-started"
seed_started = slot / "seed-started"
original_launch = preview.launch
original_environment = preview.clean_environment
git = Path(r"C:\Program Files\Git\cmd\git.exe")


def trial_environment(home):
    env = original_environment(home)
    env["PATH"] = str(git.parent) + os.pathsep + env["PATH"]
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    return env


preview.clean_environment = trial_environment


def provider_ready():
    try:
        with build_opener(ProxyHandler({}), preview.NoRedirect()).open(
            "http://127.0.0.1:48635/health", timeout=2
        ) as response:
            return json.load(response).get("service") == "bean35-dual"
    except (OSError, URLError, ValueError):
        return False


def ensure_provider():
    if provider_ready():
        return
    child = subprocess.Popen(
        [sys.executable, str(slot / "provider.py")], cwd=str(slot),
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if provider_ready():
            return
        if child.poll() is not None:
            break
        time.sleep(0.2)
    raise RuntimeError("本地测试服务未就绪；请检查 48635 端口是否被占用")


def configure_first_launch(home, *args):
    project = home / "project"
    if not git.is_file() or any(project.iterdir()):
        raise RuntimeError("找不到 Git 或试用项目并非空目录；保留现场")
    env = trial_environment(home)

    def run_git(*arguments):
        subprocess.run([str(git), *arguments], cwd=str(project), env=env,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, check=True, creationflags=subprocess.CREATE_NO_WINDOW)

    run_git("init")
    (project / "客户").mkdir()
    (project / "内部").mkdir()
    (project / "客户" / "进度.txt").write_text("客户进度：准备首次交付。\n", encoding="utf-8")
    (project / "内部" / "进度.txt").write_text("内部进度：整理需求清单。\n", encoding="utf-8")
    (project / "示例周报.txt").write_text("试用周报：本周准备示例工作，下周确认计划。\n", encoding="utf-8")
    (project / "旧计划.txt").write_text("旧计划：等待需求确认。\n", encoding="utf-8")
    run_git("add", "--all")
    run_git("-c", "user.name=试用示例", "-c", "user.email=trial@example.invalid",
            "commit", "-m", "建立试用项目基线")
    (project / "客户" / "进度.txt").write_text("客户进度：首次交付已完成，等待反馈。\n", encoding="utf-8")
    (project / "内部" / "进度.txt").write_text("内部进度：需求清单已整理，准备评审。\n", encoding="utf-8")
    (project / "示例周报.txt").write_text("试用周报：本周完成示例工作，下周关注风险。\n", encoding="utf-8")
    (project / "旧计划.txt").unlink()
    (project / "风险清单.txt").write_text("风险：客户反馈时间尚未确定，需要提前确认。\n", encoding="utf-8")
    config = home / "config" / "opencode"
    config.mkdir(parents=True, exist_ok=True)
    preview.write_new(config / "opencode.json", {
        "plugins": [(slot / "stats").as_posix()],
        "providers": {
            "bean-test": {
                "name": "黑豆测试",
                "package": "@ai-sdk/openai-compatible",
                "settings": {"baseURL": "http://127.0.0.1:48635/v1"},
            },
        },
        "experimental": {"model_list": {}},
    })
    return original_launch(home, *args)


def first_start(build):
    from team_demo import create_review_demo, create_team_demo

    if started.exists() or seed_started.exists() or seed_file.exists():
        raise RuntimeError("上次准备未完成；保留试用数据，请人工检查")
    started.open("x").close()
    preview.launch = configure_first_launch
    try:
        state, registration = preview.start_isolated(build, state_file, "bean35-dual-")
    finally:
        preview.launch = original_launch
    home = Path(state["home"])
    seed_started.open("x").close()
    session = preview.request(registration, home / "project", "/api/session", {
        "title": "黑豆测试 · 双密钥", "location": {"directory": str(home / "project")},
    })["data"]
    cards = preview.create_requests(registration, home, "问题与权限")
    review = create_review_demo(registration, home, session)
    team = create_team_demo(registration, home, session)
    saved = {"session": session["id"], "cards": cards, "review": review["id"], "team": team}
    preview.write_new(seed_file, saved)
    preview.wait_window(state["desktop"])
    preview.open_session(state, saved)


def restart_service(state, build):
    if preview.process(state["desktop"]["pid"]) is not None:
        raise RuntimeError("原桌面进程仍存在或编号已复用；保留现场")
    if preview.process(state["service"]["pid"]) is not None:
        raise RuntimeError("原后台进程仍存在或编号已复用；保留现场")
    home = Path(state["home"])
    child = preview.launch(home)
    desktop = preview.process(child.pid)
    if not desktop or not preview.same_path(desktop["path"], preview.EXE):
        raise RuntimeError("无法核实新启动的桌面进程；保留现场")
    state["desktop"] = desktop
    deadline = time.monotonic() + 90
    registration_file = home / "state" / "opencode" / "service.json"
    while time.monotonic() < deadline:
        if child.poll() is not None:
            raise RuntimeError("试用桌面提前退出；保留现场")
        try:
            registration = json.loads(registration_file.read_text(encoding="utf-8"))
            if registration["id"] != state["service_id"]:
                registration, owner = preview.check_service(state, build, first=True)
                state.update({"service": owner, "service_id": registration["id"]})
                state_file.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
                return
        except (OSError, json.JSONDecodeError, subprocess.CalledProcessError):
            pass
        time.sleep(0.2)
    raise RuntimeError("新的专属后台未在时限内就绪；保留现场")


def reopen(build):
    state = json.loads(state_file.read_text(encoding="utf-8"))
    saved = json.loads(seed_file.read_text(encoding="utf-8"))
    service = preview.process(state["service"]["pid"])
    if service is None:
        restart_service(state, build)
    else:
        preview.check_service(state, build)
        current = preview.process(state["desktop"]["pid"])
        if current and current != state["desktop"]:
            raise RuntimeError("原桌面进程编号已被复用；保留现场")
        if current is None:
            child = preview.launch(Path(state["home"]))
            current = preview.process(child.pid)
            if not current or not preview.same_path(current["path"], preview.EXE):
                raise RuntimeError("无法核实重新打开的桌面进程")
            state["desktop"] = current
            state_file.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
        elif not preview.window_pids(current["pid"]):
            preview.launch(Path(state["home"]), "--opencode-task=new-window")
    preview.wait_window(state["desktop"])
    preview.check_service(state, build)
    preview.open_session(state, saved)


def main():
    if sys.platform != "win32":
        raise RuntimeError("仅支持 Windows")
    build = preview.checked_build()
    ensure_provider()
    if state_file.exists():
        reopen(build)
    else:
        first_start(build)
    print("已打开独立试用会话。")


if __name__ == "__main__":
    main()
