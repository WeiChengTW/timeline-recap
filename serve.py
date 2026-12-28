"""本機伺服器：只開給這台電腦使用，python serve.py [port]"""
import sys, threading, webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
class H(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'}
    def send_head(self):  # 只接受本機網址，擋掉惡意網頁用 DNS rebinding 讀這個資料夾
        if self.headers.get('Host') not in (f'127.0.0.1:{port}', f'localhost:{port}'): return self.send_error(403)
        return super().send_head()
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a): pass

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
class S(ThreadingHTTPServer): request_queue_size = 64
s = S(('127.0.0.1', port), partial(H, directory=ROOT))
url = f'http://127.0.0.1:{port}/'
print('Timeline Recap:', url, '(close this window to stop)')
if '--no-open' not in sys.argv: threading.Timer(.5, webbrowser.open, [url]).start()
s.serve_forever()
