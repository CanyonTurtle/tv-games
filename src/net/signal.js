// A connection to the signaling server: JSON messages both ways.
// Two kinds with one interface:
//   - WebSocketSignal: mvpgc's Cloudflare Worker (the real thing)
//   - LocalSignal: the same protocol over a BroadcastChannel, so tabs of one
//     browser can pair with no server at all (tests, trying it on a laptop)
//
// Interface: onmessage(msg), onclose(reason), send(msg), close(), wasOpen
//
// Server protocol (mvpgc server/signal/src/room.js):
//   GET /v1/host?proto=1&version=V       -> {t:"room", code}
//   GET /v1/join/CODE?proto=1&version=V  -> {t:"joined", ice_servers} to both
//   {t:"signal", data} both ways (passed on unchanged)
//   {t:"need_turn"} -> {t:"turn", ice_servers} to both
//   {t:"peer_left"}, {t:"error", reason}

import { PROTOCOL, VERSION } from "../config.js";

export function openSignal(baseUrl, joinCode = "") {
  if (baseUrl === "local") return new LocalSignal(joinCode);
  return new WebSocketSignal(baseUrl, joinCode);
}

class WebSocketSignal {
  constructor(baseUrl, joinCode) {
    const path = joinCode ? `join/${encodeURIComponent(joinCode)}` : "host";
    const url = `${baseUrl}/${path}?proto=${PROTOCOL}&version=${encodeURIComponent(VERSION)}`;
    this.onmessage = () => {};
    this.onclose = () => {};
    this.wasOpen = false;
    this._done = false;
    try {
      this.ws = new WebSocket(url);
    } catch {
      queueMicrotask(() => this._closed(""));
      return;
    }
    this.ws.onopen = () => (this.wasOpen = true);
    this.ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onmessage(msg);
    };
    this.ws.onclose = (e) => this._closed(e.reason || "");
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this._done = true;
    try {
      this.ws?.close();
    } catch {}
  }

  _closed(reason) {
    if (this._done) return;
    this._done = true;
    this.onclose(reason);
  }
}

// --- Local stand-in -------------------------------------------------------

const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const DIGITS = "23456789";

function newCode() {
  const pick = (set, n) => Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]).join("");
  return `${pick(LETTERS, 4)}-${pick(DIGITS, 2)}`;
}

// Plays the server's part too: the hosting tab is the "room". Messages on
// the channel carry `to` ("host" or "join") so each side hears only its own.
class LocalSignal {
  constructor(joinCode) {
    this.onmessage = () => {};
    this.onclose = () => {};
    this.wasOpen = true;
    this._done = false;
    this.role = joinCode ? "join" : "host";
    this.code = joinCode ? joinCode.toUpperCase() : newCode();
    this.ch = new BroadcastChannel(`tvg-local-${this.code}`);
    this.ch.onmessage = (e) => this._receive(e.data);
    if (this.role === "host") {
      this.paired = false;
      queueMicrotask(() => this._emit({ t: "room", code: this.code }));
    } else {
      this.ch.postMessage({ to: "host", t: "knock" });
      this._noHost = setTimeout(
        () => this._fail("There's no game with that code. Check the code on the TV."),
        1500,
      );
    }
  }

  _receive(m) {
    if (this._done || m.to !== this.role) return;
    if (this.role === "host" && m.t === "knock") {
      if (this.paired) {
        this.ch.postMessage({ to: "join", t: "error", reason: "That room already has its player. Use the new code on the TV." });
        return;
      }
      this.paired = true;
      this.ch.postMessage({ to: "join", t: "joined", ice_servers: [] });
      this._emit({ t: "joined", ice_servers: [] });
      return;
    }
    if (m.t === "joined") clearTimeout(this._noHost);
    if (m.t === "error") return this._fail(m.reason);
    if (m.t === "need_turn") {
      // No relay locally: an empty list, as the real server sends when TURN is off
      this.ch.postMessage({ to: "join", t: "turn", ice_servers: [] });
      this._emit({ t: "turn", ice_servers: [] });
      return;
    }
    if (m.t === "bye") return this._emit({ t: "peer_left" });
    const { to, ...msg } = m;
    this._emit(msg);
  }

  _emit(msg) {
    if (!this._done) this.onmessage(msg);
  }

  send(msg) {
    if (this._done) return;
    const other = this.role === "host" ? "join" : "host";
    this.ch.postMessage({ ...msg, to: other });
  }

  close() {
    if (this._done) return;
    this.ch.postMessage({ to: this.role === "host" ? "join" : "host", t: "bye" });
    this._done = true;
    clearTimeout(this._noHost);
    setTimeout(() => this.ch.close(), 50);
  }

  _fail(reason) {
    if (this._done) return;
    this._done = true;
    clearTimeout(this._noHost);
    this.ch.close();
    this.onclose(reason);
  }
}
