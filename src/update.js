// Picks up new deploys without anyone clearing their cache.
//
// The deploy (scripts/build_site.sh) puts each build's code under its own
// folder (v/<build>/), stamps the build into index.html
// (<meta name="build">) and writes version.json. So a page never mixes
// files from two builds, and a page can tell when it's out of date: it
// asks for version.json (never cached) every CHECK_MS and when it comes
// back to the screen, and reloads once `canReload()` says now is fine.
// A plain checkout (no <meta name="build">) never checks.

import { VERSION } from "./config.js";

const params = new URLSearchParams(location.search);
const CHECK_MS = +params.get("update_ms") || 60_000;

export const BUILD = document.querySelector('meta[name="build"]')?.content || null;

// canReload(sameProtocol): whether reloading now is fine. sameProtocol is
// false when the new build speaks a different VERSION to the TV (an old TV
// and a new phone can't pair, so phones should wait for the TV).
// onWaiting(): a new build is waiting for canReload.
export function watchForUpdates({ canReload, onWaiting = () => {} }) {
  if (!BUILD) return { check: () => {} };
  let waiting = null;
  let reloading = false;

  async function check() {
    if (reloading) return;
    let latest = waiting;
    if (!latest) {
      try {
        const url = new URL("version.json", location.href);
        url.searchParams.set("t", Date.now());
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        latest = await res.json();
      } catch {
        return; // offline for a moment: try again next time
      }
      if (!latest.build || latest.build === BUILD) return;
      waiting = latest;
      onWaiting(latest);
    }
    if (canReload(latest.version === VERSION)) {
      reloading = true;
      // Refresh the browser's copy of the page itself first: it may keep it
      // for minutes, and an old page would load the old build again
      try {
        await fetch(location.href, { cache: "reload" });
      } catch {}
      location.reload();
    }
  }

  setInterval(check, CHECK_MS);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
  return { check };
}
