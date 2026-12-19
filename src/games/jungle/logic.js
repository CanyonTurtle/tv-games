// Jungle Swing's rules on the host (pure). Every phone plays the same course
// (track.js) in its own first-person view, on its own clock; the host keeps
// the team's score from what each phone reports per vine.
//
// Phases:
//   ready    "hold your phone up and tap when ready"; starts when everyone
//            here is ready (or someone taps Go)
//   run      phones play; each reports every leap
//   results  team bananas, best combos; play again or go to the lobby
//
// Actions from phones:
//   {type:"ready"}  {type:"go"}  {type:"leap", seg, lane, grabbed, bounce?}
//   {type:"done"}   {type:"again"}  {type:"lobby"}
// From the hub: {type:"presence"}, {type:"tick"} (the run's time limit).

import { makeTrack, outcome, SEGMENTS, SWING, FLY, speedAt } from "./track.js";

// The longest a run can take, with falls, and some slack for slow phones
export const RUN_LIMIT_MS = Math.round(
  Array.from({ length: SEGMENTS }, (_, k) => (SWING + FLY) / speedAt(k)).reduce((a, b) => a + b, 0) * 1000 + 25000,
);
// Bonus (per player) when every player still running grabs the same vine cleanly
export const TEAM_BONUS = 1;
const COMBO_EVERY = 5;

export function setup(players, ctx) {
  return newRun(
    {
      players: players.map((p) => ({ id: p.id, name: p.name, color: p.color })),
      runs: 0,
    },
    ctx,
  );
}

function newRun(base, ctx) {
  const seed = Math.floor(ctx.rng() * 2 ** 31);
  const s = {
    ...base,
    phase: "ready",
    seed,
    runs: (base.runs || 0) + 1,
    ready: {},
    progress: {},
    team: 0,
    teamSwings: 0,
    lastTeamSwing: -1,
    tickIn: 0,
  };
  for (const p of s.players) {
    s.progress[p.id] = { seg: 0, bananas: 0, combo: 0, best: 0, falls: 0, done: false, leaps: {} };
  }
  return s;
}

const trackCache = new Map();
export function trackOf(s) {
  if (!trackCache.has(s.seed)) {
    if (trackCache.size > 8) trackCache.clear();
    trackCache.set(s.seed, makeTrack(s.seed));
  }
  return trackCache.get(s.seed);
}

export function act(prev, pid, action, ctx) {
  const s = structuredClone(prev);
  s.tickIn = 0;
  const a = action || {};
  if (a.type === "lobby") return { ...s, toLobby: true };
  if (s.phase === "ready") {
    if (a.type === "ready" && s.progress[pid]) s.ready[pid] = true;
    if (a.type === "go" && s.progress[pid]) return startRun(s, ctx);
    const here = s.players.filter((p) => ctx.connected.has(p.id));
    if (here.length && here.every((p) => s.ready[p.id])) return startRun(s, ctx);
    return s;
  }
  if (s.phase === "run") {
    if (a.type === "leap" && s.progress[pid]) leap(s, pid, a, ctx);
    if (a.type === "done" && s.progress[pid]) s.progress[pid].done = true;
    if (a.type === "tick" || ctx.now >= s.endsAt) return finish(s);
    const here = s.players.filter((p) => ctx.connected.has(p.id));
    if (here.every((p) => s.progress[p.id].done)) return finish(s);
    // (any action cancels the hub's timer, so ask again for what's left)
    s.tickIn = Math.max(1, s.endsAt - ctx.now);
    return s;
  }
  if (s.phase === "results" && a.type === "again") return newRun(s, ctx);
  return s;
}

function startRun(s, ctx) {
  s.phase = "run";
  s.endsAt = ctx.now + RUN_LIMIT_MS;
  s.tickIn = RUN_LIMIT_MS;
  return s;
}

function leap(s, pid, a, ctx) {
  const p = s.progress[pid];
  const seg = Math.floor(a.seg);
  // Each leap once, in order (a phone that skipped ahead after a fall is fine)
  if (!(seg >= 1 && seg <= SEGMENTS) || seg <= p.seg) return;
  const lane = Math.max(-1, Math.min(1, Math.round(a.lane) || 0));
  const out = outcome(trackOf(s), seg, lane, !!a.grabbed, !!a.bounce);
  p.seg = seg;
  p.bananas += out.bananas;
  s.team += out.bananas;
  if (out.clean) {
    p.combo += 1;
    p.best = Math.max(p.best, p.combo);
    if (p.combo % COMBO_EVERY === 0) {
      p.bananas += 1;
      s.team += 1;
    }
  } else {
    if (!out.held) p.falls += 1;
    p.combo = 0;
  }
  p.leaps[seg] = out.clean ? 1 : 0;
  // A team swing: everyone still playing has grabbed this vine cleanly
  const playing = s.players.filter((q) => ctx.connected.has(q.id) && !s.progress[q.id].done);
  if (
    playing.length > 1 &&
    seg > s.lastTeamSwing &&
    playing.every((q) => s.progress[q.id].leaps[seg] === 1)
  ) {
    s.lastTeamSwing = seg;
    s.teamSwings += 1;
    s.team += TEAM_BONUS * playing.length;
  }
  // Old leaps aren't needed once everyone is past them
  const behind = Math.min(...s.players.map((q) => s.progress[q.id].seg));
  for (const q of s.players) for (const k of Object.keys(s.progress[q.id].leaps)) if (+k < behind - 1) delete s.progress[q.id].leaps[k];
}

function finish(s) {
  s.phase = "results";
  s.tickIn = 0;
  return s;
}
