"""Fixed-port local dev server for Blightwick.

Always serves ./game on http://127.0.0.1:18765/
(the exact same canonical port used by Play Blightwick.bat / launcher.pyw).
Sends Cache-Control: no-store for code/HTML/JSON so reloads always pick up edits
immediately without ever changing ports.
"""
import functools
import http.server
import pathlib
import sys
import urllib.request

HOST = "127.0.0.1"
PORT = 18765
BASE_DIR = pathlib.Path(__file__).resolve().parent
GAME_DIR = BASE_DIR / "game"
TOOLS_DIR = BASE_DIR / "tools"


class DevHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".txt": "text/plain; charset=utf-8",
    }

    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean in ("/catalog.html", "/catalog.js", "/tree_styles.html"):
            return str(TOOLS_DIR / clean.lstrip("/"))
        return super().translate_path(path)

    def end_headers(self) -> None:
        p = self.path.split("?", 1)[0].lower()
        if p.endswith((".png", ".jpg", ".jpeg", "three.module.min.js")):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        pass


class DevServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True
    request_queue_size = 256

    def handle_error(self, request, client_address) -> None:
        pass


def already_running() -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{PORT}/index.html", timeout=1.0) as resp:
            return "<title>Blightwick</title>" in resp.read(2048).decode("utf-8", errors="ignore")
    except Exception:
        return False


def main() -> None:
    if already_running():
        print(f"Blightwick server already running at http://{HOST}:{PORT}/", flush=True)
        return
    handler = functools.partial(DevHandler, directory=str(GAME_DIR))
    try:
        server = DevServer((HOST, PORT), handler)
    except OSError as exc:
        print(f"Port {PORT} is occupied by another process: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
    print(f"Blightwick dev server listening at http://{HOST}:{PORT}/ (game + /catalog.html)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
