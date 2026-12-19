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
  hosts one party room, protocol 2, and runs a RoomConnection per joiner
  over it; falls back to a pair room per phone on an older server;
  heartbeats).
- `src/hub/hub.js`: the lobby, host-authoritative, pure (runs in node).
  Seats survive disconnects by token. Votes; the most-voted game starts when
  everyone here has voted or someone presses Start.
- `src/hub/views.js`: landing, join, lobby on TV and phone; frames the
  running game's views.
- `src/games/<id>/`: one folder per game, listed in `src/games/registry.js`.
  Contract in `docs/adding-a-game.md`.
- Cache busting: `scripts/build_site.sh` (the Pages workflow) puts each
  build's code under `v/<short sha>/`, keeps the last 8 builds there, stamps
  `<meta name="build">` into index.html and writes `version.json`.
  `src/update.js` polls it: phones reload onto a new build at once (they
  rejoin their seat); the TV waits until no phone has been connected for a
  minute. So use relative imports only, and load code up front (a page open
  across deploys must not need files the newest deploy dropped).
- Jungle Swing (`src/games/jungle/`) draws 3D with its own small WebGL
  renderer (`gl.js`: flat-shaded triangles, fog; `world.js` builds the
  jungle from the course in `track.js`, which host and phones share). Each
  phone runs `run.js` on its own clock and reports each leap; the host
  scores them with the same `outcome()`. `?jungle_speed=3` runs it faster
  and `window.__jungle.autoplay = true` plays it (tests).
- `src/ui/`: `dom.js` (`h()`, `draw()`, `bar()`), `qr.js` (a QR encoder;
  checked against OpenCV's decoder).

## Rules for changes

- Game rules stay pure (no DOM, no timers, no `Math.random`: use `ctx.rng`)
  so `node --test` can play them. Timers go through `tickIn`.
- Messages between TV and phones changed in a way old pages can't read?
  Bump `VERSION` in `src/config.js` (the signaling server refuses to pair
  different versions, so a stale phone is told instead of breaking).
- The signaling server belongs to mvpgc (`server/signal/`; party rooms in
  `docs/design/online-server.md`). Keep the protocol-1 fallback working.
- Run `npm test`, `python3 tests/e2e.py` and `python3 tests/update_test.py`
  before pushing.
