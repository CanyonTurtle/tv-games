// Party Quest's screens: the battle on the TV, controls on each phone.
import { h, draw, bar } from "../../ui/dom.js";
import { HEROES, PERKS } from "./data.js";
import { intentOf, cooldownOf, needsTarget, nameOf } from "./logic.js";

const colorOf = (ctx, pid) => ctx.players.find((p) => p.id === pid)?.color || "#888";
const isHere = (ctx, pid) => ctx.players.find((p) => p.id === pid)?.connected;

function statusIcons(h0) {
  return [h0.block > 0 && `🛡${h0.block}`, h0.taunt && "😤", h0.hype && "🔥", h0.charge > 0 && `⚡${h0.charge}`]
    .filter(Boolean)
    .join(" ");
}

function monsterIcons(m) {
  return [
    m.poison && `🔥${m.poison.n}×${m.poison.turns}`,
    m.weak && `💧-${Math.round(m.weak.pct * 100)}%`,
    m.mark > 0 && `🎯${m.mark}`,
    m.stun && "💫",
    m.windup && "⚠️ x2",
  ]
    .filter(Boolean)
    .join("  ");
}

// --- TV ------------------------------------------------------------------

let lastFx = null;

export function tv(root, s, ctx) {
  if (s.phase === "pick") {
    draw(
      root,
      h(
        "div.pq.pq-tv.center",
        h("h1.title", "⚔️ Party Quest"),
        h("p.lead", "Pick your hero on your phone!"),
        h(
          "div.pq-party",
          s.players.map((p) => {
            const hero = s.heroes[p.id] && HEROES[s.heroes[p.id].key];
            return h(
              "div.pq-card" + (hero ? ".ready" : ""),
              { style: { "--c": p.color } },
              h("div.pq-emoji", hero ? hero.emoji : "❔"),
              h("div.pq-pname", p.name),
              h("div.pq-hname", hero ? hero.name : isHere(ctx, p.id) ? "choosing…" : "away"),
            );
          }),
        ),
      ),
    );
    return;
  }
  const m = s.monster;
  const intent = intentOf(m);
  const fx = s.fx && s.fx.seq !== lastFx ? s.fx : null;
  if (s.fx) lastFx = s.fx.seq;
  const banner =
    s.phase === "levelup"
      ? h("div.pq-banner.good", "🎉 Victory! Level up on your phones.")
      : s.phase === "defeat"
        ? h("div.pq-banner.bad", "💀 The party fell… try again?")
        : s.turn === "monster"
          ? h("div.pq-banner.bad", `${m.name}'s turn…`)
          : h("div.pq-banner", { style: { "--c": colorOf(ctx, s.turn) } }, `${nameOf(s, s.turn)}'s turn`);
  draw(
    root,
    h(
      "div.pq.pq-tv",
      h("div.pq-top", h("span", `Fight ${s.fight}`), h("span", `Round ${s.round}`)),
      h(
        "div.pq-monster" + (fx?.on === "monster" ? ".shake" : "") + (m.hp <= 0 ? ".dead" : ""),
        h("div.pq-memoji", m.emoji),
        h("div.pq-mname", m.name),
        bar(m.hp, m.maxHp, "monster"),
        h("div.pq-hp", `${m.hp} / ${m.maxHp}`),
        h("div.pq-status", monsterIcons(m)),
        s.phase === "battle" &&
          h(
            "div.pq-intent",
            intent.kind === "stun"
              ? "Next: 💫 dazed"
              : `Next: ${intent.name}${intent.kind === "all" ? " (hits everyone)" : intent.kind === "windup" ? "" : intent.kind === "drain" ? " (steals HP)" : ""}${m.windup && intent.kind !== "windup" ? " ×2!" : ""}`,
          ),
      ),
      banner,
      h(
        "div.pq-party",
        s.players.map((p) => {
          const hero = s.heroes[p.id];
          const def = HEROES[hero.key];
          const hurt = fx && fx.kind === "hurt" && (fx.on === p.id || fx.on === "party") && hero.hp >= 0;
          const healed = fx && fx.kind === "heal" && (fx.on === p.id || fx.on === "party");
          return h(
            "div.pq-card" +
              (s.turn === p.id ? ".turn" : "") +
              (hero.hp <= 0 ? ".ko" : "") +
              (hurt ? ".shake" : "") +
              (healed ? ".glow" : "") +
              (isHere(ctx, p.id) ? "" : ".away"),
            { style: { "--c": p.color } },
            h("div.pq-emoji", hero.hp <= 0 ? "😵" : def.emoji),
            h("div.pq-pname", p.name),
            h("div.pq-hname", `${def.name} · Lv ${hero.lvl}`),
            bar(hero.hp, hero.maxHp, "hero"),
            h("div.pq-hp", `${hero.hp} / ${hero.maxHp}`),
            h("div.pq-status", statusIcons(hero) || "\u00a0"),
          );
        }),
      ),
      h(
        "div.pq-log",
        s.log.slice(-5).map((l) => h("div.pq-line" + (l.kind ? "." + l.kind : ""), l.text)),
      ),
    ),
  );
}

// --- Phone ---------------------------------------------------------------

let pendingMove = null; // a move waiting for its target
let lastTurnWasMine = false;

function heroCard(key, extra = {}) {
  const def = HEROES[key];
  return h(
    "button.pq-pick",
    extra,
    h("div.pq-pick-head", h("span.pq-emoji", def.emoji), h("span", h("b", def.name), h("small", `${def.role} · ${def.hp} HP`))),
    h(
      "ul",
      def.moves.map((mv) => h("li", h("b", mv.name), " ", mv.desc, mv.cd ? h("i", ` (rests ${mv.cd})`) : "")),
    ),
  );
}

export function phone(root, s, ctx) {
  const me = ctx.me;
  const send = ctx.send;
  const hero = s.heroes[me];

  if (s.phase === "pick") {
    if (hero) {
      const waiting = s.players.filter((p) => !s.heroes[p.id] && isHere(ctx, p.id)).map((p) => p.name);
      draw(
        root,
        h("div.pq.center", h("div.pq-big-emoji", HEROES[hero.key].emoji), h("h2", `You're the ${HEROES[hero.key].name}!`), h("p", waiting.length ? `Waiting for ${waiting.join(", ")}…` : "Starting…")),
      );
    } else {
      draw(
        root,
        h("div.pq", h("h2", "Choose your hero"), (s.offers[me] || []).map((k) => heroCard(k, { onclick: () => send({ type: "pick", hero: k }) }))),
      );
    }
    return;
  }

  if (s.phase === "levelup") {
    const picked = s.perkPicked[me];
    const waiting = s.players.filter((p) => !s.perkPicked[p.id] && isHere(ctx, p.id)).map((p) => p.name);
    draw(
      root,
      h(
        "div.pq",
        h("h2", `🎉 Level ${hero.lvl}!`),
        picked
          ? h("p", `You chose ${PERKS.find((k) => k.id === picked).name}. Waiting for ${waiting.join(", ") || "the others"}…`)
          : [
              h("p", "Choose a power-up:"),
              s.perkOffers[me].map((id) => {
                const perk = PERKS.find((k) => k.id === id);
                return h("button.pq-move", { onclick: () => send({ type: "perk", perk: id }) }, h("b", perk.name), h("small", perk.desc));
              }),
            ],
        h("button.small", { onclick: () => send({ type: "next" }) }, "Start the next fight now"),
      ),
    );
    return;
  }

  if (s.phase === "defeat") {
    draw(
      root,
      h(
        "div.pq.center",
        h("div.pq-big-emoji", "💀"),
        h("h2", "The party fell!"),
        h("button.primary.big", { onclick: () => send({ type: "next" }) }, "Try again"),
        h("button.small", { onclick: () => send({ type: "lobby" }) }, "Back to the lobby"),
      ),
    );
    return;
  }

  // Battle
  const def = HEROES[hero.key];
  const mine = s.turn === me;
  if (mine && !lastTurnWasMine) navigator.vibrate?.(150);
  lastTurnWasMine = mine;
  if (!mine) pendingMove = null;

  const status = h(
    "div.pq-me",
    h("span.pq-emoji", hero.hp <= 0 ? "😵" : def.emoji),
    h("div", h("b", `${def.name} · Lv ${hero.lvl}`), bar(hero.hp, hero.maxHp, "hero"), h("small", `${hero.hp} / ${hero.maxHp} HP  ${statusIcons(hero)}`)),
  );

  let body;
  if (hero.hp <= 0 && !mine) {
    body = h("div.center", h("p.big", "You're knocked out!"), h("p", "A friend with a healing move can bring you back."));
  } else if (!mine) {
    const who = s.turn === "monster" ? s.monster.name : nameOf(s, s.turn);
    const away = s.turn !== "monster" && !isHere(ctx, s.turn);
    body = h(
      "div.center",
      h("p.big", `${who}'s turn`),
      away && h("button.primary", { onclick: () => send({ type: "skip" }) }, `${who} is away: skip their turn`),
    );
  } else if (pendingMove) {
    const mv = def.moves.find((x) => x.id === pendingMove);
    body = h(
      "div",
      h("p.big", `${mv.name}: who for?`),
      s.players
        .filter((p) => s.heroes[p.id].hp > 0)
        .map((p) => {
          const q = s.heroes[p.id];
          return h(
            "button.pq-move",
            {
              style: { "--c": p.color },
              onclick: () => {
                pendingMove = null;
                send({ type: "move", move: mv.id, target: p.id });
              },
            },
            h("b", `${HEROES[q.key].emoji} ${p.name}${p.id === me ? " (you)" : ""}`),
            h("small", `${q.hp} / ${q.maxHp} HP`),
          );
        }),
      h("button.small", { onclick: () => ((pendingMove = null), phone(root, s, ctx)) }, "Back"),
    );
  } else {
    body = h(
      "div",
      h("p.big.yourturn", "Your turn!"),
      def.moves.map((mv) => {
        const rest = hero.cd[mv.id] || 0;
        return h(
          "button.pq-move",
          {
            disabled: rest > 0,
            onclick: () => {
              if (needsTarget(mv)) {
                pendingMove = mv.id;
                phone(root, s, ctx);
              } else send({ type: "move", move: mv.id });
            },
          },
          h("b", mv.name),
          h("small", mv.desc),
          rest > 0 ? h("i", `resting: ${rest} more turn${rest > 1 ? "s" : ""}`) : cooldownOf(hero, mv) ? h("i", `then rests ${cooldownOf(hero, mv)}`) : null,
        );
      }),
    );
  }
  draw(root, h("div.pq", status, body));
}
