import { test } from "node:test";
import assert from "node:assert/strict";
import * as jg from "../src/games/jungle/logic.js";
import { makeTrack, outcome, vineAt, SEGMENTS, LANES } from "../src/games/jungle/track.js";
import { makeRng } from "../src/hub/rng.js";

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: "#fff" }));
const ctxFor = (ids, now = 0, seed = 1) => ({ rng: makeRng(seed), connected: new Set(ids), now });

test("every vine set has a safe vine, and every bunch leads into one", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const t = makeTrack(seed);
    assert.equal(t.sets.length, SEGMENTS + 1);
    assert.equal(t.bananas.length, SEGMENTS);
    for (const set of t.sets.slice(1)) assert.ok(set.includes("vine"));
    t.bananas.forEach((b, k) => {
      if (b) assert.equal(vineAt(t, k + 1, b.lane), "vine", `seed ${seed} bunch ${k}`);
    });
  }
});

test("the same seed makes the same course (host and phones agree)", () => {
  assert.deepEqual(makeTrack(42), makeTrack(42));
  assert.notDeepEqual(makeTrack(42), makeTrack(43));
});

test("courses get harder: thorns and gaps show up later", () => {
  let early = 0;
  let late = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const t = makeTrack(seed);
    for (let k = 3; k < 10; k++) early += t.sets[k].filter((v) => v !== "vine").length;
    for (let k = SEGMENTS - 7; k <= SEGMENTS; k++) late += t.sets[k].filter((v) => v !== "vine").length;
  }
  assert.ok(late > early * 1.5, `early ${early}, late ${late}`);
});

test("outcomes: a thorn or a gap drops you; bananas count only in their lane", () => {
  const t = makeTrack(7);
  const k = t.bananas.findIndex((b, i) => b && i > 0) + 1;
  const b = t.bananas[k - 1];
  assert.deepEqual(outcome(t, k, b.lane, true), { held: true, bananas: b.count, clean: true });
  const other = LANES.find((l) => l !== b.lane);
  assert.equal(outcome(t, k, other, true).bananas, 0);
  assert.equal(outcome(t, k, b.lane, false).held, false, "no grab, no vine");
  assert.equal(outcome(t, k, b.lane, false).bananas, b.count, "the bunch is passed on the way, though");
  for (let seed = 1; seed < 50; seed++) {
    const u = makeTrack(seed);
    for (let s = 1; s <= SEGMENTS; s++)
      for (const l of LANES) {
        const v = vineAt(u, s, l);
        if (v !== "vine") assert.equal(outcome(u, s, l, true).held, false);
      }
  }
});

function play(s, pid, ctx, pick) {
  const t = jg.trackOf(s);
  for (let seg = 1; seg <= SEGMENTS; seg++) {
    const { lane, grabbed } = pick(t, seg);
    s = jg.act(s, pid, { type: "leap", seg, lane, grabbed }, ctx);
  }
  return jg.act(s, pid, { type: "done" }, ctx);
}

const perfect = (t, seg) => {
  const b = t.bananas[seg - 1];
  const lane = b ? b.lane : [0, -1, 1].find((l) => vineAt(t, seg, l) === "vine");
  return { lane, grabbed: true };
};

test("a full run: starts when everyone's ready, scores, ends when all are done", () => {
  const ids = [1, 2];
  const ctx = ctxFor(ids);
  let s = jg.setup(players(2), ctx);
  assert.equal(s.phase, "ready");
  s = jg.act(s, 1, { type: "ready" }, ctx);
  assert.equal(s.phase, "ready");
  s = jg.act(s, 2, { type: "ready" }, ctx);
  assert.equal(s.phase, "run");
  assert.ok(s.tickIn > 0, "the run has a time limit");
  const t = jg.trackOf(s);
  const all = t.bananas.reduce((n, b) => n + (b ? b.count : 0), 0);
  s = play(s, 1, ctx, perfect);
  assert.equal(s.phase, "run", "waiting for player 2");
  assert.equal(s.progress[1].best, SEGMENTS);
  assert.equal(s.progress[1].bananas, all + Math.floor(SEGMENTS / 5), "every banana plus combo bonuses");
  s = play(s, 2, ctx, () => ({ lane: 0, grabbed: false }));
  assert.equal(s.phase, "results");
  assert.equal(s.progress[2].falls, SEGMENTS);
});

test("team swings: everyone still playing grabbing the same vine cleanly", () => {
  const ids = [1, 2, 3];
  const ctx = ctxFor(ids);
  let s = jg.setup(players(3), ctx);
  s = jg.act(s, 1, { type: "go" }, ctx);
  const t = jg.trackOf(s);
  const step = (pid, seg, grabbed = true) => {
    s = jg.act(s, pid, { type: "leap", seg, lane: perfect(t, seg).lane, grabbed }, ctx);
  };
  step(1, 1);
  step(2, 1);
  assert.equal(s.teamSwings, 0);
  const before = s.team;
  step(3, 1);
  assert.equal(s.teamSwings, 1);
  assert.equal(s.team - before, jg.TEAM_BONUS * 3 + (t.bananas[0] ? t.bananas[0].count : 0));
  step(1, 2);
  step(2, 2, false);
  step(3, 2);
  assert.equal(s.teamSwings, 1, "someone fell: no team swing");
});

test("leaps can't be replayed or faked", () => {
  const ctx = ctxFor([1]);
  let s = jg.setup(players(1), ctx);
  s = jg.act(s, 1, { type: "go" }, ctx);
  const t = jg.trackOf(s);
  const k = t.bananas.findIndex((b, i) => b && i > 0) + 1;
  for (let seg = 1; seg <= k; seg++) s = jg.act(s, 1, { type: "leap", seg, lane: perfect(t, seg).lane, grabbed: true }, ctx);
  const got = s.progress[1].bananas;
  s = jg.act(s, 1, { type: "leap", seg: k, lane: perfect(t, k).lane, grabbed: true }, ctx);
  assert.equal(s.progress[1].bananas, got, "the same leap twice counts once");
  s = jg.act(s, 1, { type: "leap", seg: 999, lane: 0, grabbed: true }, ctx);
  s = jg.act(s, 1, { type: "leap", seg: k + 1, lane: 7, grabbed: true }, ctx);
  assert.equal(s.progress[1].seg, k + 1, "a wild lane is clamped, a wild segment ignored");
});

test("the time limit ends a run even if a phone never finishes", () => {
  const ctx = ctxFor([1, 2], 1000);
  let s = jg.setup(players(2), ctx);
  s = jg.act(s, 1, { type: "go" }, ctx);
  s = jg.act(s, 1, { type: "leap", seg: 1, lane: 0, grabbed: true }, { ...ctx, now: 5000 });
  assert.ok(Math.abs(s.tickIn - (jg.RUN_LIMIT_MS - 4000)) < 2, "the timer keeps counting down across actions");
  s = jg.act(s, null, { type: "tick" }, ctx);
  assert.equal(s.phase, "results");
});

test("someone leaving mid-run doesn't hold up the results; play again resets", () => {
  let ctx = ctxFor([1, 2]);
  let s = jg.setup(players(2), ctx);
  s = jg.act(s, 1, { type: "go" }, ctx);
  s = play(s, 1, ctx, perfect);
  ctx = { ...ctx, connected: new Set([1]) };
  s = jg.act(s, null, { type: "presence" }, ctx);
  assert.equal(s.phase, "results");
  const seed = s.seed;
  s = jg.act(s, 1, { type: "again" }, ctx);
  assert.equal(s.phase, "ready");
  assert.notEqual(s.seed, seed, "a new course");
  assert.equal(s.team, 0);
  assert.equal(s.runs, 2);
});
