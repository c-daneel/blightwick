import ctypes
import functools
import http.server
import os
import pathlib
import subprocess
import threading
import urllib.request

PORT = 18765
HOST = "127.0.0.1"
BASE_DIR = pathlib.Path(__file__).resolve().parent
GAME_DIR = BASE_DIR / "game"
PROFILE_DIR = BASE_DIR / ".app-profile"


def alert(title: str, text: str) -> None:
    try:
        ctypes.windll.user32.MessageBoxW(0, text, title, 0x10)
    except Exception:
        pass


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    # Ensure Windows registry quirks never break ES module MIME types.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".txt": "text/plain; charset=utf-8",
    }

    def end_headers(self) -> None:
        p = self.path.split("?", 1)[0].lower()
        if p.endswith((".b64.txt", ".bin", ".png", ".jpg", ".jpeg", "three.module.min.js")):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        # pythonw.exe has sys.stderr == None; keep request logging silent.
        pass


class QuietThreadingServer(http.server.ThreadingHTTPServer):
    # On Windows, allow_reuse_address=True allows silently double-binding a busy port.
    allow_reuse_address = False
    daemon_threads = True
    request_queue_size = 256

    def handle_error(self, request, client_address) -> None:
        pass


def find_browser() -> str | None:
    local = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.join(local, r"Google\Chrome\Application\chrome.exe"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
        os.path.join(local, r"BraveSoftware\Brave-Browser\Application\brave.exe"),
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


def is_blightwick_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{port}/index.html", timeout=1.0) as resp:
            body = resp.read(2048).decode("utf-8", errors="ignore")
            return "<title>Blightwick</title>" in body
    except Exception:
        return False


def start_server():
    handler = functools.partial(QuietHandler, directory=str(GAME_DIR))
    for port in range(PORT, PORT + 20):
        if is_blightwick_running(port):
            return None, port
        try:
            server = QuietThreadingServer((HOST, port), handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            return server, port
        except OSError:
            continue

    server = QuietThreadingServer((HOST, 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def main() -> None:
    if not (GAME_DIR / "index.html").is_file():
        alert("Blightwick Launcher", f"Could not find game files at:\n{GAME_DIR}")
        return

    browser = find_browser()
    if not browser:
        alert("Blightwick Launcher", "Could not find Chrome, Edge, or Brave.")
        return

    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    server, port = start_server()
    url = f"http://{HOST}:{port}/"

    args = [
        browser,
        f"--app={url}",
        f"--user-data-dir={PROFILE_DIR}",
        "--no-first-run",
        "--no-default-browser-check",
        "--window-size=1600,900",
        "--disk-cache-size=67108864",
    ]

    try:
        proc = subprocess.Popen(args)
        proc.wait()
    except Exception as exc:
        alert("Blightwick Launcher", f"Failed to launch Blightwick:\n{exc}")
    finally:
        if server is not None:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
