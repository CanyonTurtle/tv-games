// Party Quest's rules, run on the host only (pure: no DOM, no network).
// Phases:
//   pick     each player chooses a hero from the 3 dealt to them
//   battle   heroes take turns in party order, then the monster acts
//   levelup  after a win: everyone picks a perk, then the next fight
//   defeat   everyone is knocked out: try again or back to the lobby
//
// Actions from phones:
//   {type:"pick", hero}            {type:"move", move, target?}
//   {type:"skip"}                  skip the turn of a player who left
//   {type:"perk", perk}            {type:"next"} (after level-up / defeat)
//   {type:"lobby"}                 back to the lobby
// From the hub: {type:"presence"} (someone came or went), {type:"tick"}
// (the timer the state asked for with `tickIn`: the monster's turn).

import { HEROES, HERO_KEYS, PERKS, monsterFor } from "./data.js";
import { shuffle } from "../../hub/rng.js";

export const MONSTER_DELAY = 1400;
const LOG_LINES = 7;

export function setup(players, ctx) {
  const s = {
    phase: "pick",
    players: players.map((p) => ({ id: p.id, name: p.name, color: p.color })),
    offers: {},
    heroes: {},
    fight: 1,
    round: 1,
    turn: null,
    monster: null,
    shield: 0,
    log: [],
    seq: 0,
    fx: null,
    perkOffers: {},
    perkPicked: {},
    tickIn: 0,
  };
  // Deal 3 each, without repeats while the 10 heroes last
  let deck = [];
  for (const p of s.players) {
    if (deck.length < 3) deck = deck.concat(shuffle(ctx.rng, HERO_KEYS).filter((k) => !deck.includes(k)));
    s.offers[p.id] = deck.splice(0, 3);
  }
  return s;
}

export function act(prev, pid, action, ctx) {
  const s = structuredClone(prev);
  s.tickIn = 0;
  s.fx = null;
  const a = action || {};
  if (a.type === "lobby") return { ...s, toLobby: true };
  if (a.type === "presence") return advance(s, ctx);
  switch (s.phase) {
    case "pick":
      if (a.type === "pick" && s.offers[pid]?.includes(a.hero) && !s.heroes[pid]) {
        s.heroes[pid] = newHero(a.hero);
        say(s, `${nameOf(s, pid)} is the ${HEROES[a.hero].name}!`);
      }
      return advance(s, ctx);
    case "battle":
      if (a.type === "tick" && s.turn === "monster") return monsterTurn(s, ctx);
      if (a.type === "move" && s.turn === pid) return heroMove(s, pid, a, ctx);
      if (a.type === "skip" && s.turn !== "monster" && s.turn !== pid && !ctx.connected.has(s.turn)) {
        say(s, `${nameOf(s, s.turn)} is away; skipping.`);
        return endHeroTurn(s, ctx);
      }
      return s;
    case "levelup":
      if (a.type === "perk" && s.perkOffers[pid]?.includes(a.perk) && !s.perkPicked[pid]) {
        applyPerk(s.heroes[pid], a.perk);
        s.perkPicked[pid] = a.perk;
      }
      if (a.type === "next") return nextFight(s, ctx);
      return advance(s, ctx);
    case "defeat":
      if (a.type === "next") return startFight(s, ctx, true);
      return s;
  }
  return s;
}

// Move on when everyone who's here has done their part.
function advance(s, ctx) {
  const here = s.players.filter((p) => ctx.connected.has(p.id));
  if (s.phase === "pick") {
    if (here.length && here.every((p) => s.heroes[p.id])) {
      // Anyone away gets the first hero they were dealt
      for (const p of s.players) if (!s.heroes[p.id]) s.heroes[p.id] = newHero(s.offers[p.id][0]);
      return startFight(s, ctx, false);
    }
  } else if (s.phase === "levelup") {
    if (here.length && here.every((p) => s.perkPicked[p.id])) return nextFight(s, ctx);
  }
  return s;
}

function newHero(key) {
  const h = HEROES[key];
  return {
    key, lvl: 1, maxHp: h.hp, hp: h.hp, cd: {}, block: 0, hype: false, charge: 0, taunt: false,
    perks: { hp: 0, dmg: 0, heal: 0, cdr: 0, start: 0 },
  };
}

function startFight(s, ctx, retry) {
  s.phase = "battle";
  s.monster = monsterFor(s.fight, s.players.length);
  s.round = 1;
  s.shield = 0;
  for (const p of s.players) {
    const h = s.heroes[p.id];
    h.hp = h.maxHp;
    h.cd = {};
    h.block = h.perks.start * 8;
    h.hype = false;
    h.charge = 0;
    h.taunt = false;
  }
  say(s, retry ? `Round two! The ${s.monster.name} is back.` : `A wild ${s.monster.name} appears!`, "big");
  s.turn = firstAlive(s, -1);
  return s;
}

function nextFight(s, ctx) {
  s.fight += 1;
  s.perkOffers = {};
  s.perkPicked = {};
  return startFight(s, ctx, false);
}

// --- Heroes -------------------------------------------------------------

export function moveOf(hero, moveId) {
  return HEROES[hero.key].moves.find((m) => m.id === moveId);
}

export function cooldownOf(hero, move) {
  const i = HEROES[hero.key].moves.indexOf(move);
  return i === 2 ? Math.max(1, move.cd - hero.perks.cdr) : move.cd;
}

export function needsTarget(move) {
  return move.ops.some((op) => op[op.length - 1] === "ally" && (op[0] === "heal" || op[0] === "hype"));
}

function heroMove(s, pid, a, ctx) {
  const h = s.heroes[pid];
  const move = moveOf(h, a.move);
  if (!move || h.hp <= 0 || (h.cd[move.id] || 0) > 0) return s;
  let target = pid;
  if (needsTarget(move)) {
    target = Number(a.target);
    if (!s.heroes[target] || s.heroes[target].hp <= 0) return s;
  }
  say(s, `${nameOf(s, pid)}: ${move.name}!`);
  runOps(s, pid, target, move.ops);
  // Rest counts down at the start of each of your turns, so cd 1 = every other turn
  if (cooldownOf(h, move) > 0) h.cd[move.id] = cooldownOf(h, move) + 1;
  if (s.monster.hp <= 0) return victory(s, ctx);
  return endHeroTurn(s, ctx);
}

function runOps(s, pid, target, ops) {
  const h = s.heroes[pid];
  const lvlScale = 1 + 0.15 * (h.lvl - 1);
  const healScale = lvlScale * (1 + 0.3 * h.perks.heal);
  const m = s.monster;
  const hit = (base) => {
    let n = base * lvlScale * (1 + 0.2 * h.perks.dmg);
    if (h.hype) n *= 1.5;
    if (m.mark > 0) n *= 1.3;
    n = Math.max(1, Math.round(n));
    m.hp = Math.max(0, m.hp - n);
    s.fx = { kind: "hit", on: "monster", n, seq: s.seq };
    say(s, `  ${m.name} takes ${n}.`);
    return n;
  };
  const healOne = (q, n) => {
    if (q.hp <= 0) return 0;
    const got = Math.min(q.maxHp - q.hp, n);
    q.hp += got;
    return got;
  };
  let dealt = false;
  for (const op of ops) {
    const [kind, x, y] = op;
    switch (kind) {
      case "dmg":
        hit(x);
        dealt = true;
        break;
      case "backstab":
        hit(m.mark > 0 ? x * 2 : x);
        dealt = true;
        break;
      case "laser":
        hit(x + y * h.charge);
        h.charge = 0;
        dealt = true;
        break;
      case "charge":
        h.charge = Math.min(5, h.charge + x);
        break;
      case "heal": {
        const n = Math.round(x * healScale);
        if (y === "all") {
          for (const q of Object.values(s.heroes)) healOne(q, n);
          say(s, `  Everyone heals ${n}.`);
        } else {
          const who = y === "self" ? pid : target;
          const got = healOne(s.heroes[who], n);
          say(s, `  ${nameOf(s, who)} heals ${got}.`);
        }
        s.fx = { kind: "heal", on: y === "all" ? "party" : y === "self" ? pid : target, seq: s.seq };
        break;
      }
      case "revive": {
        const n = Math.round(x * healScale);
        for (const p of s.players) {
          const q = s.heroes[p.id];
          if (q.hp <= 0) {
            q.hp = Math.min(q.maxHp, n);
            say(s, `  ${p.name} is back up!`, "good");
          }
        }
        break;
      }
      case "block": {
        const who = y === "self" ? pid : target;
        s.heroes[who].block += Math.round(x * healScale);
        break;
      }
      case "shield":
        s.shield = Math.max(s.shield, x);
        say(s, "  The party braces.");
        break;
      case "taunt":
        for (const q of Object.values(s.heroes)) q.taunt = false;
        h.taunt = true;
        say(s, `  ${m.name} glares at ${nameOf(s, pid)}.`);
        break;
      case "hype":
        if (x === "all") for (const q of Object.values(s.heroes)) q.hype = q.hp > 0;
        else s.heroes[target].hype = true;
        say(s, x === "all" ? "  Everyone's fired up!" : `  ${nameOf(s, target)} is fired up!`);
        break;
      case "poison":
        m.poison = { n: Math.round(x * lvlScale), turns: Math.max(y, m.poison?.turns || 0) };
        say(s, `  ${m.name} is burning.`);
        break;
      case "weak":
        m.weak = { pct: Math.max(x, m.weak?.pct || 0), turns: Math.max(y, m.weak?.turns || 0) };
        say(s, `  ${m.name} is weakened.`);
        break;
      case "mark":
        m.mark = Math.max(m.mark, x);
        say(s, `  ${m.name} is marked.`);
        break;
      case "stun":
        m.stun = true;
        m.windup = false; // a stunned monster loses what it was winding up
        say(s, `  ${m.name} is dazed!`);
        break;
    }
  }
  if (dealt) h.hype = false;
}

function endHeroTurn(s, ctx) {
  const i = s.players.findIndex((p) => p.id === s.turn);
  const next = firstAlive(s, i);
  if (next === null) {
    s.turn = "monster";
    s.tickIn = MONSTER_DELAY;
  } else {
    s.turn = next;
    tickCooldowns(s.heroes[next]);
  }
  return s;
}

// The first living hero after index `after` in party order, this round.
function firstAlive(s, after) {
  for (let i = after + 1; i < s.players.length; i++) {
    if (s.heroes[s.players[i].id].hp > 0) return s.players[i].id;
  }
  return null;
}

function tickCooldowns(h) {
  for (const k of Object.keys(h.cd)) if (h.cd[k] > 0) h.cd[k] -= 1;
}

// --- The monster -------------------------------------------------------

// What the monster will do next (shown on the TV so the party can plan).
export function intentOf(m) {
  if (m.stun) return { kind: "stun", name: "Dazed" };
  const [kind, name, mult] = m.moves[m.step % m.moves.length];
  return { kind, name, mult };
}

function monsterTurn(s, ctx) {
  const m = s.monster;
  if (m.poison && m.poison.turns > 0) {
    m.hp = Math.max(0, m.hp - m.poison.n);
    say(s, `${m.name} burns for ${m.poison.n}.`);
    m.poison.turns -= 1;
    if (m.hp <= 0) return victory(s, ctx);
  }
  if (m.stun) {
    say(s, `${m.name} is dazed and does nothing.`);
    m.stun = false;
  } else {
    const [kind, name, mult = 1] = m.moves[m.step % m.moves.length];
    m.step += 1;
    let atk = m.atk * (m.windup ? 2 : 1);
    if (m.weak && m.weak.turns > 0) atk *= 1 - m.weak.pct;
    if (kind === "windup") {
      m.windup = true;
      say(s, `${m.name} ${name}`, "warn");
    } else {
      m.windup = false;
      say(s, `${m.name}: ${name}!`, "bad");
      const living = s.players.filter((p) => s.heroes[p.id].hp > 0).map((p) => p.id);
      if (kind === "all") {
        for (const id of living) hurt(s, id, atk * mult);
        s.fx = { kind: "hurt", on: "party", seq: s.seq };
      } else {
        const tank = living.find((id) => s.heroes[id].taunt);
        const id = tank ?? living[Math.floor(ctx.rng() * living.length)];
        const n = hurt(s, id, atk);
        s.fx = { kind: "hurt", on: id, seq: s.seq };
        if (kind === "drain") {
          const back = Math.round(n / 2);
          m.hp = Math.min(m.maxHp, m.hp + back);
          if (back) say(s, `  ${m.name} drinks up ${back} HP.`);
        }
      }
    }
  }
  // End of the monster's turn: effects wear off
  if (m.weak) m.weak.turns -= 1;
  if (m.weak && m.weak.turns <= 0) m.weak = null;
  if (m.mark > 0) m.mark -= 1;
  if (m.poison && m.poison.turns <= 0) m.poison = null;
  s.shield = 0;
  for (const h of Object.values(s.heroes)) {
    h.block = 0;
    h.taunt = false;
  }
  if (Object.values(s.heroes).every((h) => h.hp <= 0)) {
    s.phase = "defeat";
    s.turn = null;
    say(s, "The party has fallen…", "big");
    return s;
  }
  s.round += 1;
  s.turn = firstAlive(s, -1);
  tickCooldowns(s.heroes[s.turn]);
  return s;
}

function hurt(s, id, raw) {
  const h = s.heroes[id];
  let n = Math.round(raw * (1 - s.shield));
  const blocked = Math.min(h.block, n);
  h.block -= blocked;
  n -= blocked;
  h.hp = Math.max(0, h.hp - n);
  say(s, `  ${nameOf(s, id)} takes ${n}${blocked ? ` (blocked ${blocked})` : ""}.`);
  if (h.hp <= 0) say(s, `  ${nameOf(s, id)} is knocked out!`, "bad");
  return n;
}

// --- Winning and levelling up -------------------------------------------

function victory(s, ctx) {
  s.phase = "levelup";
  s.turn = null;
  say(s, `The ${s.monster.name} is defeated!`, "big");
  for (const p of s.players) {
    const h = s.heroes[p.id];
    h.lvl += 1;
    h.maxHp += HEROES[h.key].growth;
    h.hp = h.maxHp;
    s.perkOffers[p.id] = shuffle(ctx.rng, PERKS.map((k) => k.id)).slice(0, 3);
  }
  say(s, "Everyone levels up!", "good");
  return advance(s, ctx);
}

function applyPerk(h, perk) {
  h.perks[perk] += 1;
  if (perk === "hp") {
    h.maxHp += 8;
    h.hp = h.maxHp;
  }
}

// --- Helpers -------------------------------------------------------------

export function nameOf(s, pid) {
  return s.players.find((p) => p.id === pid)?.name ?? "Someone";
}

function say(s, text, kind = "") {
  s.seq += 1;
  s.log.push({ text, kind, seq: s.seq });
  if (s.log.length > LOG_LINES) s.log.splice(0, s.log.length - LOG_LINES);
}
