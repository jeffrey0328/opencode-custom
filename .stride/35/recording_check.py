"""Check that a startup recording is a complete, playable capture of this run.

The recording is made from the packaged window's first visible frame, so a
passing file must exist, decode, hold real frames, last long enough to show the
startup, and be written no earlier than the desktop process it records.
"""
import json
from datetime import datetime
from pathlib import Path

import imageio_ffmpeg

MIN_SECONDS = 3
MIN_FRAMES = 60
MIN_EDGE = 700


def _started(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def check(path, state):
    path = Path(path)
    if not path.exists():
        raise RuntimeError(f"启动录像不存在：{path}")
    size = path.stat().st_size
    if size < 1000:
        raise RuntimeError(f"启动录像文件过小：{size} 字节")
    frames, seconds = imageio_ffmpeg.count_frames_and_secs(str(path))
    if seconds < MIN_SECONDS or frames < MIN_FRAMES:
        raise RuntimeError(f"启动录像不完整：{frames} 帧 / {seconds:.2f} 秒")
    reader = imageio_ffmpeg.read_frames(str(path))
    try:
        meta = next(reader)
        width, height = meta["size"]
    finally:
        reader.close()
    if min(width, height) < MIN_EDGE:
        raise RuntimeError(f"启动录像尺寸不符：{width}×{height}")
    started = _started(state["desktop"]["started"])
    if path.stat().st_mtime + 1 < started:
        raise RuntimeError("启动录像早于本次桌面进程，不能证明本次启动")
    return {"file": path.name, "bytes": size, "frames": frames,
            "seconds": round(seconds, 2), "size": [width, height]}


if __name__ == "__main__":
    import sys
    state = json.loads(Path(r"D:\ProductDev\opencode-custom\.stride\35\preview\rehearsal.json")
                       .read_text(encoding="utf-8"))
    recording = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("preview") / "first.mp4"
    print(json.dumps(check(recording, state), ensure_ascii=False))
