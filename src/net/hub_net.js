// The star network every game shares: the host (the TV, the first peer) is
// authoritative and every phone connects to it.
//
// The TV opens one party room on mvpgc's signaling server and every phone
// joins its code (see HostNet for older servers). Phones that reconnect (a
// locked screen, a reload) join the same code and get their seat back by
// the token they keep in localStorage (the hub matches it).
//
// Heartbeats: the host pings each phone every PING_MS; either side treats
// HEARTBEAT_MS of silence as a dropped connection (a sleeping phone can
// take WebRTC half a minute to notice on its own).

import { RoomConnection } from "./room_connection.js";
import { openSignal, TOO_NEW } from "./signal.js";

const PING_MS = 2000;
const HEARTBEAT_MS = 8000;
// Wait this long before opening the next room after one fails
const RETRY_MS = 1500;

// One phone as the host sees it (or the host as a phone sees it).
export class Conn {
  constructor(link) {
    this.link = link;
    this.onmessage = () => {};
    this.onclose = () => {};
    this.closed = false;
    this._heard = Date.now();
    link.onmessage = (msg) => {
      this._heard = Date.now();
      if (msg.t === "ping") return link.send({ t: "pong" });
      if (msg.t === "pong") return;
      this.onmessage(msg);
    };
    link.onclose = () => this._end();
    this._beat = setInterval(() => {
      if (Date.now() - this._heard > HEARTBEAT_MS) this._end();
    }, 1000);
  }

  send(msg) {
    if (!this.closed) this.link.send(msg);
  }

  close() {
    this._end();
  }

  _end() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this._beat);
    clearInterval(this._ping);
    this.link.close();
    this.onclose();
  }
}

// The TV's side. Callbacks: oncode(code | null, problem), onconn(conn).
// The TV's side. Callbacks: oncode(code | null, problem), onconn(conn).
//
// It asks for a party room (protocol 2: every phone joins the same code,
// all evening). A server from before party rooms says the protocol is too
// new; then it falls back to a pair room per phone (protocol 1), opening
// the next room as soon as a phone takes the current one.
export class HostNet {
  constructor(signalBase) {
    this.signalBase = signalBase;
    this.oncode = () => {};
    this.onconn = () => {};
    this.code = null;
    this.problem = null;
    this.party = true;
    this.room = null; // the open room (pair mode) or the party socket
    this.linking = new Set(); // RoomConnections still connecting
    this.stopped = false;
  }

  // Opens a room to join (call again after a problem to get a new code).
  openRoom() {
    if (this.stopped) return;
    this.problem = null;
    if (this.party) this._openParty();
    else this._openPair();
  }

  stop() {
    this.stopped = true;
    this.room?.close();
    for (const r of this.linking) r.close();
  }

  _connected(link) {
    const conn = new Conn(link);
    conn._ping = setInterval(() => link.send({ t: "ping" }), PING_MS);
    this.onconn(conn);
  }

  // Waits for someone to ask for a new code (rooms nobody joins expire, and
  // the server limits rooms per hour), or tries again after a hiccup.
  _roomFailed(reason, retry) {
    this.code = null;
    if (/Nobody joined|Too many games|reach the game server/.test(reason)) {
      this.problem = reason;
      this.oncode(null, reason);
    } else {
      this.oncode(null, null);
      setTimeout(retry, RETRY_MS);
    }
  }

  // --- Party room (protocol 2) ---

  _openParty() {
    this.room?.close();
    const sig = openSignal(this.signalBase, "", 2);
    this.room = sig;
    const peers = new Map(); // peer number -> PeerChannel
    sig.onmessage = (msg) => {
      if (msg.t === "room") {
        this.code = msg.code;
        this.oncode(msg.code, null);
      } else if (msg.t === "joined" && msg.peer) {
        const ch = new PeerChannel(sig, msg.peer, () => peers.delete(msg.peer));
        peers.set(msg.peer, ch);
        const room = new RoomConnection(this.signalBase, "", { sig: ch });
        this.linking.add(room);
        room.onconnected = (link) => {
          this.linking.delete(room);
          this._connected(link);
        };
        room.onfailed = () => this.linking.delete(room);
        ch.deliver({ t: "joined", ice_servers: msg.ice_servers });
      } else if (msg.t === "error") {
        sig.problem = msg.reason;
      } else {
        const peer = msg.from ?? msg.peer;
        const ch = peers.get(peer);
        if (!ch) return;
        const { from, peer: _p, ...plain } = msg;
        ch.deliver(plain);
      }
    };
    sig.onclose = (reason) => {
      if (this.room !== sig) return;
      reason = sig.problem || reason;
      for (const ch of peers.values()) ch.lost(reason);
      if (TOO_NEW.test(reason)) {
        // The server predates party rooms: one room per phone instead
        this.party = false;
        return this._openPair();
      }
      this._roomFailed(reason || "Lost the connection to the game server.", () => this.room === sig && this.openRoom());
    };
  }

  // --- A room per phone (protocol 1) ---

  _openPair() {
    if (this.room && !this.linking.has(this.room)) this.room.close();
    const room = new RoomConnection(this.signalBase, "", { proto: 1 });
    this.room = room;
    room.onopened = (code) => {
      this.code = code;
      this.oncode(code, null);
    };
    // Taken: show the next code at once, while this one finishes connecting
    room.onpaired = () => {
      this.linking.add(room);
      if (this.room === room) {
        this.code = null;
        this.oncode(null, null);
        this._openPair();
      }
    };
    room.onconnected = (link) => {
      this.linking.delete(room);
      this._connected(link);
    };
    room.onfailed = (reason) => {
      this.linking.delete(room);
      if (this.room === room) this._roomFailed(reason, () => this.room === room && this.openRoom());
    };
  }
}

// One joiner's share of the party socket, looking like a socket of its own
// to RoomConnection: messages for this peer come in, what it sends goes out
// addressed to it, and closing it leaves the party socket open.
class PeerChannel {
  constructor(sig, peer, ondone) {
    this.sig = sig;
    this.peer = peer;
    this.ondone = ondone;
    this.onmessage = () => {};
    this.onclose = () => {};
    this.wasOpen = true;
    this.done = false;
  }

  deliver(msg) {
    if (this.done) return;
    queueMicrotask(() => !this.done && this.onmessage(msg));
  }

  send(msg) {
    if (this.done) return;
    if (msg.t === "signal") this.sig.send({ t: "signal", to: this.peer, data: msg.data });
    else if (msg.t === "need_turn") this.sig.send({ t: "need_turn", peer: this.peer });
  }

  close() {
    if (this.done) return;
    this.done = true;
    this.ondone();
  }

  lost(reason) {
    if (this.done) return;
    this.done = true;
    this.ondone();
    this.onclose(reason);
  }
}

// A phone's side: join by code. Party rooms want protocol 2; a server from
// before them refuses it, so try 1 then (pair rooms take either).
export async function joinRoom(signalBase, code) {
  try {
    return await joinWith(signalBase, code, 2);
  } catch (err) {
    if (!TOO_NEW.test(err.message)) throw err;
    return joinWith(signalBase, code, 1);
  }
}

function joinWith(signalBase, code, proto) {
  return new Promise((resolve, reject) => {
    const room = new RoomConnection(signalBase, code, { proto });
    room.onconnected = (link) => resolve(new Conn(link));
    room.onfailed = (reason) => reject(new Error(reason));
  });
}
