# 📺 TV Games

One-off party games for the family. One screen everyone watches (the TV),
and everyone's phone is their controller. No installs: it's a web page.

**Play:** open the page on the TV (a laptop plugged into it, a smart TV
browser, a Chromecast tab) and choose **Host on this screen**. Everyone
scans the QR code, or goes to the address and types the code. Vote for a
game; it starts when everyone has voted.

## Games

- **⚔️ Party Quest**: each player is dealt 3 of 10 heroes and picks one.
  The party fights a monster together, taking turns with their moves (the
  TV shows what it'll do next), then everyone levels up and picks a perk
  for a tougher fight. Healers bring back knocked-out friends.

Adding one: [docs/adding-a-game.md](docs/adding-a-game.md).

## How it works

- **The TV is the server.** It runs the lobby and the game rules; phones send
  button presses and draw what the TV sends back. Phones talk to the TV over
  WebRTC data channels, peer to peer.
- **Matchmaking piggybacks on mvpgc's signaling server**
  (`wss://gc-sig.canyonturtle.org/v1`, the Cloudflare Worker in
  mvpgc's `server/signal/`). It introduces two browsers by a room code,
  tries a direct connection (STUN), and hands out TURN relay credentials if
  that fails. It never sees game traffic. We send the version
  `tv-games-1`, so tv-games and mvpgc rooms never mix.
- That server pairs exactly two players per room, so the TV keeps one room
  open at a time: each time a phone joins, the TV opens a new room and shows
  the new code. A phone that drops (locked screen, reload) joins again with
  the current code and keeps its seat (it remembers a token).
- **Shared lobby:** `src/hub/` (lobby, votes, running a game) and
  `src/net/` (signaling, WebRTC, heartbeats) are shared by every game.

## Running it locally

```sh
python3 -m http.server 8000
```

- `http://localhost:8000/?tv`: host (uses the real signaling server)
- add `&signal=local` to pair tabs of one browser without any server, e.g.
  `/?tv&signal=local` and then the join link with `&as=2` per extra tab
- `&signal=ws://localhost:8787/v1`: a local `wrangler dev` of mvpgc's server

## Tests

```sh
npm test                  # lobby and game rules (node:test)
python3 tests/e2e.py      # TV + phones in headless Chrome over real WebRTC
```

## Things to know

- **Room limit:** the signaling server allows 10 new rooms per hour from
  one address (`ROOMS_PER_HOUR` in mvpgc's `server/signal/src/settings.js`).
  Each phone joining uses one room, and a room nobody joins expires after
  10 minutes, so a big family evening with lots of rejoins could hit it. The
  TV then shows the server's message and a button for a new code; raise the
  limit there if it bites.
- Phones try to stay awake while playing (the Wake Lock API, where the
  browser has it).
