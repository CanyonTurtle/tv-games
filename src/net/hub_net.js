// The star network every game shares: the host (the TV, the first peer) is
// authoritative and every phone connects to it.
//
// mvpgc's signaling server pairs exactly two players per room, so the host
// keeps one room open at a time: when a phone joins it, the host opens a
// fresh room with a new code and shows that one. Phones that reconnect
// (a locked screen, a reload) join the current code and get their seat back
// by the token they keep in localStorage (the hub matches it).
//
// Heartbeats: the host pings each phone every PING_MS; either side treats
// HEARTBEAT_MS of silence as a dropped connection (a sleeping phone can
// take WebRTC half a minute to notice on its own).

import { RoomConnection } from "./room_connection.js";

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
export class HostNet {
  constructor(signalBase) {
    this.signalBase = signalBase;
    this.oncode = () => {};
    this.onconn = () => {};
    this.code = null;
    this.problem = null;
    this.room = null;
    this.stopped = false;
  }

  // Opens a room to join (call again after a problem to get a new code).
  openRoom() {
    if (this.stopped) return;
    this.room?.close();
    this.problem = null;
    const room = new RoomConnection(this.signalBase);
    this.room = room;
    room.onopened = (code) => {
      this.code = code;
      this.oncode(code, null);
    };
    room.onconnected = (link) => {
      const conn = new Conn(link);
      conn._ping = setInterval(() => link.send({ t: "ping" }), PING_MS);
      this.onconn(conn);
      // That room is spent: open the next one for the next phone
      if (this.room === room) this.openRoom();
    };
    room.onfailed = (reason) => {
      if (this.room !== room) return;
      // A phone that came and went, or a hiccup: just open another room.
      // Rooms nobody joins expire, and the server limits rooms per hour,
      // so those wait for someone to ask for a new code.
      const waits = /Nobody joined|Too many|too old or too new|reach the game server/.test(reason);
      this.code = null;
      if (waits) {
        this.problem = reason;
        this.oncode(null, reason);
      } else {
        setTimeout(() => this.room === room && this.openRoom(), RETRY_MS);
      }
    };
  }

  stop() {
    this.stopped = true;
    this.room?.close();
  }
}

// A phone's side: join by code. Callbacks via the returned promise-like.
export function joinRoom(signalBase, code) {
  return new Promise((resolve, reject) => {
    const room = new RoomConnection(signalBase, code);
    room.onconnected = (link) => resolve(new Conn(link));
    room.onfailed = (reason) => reject(new Error(reason));
  });
}
