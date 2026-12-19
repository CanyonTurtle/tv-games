// A connection to the signaling server: JSON messages both ways.
// Two kinds with one interface:
//   - WebSocketSignal: mvpgc's Cloudflare Worker (the real thing)
//   - LocalSignal: the same protocol over a BroadcastChannel, so tabs of one
//     browser can pair with no server at all (tests, trying it on a laptop)
//
// Interface: onmessage(msg), onclose(reason), send(msg), close(), wasOpen
//
// Server protocol (mvpgc server/signal/src/room.js; docs/design/online-server.md):
//   GET /v1/host?proto=P&version=V       -> {t:"room", code}
//   GET /v1/join/CODE?proto=P&version=V  -> {t:"joined", ice_servers} to both
//   {t:"signal", data} both ways (passed on unchanged)
//   {t:"need_turn"} -> {t:"turn", ice_servers} to both
//   {t:"peer_left"}, {t:"error", reason}
// proto 2 (party rooms: one host, many joiners) adds a peer number:
//   {t:"joined", peer}, host sends {t:"signal", to, data} and gets
//   {t:"signal", from, data}, {t:"need_turn", peer}, {t:"turn", peer},
//   {t:"peer_left", peer}.
//
// Signal URLs:
//   wss://...           the real server
//   local               a stand-in with party rooms (the current server)
//   local-old           a stand-in that only knows proto 1 (the server
//                       before party rooms: tests the fallback)
//   local-nodirect      party rooms, but every direct try is lost (tests the
//                       relay path)

import { VERSION } from "../config.js";

export function openSignal(baseUrl, joinCode = "", proto = 1) {
  if (baseUrl.startsWith("local")) {
    return new LocalSignal(joinCode, proto, { maxProto: baseUrl === "local-old" ? 1 : 2, noDirect: baseUrl === "local-nodirect" });
  }
  return new WebSocketSignal(baseUrl, joinCode, proto);
}

// The server's answer when it doesn't speak our protocol (index.js refuse())
export const TOO_NEW = /too old or too new/;

class WebSocketSignal {
  constructor(baseUrl, joinCode, proto) {
    const path = joinCode ? `join/${encodeURIComponent(joinCode)}` : "host";
    const url = `${baseUrl}/${path}?proto=${proto}&version=${encodeURIComponent(VERSION)}`;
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

// Plays the server's part too: the hosting tab is the "room". Channel
// messages carry `dst`: "host", "j:<joiner id>", or "all".
class LocalSignal {
  constructor(joinCode, proto, { maxProto, noDirect }) {
    this.onmessage = () => {};
    this.onclose = () => {};
    this.wasOpen = true;
    this._done = false;
    this.noDirect = noDirect;
    if (proto > maxProto) {
      queueMicrotask(() => this._fail("This version of the game is too old or too new for the server. Update it and try again."));
      return;
    }
    this.role = joinCode ? "join" : "host";
    this.code = joinCode ? joinCode.toUpperCase() : newCode();
    this.ch = new BroadcastChannel(`tvg-local-${this.code}`);
    this.ch.onmessage = (e) => this._receive(e.data);
    if (this.role === "host") {
      this.party = proto >= 2;
      this.peers = new Map(); // peer -> joiner id
      this.nextPeer = 2;
      this.paired = false;
      queueMicrotask(() => this._emit({ t: "room", code: this.code }));
    } else {
      this.jid = Math.random().toString(36).slice(2);
      this.me = `j:${this.jid}`;
      this.ch.postMessage({ dst: "host", t: "knock", jid: this.jid, proto });
      this._noHost = setTimeout(() => this._fail("There's no game with that code. Check the code on the TV."), 1500);
    }
  }

  _post(dst, msg) {
    this.ch.postMessage({ ...msg, dst });
  }

  _peerOf(jid) {
    for (const [peer, j] of this.peers) if (j === jid) return peer;
    return null;
  }

  _receive(m) {
    if (this._done) return;
    if (this.role === "host") {
      if (m.dst !== "host") return;
      if (m.t === "knock") return this._knock(m);
      const peer = this._peerOf(m.jid);
      if (peer === null) return;
      const tag = this.party ? { peer } : {};
      if (m.t === "signal") this._emit(this.party ? { t: "signal", from: peer, data: m.data } : { t: "signal", data: m.data });
      else if (m.t === "need_turn") this._turn(peer);
      else if (m.t === "bye") {
        this.peers.delete(peer);
        this._emit({ t: "peer_left", ...tag });
      }
      return;
    }
    if (m.dst !== this.me && m.dst !== "all") return;
    const { dst, ...msg } = m;
    if (msg.t === "joined") clearTimeout(this._noHost);
    if (msg.t === "error") return this._fail(msg.reason);
    this._emit(msg);
  }

  _knock({ jid, proto }) {
    const dst = `j:${jid}`;
    if (!this.party && this.paired) {
      return this._post(dst, { t: "error", reason: "That game already has two players." });
    }
    if (this.party && proto < 2) return this._post(dst, { t: "error", reason: "This game needs a newer version." });
    this.paired = true;
    const peer = this.nextPeer++;
    this.peers.set(peer, jid);
    const joined = this.party ? { t: "joined", peer, ice_servers: [] } : { t: "joined", ice_servers: [] };
    this._post(dst, joined);
    this._emit(joined);
  }

  // No relay locally: an empty list, as the real server sends when TURN is
  // off. (noDirect: a harmless server, so the second try runs.)
  _turn(peer) {
    const servers = this.noDirect ? [{ urls: ["stun:127.0.0.1:9"] }] : [];
    const turn = this.party ? { t: "turn", peer, ice_servers: servers } : { t: "turn", ice_servers: servers };
    this._post(`j:${this.peers.get(peer)}`, turn);
    this._emit(turn);
  }

  _emit(msg) {
    if (!this._done) this.onmessage(msg);
  }

  send(msg) {
    if (this._done) return;
    if (this.noDirect && msg.t === "signal" && msg.data?.attempt === 0) return;
    if (this.role === "join") return this._post("host", { ...msg, jid: this.jid });
    const peer = this.party ? msg.to ?? msg.peer : [...this.peers.keys()][0];
    const jid = this.peers.get(peer);
    if (!jid) return;
    if (msg.t === "signal") this._post(`j:${jid}`, { t: "signal", data: msg.data });
    else if (msg.t === "need_turn") this._turn(peer);
  }

  close() {
    if (this._done) return;
    if (this.role === "join") this._post("host", { t: "bye", jid: this.jid });
    else this._post("all", { t: "peer_left" });
    this._done = true;
    clearTimeout(this._noHost);
    setTimeout(() => this.ch.close(), 50);
  }

  _fail(reason) {
    if (this._done) return;
    this._done = true;
    clearTimeout(this._noHost);
    this.ch?.close();
    this.onclose(reason);
  }
}
