// Jungle Swing's screens. Each phone runs its own first-person 3D view
// (run.js) that lives across redraws; the TV shows everyone's progress.
import { h, draw } from "../../ui/dom.js";
import { JungleRun } from "./run.js";
import { trackOf } from "./logic.js";
import { SEGMENTS } from "./track.js";

const isHere = (ctx, pid) => ctx.players.find((p) => p.id === pid)?.connected;

// --- Phone ---------------------------------------------------------------

// The run in progress on this phone, kept across the hub's redraws
let current = null; // {key, engine, stage, overlay, finished}

function hands() {
  // Two monkey arms reaching up from the bottom of the screen
  return h("div.jg-hands", {
    innerHTML: `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMax meet">
      <g class="arm left"><path d="M20 210 C 40 150, 70 90, 88 40" /><circle cx="88" cy="36" r="13" /></g>
      <g class="arm right"><path d="M180 210 C 160 150, 130 90, 112 40" /><circle cx="112" cy="36" r="13" /></g>
    </svg>`,
  });
}

function makeStage(s, ctx) {
  const msg = h("div.jg-msg");
  const count = h("b", "0");
  const combo = h("span.jg-combo");
  const fill = h("div.fill");
  const pop = h("div.jg-pop");
  const arms = hands();
  const overlay = h("div.jg-overlay");
  const hud = {
    say(text, kind = "") {
      msg.textContent = text;
      msg.className = `jg-msg ${kind}`;
    },
    bananas(n, plus, why) {
      count.textContent = n;
      pop.textContent = `+${plus} 🍌 ${why || ""}`;
      pop.classList.remove("go");
      void pop.offsetWidth;
      pop.classList.add("go");
    },
    combo(n) {
      combo.textContent = n >= 2 ? `×${n}` : "";
    },
    progress(f) {
      fill.style.width = `${Math.round(f * 100)}%`;
    },
    hands(pose) {
      arms.dataset.pose = pose;
    },
  };
  const engine = new JungleRun(trackOf(s), {
    hud,
    onleap: (leap) => current?.engine === engine && current.send({ type: "leap", ...leap }),
    ondone: () => {
      if (current?.engine !== engine) return;
      current.finished = true;
      current.send({ type: "done" });
    },
  });
  window.__jungle = engine; // tests: autoplay
  const stage = h(
    "div.jg-stage",
    engine.canvas,
    arms,
    h("div.jg-hud", h("span.jg-bananas", "🍌 ", count), combo, h("div.bar.jg-progress", fill)),
    msg,
    pop,
    overlay,
  );
  return { key: `${s.seed}`, engine, stage, overlay, finished: false };
}

export function phone(root, s, ctx) {
  if (!current || current.key !== `${s.seed}` || current.engine.stopped) {
    current?.engine.stop();
    try {
      current = makeStage(s, ctx);
    } catch (err) {
      current = null;
      draw(root, h("div.center", h("p.big", "This phone can't draw the jungle 😢"), h("p", String(err.message))));
      return;
    }
  }
  current.send = ctx.send;
  const me = s.progress[ctx.me];
  const { engine, overlay } = current;
  if (s.phase === "run" && engine.phase === "idle" && !me.done) engine.start();
  draw(root, current.stage);
  // Under the hub's top bar, whatever its height
  const bar = document.querySelector("header.bar");
  if (bar) current.stage.style.top = `${Math.round(bar.getBoundingClientRect().bottom)}px`;

  const waitingFor = (key) => s.players.filter((p) => isHere(ctx, p.id) && !key(p.id)).map((p) => p.name);
  if (s.phase === "ready") {
    const ready = s.ready[ctx.me];
    const others = waitingFor((id) => s.ready[id]);
    draw(
      overlay,
      h(
        "div.jg-card",
        h("h2", "🐒 Jungle Swing"),
        h("p", "Swing through the jungle together and grab every banana you can."),
        h("ul.jg-howto", h("li", "Swipe ⇦ ⇨ to aim at a vine"), h("li", "Tap to grab it when it glows"), h("li", "Bananas hang between the vines: fly through them"), h("li", "Red, spiky vines hurt!")),
        ready
          ? [h("p.big", others.length ? `Waiting for ${others.join(", ")}…` : "Starting…"), h("button.small", { onclick: () => ctx.send({ type: "go" }) }, "Start without them")]
          : h("button.primary.big", { onclick: () => ctx.send({ type: "ready" }) }, "I'm ready!"),
      ),
    );
    overlay.hidden = false;
  } else if (s.phase === "run") {
    if (current.finished || me.done) {
      const others = waitingFor((id) => s.progress[id].done);
      draw(overlay, h("div.jg-card", h("h2", "🏡 You made it!"), h("p.big", `🍌 ${me.bananas}`), h("p", others.length ? `Waiting for ${others.join(", ")}…` : "")));
      overlay.hidden = false;
    } else {
      overlay.hidden = true;
    }
  } else if (s.phase === "results") {
    draw(
      overlay,
      h(
        "div.jg-card",
        h("h2", "🍌 Team total: ", String(s.team)),
        h("p", `You got ${me.bananas}, best combo ×${me.best}.`),
        h("button.primary.big", { onclick: () => ctx.send({ type: "again" }) }, "Swing again"),
        h("button.small", { onclick: () => ctx.send({ type: "lobby" }) }, "Back to the lobby"),
      ),
    );
    overlay.hidden = false;
  }
}

// --- TV --------------------------------------------------------------------

let lastSwings = 0;

export function tv(root, s, ctx) {
  const ranked = [...s.players].sort((a, b) => s.progress[b.id].bananas - s.progress[a.id].bananas);
  if (s.phase === "ready") {
    draw(
      root,
      h(
        "div.jg-tv.center",
        h("h1.title", "🐒 Jungle Swing"),
        h("p.lead", "Everyone swings on their own phone. Tap “I'm ready!”"),
        h(
          "div.jg-howto-tv",
          h("div", h("b", "⇦ ⇨"), h("span", "swipe to aim")),
          h("div", h("b", "👆"), h("span", "tap to grab")),
          h("div", h("b", "🍌"), h("span", "fly through bananas")),
          h("div", h("b", "🌵"), h("span", "dodge red vines")),
        ),
        h("div.chips", s.players.map((p) => h("div.chip" + (isHere(ctx, p.id) ? "" : ".away"), { style: { "--c": p.color } }, h("span.dot"), h("span", p.name), s.ready[p.id] ? h("span.voted", "✓") : null))),
      ),
    );
    return;
  }
  if (s.phase === "results") {
    draw(
      root,
      h(
        "div.jg-tv.center",
        h("h1.title", "🍌 ", String(s.team), " bananas!"),
        h("p.lead", s.teamSwings ? `${s.teamSwings} team swing${s.teamSwings > 1 ? "s" : ""}: everyone grabbed together!` : "Grab a vine all at once for a team swing bonus!"),
        h(
          "div.jg-podium",
          ranked.map((p) => {
            // Ties share a medal
            const place = ranked.findIndex((q) => s.progress[q.id].bananas === s.progress[p.id].bananas);
            return h(
              "div.jg-place",
              { style: { "--c": p.color } },
              h("div.jg-medal", ["🥇", "🥈", "🥉"][place] || "🐒"),
              h("b", p.name),
              h("div", `🍌 ${s.progress[p.id].bananas}`),
              h("small", `best combo ×${s.progress[p.id].best} · ${s.progress[p.id].falls} falls`),
            );
          }),
        ),
        h("p.hint", "Swing again or go back to the lobby on your phones."),
      ),
    );
    return;
  }
  // The run
  const flash = s.teamSwings > lastSwings;
  lastSwings = s.teamSwings;
  draw(
    root,
    h(
      "div.jg-tv",
      h("div.jg-tvtop", h("span.jg-tvtitle", "🐒 Jungle Swing"), h("span.jg-team" + (flash ? ".flash" : ""), "🍌 ", String(s.team), flash && h("span.jg-teamswing", "Team swing! 🙌"))),
      h(
        "div.jg-lanes",
        s.players.map((p) => {
          const pr = s.progress[p.id];
          const at = Math.min(1, pr.seg / SEGMENTS);
          return h(
            "div.jg-row" + (isHere(ctx, p.id) ? "" : ".away"),
            { style: { "--c": p.color } },
            h("div.jg-name", p.name, h("small", ` 🍌 ${pr.bananas}${pr.combo >= 2 ? `  ×${pr.combo}` : ""}`)),
            h(
              "div.jg-track",
              Array.from({ length: SEGMENTS }, (_, i) => h("span.jg-vine" + (i < pr.seg ? ".passed" : ""))),
              h("div.jg-monkey" + (pr.done ? ".home" : ""), { style: { left: `calc(${at * 100}% - 1em)` } }, pr.done ? "🏡" : "🐒"),
            ),
          );
        }),
      ),
    ),
  );
}
