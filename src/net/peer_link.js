// One WebRTC connection between the host (the TV) and one phone, carrying a
// single reliable, ordered data channel of JSON messages. What the two sides
// must tell each other (offer, answer, candidates) comes out of `onsignal`
// and goes in through `receive()`; the caller carries it over the signaling
// server. The host makes the offer. (Same roles as mvpgc's WebRtcLink.)

export class PeerLink {
  constructor(isHost, iceServers) {
    this.isHost = isHost;
    this.onsignal = () => {};
    this.onopen = () => {};
    this.onmessage = () => {};
    this.onclose = () => {};
    this.open = false;
    this._closed = false;
    this._pendingIce = [];
    this.pc = new RTCPeerConnection({ iceServers });
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.onsignal({ ice: e.candidate.toJSON() });
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (this.open && (s === "failed" || s === "closed")) this._end();
    };
    if (isHost) {
      this._useChannel(this.pc.createDataChannel("game", { ordered: true }));
    } else {
      this.pc.ondatachannel = (e) => this._useChannel(e.channel);
    }
  }

  async start() {
    if (!this.isHost) return;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.onsignal({ sdp: this.pc.localDescription.toJSON() });
  }

  async receive(data) {
    try {
      if (data.sdp) {
        await this.pc.setRemoteDescription(data.sdp);
        for (const c of this._pendingIce.splice(0)) await this.pc.addIceCandidate(c);
        if (data.sdp.type === "offer") {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this.onsignal({ sdp: this.pc.localDescription.toJSON() });
        }
      } else if (data.ice) {
        // Candidates can arrive before the description they belong to
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(data.ice);
        else this._pendingIce.push(data.ice);
      }
    } catch (err) {
      console.warn("signal not applied", err);
    }
  }

  failed() {
    const s = this.pc.connectionState;
    return s === "failed" || s === "closed";
  }

  send(msg) {
    if (this.open && this.channel.readyState === "open") this.channel.send(JSON.stringify(msg));
  }

  close() {
    this._closed = true;
    try {
      this.channel?.close();
    } catch {}
    try {
      this.pc.close();
    } catch {}
  }

  _useChannel(ch) {
    this.channel = ch;
    ch.onopen = () => {
      this.open = true;
      this.onopen();
    };
    ch.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onmessage(msg);
    };
    ch.onclose = () => this._end();
  }

  _end() {
    if (!this.open) return;
    this.open = false;
    if (!this._closed) this.close();
    this.onclose();
  }
}
