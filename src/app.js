// The page: one file for the TV (host) and the phones.
//   index.html            choose: host on this screen, or join
//   index.html?tv         host: the TV shows the lobby and games
//   index.html?join=CODE  join: a phone becomes a controller
// Add &signal=local to pair tabs of one browser without the server.

import { signalUrl } from "./config.js";
import { Hub } from "./hub/hub.js";
import { HostNet, joinRoom } from "./net/hub_net.js";
import { GAMES } from "./games/registry.js";
import { tvView, phoneView, landingView, joinView } from "./hub/views.js";
import { h, draw } from "./ui/dom.js";
import { watchForUpdates } from "./update.js";

const root = document.getElementById("app");
const params = new URLSearchParams(location.search);

// Game drawing code: id -> {tv, phone}. All of it loads now, so a page open
// across a deploy never needs a file the deploy might have removed.
const views = {};
for (const g of GAMES) g.views().then((v) => (views[g.id] = v));
async function viewsFor(id) {
  if (!id) return null;
  if (!views[id]) views[id] = await GAMES.find((g) => g.id === id).views();
  return views[id];
}

function keepAwake() {
  const ask = () => navigator.wakeLock?.request("screen").catch(() => {});
  ask();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && ask());
}

// Keeps the query's other settings (signal=...) on links we make
export function pageUrl(extra) {
  const q = new URLSearchParams(location.search);
  for (const k of ["tv", "join"]) q.delete(k);
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const s = q.toString().replace(/=(&|$)/g, "$1");
  return `${location.origin}${location.pathname}?${s}`;
}

// --- The TV ------------------------------------------------------------

function startHost() {
  document.body.classList.add("tv");
  keepAwake();
  const hub = new Hub(GAMES);
  const net = new HostNet(signalUrl());
  const conns = new Map(); // player id -> Conn
  window.__hub = hub; // for the end-to-end test and poking around

  let latest = hub.publicState();
  let drawing = Promise.resolve();
  const redraw = () => {
    drawing = drawing.then(async () => {
      const gv = await viewsFor(latest.gameId);
      tvView(root, latest, gv, { newCode: () => net.openRoom(), joinUrl: pageUrl({ join: "" }), updateWaiting });
    });
  };
  // A new build: the TV reloads only once no phone has been connected for
  // QUIET_MS (reloading drops everyone and opens a new room, and phones
  // reloading onto the new build leave for a moment); until then a note
  // says it's waiting
  const QUIET_MS = +params.get("update_quiet_ms") || 60_000;
  let lastBusy = Date.now();
  let updateWaiting = false;
  watchForUpdates({
    canReload: () => conns.size === 0 && Date.now() - lastBusy > QUIET_MS,
    onWaiting: () => {
      updateWaiting = true;
      redraw();
    },
  });
  hub.onchange = (state) => {
    latest = state;
    if (conns.size) lastBusy = Date.now();
    for (const [id, conn] of conns) conn.send({ t: "state", s: state, you: id });
    redraw();
  };
  net.oncode = (code, problem) => hub.setCode(code, problem);
  net.onconn = (conn) => {
    let id = null;
    conn.onmessage = (msg) => {
      if (msg.t === "hello" && id === null) {
        const res = hub.connect(msg.token, msg.name);
        if (res.error) {
          conn.send({ t: "refused", reason: res.error });
          setTimeout(() => conn.close(), 500);
          return;
        }
        id = res.id;
        // The same player on a new connection: the old one is stale
        conns.get(id)?.close();
        conns.set(id, conn);
        conn.send({ t: "welcome", id, token: res.token });
        conn.send({ t: "state", s: hub.publicState(), you: id });
      } else if (id !== null) {
        hub.handle(id, msg);
      }
    };
    conn.onclose = () => {
      if (id !== null && conns.get(id) === conn) {
        lastBusy = Date.now();
        conns.delete(id);
        hub.disconnect(id);
      }
    };
  };
  redraw();
  net.openRoom();
}

// --- A phone -----------------------------------------------------------

// ?as=NAME keeps a separate identity per tab (testing several phones in one browser)
const storeKey = (key) => key + (params.get("as") ? `-${params.get("as")}` : "");
function store(key, value) {
  key = storeKey(key);
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {}
  return value;
}

function startPhone(code) {
  document.body.classList.add("phone");
  let conn = null;
  let me = null;
  let latest = null;
  let note = "";

  const showJoin = (message = "") =>
    joinView(root, {
      code: code || "",
      name: store("tvg-name") || "",
      message,
      onjoin: (c, name) => {
        store("tvg-name", name);
        connect(c, name);
      },
    });

  const send = (msg) => {
    if (msg.t === "rename") store("tvg-name", msg.name);
    conn?.send(msg);
  };
  let drawing = Promise.resolve();
  const redraw = () => {
    drawing = drawing.then(async () => {
      const gv = await viewsFor(latest.gameId);
      phoneView(root, latest, me, send, gv, note);
    });
  };

  async function connect(c, name) {
    code = c.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^([A-Z]{4})(\d{2})$/, "$1-$2");
    draw(root, h("div.screen.center", h("div.spinner"), h("p.big", `Joining ${code}…`)));
    try {
      conn = await joinRoom(signalUrl(), code);
    } catch (err) {
      return showJoin(err.message);
    }
    keepAwake();
    history.replaceState(null, "", pageUrl({ join: code }));
    conn.send({ t: "hello", token: store("tvg-token"), name });
    conn.onmessage = (msg) => {
      if (msg.t === "welcome") {
        me = msg.id;
        store("tvg-token", msg.token);
      } else if (msg.t === "state") {
        latest = msg.s;
        me = msg.you;
        redraw();
      } else if (msg.t === "refused") {
        showJoin(msg.reason);
      }
    };
    conn.onclose = () => {
      conn = null;
      showJoin("Lost the connection to the TV. Tap Join to jump back in (you keep your seat).");
    };
  }

  // A new build: phones reload at once (they rejoin by themselves and keep
  // their seat), unless it can't talk to the TV they're on until the TV
  // updates too; then only once they're not connected
  watchForUpdates({ canReload: (sameProtocol) => sameProtocol || !conn });

  // From the TV's QR code with a name already saved: straight in
  if (code && store("tvg-name")) connect(code, store("tvg-name"));
  else showJoin();
}

if (params.has("tv")) startHost();
else if (params.has("join")) startPhone(params.get("join"));
else landingView(root, { host: () => (location.href = pageUrl({ tv: "" })), join: () => (location.href = pageUrl({ join: "" })) });
