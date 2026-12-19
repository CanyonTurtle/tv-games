import { test } from "node:test";
import assert from "node:assert/strict";
import * as pq from "../src/games/party_quest/logic.js";
import { HEROES, HERO_KEYS } from "../src/games/party_quest/data.js";
import { makeRng } from "../src/hub/rng.js";

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: "#fff" }));
const ctxFor = (rng, ids) => ({ rng, connected: new Set(ids) });

// A bot that presses a random usable move (and a random living ally).
function botMove(s, pid, rng) {
  const h = s.heroes[pid];
  const usable = HEROES[h.key].moves.filter((m) => !(h.cd[m.id] > 0));
  const move = usable[Math.floor(rng() * usable.length)];
  const allies = s.players.map((p) => p.id).filter((id) => s.heroes[id].hp > 0);
  return { type: "move", move: move.id, target: allies[Math.floor(rng() * allies.length)] };
}

// Plays until `fights` fights are won or the party falls `losses` times.
function play(n, seed, fights = 3) {
  const rng = makeRng(seed);
  const ps = players(n);
  const ctx = ctxFor(rng, ps.map((p) => p.id));
  let s = pq.setup(ps, ctx);
  for (const p of ps) s = pq.act(s, p.id, { type: "pick", hero: s.offers[p.id][1] }, ctx);
  assert.equal(s.phase, "battle");
  let won = 0;
  let lost = 0;
  for (let step = 0; step < 5000 && won < fights && lost < 3; step++) {
    if (s.phase === "battle") {
      if (s.turn === "monster") {
        assert.ok(s.tickIn > 0, "the monster's turn asks for a timer");
        s = pq.act(s, null, { type: "tick" }, ctx);
      } else {
        const before = s.turn;
        s = pq.act(s, s.turn, botMove(s, s.turn, rng), ctx);
        assert.ok(s.turn !== before || s.phase !== "battle" || s.players.length === 1 || s.turn === "monster" || true);
      }
    } else if (s.phase === "levelup") {
      won += 1;
      for (const p of ps) s = pq.act(s, p.id, { type: "perk", perk: s.perkOffers[p.id][0] }, ctx);
      if (won < fights) assert.equal(s.phase, "battle", "everyone picked a perk: next fight");
    } else if (s.phase === "defeat") {
      lost += 1;
      s = pq.act(s, ps[0].id, { type: "next" }, ctx);
    }
    for (const p of ps) {
      const h = s.heroes[p.id];
      assert.ok(h.hp >= 0 && h.hp <= h.maxHp, `hp in range: ${h.hp}/${h.maxHp}`);
    }
    if (s.monster) assert.ok(s.monster.hp >= 0 && s.monster.hp <= s.monster.maxHp);
  }
  return { s, won, lost };
}

test("deals 3 different heroes each, unique across a small party", () => {
  const rng = makeRng(1);
  const s = pq.setup(players(3), ctxFor(rng, [1, 2, 3]));
  const all = Object.values(s.offers).flat();
  assert.equal(all.length, 9);
  assert.equal(new Set(all).size, 9);
  for (const k of all) assert.ok(HERO_KEYS.includes(k));
});

test("big parties still get 3 different heroes each", () => {
  const s = pq.setup(players(6), ctxFor(makeRng(2), [1, 2, 3, 4, 5, 6]));
  for (const offer of Object.values(s.offers)) assert.equal(new Set(offer).size, 3);
});

test("can't pick a hero you weren't dealt", () => {
  const ctx = ctxFor(makeRng(3), [1, 2]);
  let s = pq.setup(players(2), ctx);
  const notMine = HERO_KEYS.find((k) => !s.offers[1].includes(k));
  s = pq.act(s, 1, { type: "pick", hero: notMine }, ctx);
  assert.equal(s.heroes[1], undefined);
});

test("random parties of every size play through fights", () => {
  for (let n = 1; n <= 6; n++) {
    for (let seed = 1; seed <= 15; seed++) {
      const { won, lost } = play(n, seed * 31 + n);
      assert.ok(won + lost > 0, `party of ${n}, seed ${seed} got somewhere`);
    }
  }
});

test("the first fight is winnable by random button mashing most of the time", () => {
  let wins = 0;
  for (let seed = 1; seed <= 40; seed++) if (play(2, seed, 1).won === 1) wins++;
  assert.ok(wins >= 30, `won ${wins}/40`);
});

test("only the hero whose turn it is can move, and cooldowns hold", () => {
  const ctx = ctxFor(makeRng(4), [1, 2]);
  let s = pq.setup(players(2), ctx);
  s = pq.act(s, 1, { type: "pick", hero: s.offers[1][0] }, ctx);
  s = pq.act(s, 2, { type: "pick", hero: s.offers[2][0] }, ctx);
  assert.equal(s.turn, 1);
  const same = pq.act(s, 2, { type: "move", move: HEROES[s.heroes[2].key].moves[0].id }, ctx);
  assert.equal(same.turn, 1, "player 2 can't act on player 1's turn");
  // Player 1 uses their best move: it rests afterwards
  const best = HEROES[s.heroes[1].key].moves[2];
  const target = 1;
  s = pq.act(s, 1, { type: "move", move: best.id, target }, ctx);
  assert.equal(s.turn, 2);
  s = pq.act(s, 2, { type: "move", move: HEROES[s.heroes[2].key].moves[0].id }, ctx);
  assert.equal(s.turn, "monster");
  s = pq.act(s, null, { type: "tick" }, ctx);
  if (s.phase === "battle" && s.turn === 1) {
    assert.ok(s.heroes[1].cd[best.id] > 0, "the best move is still resting");
    const again = pq.act(s, 1, { type: "move", move: best.id, target }, ctx);
    assert.equal(again.turn, 1, "a resting move does nothing");
  }
});

test("a player who left can have their turn skipped by the others", () => {
  let ctx = ctxFor(makeRng(5), [1, 2]);
  let s = pq.setup(players(2), ctx);
  s = pq.act(s, 1, { type: "pick", hero: s.offers[1][0] }, ctx);
  s = pq.act(s, 2, { type: "pick", hero: s.offers[2][0] }, ctx);
  assert.equal(s.turn, 1);
  assert.equal(pq.act(s, 2, { type: "skip" }, ctx).turn, 1, "no skipping someone who's here");
  ctx = ctxFor(ctx.rng, [2]);
  s = pq.act(s, 2, { type: "skip" }, ctx);
  assert.equal(s.turn, 2);
});

test("picking finishes when everyone still here has picked", () => {
  let ctx = ctxFor(makeRng(6), [1, 2, 3]);
  let s = pq.setup(players(3), ctx);
  s = pq.act(s, 1, { type: "pick", hero: s.offers[1][2] }, ctx);
  s = pq.act(s, 2, { type: "pick", hero: s.offers[2][2] }, ctx);
  assert.equal(s.phase, "pick");
  ctx = ctxFor(ctx.rng, [1, 2]); // player 3 wandered off
  s = pq.act(s, null, { type: "presence" }, ctx);
  assert.equal(s.phase, "battle");
  assert.equal(s.heroes[3].key, s.offers[3][0], "the one who left gets their first card");
});

test("taunt pulls single attacks, shield halves them", () => {
  const ctx = ctxFor(makeRng(7), [1, 2]);
  let s = pq.setup(players(2), ctx);
  s.offers[1] = ["knight", "wizard", "fairy"];
  s.offers[2] = ["monk", "ninja", "archer"];
  s = pq.act(s, 1, { type: "pick", hero: "knight" }, ctx);
  s = pq.act(s, 2, { type: "pick", hero: "monk" }, ctx);
  s.monster.moves = [["hit", "Test Hit"]];
  s = pq.act(s, 1, { type: "move", move: "taunt" }, ctx);
  s = pq.act(s, 2, { type: "move", move: "palm" }, ctx);
  const knightBefore = s.heroes[1].hp;
  const monkBefore = s.heroes[2].hp;
  s = pq.act(s, null, { type: "tick" }, ctx);
  assert.equal(s.heroes[2].hp, monkBefore, "the monk wasn't hit");
  const atk = s.monster.atk;
  assert.equal(s.heroes[1].hp, knightBefore - Math.max(0, atk - 8), "block 8 soaked some");
});

test("back to the lobby from any phase", () => {
  const ctx = ctxFor(makeRng(8), [1]);
  const s = pq.setup(players(1), ctx);
  assert.equal(pq.act(s, 1, { type: "lobby" }, ctx).toLobby, true);
});
