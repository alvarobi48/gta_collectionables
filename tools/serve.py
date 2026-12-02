#!/usr/bin/env python3
"""Serves public/ on http://127.0.0.1:<port> (default 8000). Usage: python3 tools/serve.py [port]

`python3 tools/serve.py --write-photo-index` instead writes public/photos/index.json and exits; the
deploy workflow runs it because a static host has no server to produce that listing.

A plain static server with three additions the page needs: content types missing from Python's
table (.webp, .webmanifest), cache headers (tiles are cached, everything else is revalidated so a
data rebuild or a code edit shows up on reload), and /photos/index.json, a listing of the
owner's own captures in public/photos/ so new ones show up on reload without a rebuild. The page cannot be opened from file:// because
browsers block fetch and module scripts there.
"""
import functools
import http.server
import json
import re
import sys
from pathlib import Path

PUBLIC = Path(__file__).resolve().parent.parent / "public"
PHOTOS = PUBLIC / "photos"
PHOTO_NAME = re.compile(r"[A-Za-z0-9._-]+\.(webp|jpg|jpeg|png)", re.IGNORECASE)


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".webp": "image/webp",
        ".js": "text/javascript",
        ".json": "application/json",
        ".bin": "application/octet-stream",
        ".webmanifest": "application/manifest+json",
    }

    def do_GET(self):
        if self.path.split("?", 1)[0] != "/photos/index.json":
            return super().do_GET()
        body = json.dumps(photo_names()).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        tiles = self.path.startswith(("/upstream/tiles", "/upstream/icons", "/upstream/screenshots"))
        self.send_header("Cache-Control", "max-age=604800" if tiles else "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if args and str(args[1])[:1] in "45":  # only log failures
            super().log_message(fmt, *args)


def photo_names():
    """File names of the owner's captures in public/photos/ (images only)."""
    if not PHOTOS.is_dir():
        return []
    return sorted(p.name for p in PHOTOS.iterdir() if p.is_file() and PHOTO_NAME.fullmatch(p.name))


def main():
    if sys.argv[1:] == ["--write-photo-index"]:
        PHOTOS.mkdir(exist_ok=True)
        (PHOTOS / "index.json").write_text(json.dumps(photo_names()), encoding="utf-8")
        print(f"{len(photo_names())} photos listed in {PHOTOS / 'index.json'}")
        return
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(Handler, directory=str(PUBLIC))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        print(f"Ruta de coleccionables GTA VI: http://127.0.0.1:{port}/  (Ctrl+C para parar)")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
