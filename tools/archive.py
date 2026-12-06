#!/usr/bin/env python3
"""Archive the raw access logs, byte for byte.

Tier 0 of the pipeline: whatever the edge wrote is copied here unchanged and
gzipped. Nothing is parsed, filtered, reordered or merged, and an existing
archive is never rewritten. Everything downstream (ingest, queries, UI) is a
projection of this directory and can be rebuilt from it at any time.

    data/logs/<name>.log   ->   data/raw/<name>.log.gz

The source file is left alone; Caddy still owns its own rotation.
"""

import argparse
import gzip
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "logs")
DST = os.path.join(ROOT, "data", "raw")


def archive(src: str, dst: str) -> bool:
    """Copy one file verbatim through gzip. False when it already exists."""
    if os.path.exists(dst):
        return False

    tmp = dst + ".tmp"
    with open(src, "rb") as fin, open(tmp, "wb") as raw_out:
        # mtime=0 keeps the archive byte-identical across runs, so the same
        # input always produces the same file.
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw_out, mtime=0) as gz:
            shutil.copyfileobj(fin, gz, length=1 << 20)
    os.replace(tmp, dst)
    return True


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=SRC)
    ap.add_argument("--dst", default=DST)
    args = ap.parse_args()

    os.makedirs(args.dst, exist_ok=True)
    names = sorted(n for n in os.listdir(args.src) if n.endswith(".log"))

    copied = skipped = 0
    for name in names:
        if archive(os.path.join(args.src, name), os.path.join(args.dst, name + ".gz")):
            copied += 1
        else:
            skipped += 1

    print(f"archived={copied} already-present={skipped} total={len(names)}")


if __name__ == "__main__":
    main()
