import { test } from "node:test";
import assert from "node:assert/strict";
import { Hub, MAX_PLAYERS } from "../src/hub/hub.js";

// A tiny game to drive the hub with: "press" counts presses, "done" ends it.
const counter = {
  id: "counter",
  name: "Counter",
  emoji: "🔢",
  blurb: "",
  minPlayers: 1,
  maxPlayers: 3,
  setup: (players) => ({ players: players.map((p) => p.id), presses: 0, seen: [] }),
  act(s, pid, a, ctx) {
    s = structuredClone(s);
    if (a.type === "press") s.presses++;
    if (a.type === "presence") s.seen.push([...ctx.connected].sort());
    if (a.type === "done") s.toLobby = true;
    return s;
  },
};
const other = { ...counter, id: "other", name: "Other", minPlayers: 2, maxPlayers: 8 };

function hub() {
  const h = new Hub([counter, other], 1);
  h.autoTick = false;
  return h;
}

test("players join with names and colours, and keep their seat by token", () => {
  const h = hub();
  const a = h.connect(null, "  Grandma\u0007  ");
  const b = h.connect(null, "");
  assert.equal(h.player(a.id).name, "Grandma");
  assert.equal(h.player(b.id).name, `Player ${b.id}`);
  assert.notEqual(h.player(a.id).color, h.player(b.id).color);
  h.disconnect(a.id);
  assert.equal(h.player(a.id).connected, false, "a seat waits for its player");
  const again = h.connect(a.token, "Gran");
  assert.equal(again.id, a.id);
  assert.equal(h.player(a.id).name, "Gran");
  assert.equal(h.players.length, 2);
});

test("public state never shows tokens", () => {
  const h = hub();
  h.connect(null, "A");
  assert.ok(!JSON.stringify(h.publicState()).includes('"token"'));
});

test("the game starts when everyone here has voted, most votes winning", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  const b = h.connect(null, "B").id;
  const c = h.connect(null, "C").id;
  h.handle(a, { t: "vote", game: "other" });
  h.handle(b, { t: "vote", game: "other" });
  assert.equal(h.phase, "lobby");
  h.handle(c, { t: "vote", game: "counter" });
  assert.equal(h.phase, "game");
  assert.equal(h.gameId, "other");
  assert.deepEqual(h.roster, [a, b, c]);
});

test("someone who left doesn't hold up the vote", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  const b = h.connect(null, "B").id;
  h.handle(a, { t: "vote", game: "counter" });
  h.disconnect(b);
  assert.equal(h.phase, "game");
  assert.deepEqual(h.roster, [a]);
});

test("voting again for the same game takes the vote back; Start starts now", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  h.connect(null, "B");
  h.handle(a, { t: "vote", game: "counter" });
  h.handle(a, { t: "vote", game: "counter" });
  assert.equal(h.votes[a], undefined);
  h.handle(a, { t: "start" });
  assert.equal(h.phase, "lobby", "no votes, nothing to start");
  h.handle(a, { t: "vote", game: "counter" });
  h.handle(a, { t: "start" });
  assert.equal(h.phase, "game");
});

test("a game too small for the room doesn't start", () => {
  const h = hub();
  const ids = ["A", "B", "C", "D"].map((n) => h.connect(null, n).id);
  for (const id of ids) h.handle(id, { t: "vote", game: "counter" }); // max 3
  assert.equal(h.phase, "lobby");
});

test("actions reach the game only from players in it; the game can end", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  h.handle(a, { t: "vote", game: "counter" });
  const late = h.connect(null, "Late").id;
  h.handle(a, { t: "act", action: { type: "press" } });
  h.handle(late, { t: "act", action: { type: "press" } });
  assert.equal(h.game.presses, 1, "a latecomer watches until the next game");
  h.handle(a, { t: "act", action: { type: "done" } });
  assert.equal(h.phase, "lobby");
  assert.equal(h.game, null);
});

test("the game hears when players come and go", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  const b = h.connect(null, "B").id;
  h.handle(a, { t: "vote", game: "counter" });
  h.handle(b, { t: "vote", game: "counter" });
  h.disconnect(b);
  h.connect(h.players[1].token, "B");
  assert.deepEqual(h.game.seen, [[a], [a, b]]);
});

test("anyone can send everyone back to the lobby", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  h.handle(a, { t: "vote", game: "counter" });
  h.handle(a, { t: "lobby" });
  assert.equal(h.phase, "lobby");
});

test("a full party makes room by forgetting someone who left", () => {
  const h = hub();
  const ids = [];
  for (let i = 0; i < MAX_PLAYERS; i++) ids.push(h.connect(null, `P${i}`).id);
  assert.ok(h.connect(null, "Extra").error);
  h.disconnect(ids[3]);
  const extra = h.connect(null, "Extra");
  assert.ok(extra.id);
  assert.equal(h.players.length, MAX_PLAYERS);
  assert.ok(!h.player(ids[3]));
});

test("forget only drops players who left", () => {
  const h = hub();
  const a = h.connect(null, "A").id;
  const b = h.connect(null, "B").id;
  h.handle(a, { t: "forget", id: b });
  assert.ok(h.player(b));
  h.disconnect(b);
  h.handle(a, { t: "forget", id: b });
  assert.ok(!h.player(b));
});

test("timers: a game's tickIn comes back as a tick", async () => {
  const ticker = {
    ...counter,
    id: "ticker",
    setup: () => ({ ticks: 0, tickIn: 5 }),
    act: (s, pid, a) => (a.type === "tick" ? { ticks: s.ticks + 1, tickIn: s.ticks < 2 ? 5 : 0 } : s),
  };
  const h = new Hub([ticker], 1);
  const a = h.connect(null, "A").id;
  h.handle(a, { t: "vote", game: "ticker" });
  // setup's tickIn isn't run by the hub; the first act starts the timer chain
  h.handle(a, { t: "act", action: { type: "poke" } });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(h.game.ticks, 3);
});
