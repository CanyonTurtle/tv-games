// Hosting or joining one room on the signaling server until the two sides
// have a WebRTC data channel of their own, then hanging up on the server.
// A browser port of mvpgc's core/net/room_connection.gd: try directly
// (STUN) first; if that hasn't connected after DIRECT_TIMEOUT, the joiner
// asks for relay (TURN) servers and both try again through them.
//
// Callbacks: onopened(code) (host: the room's code), onconnected(link),
// onfailed(reason) (for the player to read).

import { openSignal } from "./signal.js";
import { PeerLink } from "./peer_link.js";

const DIRECT_TIMEOUT = 6000;
const RELAY_TIMEOUT = 12000;
const LEFT_GRACE = 3000;

export class RoomConnection {
  // `sig`: an already-open signaling channel to use (a party room's channel
  // for one peer, hub_net.js); otherwise one is opened with `proto`.
  constructor(signalBase, joinCode = "", { sig = null, proto = 1 } = {}) {
    this.isHost = !joinCode;
    this.code = joinCode ? joinCode.trim().toUpperCase() : "";
    this.onopened = () => {};
    this.onpaired = () => {};
    this.onconnected = () => {};
    this.onfailed = () => {};
    this.link = null;
    this._attempt = 0;
    this._stun = [];
    this._askedRelay = false;
    this._connected = false;
    this._failed = false;
    this._timer = null;
    this._leftTimer = null;
    this.sig = sig || openSignal(signalBase, this.code, proto);
    this.sig.onmessage = (m) => this._onMessage(m);
    this.sig.onclose = (reason) => this._onSignalClosed(reason);
  }

  close() {
    this._failed = true;
    clearTimeout(this._timer);
    clearTimeout(this._leftTimer);
    this.sig.close();
    if (!this._connected) this.link?.close();
  }

  _onMessage(msg) {
    switch (msg.t) {
      case "room":
        this.code = msg.code;
        this.onopened(msg.code);
        break;
      case "joined":
        this.onpaired();
        this._stun = msg.ice_servers || [];
        this._startLink(this._stun);
        break;
      case "signal": {
        const data = msg.data || {};
        if (this.link && data.attempt === this._attempt) this.link.receive(data);
        break;
      }
      case "turn": {
        const relay = msg.ice_servers || [];
        if (this._connected || this._attempt > 0) return;
        if (!relay.length) return this._fail("Couldn't connect directly, and the relay is off.");
        this._attempt = 1;
        this._startLink(this._stun.concat(relay));
        break;
      }
      case "peer_left":
        // Once linking, the first side to connect hangs up on the server;
        // give the link a moment to tell us which happened.
        if (!this.link) this._fail("The other player left before connecting.");
        else if (!this._connected) {
          clearTimeout(this._leftTimer);
          this._leftTimer = setTimeout(() => {
            if (!this._connected) this._fail("The other player left before connecting.");
          }, LEFT_GRACE);
        }
        break;
      case "error":
        this._fail(msg.reason || "The game server said no.");
        break;
    }
  }

  _startLink(iceServers) {
    this.link?.close();
    const attempt = this._attempt;
    const link = new PeerLink(this.isHost, iceServers);
    this.link = link;
    link.onsignal = (data) => this.sig.send({ t: "signal", data: { ...data, attempt } });
    link.onopen = () => {
      if (this.link !== link || this._failed) return;
      this._connected = true;
      clearTimeout(this._timer);
      clearTimeout(this._leftTimer);
      this.sig.close(); // nothing more to say; the two sides talk directly now
      this.onconnected(link);
    };
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this._timedOut(), attempt === 0 ? DIRECT_TIMEOUT : RELAY_TIMEOUT);
    link.start();
  }

  _timedOut() {
    if (this._connected || this._failed) return;
    if (this._attempt === 0 && !this._askedRelay) {
      this._askedRelay = true;
      // The joiner asks, for both (the server only answers once both signalled)
      if (!this.isHost) this.sig.send({ t: "need_turn" });
      this._timer = setTimeout(() => this._timedOut(), RELAY_TIMEOUT);
      return;
    }
    this._fail("Couldn't connect, even through the relay.");
  }

  _onSignalClosed(reason) {
    if (this._connected || (this.link && this._attempt === 1)) return;
    if (reason && !["bye", "refused", "error"].includes(reason)) this._fail(reason);
    else if (this.sig.wasOpen) this._fail("Lost the connection to the game server.");
    else this._fail("Couldn't reach the game server.");
  }

  _fail(reason) {
    if (this._failed) return;
    this.close();
    this.onfailed(reason);
  }
}
