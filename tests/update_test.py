"""Cache busting and updates, end to end: builds the site the way the deploy
does (scripts/build_site.sh), opens a TV and a phone on it, then puts a new
build in place and checks that the phone reloads onto it by itself (and
keeps its seat), the TV waits while a phone is connected, and reloads once
nobody is.

    python3 tests/update_test.py
"""

import http.server
import json
import re
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent


def serve(directory):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(directory), **k)

        def end_headers(self):
            # As GitHub Pages does: everything may be kept for 10 minutes
            self.send_header("Cache-Control", "max-age=600")
            super().end_headers()

        def log_message(self, *a):
            pass

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Quiet)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def new_build(site, name):
    """What the next deploy would add: the same code as a new build."""
    old = json.loads((site / "version.json").read_text())["build"]
    shutil.copytree(site / "v" / old, site / "v" / name)
    html = (site / "index.html").read_text().replace(old, name)
    (site / "index.html").write_text(html)
    (site / "version.json").write_text(json.dumps({"build": name, "version": json.loads((site / "version.json").read_text())["version"]}))


def build_of(page):
    return page.evaluate("document.querySelector('meta[name=build]').content")


def main():
    site = Path(tempfile.mkdtemp()) / "site"
    subprocess.run([str(ROOT / "scripts/build_site.sh"), str(site)], check=True)
    first = json.loads((site / "version.json").read_text())["build"]
    httpd, base = serve(site)
    q = "signal=local&update_ms=500&update_quiet_ms=4000"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context()
        tv = ctx.new_page()
        tv.goto(f"{base}/?tv&{q}")
        code = tv.locator(".tvlobby .code")
        expect(code).to_have_text(re.compile(r"^[A-Z]{4}-\d\d$"))
        phone = ctx.new_page()
        phone.goto(f"{base}/?{q}&as=p&join={code.inner_text()}")
        phone.fill("input[placeholder='Your name']", "Mia")
        phone.click("button[type=submit]")
        expect(phone.locator("header.bar b")).to_have_text("Mia", timeout=15000)
        assert build_of(phone) == first and build_of(tv) == first

        new_build(site, "zzzz-next")
        # The phone reloads onto the new build and rejoins the same seat
        phone.wait_for_function("document.querySelector('meta[name=build]')?.content === 'zzzz-next'", timeout=10000)
        expect(phone.locator("header.bar b")).to_have_text("Mia", timeout=15000)
        assert tv.evaluate("window.__hub.players.length") == 1, "the phone kept its seat"
        # The TV waits: a phone is connected
        expect(tv.locator("text=A new version is ready")).to_be_visible(timeout=5000)
        assert build_of(tv) == first
        # Nobody connected for a while: the TV updates
        phone.close()
        tv.wait_for_function("document.querySelector('meta[name=build]')?.content === 'zzzz-next'", timeout=20000)
        expect(tv.locator(".tvlobby .code")).to_have_text(re.compile(r"^[A-Z]{4}-\d\d$"))
        browser.close()
    httpd.shutdown()
    print("update test: OK")


if __name__ == "__main__":
    main()
