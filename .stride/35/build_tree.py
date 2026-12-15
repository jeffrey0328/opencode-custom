"""Inventory a directory without following links; never treat a manifest as provenance."""
import argparse
import hashlib
import json
import os
import stat
from pathlib import Path


def plain(path):
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
        raise ValueError(f"拒绝重解析点或符号链接: {path}")
    return info


def inventory(root):
    root = Path(os.path.abspath(root))
    for item in reversed((root, *root.parents)):
        plain(item)
    if not root.is_dir():
        raise ValueError("构建目录不存在")
    files = {}
    directories = []

    def visit(folder):
        with os.scandir(folder) as entries:
            for entry in sorted(entries, key=lambda item: item.name):
                path = Path(entry.path)
                info = plain(path)
                relative = path.relative_to(root).as_posix()
                if stat.S_ISDIR(info.st_mode):
                    directories.append(relative)
                    visit(path)
                elif stat.S_ISREG(info.st_mode):
                    with path.open("rb") as stream:
                        files[relative] = hashlib.file_digest(stream, "sha256").hexdigest()
                else:
                    raise ValueError(f"拒绝特殊文件: {path}")

    visit(root)
    return {"directories": directories, "files": files}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["record", "verify"])
    parser.add_argument("tree", type=Path)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    manifest = Path(os.path.abspath(args.manifest))
    if not manifest.is_relative_to(Path(__file__).resolve().parent):
        raise SystemExit("清单必须位于任务目录内")
    data = inventory(args.tree)
    if args.action == "record":
        with manifest.open("x", encoding="utf-8") as stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
        print("已记录目录清单；清单本身不证明构建来源。")
        return
    if data != json.loads(manifest.read_text(encoding="utf-8")):
        raise SystemExit("构建目录与记录不一致")
    print("构建目录与记录一致；进程归属仍须单独核验。")


if __name__ == "__main__":
    main()
