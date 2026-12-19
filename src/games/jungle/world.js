// The jungle as meshes, built from a course (track.js): the scenery as one
// mesh, plus a vine, a thorny vine and bananas to draw at each spot.
// World units: x across (lanes at -LANE_X, 0, LANE_X), y up, z forward.

import { MeshBuilder, hex, shade } from "./gl.js";
import { makeRng } from "../../hub/rng.js";
import { SEGMENTS } from "./track.js";

export const SPACING = 26; // between vine sets
export const LANE_X = 4.5;
export const PIVOT_Y = 19; // where vines hang from
export const ROPE = 11; // vine length to the hands
export const ARC = 0.8; // the swing, in radians each side of straight down
export const GROUND_Y = -9;

export const laneX = (lane) => lane * LANE_X;
export const setZ = (k) => k * SPACING;

const C = {
  ground: hex("#2f5a2a"),
  moss: hex("#3f7a34"),
  bark: hex("#6b4a2b"),
  darkBark: hex("#4a321d"),
  leaf: hex("#2f8a3a"),
  leafLight: hex("#4fb04a"),
  leafDark: hex("#1f6a2e"),
  vine: hex("#5d9b2f"),
  vineLeaf: hex("#7cc142"),
  thorn: hex("#7a2f2a"),
  spike: hex("#d9c9a0"),
  banana: hex("#ffd43b"),
  bananaTip: hex("#5a4a1a"),
  gold: hex("#ffb000"),
  flower: hex("#ff6fa8"),
  flowerMid: hex("#ffe066"),
  house: hex("#8a5a32"),
};

// The scenery is cut into slices along z, so only the slices near the
// player are drawn (the fog hides the rest anyway).
export const SLICE = 20;

class Slices {
  constructor() {
    this.parts = new Map();
  }
  at(z) {
    const i = Math.floor(z / SLICE);
    if (!this.parts.has(i)) this.parts.set(i, new MeshBuilder());
    return this.parts.get(i);
  }
}

export function buildWorld(renderer, track) {
  const rng = makeRng(track.seed ^ 0x5eed);
  const end = setZ(SEGMENTS) + 60;
  const slices = new Slices();
  const scene = { quad: (...a) => slices.at(a[0][2]).quad(...a), cone: (b, ...a) => slices.at(b[2]).cone(b, ...a), tube: (p, ...a) => slices.at(p[2]).tube(p, ...a), blob: (c, ...a) => slices.at(c[2]).blob(c, ...a), box: (c, ...a) => slices.at(c[2]).box(c, ...a) };

  // The jungle floor, in strips (fog hides the edges)
  for (let z = -60; z < end; z += 20) {
    scene.quad([-70, GROUND_Y, z], [70, GROUND_Y, z], [70, GROUND_Y, z + 20], [-70, GROUND_Y, z + 20], z % 40 ? C.ground : shade(C.ground, 1.08));
  }
  // Ferns and bushes on the floor
  for (let z = -40; z < end; z += 3) {
    const x = (rng() - 0.5) * 60;
    scene.cone([x, GROUND_Y, z + rng() * 3], 1.5 + rng() * 2, 1 + rng(), rng() < 0.5 ? C.moss : C.leafDark, 5);
  }
  // Big trees down both sides
  for (let z = -40; z < end; z += 6 + rng() * 5) {
    for (const side of [-1, 1]) {
      if (rng() < 0.25) continue;
      const x = side * (11 + rng() * 14);
      const zz = z + rng() * 4;
      const r = 0.8 + rng() * 0.8;
      const top = 22 + rng() * 6;
      scene.tube([x, GROUND_Y, zz], [x + (rng() - 0.5) * 2, top, zz], r * 1.3, r * 0.7, rng() < 0.5 ? C.bark : C.darkBark, 7);
      scene.blob([x, top + 1, zz], [5 + rng() * 2, 3 + rng(), 5 + rng() * 2], rng() < 0.5 ? C.leaf : C.leafDark, rng);
      if (rng() < 0.6) {
        // A branch reaching toward the lanes, with leaves
        const by = 8 + rng() * 10;
        const bx = x - side * (3 + rng() * 3);
        scene.tube([x, by, zz], [bx, by + 2, zz + 1], r * 0.5, r * 0.25, C.bark, 5);
        scene.blob([bx, by + 2.5, zz + 1], [2.2, 1.4, 2.2], C.leafLight, rng);
      }
    }
  }
  // The canopy the vines hang from
  for (let z = -30; z < end; z += 9) {
    for (const x of [-9, -3, 3, 9]) {
      scene.blob([x + (rng() - 0.5) * 3, PIVOT_Y + 2 + rng() * 2, z + rng() * 4], [4.5, 2, 4.5], rng() < 0.5 ? C.leaf : C.leafDark, rng);
    }
  }
  // The bouncy flowers that catch a fall, below every set
  for (let k = 1; k <= SEGMENTS; k++) {
    const z = setZ(k) - SPACING / 2;
    scene.tube([0, GROUND_Y, z], [0, GROUND_Y + 1.5, z], 0.4, 0.4, C.leafDark, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      scene.blob([Math.cos(a) * 1.6, GROUND_Y + 1.8, z + Math.sin(a) * 1.6], [1.2, 0.35, 1.2], C.flower, rng, 0.05);
    }
    scene.blob([0, GROUND_Y + 2, z], [0.8, 0.5, 0.8], C.flowerMid, rng, 0.05);
  }
  // The treehouse at the end, with a heap of bananas
  const hz = setZ(SEGMENTS) + SPACING * 0.9;
  scene.box([0, 6, hz], [12, 1, 10], C.house);
  scene.box([0, 10, hz + 4.5], [12, 8, 1], shade(C.house, 0.85));
  for (const x of [-5.5, 5.5]) scene.tube([x, GROUND_Y, hz], [x, 6, hz], 0.6, 0.6, C.darkBark, 6);
  for (let i = 0; i < 18; i++) {
    scene.blob([(rng() - 0.5) * 6, 7 + rng() * 1.5, hz + (rng() - 0.5) * 5], [0.9, 0.4, 0.4], C.banana, rng, 0.05);
  }

  const scenery = new Map();
  for (const [i, m] of slices.parts) scenery.set(i, renderer.upload(m));
  return {
    scenery,
    vine: renderer.upload(vineMesh(false, rng)),
    thorn: renderer.upload(vineMesh(true, rng)),
    bunch: [1, 2, 3].map((n) => renderer.upload(bunchMesh(n, C.banana, 1.35))),
    golden: renderer.upload(bunchMesh(1, C.gold, 2)),
  };
}

// A vine from its pivot (the origin) down to the handhold, with leaves;
// a thorny one is dark red with spikes.
function vineMesh(thorny, rng) {
  const m = new MeshBuilder();
  const col = thorny ? C.thorn : C.vine;
  let prev = [0, 0, 0];
  for (let i = 1; i <= 8; i++) {
    const y = -(ROPE * i) / 8;
    const p = [Math.sin(i * 1.7) * 0.25, y, Math.cos(i * 1.3) * 0.15];
    m.tube(prev, p, 0.16, 0.16, col, 5);
    if (thorny) {
      for (const s of [-1, 1]) m.tube(p, [p[0] + s * 0.7, p[1] + 0.3, p[2]], 0.12, 0.01, C.spike, 4);
    } else if (i % 2 === 0) {
      m.blob([p[0] + 0.5, p[1], p[2]], [0.5, 0.18, 0.3], C.vineLeaf, rng, 0.05);
    }
    prev = p;
  }
  // The handhold: a loop at the bottom
  m.blob([prev[0], prev[1] - 0.5, prev[2]], [0.55, 0.55, 0.2], shade(col, 1.15), rng, 0.05);
  return m;
}

// A bunch of n bananas around the origin
function bunchMesh(n, color, size) {
  const m = new MeshBuilder();
  for (let b = 0; b < n; b++) {
    const turn = (b / n) * Math.PI * 2;
    let prev = null;
    for (let i = 0; i <= 6; i++) {
      const a = -1.1 + (2.2 * i) / 6;
      const r = 1.1 * size;
      const local = [Math.sin(a) * r * 0.9, -Math.cos(a) * r * 0.5 + 0.5 * size, 0];
      const p = [local[0] * Math.cos(turn), local[1], local[0] * Math.sin(turn) + 0.15 * b];
      if (prev) {
        const w = Math.sin((i / 6) * Math.PI) * 0.28 * size + 0.04;
        m.tube(prev, p, w, w, i === 1 || i === 6 ? C.bananaTip : color, 6, true);
      }
      prev = p;
    }
  }
  return m;
}
