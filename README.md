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

- **🐒 Jungle Swing**: a first-person 3D swing through the jungle, on each
  phone. Swipe to aim at the left, middle or right vine, tap to grab it as
  it glows, and fly through the bananas between vines. Red, thorny vines
  and gaps drop you onto a bouncy flower (your combo resets). Everyone
  plays the same course; the TV shows the race and the team's bananas, with
  a bonus whenever everybody grabs the same vine cleanly.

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
  `tv-games-2`, so tv-games and mvpgc rooms never mix.
- The TV opens a **party room** (the server's protocol 2: one host, many
  joiners), so one code works all evening. A phone that drops (locked
  screen, reload) joins the same code again and keeps its seat (it remembers
  a token). On a server from before party rooms, the TV falls back to a
  room per phone, showing a new code each time one joins.
- **Shared lobby:** `src/hub/` (lobby, votes, running a game) and
  `src/net/` (signaling, WebRTC, heartbeats) are shared by every game.

## Running it locally

```sh
python3 -m http.server 8000
```

- `http://localhost:8000/?tv`: host (uses the real signaling server)
- add `&signal=local` to pair tabs of one browser without any server, e.g.
  `/?tv&signal=local` and then the join link with `&as=2` per extra tab
  (`local-old`: a server without party rooms; `local-nodirect`: every direct
  connection fails, so the relay path runs)
- `&signal=ws://localhost:8787/v1`: a local `wrangler dev` of mvpgc's server

## Tests

```sh
npm test                  # lobby and game rules (node:test)
python3 tests/e2e.py      # TV + phones in headless Chrome over real WebRTC
python3 tests/update_test.py  # a new deploy reaches open pages
```

## Things to know

- **Limits:** a room nobody joins closes after 10 minutes (the TV then
  offers a new code), and the server allows 10 new rooms an hour from one
  address. With party rooms that's one room an evening; with the per-phone
  fallback every join uses one.
- **Updates:** a new deploy reaches open pages by itself: phones reload
  within a minute and rejoin their seat; the TV shows a note and reloads
  once nobody has been connected for a minute.
- Phones try to stay awake while playing (the Wake Lock API, where the
  browser has it).
