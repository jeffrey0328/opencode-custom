"""Record only the isolated Electron window (its own HWND), never a desktop rectangle."""
import argparse
import json
import os
import subprocess
import time
from threading import Thread
from pathlib import Path

import imageio_ffmpeg
import win32gui
import win32process


def window(root, debug):
    script = r"""
    $ErrorActionPreference = 'Stop'
    $owner = (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $env:NATIVE34_DEBUG -State Listen).OwningProcess
    $app = Get-CimInstance Win32_Process -Filter "ProcessId=$owner"
    if ($app.Name -ne 'electron.exe' -or !$app.CommandLine.Replace('/', '\').Contains($env:NATIVE34_ROOT + '\out\main\')) {
      throw 'This is not the isolated demo window'
    }
    $window = Get-Process -Id $owner
    @{ pid = $owner; hwnd = $window.MainWindowHandle.ToInt64() } | ConvertTo-Json -Compress
    """
    result = subprocess.check_output(
        ["powershell.exe", "-NoProfile", "-Command", script],
        env={**os.environ, "NATIVE34_ROOT": str(root), "NATIVE34_DEBUG": str(debug)},
    )
    info = json.loads(result)
    hwnd = info["hwnd"]
    if (
        not hwnd
        or not win32gui.IsWindowVisible(hwnd)
        or win32gui.IsIconic(hwnd)
        or win32process.GetWindowThreadProcessId(hwnd)[1] != info["pid"]
    ):
        raise RuntimeError("The isolated window is not visible")
    return hwnd, win32gui.GetClientRect(hwnd)


def record(args):
    here = Path(__file__).resolve().parent
    root = args.root.resolve(strict=True)
    output = Path(args.output).resolve() if args.output else here / "devices.mp4"
    target = window(root, args.debug)
    command = ["node", str(here / "demo.cjs"), str(root), str(args.debug), "demo"]
    with subprocess.Popen(
        command,
        env={**os.environ, "NATIVE34_WAIT": "1"},
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        encoding="utf-8",
    ) as driver:
        for line in driver.stdout:
            print(line, end="", flush=True)
            if line.strip() == "READY":
                break
        else:
            raise RuntimeError("Demo setup did not complete")
        try:
            if window(root, args.debug) != target:
                raise RuntimeError("Window changed during setup")
            source = f"gfxcapture=hwnd={target[0]}:capture_cursor=0:max_framerate=30,hwdownload,format=bgra,fps=30"
            cmd = [
                os.environ.get("FFMPEG") or imageio_ffmpeg.get_ffmpeg_exe(),
                "-hide_banner", "-loglevel", "error",
                "-y", "-progress", "pipe:1", "-filter_complex", source,
                "-t", "300", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-preset", "veryfast", "-movflags", "+faststart", str(output),
            ]
            with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as video:
                captured = {"frames": 0}
                try:
                    # gfxcapture emits frames only when the window repaints, so a still first screen never
                    # reaches a frame count. Drain progress, give capture a short head start, then drive.
                    def drain():
                        for line in video.stdout:
                            if line.startswith("frame="):
                                try:
                                    captured["frames"] = int(line.split("=")[1])
                                except ValueError:
                                    pass

                    progress = Thread(target=drain, daemon=True)
                    progress.start()
                    time.sleep(1.5)
                    if video.poll() is not None:
                        raise RuntimeError("Capture did not start")
                    driver.stdin.write("\n")
                    driver.stdin.flush()
                    done = False
                    for line in driver.stdout:
                        print(line, end="", flush=True)
                        done = done or line.strip() == "DEMO_DONE"
                    if driver.wait() != 0:
                        raise RuntimeError("Demo failed")
                    if not done:
                        raise RuntimeError("Demo finished without its completion marker")
                    if window(root, args.debug) != target:
                        raise RuntimeError("Window changed during capture")
                finally:
                    if video.poll() is None:
                        video.stdin.write("q\n")
                        video.stdin.flush()
                    try:
                        video.wait(timeout=15)
                    except subprocess.TimeoutExpired:
                        # A still window can leave gfxcapture without frames to finish on, so q is not read.
                        video.kill()
                        video.wait(timeout=10)
                    progress.join(timeout=5)
                if video.returncode:
                    raise RuntimeError("Capture failed")
                if captured["frames"] == 0:
                    raise RuntimeError("No frames captured")
                print(f"frames={captured['frames']}")
        finally:
            if driver.poll() is None:
                driver.terminate()
    print(output)
    print(f"{output.stat().st_size} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--debug", type=int, default=6721)
    parser.add_argument("--output", type=Path)
    record(parser.parse_args())
