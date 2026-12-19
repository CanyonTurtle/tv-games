# Adding a game

Every game shares the hub: players join once, sit in the lobby, vote, play,
and come back to the lobby. A game is only rules and drawing; it never
touches the network.

## 1. Make `src/games/<id>/index.js`

```js
import { setup, act } from "./logic.js";

export default {
  id: "my_game",          // unique, also the folder name
  name: "My Game",
  emoji: "🎲",
  blurb: "One line for the vote screen.",
  minPlayers: 2,
  maxPlayers: 8,
  setup,                   // (players, ctx) -> state
  act,                     // (state, playerId, action, ctx) -> new state
  views: () => import("./views.js"),   // { tv(root, state, vctx), phone(root, state, vctx) }
};
```

and add it to `src/games/registry.js`.

## 2. Rules (`logic.js`): host only, pure

- `setup(players, ctx)`: `players` is `[{id, name, color}]`, the players in
  the lobby when the vote ended. Return the starting state.
- `act(state, playerId, action, ctx)`: return the next state (copy it,
  `structuredClone`, don't change the old one). `action` is whatever your
  phone view sent. `playerId` is `null` for events from the hub:
  - `{type: "presence"}`: someone left or came back (`ctx.connected` is the
    set of player ids still here). Don't wait for people who left.
  - `{type: "tick"}`: the timer you asked for. Put `tickIn: ms` in a
    returned state and the hub sends a tick after that long (any action
    cancels it). Party Quest uses it for the monster's turn.
- Return a state with `toLobby: true` to end the game.
- `ctx.rng()` is the hub's seeded random number generator; use it (not
  `Math.random`) so tests can replay a game. `ctx.now` is the time (ms)
  instead of `Date.now()`, for the same reason.
- The whole state goes to every phone, so keep it small, plain JSON (no
  Maps, Sets or functions), and don't put secrets in it. A game with hidden
  hands would need per-player views; the hub doesn't have those yet.

## 3. Drawing (`views.js`): every device

- `tv(root, state, {players})`: the shared screen. Redrawn from scratch on
  every change. The hub keeps a corner for the join code.
- `phone(root, state, {me, players, send})`: one player's controls.
  `send(action)` goes to your `act`. `players` carries `connected` and
  `color` for everyone.
- `h()` and `draw()` from `src/ui/dom.js` build the DOM. Styles go in
  `styles.css` under a prefix for your game (Party Quest uses `.pq-`).
- Views redraw on every state change, so anything a player is in the middle
  of choosing (a target, an open panel) lives in a module variable.

## 4. Test it

- Rules: a `node:test` file in `tests/` that plays whole games with bots
  (see `tests/party_quest.test.js`).
- Everything together: `python3 tests/e2e.py` (or copy it for your game).
- By hand: `python3 -m http.server`, open `/?tv&signal=local` in one tab and
  the join link in others (add `&as=2`, `&as=3` to give each tab its own
  identity).
