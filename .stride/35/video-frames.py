"""Turn the two Playwright recordings into one demo.mp4 and sample frames.

The recordings are WebM (Playwright's format); OpenCV decodes them and writes the
combined H.264 file plus one PNG per second for the visual self-check.
"""
from pathlib import Path

import cv2

HERE = Path(__file__).resolve().parent
ROUND = HERE / "round3"
CLIPS = ["demo-chat-shell.webm", "demo-request-cards.webm", "demo-side-card.webm"]
FRAMES = ROUND / "frames"
FRAMES.mkdir(exist_ok=True)


def main():
    writer = None
    fps = 20.0
    total = 0
    for clip in CLIPS:
        path = ROUND / clip
        capture = cv2.VideoCapture(str(path))
        clip_fps = capture.get(cv2.CAP_PROP_FPS) or 20.0
        frames = []
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            frames.append(frame)
        capture.release()
        print(clip, len(frames), "frames at", round(clip_fps, 2), "fps")
        # Keep the clip's timing while moving every clip onto one constant frame rate.
        step = max(1, round(clip_fps / fps))
        kept = frames[::step]
        for index, frame in enumerate(kept):
            if total % int(fps) == 0:
                cv2.imwrite(str(FRAMES / f"frame-{total // int(fps):03d}.png"), frame)
            if writer is None:
                height, width = frame.shape[:2]
                writer = cv2.VideoWriter(str(ROUND / "demo.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
            writer.write(frame)
            total += 1
    if writer is not None:
        writer.release()
    print("demo.mp4", total, "frames")


if __name__ == "__main__":
    main()
