#!/usr/bin/env python3
"""Package the extension into dist/google-qr-sms-helper-v2.1.0.zip (stdlib only)."""

import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
OUT = os.path.join(DIST, "google-qr-sms-helper-v2.1.0.zip")

INCLUDE_FILES = [
    "manifest.json",
    "background.js",
    "content.js",
    "qr-core.js",
    "ua_spoof.js",
    "LICENSE",
    "README.md",
]
INCLUDE_DIRS = ["assets"]


def main() -> int:
    os.makedirs(DIST, exist_ok=True)
    if os.path.exists(OUT):
        os.remove(OUT)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        for name in INCLUDE_FILES:
            src = os.path.join(ROOT, name)
            if not os.path.exists(src):
                raise SystemExit(f"missing required file: {name}")
            z.write(src, name)
        for d in INCLUDE_DIRS:
            dpath = os.path.join(ROOT, d)
            if not os.path.isdir(dpath):
                continue
            for dirpath, _, filenames in os.walk(dpath):
                for fn in sorted(filenames):
                    full = os.path.join(dirpath, fn)
                    rel = os.path.relpath(full, ROOT)
                    z.write(full, rel)
    print(f"Packaged {OUT} ({os.path.getsize(OUT)} bytes)")
    with zipfile.ZipFile(OUT) as z:
        for n in z.namelist():
            print(f"  {n}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
