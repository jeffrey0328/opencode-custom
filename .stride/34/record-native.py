"""Record only the isolated Electron window (its own HWND), never a desktop rectangle."""
import argparse
import ctypes
import json
import os
import subprocess
import time
from threading import Thread
from pathlib import Path

import imageio_ffmpeg
import win32con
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


def raise_window(hwnd):
    """Put the isolated window in front: an occluded Chromium window stops presenting, so WGC sees no frames."""
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    foreground = user32.GetForegroundWindow()
    foreground_thread = win32process.GetWindowThreadProcessId(foreground)[0]
    current = kernel32.GetCurrentThreadId()
    user32.AttachThreadInput(current, foreground_thread, True)
    win32gui.ShowWindow(hwnd, win32con.SW_SHOW)
    user32.BringWindowToTop(hwnd)
    user32.SetForegroundWindow(hwnd)
    user32.AttachThreadInput(current, foreground_thread, False)
    time.sleep(0.8)


def record(args):
    here = Path(__file__).resolve().parent
    root = args.root.resolve(strict=True)
    output = Path(args.output).resolve() if args.output else here / "devices.mp4"
    target = window(root, args.debug)
    command = ["node", str(here / args.script), str(root), str(args.debug)]
    if args.mode:
        command.append(args.mode)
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
            raise_window(target[0])
            print(f"window {target[0]} raised; foreground is {win32gui.GetForegroundWindow()}")
            source = f"gfxcapture=hwnd={target[0]}:capture_cursor=0:max_framerate=30,hwdownload,format=bgra,fps=30"
            cmd = [
                os.environ.get("FFMPEG") or imageio_ffmpeg.get_ffmpeg_exe(),
                "-hide_banner", "-loglevel", os.environ.get("FFMPEG_LOGLEVEL", "error"), "-y",
                "-filter_complex", source,
                "-t", "300", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-preset", "veryfast", "-movflags", "+frag_keyframe+empty_moov", str(output),
            ]
            with subprocess.Popen(
                cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True
            ) as video:
                stopped = {"sent": False}

                def stop_capture():
                    if stopped["sent"] or video.poll() is not None:
                        return
                    stopped["sent"] = True
                    try:
                        video.stdin.write("q\n")
                        video.stdin.flush()
                    except (BrokenPipeError, OSError):
                        pass

                try:
                    # gfxcapture publishes frames as the window repaints, so a still first screen never
                    # reaches a frame count. Give capture a short head start, then drive the demo.
                    time.sleep(1.5)
                    if video.poll() is not None:
                        raise RuntimeError("Capture did not start")
                    driver.stdin.write("\n")
                    driver.stdin.flush()
                    done = False
                    for line in driver.stdout:
                        print(line, end="", flush=True)
                        if line.strip() == "FINALIZING":
                            stop_capture()
                        done = done or line.strip() == "DEMO_DONE"
                    if driver.wait() != 0:
                        raise RuntimeError("Demo failed")
                    if not done:
                        raise RuntimeError("Demo finished without its completion marker")
                    if window(root, args.debug) != target:
                        raise RuntimeError("Window changed during capture")
                finally:
                    stop_capture()
                    try:
                        video.wait(timeout=15)
                    except subprocess.TimeoutExpired:
                        # A still window can leave gfxcapture without frames to finish on, so q is not read.
                        video.kill()
                        video.wait(timeout=10)
                if video.returncode:
                    detail = (video.stderr.read() or "")[-900:] if video.stderr else ""
                    raise RuntimeError(f"Capture failed: {detail}")
                if not output.exists() or output.stat().st_size <= 1000:
                    raise RuntimeError("No frames captured")
                print(f"{output.stat().st_size} bytes")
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
    parser.add_argument("--script", default="demo.cjs")
    parser.add_argument("--mode", default="demo")
    record(parser.parse_args())
