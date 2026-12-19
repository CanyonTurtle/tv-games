// The shared lobby, run on the host only (it is authoritative). No DOM and
// no network here, so it runs under node for tests: the host page feeds it
// connections and messages, and broadcasts `publicState()` after each change.
//
// Flow: players join the lobby -> vote for a game -> the most-voted game
// starts (when every connected player has voted, or someone presses Start)
// -> the game runs -> it asks to go back to the lobby -> vote again.
//
// Messages from a phone (`handle`):
//   {t:"rename", name}           {t:"vote", game}        {t:"start"}
//   {t:"act", action}            (to the running game)
//   {t:"lobby"}                  leave the running game for the lobby
//   {t:"forget", id}             drop a player who left (lobby only)
//
// A game module (src/games/*/index.js, contract in docs/adding-a-game.md):
//   { id, name, emoji, blurb, minPlayers, maxPlayers,
//     setup(players, ctx) -> state,
//     act(state, playerId, action, ctx) -> state   (playerId null: a hub event)
//     tv(root, view), phone(root, view) }        (drawing, browser only)
// ctx = { rng, connected: Set of player ids, now: ms (Date.now) }. A game returns a state with
// `toLobby: true` to hand back to the lobby.

import { makeRng } from "./rng.js";

export const COLORS = ["#ff6b6b", "#4dabf7", "#51cf66", "#fcc419", "#cc5de8", "#ff922b", "#20c997", "#f06595"];
export const MAX_PLAYERS = 8;

export class Hub {
  constructor(games, seed = Date.now()) {
    this.games = new Map(games.map((g) => [g.id, g]));
    this.rng = makeRng(seed);
    this.players = []; // {id, token, name, color, connected}
    this.nextId = 1;
    this.phase = "lobby"; // lobby | game
    this.votes = {}; // player id -> game id
    this.gameId = null;
    this.game = null; // the running game's state
    this.code = null; // the join code the TV shows
    this.codeProblem = null;
    this.onchange = () => {};
    // Run games' timers (tests turn this off and send ticks themselves)
    this.autoTick = true;
  }

  // A phone said hello. Returns its player id, or an error string.
  connect(token, name) {
    let p = token && this.players.find((q) => q.token === token);
    if (p) {
      p.connected = true;
      if (name) p.name = cleanName(name);
    } else {
      if (this.players.length >= MAX_PLAYERS) {
        // Make room by forgetting someone who left, if anyone did
        const gone = this.players.findIndex((q) => !q.connected && !this.inGame(q.id));
        if (gone < 0) return { error: `The party is full (${MAX_PLAYERS} players).` };
        this.players.splice(gone, 1);
      }
      const used = new Set(this.players.map((q) => q.color));
      p = {
        id: this.nextId++,
        token: token || `t${Math.floor(this.rng() * 1e9)}`,
        name: cleanName(name) || `Player ${this.nextId - 1}`,
        color: COLORS.find((c) => !used.has(c)) || COLORS[this.players.length % COLORS.length],
        connected: true,
      };
      this.players.push(p);
    }
    this.presence();
    return { id: p.id, token: p.token };
  }

  disconnect(id) {
    const p = this.player(id);
    if (!p) return;
    // Their seat (name, colour) waits for them: phones lock and reload a lot
    p.connected = false;
    delete this.votes[id];
    this.presence();
  }

  handle(id, msg) {
    const p = this.player(id);
    if (!p || !msg) return;
    switch (msg.t) {
      case "rename":
        p.name = cleanName(msg.name) || p.name;
        break;
      case "vote":
        if (this.phase !== "lobby" || !this.games.has(msg.game)) return;
        if (this.votes[id] === msg.game) delete this.votes[id];
        else this.votes[id] = msg.game;
        this.maybeStart(false);
        break;
      case "start":
        if (this.phase === "lobby") this.maybeStart(true);
        break;
      case "forget": {
        // Remove a player who left (only from the lobby, never someone here)
        const q = this.player(msg.id);
        if (this.phase !== "lobby" || !q || q.connected) return;
        this.players = this.players.filter((r) => r !== q);
        break;
      }
      case "act":
        if (this.phase !== "game" || !this.inGame(id)) return;
        this.runGame(id, msg.action);
        return; // runGame reports the change
      case "lobby":
        if (this.phase === "game") this.toLobby();
        break;
      default:
        return;
    }
    this.changed();
  }

  // Who'd play if the game started now, and whether it can.
  lobbyInfo() {
    const here = this.players.filter((p) => p.connected);
    const tally = {};
    for (const p of here) if (this.votes[p.id]) tally[this.votes[p.id]] = (tally[this.votes[p.id]] || 0) + 1;
    const best = Math.max(0, ...Object.values(tally));
    const leaders = Object.keys(tally).filter((g) => tally[g] === best);
    const allVoted = here.length > 0 && here.every((p) => this.votes[p.id]);
    return { here, tally, leaders, allVoted };
  }

  maybeStart(force) {
    const { here, leaders, allVoted } = this.lobbyInfo();
    if (!leaders.length || !(allVoted || force)) return;
    // A tie is settled by a coin flip
    const pick = leaders[Math.floor(this.rng() * leaders.length)];
    const game = this.games.get(pick);
    if (here.length < game.minPlayers || here.length > game.maxPlayers) return;
    this.phase = "game";
    this.gameId = pick;
    this.roster = here.map((p) => p.id);
    this.votes = {};
    this.game = game.setup(
      here.map((p) => ({ id: p.id, name: p.name, color: p.color })),
      this.ctx(),
    );
  }

  runGame(playerId, action) {
    const game = this.games.get(this.gameId);
    clearTimeout(this._tick);
    try {
      this.game = game.act(this.game, playerId, action, this.ctx());
    } catch (err) {
      console.error(`${this.gameId}: action failed`, action, err);
      return;
    }
    if (this.game && this.game.toLobby) this.toLobby();
    // A game asks for a timer with `tickIn` (ms): {type:"tick"} comes then
    else if (this.game && this.game.tickIn > 0 && this.autoTick) {
      this._tick = setTimeout(() => this.phase === "game" && this.runGame(null, { type: "tick" }), this.game.tickIn);
    }
    this.changed();
  }

  toLobby() {
    this.phase = "lobby";
    this.gameId = null;
    this.game = null;
    this.roster = [];
    this.votes = {};
  }

  // Tell the running game who's here (it may skip someone's turn).
  presence() {
    if (this.phase === "game") return this.runGame(null, { type: "presence" });
    // Whoever left may have been the last one yet to vote
    this.maybeStart(false);
    if (this.phase === "game") return this.runGame(null, { type: "presence" });
    this.changed();
  }

  setCode(code, problem = null) {
    this.code = code;
    this.codeProblem = problem;
    this.changed();
  }

  inGame(id) {
    return this.phase === "game" && (this.roster || []).includes(id);
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  ctx() {
    return {
      rng: this.rng,
      connected: new Set(this.players.filter((p) => p.connected).map((p) => p.id)),
      now: Date.now(),
    };
  }

  changed() {
    this.onchange(this.publicState());
  }

  // Everything the TV and phones draw from (no tokens).
  publicState() {
    const { tally } = this.lobbyInfo();
    return {
      phase: this.phase,
      code: this.code,
      codeProblem: this.codeProblem,
      players: this.players.map(({ token, ...p }) => p),
      votes: this.votes,
      tally,
      games: [...this.games.values()].map((g) => ({
        id: g.id,
        name: g.name,
        emoji: g.emoji,
        blurb: g.blurb,
        minPlayers: g.minPlayers,
        maxPlayers: g.maxPlayers,
      })),
      gameId: this.gameId,
      roster: this.roster || [],
      game: this.game,
    };
  }
}

export function cleanName(name) {
  return String(name ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 16);
}
