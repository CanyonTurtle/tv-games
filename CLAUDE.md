# TV Games

Family party games: the TV hosts, phones are controllers. Plain ES modules,
no build step and no dependencies (open `index.html` from any static
server). Deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Layout

- `index.html`, `styles.css`, `src/app.js`: one page for both roles
  (`?tv` hosts, `?join=CODE` is a phone, nothing: a landing page).
  `?signal=local` pairs tabs without a server; `?as=NAME` gives a tab its
  own stored identity (testing several phones in one browser).
- `src/net/`: `signal.js` (the mvpgc signaling protocol over a WebSocket,
  or the BroadcastChannel stand-in), `peer_link.js` (one RTCPeerConnection +
  data channel), `room_connection.js` (port of mvpgc's
  `core/net/room_connection.gd`: direct, then TURN), `hub_net.js` (the TV
  keeps one room open at a time and opens a new one after each join;
  heartbeats).
- `src/hub/hub.js`: the lobby, host-authoritative, pure (runs in node).
  Seats survive disconnects by token. Votes; the most-voted game starts when
  everyone here has voted or someone presses Start.
- `src/hub/views.js`: landing, join, lobby on TV and phone; frames the
  running game's views.
- `src/games/<id>/`: one folder per game, listed in `src/games/registry.js`.
  Contract in `docs/adding-a-game.md`.
- `src/ui/`: `dom.js` (`h()`, `draw()`, `bar()`), `qr.js` (a QR encoder;
  checked against OpenCV's decoder).

## Rules for changes

- Game rules stay pure (no DOM, no timers, no `Math.random`: use `ctx.rng`)
  so `node --test` can play them. Timers go through `tickIn`.
- Messages between TV and phones changed in a way old pages can't read?
  Bump `VERSION` in `src/config.js` (the signaling server refuses to pair
  different versions, so a stale phone is told instead of breaking).
- The signaling server belongs to mvpgc (`server/signal/`); don't assume
  anything it doesn't do (one host + one joiner per room, protocol 1).
- Run `npm test` and `python3 tests/e2e.py` before pushing.
