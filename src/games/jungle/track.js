// Jungle Swing's course: shared by the host (scoring) and the phones
// (drawing and playing), so both agree on every vine and banana. Pure.
//
// The course is a row of vine sets, SEGMENTS of them, one every SPACING
// units forward. Each set has three lanes (-1 left, 0 middle, 1 right); a
// lane has a vine ("vine"), a thorny vine ("thorn": grabbing it drops you),
// or nothing (null). Between set k and set k+1 there may be a banana bunch
// in one lane, collected by flying through that lane on the way to k+1.

import { makeRng } from "../../hub/rng.js";

export const SEGMENTS = 32;
export const LANES = [-1, 0, 1];
// Seconds per segment at the start: hanging on a vine, then the leap.
// Later segments go faster (speedAt).
export const SWING = 1.15;
export const FLY = 1.05;
// The grab window, in seconds around the moment you reach the vine
export const GRAB_EARLY = 0.45;
export const GRAB_LATE = 0.2;
export const GOLD = 5; // a golden banana's worth

export function speedAt(seg) {
  return 1 + 0.4 * Math.min(1, seg / SEGMENTS);
}

export function makeTrack(seed) {
  const rng = makeRng(seed);
  const sets = [];
  const bananas = []; // bananas[k]: the bunch between set k and k+1, or null
  for (let k = 0; k <= SEGMENTS; k++) {
    if (k < 3) {
      // A gentle start: vines everywhere
      sets.push(k === 0 ? [null, "vine", null] : ["vine", "vine", "vine"]);
      continue;
    }
    const thornChance = Math.min(0.35, 0.06 + k * 0.012);
    const gapChance = Math.min(0.3, 0.05 + k * 0.01);
    let set = LANES.map(() => (rng() < gapChance ? null : rng() < thornChance ? "thorn" : "vine"));
    // Always somewhere safe to go
    if (!set.includes("vine")) set[Math.floor(rng() * 3)] = "vine";
    sets.push(set);
  }
  for (let k = 0; k < SEGMENTS; k++) {
    if (k === 0 || rng() < 0.25) {
      bananas.push(null);
      continue;
    }
    // A bunch leads into a safe vine
    const safe = LANES.filter((l) => sets[k + 1][l + 1] === "vine");
    const lane = safe[Math.floor(rng() * safe.length)];
    const golden = k > 4 && rng() < 0.08;
    bananas.push({ lane, count: golden ? GOLD : 1 + Math.floor(rng() * 3), golden });
  }
  return { seed, sets, bananas };
}

export function vineAt(track, seg, lane) {
  return track.sets[seg]?.[lane + 1] ?? null;
}

// What a leap from set seg-1 into set seg did: you flew in `lane` and
// grabbed (or didn't). `bounce`: the flower that relaunches you after a fall
// puts you on the middle vine (no bananas, no combo).
export function outcome(track, seg, lane, grabbed, bounce = false) {
  if (bounce) return { held: true, bananas: 0, clean: false };
  const bunch = track.bananas[seg - 1];
  const bananas = bunch && bunch.lane === lane ? bunch.count : 0;
  const held = grabbed && vineAt(track, seg, lane) === "vine";
  return { held, bananas, clean: held };
}
