"""Extract one file, or list the tree, from a packaged app.asar (evidence tool)."""
import json
import struct
import sys
from pathlib import Path


def entries(asar: Path):
    with asar.open("rb") as stream:
        stream.read(4)  # pickle size (4)
        header_size = struct.unpack("<I", stream.read(4))[0]
        payload = stream.read(header_size).decode("utf-8", "replace")
    start = payload.find('{"files"')
    return json.JSONDecoder().raw_decode(payload[start:])[0], 8 + header_size


def walk(node, prefix, out):
    for name, value in node.get("files", {}).items():
        path = f"{prefix}/{name}" if prefix else name
        if "files" in value:
            walk(value, path, out)
        else:
            out[path] = value


def read(asar: Path, target: str):
    tree, base = entries(asar)
    flat = {}
    walk(tree, "", flat)
    info = flat[target]
    with asar.open("rb") as stream:
        stream.seek(base + int(info["offset"]))
        return stream.read(int(info["size"]))


if __name__ == "__main__":
    asar = Path(sys.argv[1])
    target = sys.argv[2]
    if target == "--tree":
        tree, _ = entries(asar)
        flat = {}
        walk(tree, "", flat)
        for name in sorted(flat):
            print(name, flat[name].get("size"))
    elif target.startswith("--write:"):
        dest, source = target[len("--write:"):].split("|")
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        Path(dest).write_bytes(read(asar, source))
    else:
        sys.stdout.buffer.write(read(asar, target))
