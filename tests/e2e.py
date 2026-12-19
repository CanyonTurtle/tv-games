"""End to end: a TV tab and phone tabs in one headless Chrome, joined over
real WebRTC data channels, with the signaling server played by the
BroadcastChannel stand-in (?signal=local). Plays the lobby vote, Party
Quest's hero pick and a round of battle, then a phone dropping out and
rejoining with the TV's new code (it keeps its seat).

    python3 tests/e2e.py [--shots DIR]

Needs Python Playwright with Chromium.
"""

import http.server
import os
import re
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
SHOTS = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else None


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(ROOT), **k)

        def log_message(self, *a):
            pass

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Quiet)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def tv_code(tv):
    code = tv.locator(".tvlobby .code, .corner .code").first
    expect(code).to_have_text(re.compile(r"^[A-Z]{4}-\d\d$"), timeout=5000)
    return code.inner_text()


def join(ctx, base, code, name, who):
    page = ctx.new_page()
    page.set_viewport_size({"width": 390, "height": 800})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{base}/?signal=local&as={who}&join={code}")
    # A phone that has played before (a saved name) joins straight from the link
    header = page.locator("header.bar b")
    form = page.locator("input[placeholder='Your name']")
    expect(header.or_(form)).to_be_visible(timeout=15000)
    if form.is_visible():
        form.fill(name)
        page.click("button[type=submit]")
    expect(header).to_have_text(name, timeout=15000)
    page.errors = errors
    return page


def main():
    httpd, base = serve()
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream"])
        ctx = browser.new_context()
        tv = ctx.new_page()
        tv.set_viewport_size({"width": 1280, "height": 720})
        tv_errors = []
        tv.on("pageerror", lambda e: tv_errors.append(str(e)))
        tv.on("console", lambda m: m.type == "error" and tv_errors.append(m.text))
        tv.goto(f"{base}/?tv&signal=local")
        code1 = tv_code(tv)
        shot(tv, "1-tv-lobby-empty")

        a = join(ctx, base, code1, "Grandma", "a")
        code2 = tv_code(tv)
        assert code2 != code1, "the TV opens a new room after each join"
        b = join(ctx, base, code2, "Leo", "b")
        expect(tv.locator(".chip")).to_have_count(2)
        shot(tv, "2-tv-lobby")
        shot(a, "2-phone-lobby")

        # Vote: the game starts once both have voted
        a.click(".gamebtn")
        expect(tv.locator(".gamecard .votes")).to_have_text("🗳️")
        b.click(".gamebtn")
        expect(a.locator("h2", has_text="Choose your hero")).to_be_visible(timeout=5000)
        shot(tv, "3-tv-pick")
        shot(a, "3-phone-pick")

        a.locator(".pq-pick").first.click()
        b.locator(".pq-pick").nth(1).click()
        expect(tv.locator(".pq-monster")).to_be_visible(timeout=5000)
        expect(a.locator(".yourturn")).to_be_visible()
        shot(tv, "4-tv-battle")
        shot(a, "4-phone-yourturn")
        shot(b, "4-phone-waiting")

        # A round: each uses their first move, then the monster acts
        def press_first(page):
            page.locator(".pq-move:not([disabled])").first.click()
            # a move with a target asks who for
            if page.locator("text=who for?").count():
                page.locator(".pq-move").first.click()

        press_first(a)
        expect(b.locator(".yourturn")).to_be_visible(timeout=5000)
        press_first(b)
        expect(tv.locator(".pq-top")).to_contain_text("Round 2", timeout=5000)
        expect(a.locator(".yourturn")).to_be_visible(timeout=5000)
        shot(tv, "5-tv-round2")

        # Leo's phone drops (closing the tab); the TV notices and greys him out
        b.close()
        expect(tv.locator(".pq-card.away")).to_have_count(1, timeout=12000)
        press_first(a)
        # Grandma can skip Leo's turn
        expect(a.locator("button", has_text="skip their turn")).to_be_visible(timeout=5000)
        shot(a, "6-phone-skip")

        # Leo comes back on a new tab with the TV's current code: same seat
        code3 = tv_code(tv)
        b2 = join(ctx, base, code3, "Leo", "b")
        expect(tv.locator(".pq-card.away")).to_have_count(0, timeout=5000)
        expect(b2.locator(".pq-me")).to_be_visible(timeout=5000)
        players = tv.evaluate("window.__hub.players.length")
        assert players == 2, f"Leo rejoined as a new player ({players} players)"

        # Back to the lobby
        a.once("dialog", lambda d: d.accept())
        a.click("header.bar button")
        expect(tv.locator(".tvlobby")).to_be_visible(timeout=5000)
        expect(b2.locator("h2", has_text="Pick a game")).to_be_visible(timeout=5000)

        for name, errs in [("tv", tv_errors), ("a", a.errors), ("b2", b2.errors)]:
            if errs:
                failures.append(f"{name} page errors: {errs}")
        browser.close()
    httpd.shutdown()
    if failures:
        print("\n".join(failures))
        sys.exit(1)
    print("e2e: OK")


if __name__ == "__main__":
    main()
