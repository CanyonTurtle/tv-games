// The shared screens: the landing page, joining, and the lobby on the TV and
// on phones. While a game runs, its own views draw inside the frame here
// (the TV keeps a corner for the join code, phones a bar to leave).

import { h, draw } from "../ui/dom.js";
import { qrSvg } from "../ui/qr.js";

export function landingView(root, { host, join }) {
  draw(
    root,
    h(
      "div.screen.center.landing",
      h("h1.title", "📺 TV Games"),
      h("p.lead", "Party games for the family: one screen everyone watches, phones as controllers."),
      h(
        "div.choices",
        h("button.choice", { onclick: host }, h("span.emoji", "📺"), h("b", "Host on this screen"), h("small", "Put this on the TV")),
        h("button.choice", { onclick: join }, h("span.emoji", "📱"), h("b", "Join a game"), h("small", "Use your phone as a controller")),
      ),
    ),
  );
}

export function joinView(root, { code, name, message, onjoin }) {
  const nameIn = h("input.field", { placeholder: "Your name", value: name, maxlength: 16, autocomplete: "nickname" });
  const codeIn = h("input.field.code", {
    placeholder: "CODE-00",
    value: code,
    maxlength: 7,
    autocapitalize: "characters",
    autocomplete: "off",
    spellcheck: false,
  });
  const go = (e) => {
    e?.preventDefault();
    const c = codeIn.value.trim();
    const n = nameIn.value.trim();
    if (!n) return nameIn.focus();
    if (c.replace(/[^A-Za-z0-9]/g, "").length < 6) return codeIn.focus();
    onjoin(c, n);
  };
  draw(
    root,
    h(
      "form.screen.center.join",
      { onsubmit: go },
      h("h1.title", "📱 Join"),
      message && h("p.message", message),
      h("label", "Name", nameIn),
      h("label", "Code on the TV", codeIn),
      h("button.primary.big", { type: "submit" }, "Join"),
    ),
  );
  (name ? codeIn : nameIn).focus();
}

// --- TV ------------------------------------------------------------------

function joinPanel(state, { newCode, joinUrl }, compact) {
  // What to type: the page's address without the query (the QR has it all)
  const url = joinUrl.replace(/^https?:\/\//, "").replace(/\?.*$/, "");
  if (!state.code) {
    return h(
      "div.joinpanel" + (compact ? ".compact" : ""),
      state.codeProblem ? h("p.message", state.codeProblem) : h("p", "Opening a room…"),
      state.codeProblem && h("button.primary", { onclick: newCode }, "Get a new code"),
    );
  }
  const link = `${joinUrl}=${state.code}`;
  return h(
    "div.joinpanel" + (compact ? ".compact" : ""),
    h("div.qr", { innerHTML: qrSvg(link) }),
    h(
      "div",
      h("div.joinlabel", compact ? "Join:" : "Scan, or go to"),
      !compact && h("div.url", url),
      !compact && h("div.joinlabel", "and type"),
      h("div.code", state.code),
    ),
  );
}

function playerChip(p, extra) {
  return h(
    "div.chip" + (p.connected ? "" : ".away"),
    { style: { "--c": p.color } },
    h("span.dot"),
    h("span.name", p.name),
    extra,
  );
}

export function tvView(root, state, gameViews, opts) {
  if (state.phase === "game" && gameViews) {
    const stage = h("div.stage");
    draw(root, h("div.tvgame", stage, h("div.corner", joinPanel(state, opts, true))));
    gameViews.tv(stage, state.game, { players: state.players });
    return;
  }
  const here = state.players.filter((p) => p.connected);
  draw(
    root,
    h(
      "div.screen.tvlobby",
      h("h1.title", "📺 TV Games"),
      h(
        "div.lobbygrid",
        h(
          "section.panel",
          h("h2", "Join on your phone"),
          joinPanel(state, opts, false),
          h("p.hint", "One phone per player. Locked your phone? Join again with the code: you keep your seat."),
        ),
        h(
          "section.panel",
          h("h2", `Players (${here.length})`),
          state.players.length
            ? h("div.chips", state.players.map((p) => playerChip(p, state.votes[p.id] ? h("span.voted", "✓") : null)))
            : h("p.hint", "Nobody yet."),
          h("h2", "Vote for a game"),
          h(
            "div.gamecards",
            state.games.map((g) =>
              h(
                "div.gamecard",
                h("div.emoji", g.emoji),
                h("div.gname", g.name),
                h("div.blurb", g.blurb),
                h("div.votes", state.tally[g.id] ? "🗳️".repeat(state.tally[g.id]) : ""),
              ),
            ),
          ),
          h("p.hint", "The game starts when everyone has voted, or when someone taps Start."),
          opts.updateWaiting && h("p.hint", "✨ A new version is ready. The TV installs it when nobody is connected (phones update by themselves)."),
        ),
      ),
    ),
  );
}

// --- Phone ---------------------------------------------------------------

// Redraws replace the page, so remember what the player had open
let moreOpen = false;

export function phoneView(root, state, me, send, gameViews, note) {
  const mine = state.players.find((p) => p.id === me);
  const header = h(
    "header.bar",
    { style: { "--c": mine?.color || "#888" } },
    h("span.dot"),
    h("b", mine?.name || "…"),
    state.phase === "game" &&
      h(
        "button.small",
        {
          onclick: () => confirm("Leave this game and go back to the lobby for everyone?") && send({ t: "lobby" }),
        },
        "Lobby",
      ),
  );
  if (state.phase === "game") {
    const body = h("main.body");
    draw(root, h("div.phoneapp", header, body));
    if (!state.roster.includes(me)) {
      draw(body, h("div.center", h("p.big", "A game is on."), h("p", "You'll be in the next one. Watch the TV!")));
    } else if (gameViews) {
      gameViews.phone(body, state.game, { me, players: state.players, send: (action) => send({ t: "act", action }) });
    }
    return;
  }
  const myVote = state.votes[me];
  const here = state.players.filter((p) => p.connected);
  const voted = here.filter((p) => state.votes[p.id]).length;
  draw(
    root,
    h(
      "div.phoneapp",
      header,
      h(
        "main.body",
        h("h2", "Pick a game"),
        h(
          "div.gamelist",
          state.games.map((g) =>
            h(
              "button.gamebtn" + (myVote === g.id ? ".on" : ""),
              { onclick: () => send({ t: "vote", game: g.id }) },
              h("span.emoji", g.emoji),
              h("span", h("b", g.name), h("small", g.blurb)),
              h("span.count", state.tally[g.id] || ""),
            ),
          ),
        ),
        h("p.hint", `${voted} of ${here.length} voted.`),
        h("button.primary.big", { onclick: () => send({ t: "start" }), disabled: !voted }, "Start now"),
        h(
          "details.more",
          { open: moreOpen, ontoggle: (e) => (moreOpen = e.target.open) },
          h("summary", "Players & name"),
          h(
            "div.chips",
            state.players.map((p) =>
              playerChip(
                p,
                !p.connected && h("button.small", { onclick: () => send({ t: "forget", id: p.id }) }, "remove"),
              ),
            ),
          ),
          h(
            "button.small",
            {
              onclick: () => {
                const name = prompt("Your name", mine?.name || "");
                if (name) send({ t: "rename", name });
              },
            },
            "Change my name",
          ),
        ),
        note && h("p.message", note),
      ),
    ),
  );
}
