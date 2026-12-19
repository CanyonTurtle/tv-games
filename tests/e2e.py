"""End to end: a TV tab and phone tabs in one headless Chrome, joined over
real WebRTC data channels, with the signaling server played by the
BroadcastChannel stand-in (?signal=local). Plays the lobby vote, Party
Quest's hero pick and a round of battle, then a phone dropping out and
rejoining (it keeps its seat). Runs three times: with party rooms (one code
all evening), against a server from before them (a code per phone), and
with every direct connection lost (the relay path).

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


def join(ctx, base, code, name, who, signal):
    page = ctx.new_page()
    page.set_viewport_size({"width": 390, "height": 800})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{base}/?signal={signal}&as={who}&join={code}")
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


GL_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]


def main():
    httpd, base = serve()
    failures = []
    for signal in ["local", "local-old", "local-nodirect"]:
        print(f"e2e: {signal}")
        run(base, signal, failures)
    print("e2e: jungle")
    jungle(base, failures)
    httpd.shutdown()
    if failures:
        print("\n".join(failures))
        sys.exit(1)
    print("e2e: OK")


def run(base, signal, failures):
    party = signal != "local-old"
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream"])
        ctx = browser.new_context()
        tv = ctx.new_page()
        tv.set_viewport_size({"width": 1280, "height": 720})
        tv_errors = []
        tv.on("pageerror", lambda e: tv_errors.append(str(e)))
        tv.on("console", lambda m: m.type == "error" and tv_errors.append(m.text))
        tv.goto(f"{base}/?tv&signal={signal}")
        code1 = tv_code(tv)
        shot(tv, f"1-tv-lobby-empty")

        a = join(ctx, base, code1, "Grandma", "a", signal)
        code2 = tv_code(tv)
        if party:
            assert code2 == code1, "a party room keeps its code"
        else:
            assert code2 != code1, "the TV opens a new room after each join"
        b = join(ctx, base, code2, "Leo", "b", signal)
        expect(tv.locator(".chip")).to_have_count(2)
        shot(tv, "2-tv-lobby")
        shot(a, "2-phone-lobby")

        if party:
            # Three more phones scan the same code at the same moment
            extra = []
            for i in range(3):
                pg = ctx.new_page()
                pg.goto(f"{base}/?signal={signal}&as=x{i}&join={code1}")
                pg.fill("input[placeholder='Your name']", f"Kid {i}")
                extra.append(pg)
            for pg in extra:
                pg.click("button[type=submit]")
            for i, pg in enumerate(extra):
                expect(pg.locator("header.bar b")).to_have_text(f"Kid {i}", timeout=15000)
            expect(tv.locator(".chip")).to_have_count(5)
            for pg in extra:
                pg.close()
            expect(tv.locator(".chip.away")).to_have_count(3, timeout=12000)
            # (they left before voting, so the vote below is the two of us)

        # Vote: the game starts once both have voted
        a.locator(".gamebtn").first.click()
        expect(tv.locator(".gamecard .votes").first).to_have_text("🗳️")
        b.locator(".gamebtn").first.click()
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
        if party:
            assert code3 == code1
        b2 = join(ctx, base, code3, "Leo", "b", signal)
        expect(tv.locator(".pq-card.away")).to_have_count(0, timeout=5000)
        expect(b2.locator(".pq-me")).to_be_visible(timeout=5000)
        leos = tv.evaluate("window.__hub.players.filter((p) => p.name === 'Leo').length")
        assert leos == 1, f"Leo rejoined as a new player ({leos} Leos)"

        # Back to the lobby
        a.once("dialog", lambda d: d.accept())
        a.click("header.bar button")
        expect(tv.locator(".tvlobby")).to_be_visible(timeout=5000)
        expect(b2.locator("h2", has_text="Pick a game")).to_be_visible(timeout=5000)

        for name, errs in [("tv", tv_errors), ("a", a.errors), ("b2", b2.errors)]:
            if errs:
                failures.append(f"{signal}: {name} page errors: {errs}")
        browser.close()


def jungle(base, failures):
    """Jungle Swing with two phones playing themselves (autoplay), fast."""
    with sync_playwright() as p:
        browser = p.chromium.launch(args=GL_ARGS)
        ctx = browser.new_context()
        errors = []
        tv = ctx.new_page()
        tv.on("pageerror", lambda e: errors.append(f"tv: {e}"))
        tv.goto(f"{base}/?tv&signal=local")
        code = tv_code(tv)
        phones = []
        for name in ["Mia", "Leo"]:
            ph = ctx.new_page()
            ph.set_viewport_size({"width": 390, "height": 780})
            ph.on("pageerror", lambda e, n=name: errors.append(f"{n}: {e}"))
            ph.goto(f"{base}/?signal=local&as=j{name}&jungle_speed=3&join={code}")
            ph.fill("input[placeholder='Your name']", name)
            ph.click("button[type=submit]")
            expect(ph.locator("header.bar b")).to_have_text(name, timeout=15000)
            phones.append(ph)
        for ph in phones:
            ph.locator(".gamebtn", has_text="Jungle").click()
        for ph in phones:
            expect(ph.locator(".jg-canvas")).to_be_visible(timeout=5000)
            ph.evaluate("window.__jungle.autoplay = true")
            ph.click("text=I'm ready!")
        expect(tv.locator(".jg-lanes")).to_be_visible(timeout=5000)
        expect(tv.locator("h1", has_text="bananas!")).to_be_visible(timeout=60000)
        state = tv.evaluate("window.__hub.game")
        team, swings = state["team"], state["teamSwings"]
        for ph in phones:
            expect(ph.locator(".jg-card h2", has_text="Team total")).to_be_visible(timeout=5000)
            assert ph.evaluate("window.__jungle.bananas") > 0
        assert team > 0, "the bots collected bananas"
        assert swings > 0, "the bots grabbed together at least once"
        for pid, pr in state["progress"].items():
            assert pr["seg"] == 32 and pr["done"], f"player {pid} finished ({pr['seg']})"
        # Both phones tally the same as the host
        mine = sorted(ph.evaluate("window.__jungle.bananas") for ph in phones)
        theirs = sorted(pr["bananas"] for pr in state["progress"].values())
        assert mine == theirs, f"phones {mine} vs host {theirs}"
        shot(tv, "j-results")
        # Again: a new course, everyone back to ready
        phones[0].click("text=Swing again")
        expect(phones[1].locator("text=I'm ready!")).to_be_visible(timeout=5000)
        if errors:
            failures.append(f"jungle page errors: {errors}")
        browser.close()


if __name__ == "__main__":
    main()
