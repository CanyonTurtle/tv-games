// A tiny WebGL renderer for low-poly scenes: flat-shaded triangles with a
// colour per vertex, one light from above, and distance fog. Meshes are
// built on the CPU with MeshBuilder and drawn with a model matrix and an
// optional tint. Enough for the jungle; no libraries.

const VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uEye;
varying vec3 vColor;
varying float vFog;
uniform vec2 uFog;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vec3 n = normalize(mat3(uModel) * aNormal);
  // two-sided: a face lit the same whichever way it was wound
  float light = 0.5 + 0.5 * abs(dot(n, normalize(vec3(0.3, 1.0, 0.2))));
  vColor = aColor * light;
  float d = distance(world.xyz, uEye);
  vFog = clamp((d - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0);
  gl_Position = uViewProj * world;
}`;

const FS = `
precision mediump float;
varying vec3 vColor;
varying float vFog;
uniform vec3 uFogColor;
uniform vec4 uTint;
void main() {
  vec3 c = mix(vColor, uTint.rgb, uTint.a);
  gl_FragColor = vec4(mix(c, uFogColor, vFog), 1.0);
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl", { antialias: true, alpha: false }) || canvas.getContext("experimental-webgl");
    if (!gl) throw new Error("WebGL isn't available on this device");
    this.gl = gl;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;
    this.loc = {};
    for (const a of ["aPos", "aNormal", "aColor"]) this.loc[a] = gl.getAttribLocation(prog, a);
    for (const u of ["uViewProj", "uModel", "uEye", "uFog", "uFogColor", "uTint"]) this.loc[u] = gl.getUniformLocation(prog, u);
    gl.enable(gl.DEPTH_TEST);
    this.fogColor = [0.55, 0.75, 0.62];
    this.fog = [20, 90];
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    return w / Math.max(1, h);
  }

  upload(builder) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(builder.data), gl.STATIC_DRAW);
    return { buf, count: builder.data.length / 9 };
  }

  begin(viewProj, eye) {
    const gl = this.gl;
    const [r, g, b] = this.fogColor;
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.loc.uViewProj, false, viewProj);
    gl.uniform3fv(this.loc.uEye, eye);
    gl.uniform2fv(this.loc.uFog, this.fog);
    gl.uniform3fv(this.loc.uFogColor, this.fogColor);
  }

  draw(mesh, model = IDENTITY, tint = NO_TINT) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = 36;
    gl.enableVertexAttribArray(this.loc.aPos);
    gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.loc.aNormal);
    gl.vertexAttribPointer(this.loc.aNormal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(this.loc.aColor);
    gl.vertexAttribPointer(this.loc.aColor, 3, gl.FLOAT, false, stride, 24);
    gl.uniformMatrix4fv(this.loc.uModel, false, model);
    gl.uniform4fv(this.loc.uTint, tint);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }
}

const NO_TINT = new Float32Array([0, 0, 0, 0]);

// --- Building meshes ------------------------------------------------------

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const vec = { sub, add, scale, cross, norm };

export function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Triangles, each vertex: position, normal, colour (9 floats)
export class MeshBuilder {
  constructor() {
    this.data = [];
  }

  // Counter-clockwise from outside
  tri(a, b, c, color) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], color[0], color[1], color[2]);
  }

  quad(a, b, c, d, color) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  // An axis-aligned box from its centre and size
  box(c, s, color) {
    const [x, y, z] = c;
    const [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
    const p = (i, j, k) => [x + i * hx, y + j * hy, z + k * hz];
    this.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), color); // front (+z)
    this.quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), color);
    this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), shade(color, 1.1));
    this.quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), shade(color, 0.8));
    this.quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), shade(color, 0.92));
    this.quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), shade(color, 0.92));
  }

  // A tapered tube from a to b (radii ra, rb), n sides
  tube(a, b, ra, rb, color, n = 6, caps = false) {
    const axis = norm(sub(b, a));
    const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(axis, ref));
    const v = cross(u, axis);
    const ring = (c, r) =>
      Array.from({ length: n }, (_, i) => {
        const t = (i / n) * Math.PI * 2;
        return add(c, add(scale(u, Math.cos(t) * r), scale(v, Math.sin(t) * r)));
      });
    const A = ring(a, ra);
    const B = ring(b, rb);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad(A[j], A[i], B[i], B[j], color);
    }
    if (caps) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.tri(b, B[j], B[i], color);
        this.tri(a, A[i], A[j], color);
      }
    }
  }

  // A lumpy ball (an octahedron split `detail` times), radii r, a little jitter
  blob(c, r, color, rng = Math.random, jitter = 0.15, detail = 1) {
    let tris = [
      [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
      [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
      [[0, -1, 0], [-1, 0, 0], [0, 0, -1]], [[1, 0, 0], [0, -1, 0], [0, 0, -1]],
    ];
    for (let s = 0; s < detail; s++) {
      const next = [];
      for (const [a, b, d] of tris) {
        const ab = norm(scale(add(a, b), 0.5));
        const bd = norm(scale(add(b, d), 0.5));
        const da = norm(scale(add(d, a), 0.5));
        next.push([a, ab, da], [ab, b, bd], [da, bd, d], [ab, bd, da]);
      }
      tris = next;
    }
    const bump = new Map();
    const at = (p) => {
      const k = p.map((x) => x.toFixed(3)).join();
      if (!bump.has(k)) bump.set(k, 1 + (rng() - 0.5) * 2 * jitter);
      const f = bump.get(k);
      return [c[0] + p[0] * r[0] * f, c[1] + p[1] * r[1] * f, c[2] + p[2] * r[2] * f];
    };
    for (const [a, b, d] of tris) this.tri(at(a), at(b), at(d), shade(color, 0.9 + rng() * 0.2));
  }

  // A cone from a base centre up by h
  cone(base, h, r, color, n = 6) {
    const top = [base[0], base[1] + h, base[2]];
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2;
      const t1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = [base[0] + Math.cos(t0) * r, base[1], base[2] + Math.sin(t0) * r];
      const p1 = [base[0] + Math.cos(t1) * r, base[1], base[2] + Math.sin(t1) * r];
      this.tri(p1, p0, top, color);
      this.tri(p0, p1, base, shade(color, 0.7));
    }
  }
}

export function shade(c, f) {
  return [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f)];
}

// --- Matrices (column-major, as WebGL wants) ------------------------------

export const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

export function lookAt(eye, target, up = [0, 1, 0]) {
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
    -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]),
    -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]),
    1,
  ]);
}

export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      out[i * 4 + j] = s;
    }
  return out;
}

// Translate, then turn about y, then scale evenly
export function placed(pos, rotY = 0, s = 1) {
  const c = Math.cos(rotY) * s;
  const sn = Math.sin(rotY) * s;
  return new Float32Array([c, 0, -sn, 0, 0, s, 0, 0, sn, 0, c, 0, pos[0], pos[1], pos[2], 1]);
}
