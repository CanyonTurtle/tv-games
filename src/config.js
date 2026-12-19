// Settings shared by every page. Override the signaling server with
// ?signal=wss://... (e.g. a local `wrangler dev` of mvpgc's server/signal),
// or ?signal=local to pair tabs of one browser without any server (tests).

// The mvpgc signaling server (mvpgc: server/signal, docs/design/online-server.md).
export const DEFAULT_SIGNAL = "wss://gc-sig.canyonturtle.org/v1";

// The server's protocol number (mvpgc RoomConnection.PROTOCOL).
export const PROTOCOL = 1;

// Sent to the server as the game "version": a room only pairs players with
// the same one, so a copy of mvpgc can never join a tv-games room (or the
// reverse), and a phone on a stale page is told to reload. Bump it when the
// messages between host and phones change.
export const VERSION = "tv-games-1";

export function signalUrl() {
  const fromQuery = new URLSearchParams(location.search).get("signal");
  return fromQuery || DEFAULT_SIGNAL;
}
