// One phone's run through the jungle, first person.
//
//   swing    hanging on vine k, swinging forward (swipe to aim: the lane
//            you'll leap to)
//   fly      the leap toward set k+1; aiming locks at LOCK of the way; in
//            the grab window, tap to grab
//   fall     missed (or grabbed thorns): drop onto a flower...
//   bounce   ...which flings you up onto the middle vine of set k+2
//   finale   past the last set, onto the treehouse
//
// Each leap is reported with `onleap({seg, lane, grabbed, bounce})`; the
// same outcome() decides it here and on the host. Times shrink as the run
// speeds up (speedAt).

import { Renderer, perspective, lookAt, multiply, placed } from "./gl.js";
import { buildWorld, laneX, setZ, PIVOT_Y, ROPE, ARC, GROUND_Y, SPACING, SLICE } from "./world.js";
import { SEGMENTS, SWING, FLY, GRAB_EARLY, GRAB_LATE, speedAt, vineAt, outcome } from "./track.js";

const LOCK = 0.45; // of the leap: after this the lane is set and taps grab
const COUNTDOWN = 3;
const GLOW = new Float32Array([1, 0.95, 0.4, 0.45]);
// Bananas shine through the haze a little
const SHINE = new Float32Array([1, 0.9, 0.2, 0.3]);
const params = new URLSearchParams(location.search);
// Tests run the course faster
const TIME_SCALE = +params.get("jungle_speed") || 1;

function handsAt(k, lane, theta) {
  // Where the hands are on vine (k, lane) at swing angle theta
  return [laneX(lane), PIVOT_Y - ROPE * Math.cos(theta), setZ(k) + ROPE * Math.sin(theta)];
}

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

export class JungleRun {
  constructor(track, { onleap, ondone, hud }) {
    this.track = track;
    this.onleap = onleap;
    this.ondone = ondone;
    this.hud = hud; // {say(text, kind), bananas(n, plus), combo(n), progress(f), hands(pose)}
    this.canvas = document.createElement("canvas");
    this.canvas.className = "jg-canvas";
    this.renderer = new Renderer(this.canvas);
    this.world = buildWorld(this.renderer, track);
    this.got = new Set(); // bunches collected (by segment)
    this.bananas = 0;
    this.combo = 0;
    this.k = 0;
    this.lane = 0; // the vine we're on
    this.aim = 0; // where we'll leap
    this.x = 0; // the eye's lane position, easing toward aim
    this.phase = "idle";
    this.t = 0;
    this.tapBuffered = -1;
    this.autoplay = false;
    this.roll = 0;
    this.last = performance.now();
    this._bindInput();
    this.frame = this.frame.bind(this);
    this.raf = requestAnimationFrame(this.frame);
  }

  start() {
    if (this.phase !== "idle") return;
    this.phase = "countdown";
    this.t = 0;
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.stopped = true;
  }

  // --- Input ---

  _bindInput() {
    const c = this.canvas;
    let start = null;
    c.addEventListener("pointerdown", (e) => {
      start = { x: e.clientX, y: e.clientY, used: false };
      if (this.locked()) this.tap();
    });
    c.addEventListener("pointermove", (e) => {
      if (!start || start.used) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(e.clientY - start.y)) {
        start.used = true;
        this.steer(Math.sign(dx));
      }
    });
    c.addEventListener("pointerup", () => (start = null));
    this._keys = (e) => {
      if (e.key === "ArrowLeft") this.steer(-1);
      else if (e.key === "ArrowRight") this.steer(1);
      else if (e.key === " " || e.key === "ArrowUp") {
        e.preventDefault();
        this.tap();
      }
    };
    window.addEventListener("keydown", this._keys);
  }

  // Taps only grab once aiming is locked (so a swipe never counts as one)
  locked() {
    return this.phase === "fly" && this.t / this.dur() >= LOCK;
  }

  steer(dir) {
    if (!(this.phase === "swing" || this.phase === "countdown" || (this.phase === "fly" && !this.locked()))) return;
    const next = Math.max(-1, Math.min(1, this.aim + dir));
    if (next !== this.aim) {
      this.aim = next;
      this.roll = -dir * 0.12;
      navigator.vibrate?.(10);
    }
  }

  tap() {
    if (this.phase !== "fly") return;
    const left = this.dur() - this.t; // seconds to the vine
    if (left > this._window(GRAB_EARLY + 0.2)) return; // far too early: ignored
    if (left > this._window(GRAB_EARLY)) this.tapBuffered = this.t; // a touch early: held
    else this.grab();
  }

  dur() {
    const s = speedAt(this.k) * TIME_SCALE;
    if (this.phase === "swing") return SWING / s;
    if (this.phase === "fly") return FLY / s;
    if (this.phase === "fall" || this.phase === "bounce") return (SWING + FLY) / 2 / s;
    if (this.phase === "countdown") return COUNTDOWN / TIME_SCALE;
    return 1;
  }

  // --- The run ---

  // The bunch on the way to the next vine (once; the host counts it by the
  // lane we leap in, so it's collected even if we grab before passing it)
  _passBunch() {
    const bunch = this.track.bananas[this.k];
    if (!bunch || this.got.has(this.k)) return;
    this.got.add(this.k);
    if (bunch.lane === this.aim) this._addBananas(bunch.count, bunch.golden ? "Golden!" : "");
  }

  // The grab window, in seconds (tests run the clock faster)
  _window(sec) {
    return sec / TIME_SCALE;
  }

  grab() {
    this._passBunch();
    const seg = this.k + 1;
    const out = outcome(this.track, seg, this.aim, true);
    this.onleap({ seg, lane: this.aim, grabbed: true });
    if (out.held) {
      this.combo += 1;
      if (this.combo % 5 === 0) this._addBananas(1, "Combo!");
      this.hud.combo(this.combo);
      this.k = seg;
      this.lane = this.aim;
      this.phase = seg >= SEGMENTS ? "finale" : "swing";
      this.t = 0;
      navigator.vibrate?.(25);
      this.hud.say(this.combo >= 3 ? `Nice! ×${this.combo}` : "", "good");
    } else {
      this._fall(vineAt(this.track, seg, this.aim) === "thorn" ? "Ouch, thorns!" : "Nothing there!");
    }
  }

  _fall(why) {
    this.combo = 0;
    this.hud.combo(0);
    this.hud.say(why, "bad");
    this.fallFrom = this.eye.slice();
    this.phase = "fall";
    this.t = 0;
    navigator.vibrate?.([30, 40, 30]);
  }

  _addBananas(n, why = "") {
    this.bananas += n;
    this.hud.bananas(this.bananas, n, why);
  }

  frame(now) {
    if (this.stopped) return;
    if (!this.canvas.isConnected) {
      // The view went away (back to the lobby): stop for good
      window.removeEventListener("keydown", this._keys);
      return this.stop();
    }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt);
    this.render();
    this.raf = requestAnimationFrame(this.frame);
  }

  update(dt) {
    if (this.phase === "idle" || this.phase === "done") {
      this.t += dt;
      this.eye = handsAt(0, 0, Math.sin(this.t * 1.2) * 0.12);
      this.hud.hands("hold");
      return;
    }
    this.t += dt;
    const u = Math.min(1, this.t / this.dur());
    this.x = lerp(this.x, laneX(this.aim), Math.min(1, dt * 5));
    this.roll *= Math.pow(0.02, dt);
    this.hud.progress(Math.min(1, (this.k + (this.phase === "fly" ? u : 0)) / SEGMENTS));

    if (this.autoplay) this._bot(u);

    switch (this.phase) {
      case "countdown": {
        this.eye = handsAt(0, 0, Math.sin(this.t * 1.2) * 0.12);
        const n = Math.ceil(COUNTDOWN / TIME_SCALE - this.t);
        this.hud.say(n > 0 ? String(n) : "Go!", "count");
        this.hud.hands("hold");
        if (u >= 1) {
          this.phase = "swing";
          this.t = 0;
          this.hud.say("Swipe ⇦ ⇨ to pick a vine", "tip");
        }
        break;
      }
      case "swing": {
        const theta = -ARC * Math.cos(Math.PI * u);
        const p = handsAt(this.k, this.lane, theta);
        this.eye = [lerp(laneX(this.lane), this.x, 0.25 * u), p[1] - 0.6, p[2]];
        this.hud.hands("hold");
        if (u >= 1) {
          this.phase = "fly";
          this.t = 0;
          this.flyFrom = handsAt(this.k, this.lane, ARC);
          this.tapBuffered = -1;
          if (this.k < 2) this.hud.say("Tap to grab when it glows!", "tip");
        }
        break;
      }
      case "fly": {
        const to = handsAt(this.k + 1, this.aim, -ARC);
        const y = lerp(this.flyFrom[1], to[1], u) + Math.sin(Math.PI * u) * 3;
        const z = lerp(this.flyFrom[2], to[2], u);
        this.eye = [this.x, y - 0.6, z];
        this.hud.hands(this.locked() ? "reach" : "fly");
        // Bananas: passed halfway, in the lane we're committed to
        if (u >= 0.5) this._passBunch();
        if (this.tapBuffered >= 0 && this.dur() - this.t <= this._window(GRAB_EARLY)) {
          this.tapBuffered = -1;
          this.grab();
          break;
        }
        if (this.t >= this.dur() + this._window(GRAB_LATE)) {
          // Never grabbed
          this._passBunch();
          this.onleap({ seg: this.k + 1, lane: this.aim, grabbed: false });
          this._fall(vineAt(this.track, this.k + 1, this.aim) ? "Too late!" : "Missed!");
        }
        break;
      }
      case "fall": {
        const f = this.fallFrom;
        this.eye = [f[0], lerp(f[1], GROUND_Y + 2.5, smooth(u)), f[2] + u * 4];
        this.hud.hands("flail");
        if (u >= 1) {
          this.phase = "bounce";
          this.t = 0;
          this.bounceFrom = this.eye.slice();
          this.aim = 0;
          this.hud.say("Boing! Back up!", "tip");
        }
        break;
      }
      case "bounce": {
        const seg = this.k + 2;
        if (seg > SEGMENTS) {
          this.phase = "finale";
          this.t = 0;
          break;
        }
        const to = handsAt(seg, 0, -ARC);
        const b = this.bounceFrom;
        this.eye = [lerp(b[0], to[0], u), lerp(b[1], to[1], smooth(u)) + Math.sin(Math.PI * u) * 4, lerp(b[2], to[2], u)];
        this.hud.hands("reach");
        if (u >= 1) {
          // Skipped set k+1 (reported as a fall), onto the middle of k+2
          this.got.add(this.k + 1);
          this.onleap({ seg, lane: 0, grabbed: true, bounce: true });
          this.k = seg;
          this.lane = 0;
          this.aim = 0;
          this.phase = seg >= SEGMENTS ? "finale" : "swing";
          this.t = 0;
        }
        break;
      }
      case "finale": {
        const from = handsAt(this.k, this.lane, -ARC * Math.cos(Math.PI * Math.min(1, u * 2)));
        const land = [0, 8, setZ(SEGMENTS) + SPACING * 0.9 - 2];
        const v = Math.max(0, u * 2 - 1);
        this.eye = [lerp(from[0], land[0], v), lerp(from[1], land[1], smooth(v)) + Math.sin(Math.PI * v) * 2, lerp(from[2], land[2], v)];
        this.hud.hands(v > 0 ? "fly" : "hold");
        if (this.t > 2.5 / TIME_SCALE) {
          this.phase = "done";
          this.hud.say("Treehouse!", "good");
          this.ondone({ bananas: this.bananas });
        }
        break;
      }
    }
  }

  // Test helper: aims for bananas (else a safe vine) and grabs on time
  _bot(u) {
    if (this.phase === "swing" && u > 0.3) {
      const next = this.k + 1;
      const b = this.track.bananas[this.k];
      const want = b ? b.lane : [0, -1, 1].find((l) => vineAt(this.track, next, l) === "vine");
      if (want !== this.aim) this.steer(Math.sign(want - this.aim));
    }
    if (this.phase === "fly" && this.dur() - this.t < this._window(GRAB_EARLY) * 0.5) this.tap();
  }

  // --- Drawing ---

  render() {
    const r = this.renderer;
    const aspect = r.resize();
    const eye = this.eye || [0, 10, 0];
    const look = this._lookTarget(eye);
    const up = [Math.sin(this.roll), Math.cos(this.roll), 0];
    const proj = perspective(aspect > 1 ? 1.0 : 1.25, aspect, 0.3, 140);
    r.begin(multiply(proj, lookAt(eye, look, up)), eye);
    const slice = Math.floor(eye[2] / SLICE);
    for (let i = slice - 2; i <= slice + 7; i++) {
      const m = this.world.scenery.get(i);
      if (m) r.draw(m);
    }
    // Vines and bananas near enough to see (the fog hides the rest)
    const near = Math.floor(eye[2] / SPACING);
    const glowing = this.locked() && this.dur() - this.t <= this._window(GRAB_EARLY);
    for (let k = Math.max(0, near - 1); k <= Math.min(SEGMENTS, near + 5); k++) {
      for (const lane of [-1, 0, 1]) {
        const kind = vineAt(this.track, k, lane);
        if (!kind) continue;
        const held = (this.phase === "swing" || this.phase === "countdown" || this.phase === "idle") && k === this.k && lane === this.lane;
        if (held) continue; // it's in our hands, above the view
        const glow = glowing && k === this.k + 1 && lane === this.aim;
        const sway = Math.sin(performance.now() / 900 + k * 1.3 + lane) * 0.05;
        r.draw(kind === "thorn" ? this.world.thorn : this.world.vine, placed([laneX(lane), PIVOT_Y, setZ(k)], sway), glow ? GLOW : undefined);
      }
      const b = this.track.bananas[k];
      if (b && !this.got.has(k)) {
        const spin = performance.now() / (b.golden ? 300 : 700);
        // Below the leap's arc: seen ahead, swooped over
        const pos = [laneX(b.lane), PIVOT_Y - ROPE * Math.cos(ARC) - 1.5, setZ(k) + SPACING / 2];
        r.draw(b.golden ? this.world.golden : this.world.bunch[Math.min(3, b.count) - 1], placed(pos, spin), SHINE);
      }
    }
  }

  _lookTarget(eye) {
    if (this.phase === "fall") return [eye[0], GROUND_Y, eye[2] + 6];
    if (this.phase === "bounce") return [eye[0] * 0.5, eye[1] + 2, eye[2] + 12];
    // Forward, leaning toward where we're aiming
    const ahead = 12;
    return [eye[0] + (laneX(this.aim) - eye[0]) * 0.6, eye[1] - 1.2, eye[2] + ahead];
  }
}
