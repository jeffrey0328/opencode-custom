"""Record only the isolated Electron HWND, including its native webpage, never a desktop rectangle."""
import argparse
import json
import os
import subprocess
from threading import Thread
from pathlib import Path

import imageio_ffmpeg
import win32gui
import win32process


def window(root, debug):
    script = r"""
    $ErrorActionPreference = 'Stop'
    $owner = (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $env:NATIVE32_DEBUG -State Listen).OwningProcess
    $app = Get-CimInstance Win32_Process -Filter "ProcessId=$owner"
    if ($app.Name -ne 'electron.exe' -or !$app.CommandLine.Replace('/', '\').Contains($env:NATIVE32_ROOT + '\out\main\')) {
      throw 'This is not the isolated demo window'
    }
    $window = Get-Process -Id $owner
    @{ pid = $owner; hwnd = $window.MainWindowHandle.ToInt64() } | ConvertTo-Json -Compress
    """
    result = subprocess.check_output(
        ["powershell.exe", "-NoProfile", "-Command", script],
        env={**os.environ, "NATIVE32_ROOT": str(root), "NATIVE32_DEBUG": str(debug)},
    )
    info = json.loads(result)
    hwnd = info["hwnd"]
    if (not hwnd or not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd)
            or win32process.GetWindowThreadProcessId(hwnd)[1] != info["pid"]):
        raise RuntimeError("The isolated window is not visible")
    return hwnd, win32gui.GetClientRect(hwnd)


def record(args):
    here = Path(__file__).resolve().parent
    root = args.root.resolve(strict=True)
    target = window(root, args.debug)
    output = root / f"{args.scene}-capture.mp4"
    command = ["node", str(here / "native-demo.cjs"), str(root), str(args.debug), str(args.port), args.scene]
    with subprocess.Popen(command, env={**os.environ, "NATIVE32_WAIT": "1"}, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, encoding="utf-8") as driver:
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
            cmd = [os.environ.get("FFMPEG") or imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error",
                   "-y", "-progress", "pipe:1", "-filter_complex", source, "-t", "180", "-c:v", "libx264",
                   "-pix_fmt", "yuv420p", "-preset", "veryfast", "-movflags", "+faststart", str(output)]
            with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as video:
                try:
                    for line in video.stdout:
                        if line.startswith("frame=") and int(line.split("=")[1]) >= 30:
                            break
                    else:
                        raise RuntimeError("No frames captured")
                    # Drain progress while Node drives the demo; Windows pipe buffers can fill in seconds.
                    progress = Thread(target=video.stdout.read, daemon=True)
                    progress.start()
                    driver.stdin.write("\n")
                    driver.stdin.flush()
                    for line in driver.stdout:
                        print(line, end="", flush=True)
                    if driver.wait() != 0:
                        raise RuntimeError("Demo failed")
                    if window(root, args.debug) != target:
                        raise RuntimeError("Window changed during capture")
                finally:
                    if video.poll() is None:
                        video.stdin.write("q\n")
                        video.stdin.flush()
                    video.wait(timeout=20)
                if video.returncode:
                    raise RuntimeError("Capture failed")
        finally:
            if driver.poll() is None:
                driver.terminate()
    print(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("scene", choices=["panels", "web"])
    parser.add_argument("--debug", type=int, default=6418)
    parser.add_argument("--port", type=int, default=6419)
    record(parser.parse_args())
