// D-024: the formula inside the product moves with the product.
// Input is only the product's own world transform (position and lean, step by step). The camera is not
// an input. A few damped modes describe the free surface in the bottle's own frame:
//   slope  first sloshing mode: the surface leans against gravity and against acceleration
//   bulge  ring mode: the middle rises while the rim falls (lifting, setting down)
//   wave   two-lobed mode: the small waves of a thin liquid
// The height of the surface is solved every step so that the volume in the cavity stays the same. The
// cavity is the inside of the glass model itself, with its shoulder and neck. Nothing here moves
// the product, the glass, the label or the closure.
//
// Standing still and upright, the liquid and the bubbles are the meshes of the GLB, untouched. While
// something moves (or the product is held at an angle) the liquid is drawn from a second mesh that
// follows the cavity wall up to the liquid line and then the surface.
import * as THREE from 'three';

const G = 9.81;
const MM = 0.001;
const TAU = Math.PI * 2;
const rad = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp;

// Tuned by eye to the formula each master shows, not measured viscosities (addendum p. 2).
//   hz, damping    first mode: cycles per second, share of critical damping (above 1 there is no swing at all)
//   inertia        how much of the product's acceleration reaches the surface
//   follow         share of a lean the surface answers at once, as a thin liquid does; the rest comes late
//   carry          share of a turn about the bottle's own axis that drags the liquid along
//   bulge, wave    mm per m/s of sudden speed change
//   most           largest lean of the surface away from its resting plane, degrees, and largest bulge and wave, mm
export const FLUIDS = {
  cleanser: { hz: 1.15, damping: 1.5, inertia: 0.75, follow: 0, carry: 0.7, bulge: 3, wave: 0, most: [5, 0.5, 0] },
  toner: { hz: 2.7, damping: 0.11, inertia: 1, follow: 0.5, carry: 0.1, bulge: 9, wave: 5, most: [8, 1.1, 0.7] },
  serum: { hz: 1.7, damping: 0.34, inertia: 0.8, follow: 0.2, carry: 0.3, bulge: 4, wave: 1, most: [5, 0.45, 0.15] },
  // cream: the soft peak bends a little and comes back; only worked out while the lid is off
  moisturizer: { hz: 2.4, damping: 0.55, cream: true, inertia: 1, sag: 0.45, most: [0.6] },
};
const STILL = 0.02;              // mm: below this everywhere the liquid counts as settled
const STEP = 1 / 240;            // s: longest time step of the modes
const MAX_G = 1.2;               // speed changes beyond this many g are cut off
const N_AZ = 112;                // columns, the same as in the GLB

// Bessel functions by their integral, only to fill small tables once
const bessel = (n, x) => { let s = 0; const N = 64; for (let i = 0; i < N; i++) { const t = ((i + 0.5) / N) * Math.PI; s += Math.cos(n * t - x * Math.sin(t)); } return s / N; };
const TABLE = 128;
const shape = (n, k, unit) => { const u = unit ? bessel(n, k) : 1; return Float32Array.from({ length: TABLE + 2 }, (_, i) => bessel(n, (k * i) / TABLE) / u); };
const F1 = shape(1, 1.8412, true);
const F0 = shape(0, 3.8317, false);
const F2 = shape(2, 3.0542, true);
const COS = Float64Array.from({ length: N_AZ + 1 }, (_, j) => Math.cos((j / N_AZ) * TAU));
const SIN = Float64Array.from({ length: N_AZ + 1 }, (_, j) => Math.sin((j / N_AZ) * TAU));

// (r, y) of a lathed mesh, mm, from the middle of the floor up to the lip
function cavityProfile(geometry) {
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const pts = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / MM;
    const z = p.getZ(i) / MM;
    const r = Math.hypot(x, z);
    if (r > 0.01 && Math.abs(Math.atan2(z, x)) > 1e-3) continue;          // one column, at +X
    const at = { r, y: p.getY(i) / MM, nr: r > 0.01 ? -n.getX(i) : 0, ny: -n.getY(i) };
    const same = pts.find((q) => Math.abs(q.r - at.r) < 1e-3 && Math.abs(q.y - at.y) < 1e-3);
    if (same) { same.nr += at.nr; same.ny += at.ny; } else pts.push(at);
  }
  // the lathe lists them from the lip down
  const lip = pts.reduce((a, b) => (b.y > a.y + 1e-3 || (Math.abs(b.y - a.y) < 1e-3 && b.r < a.r) ? b : a));
  const line = pts.filter((q) => q.y <= lip.y + 1e-6);
  const floor = line.filter((q) => q.r < 0.01)[0];
  const widest = Math.max(...line.map((q) => q.r < 0.01 ? 0 : q.y < (floor.y + lip.y) / 2 ? q.r : 0));
  const low = line.filter((q) => q.y <= floor.y + 0.35 * (lip.y - floor.y)).sort((a, b) => a.y - b.y || a.r - b.r);
  const high = line.filter((q) => !low.includes(q) && q.r <= widest + 1e-3 && (q.y < lip.y - 1e-3 || q === lip)).sort((a, b) => a.y - b.y || b.r - a.r);
  const out = [...low, ...high];
  for (const q of out) { const l = Math.hypot(q.nr, q.ny) || 1; q.nr /= l; q.ny /= l; }
  return out;
}

// which closed shell (bubble) each vertex belongs to
function shells(geometry) {
  const p = geometry.attributes.position;
  const ids = new Map();
  const at = Array.from({ length: p.count }, (_, i) => { const k = `${Math.round(p.getX(i) * 1e6)},${Math.round(p.getY(i) * 1e6)},${Math.round(p.getZ(i) * 1e6)}`; if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
  const up = Array.from({ length: ids.size }, (_, i) => i);
  const find = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  const idx = geometry.index;
  for (let i = 0; i < idx.count; i += 3) { const a = find(at[idx.getX(i)]); up[find(at[idx.getX(i + 1)])] = a; up[find(at[idx.getX(i + 2)])] = a; }
  const names = new Map();
  const of = Uint16Array.from(at, (a) => { const r = find(a); if (!names.has(r)) names.set(r, names.size); return names.get(r); });
  return { of, count: names.size };
}

export class Liquid {
  // body: the liquid mesh of the GLB, inner: the inside of the glass, bubbles and cream may be missing.
  // movingMaterial: the liquid's look with the liquid line taken from the mesh instead of a fixed height.
  constructor({ fluid, body, inner, bubbles, cream, fill, rise, top, movingMaterial }) {
    this.f = fluid;
    this.w = TAU * fluid.hz;
    this.fill = fill;
    this.rise = rise;
    this.frozen = false;             // static fallback: the surface is level at once and never swings
    this.active = false;             // drawn from the moving mesh
    this.still = true;               // settled: nothing left to work out
    this.slope = [0, 0]; this.rate = [0, 0];       // of the surface, in the bottle's frame without its turn
    this.level = [0, 0];                           // the same for a surface at rest
    this.b = 0; this.db = 0;
    this.q = [0, 0]; this.dq = [0, 0];
    this.last = null;                              // where the middle of the surface was, and how fast
    this.turn = 0;
    this.c = fill;
    if (fluid.cream) { this.initCream(cream, fill); return; }
    this.body = body;
    this.rest = { geometry: body.geometry, material: body.material };
    this.material = movingMaterial;
    this.initCavity(inner.geometry, top);
    this.initMesh();
    if (bubbles) this.initBubbles(bubbles);
    // height of the liquid line round the glass, for the light that belongs to it (mm above the rest line)
    this.line = new THREE.DataTexture(new Float32Array(N_AZ), N_AZ, 1, THREE.RedFormat, THREE.FloatType);
    this.line.needsUpdate = true;
    this.volume = this.volumeAt(fill);             // mm3 below the fill line; it stays this
    this.initRest();
    this.line.image.data.fill(0);
  }

  // ---------------------------------------------------------------- cavity
  initCavity(geometry, top) {
    const gap = 0.03;
    const wall = cavityProfile(geometry).map((q) => ({ ...q, r: Math.max(0, q.r - q.nr * gap), y: q.y - q.ny * gap }));
    const over = wall.findIndex((q) => q.y > top - gap);                   // the closure ends the room: cut the profile there
    if (over > 0) {
      const a = wall[over - 1];
      const t = (top - gap - a.y) / (wall[over].y - a.y);
      wall.splice(over, wall.length, { r: a.r + (wall[over].r - a.r) * t, y: top - gap, nr: 1, ny: 0 });
    }
    this.wall = wall;
    this.R = Math.max(...wall.map((q) => q.r));
    const wide = wall.findIndex((q) => q.r > this.R - 1e-3);               // up to here the floor, then the straight wall,
    const turn = wall.findLastIndex((q) => q.r > this.R - 1e-3);           // and from here on the shoulder and the neck
    this.first = wide;
    this.top = top - gap;
    this.arc = [0];
    for (let i = 1; i < wall.length; i++) this.arc.push(this.arc[i - 1] + Math.hypot(wall[i].r - wall[i - 1].r, wall[i].y - wall[i - 1].y));
    // floor and ceiling over each radius
    this.bore = wall[wall.length - 1].r;
    const at = (pts, r) => { for (let i = 1; i < pts.length; i++) if ((pts[i].r - r) * (pts[i - 1].r - r) <= 0 && pts[i].r !== pts[i - 1].r) return pts[i - 1].y + (pts[i].y - pts[i - 1].y) * (r - pts[i - 1].r) / (pts[i].r - pts[i - 1].r); return null; };
    const below = wall.slice(0, wide + 1);
    const above = wall.slice(turn);
    const neck = Math.min(...above.map((q) => q.r));
    this.neck = neck;
    this.floorAt = (r) => at(below, r) ?? wall[wide].y;
    const N = 256;
    const ceil = Float32Array.from({ length: N + 2 }, (_, i) => { const r = neck + ((this.R - neck) * i) / N; return at(above, Math.min(r + 1e-4, this.R - 1e-4)) ?? this.top; });
    this.ceilAt = (r) => { if (r <= neck) return this.top; const x = Math.min(((r - neck) / (this.R - neck)) * N, N); const i = x | 0; return ceil[i] + (ceil[i + 1] - ceil[i]) * (x - i); };
    // columns for the volume, rings split at the neck
    const rings = [];
    const add = (a, b, n) => { for (let i = 0; i < n; i++) { const r0 = a + ((b - a) * i) / n; const r1 = a + ((b - a) * (i + 1)) / n; const r = Math.sqrt((r0 * r0 + r1 * r1) / 2); rings.push({ r, area: (Math.PI * (r1 * r1 - r0 * r0)) / 56, lo: this.floorAt(r), hi: this.ceilAt(r) }); } };
    add(0, neck, 5);
    add(neck, this.R, 18);
    this.rings = rings;
  }

  // ---------------------------------------------------------------- free surface
  height(r, c, s) {
    const x = Math.min(r / this.R, 1) * TABLE;
    const i = x | 0;
    const t = x - i;
    const d = this.d;
    const f1 = F1[i] + (F1[i + 1] - F1[i]) * t;
    const f0 = F0[i] + (F0[i + 1] - F0[i]) * t;
    let h = this.c + r * (d[0] * c + d[1] * s) + this.R * f1 * (d[2] * c + d[3] * s) + d[4] * f0;
    if (d[5] || d[6]) h += (F2[i] + (F2[i + 1] - F2[i]) * t) * (d[5] * (c * c - s * s) + d[6] * 2 * c * s);
    return h;
  }

  volumeAt(c) {
    const keep = this.c;
    this.c = c;
    this.d ||= [0, 0, 0, 0, 0, 0, 0];
    let v = 0;
    let free = 0;
    for (const g of this.rings) {
      for (let j = 0; j < N_AZ; j += 2) {
        const h = this.height(g.r, COS[j], SIN[j]);
        if (h >= g.hi) v += g.area * (g.hi - g.lo);
        else if (h > g.lo) { v += g.area * (h - g.lo); free += g.area; }
      }
    }
    this.c = keep;
    this.free = free;
    return v;
  }

  // The middle height that keeps the volume. Newton steps: the derivative is the area of the free surface.
  solve() {
    let c = this.c;
    for (let i = 0; i < 12; i++) {
      const off = this.volumeAt(c) - this.volume;
      if (Math.abs(off) < this.volume * 1e-6) break;
      c -= clamp(off / Math.max(this.free, 20), -6, 6);
    }
    this.c = c;
  }

  // ---------------------------------------------------------------- moving mesh
  initMesh() {
    const wall = this.wall;
    const R = this.R;
    // surface rings from the wall to the middle: the meniscus finely, then evenly, and a pair at the neck
    this.lip = this.lipOf(this.rest.geometry);
    const inner = [];
    for (let i = 1; i <= 14; i++) inner.push((R - this.lip) * (1 - i / 14));
    inner.push(this.neck + 0.02, this.neck - 0.02);
    inner.sort((a, b) => b - a);
    this.capRings = inner;
    const men = 10;
    this.men = men;
    const rings = wall.length + 1 + men + 1 + inner.length;
    this.nRings = rings;
    const count = rings * (N_AZ + 1);
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['aSurf', 1]]) { const a = new THREE.BufferAttribute(new Float32Array(count * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); }
    const idx = [];
    for (let k = 0; k < rings - 1; k++) {
      for (let j = 0; j < N_AZ; j++) {
        const a = k * (N_AZ + 1) + j;
        const b = a + N_AZ + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (this.top / 2) * MM, 0), this.top * MM);
    this.mesh = g;
    this.contact = Array.from({ length: N_AZ + 1 }, () => ({ s: 0, r: 0, y: 0 }));
  }

  // width of the meniscus in the GLB: from the wall to where the surface is flat
  lipOf(geometry) {
    const p = geometry.attributes.position;
    let flat = 0;
    let out = 0;
    for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)) / MM; out = Math.max(out, r); if (Math.abs(p.getY(i) / MM - this.fill) < 1e-3) flat = Math.max(flat, r); }
    return flat > out * 0.5 && out - flat > 0.5 ? out - flat : 2.6;
  }

  // The liquid of the GLB is a straight cylinder up to its rim. Where the shoulder of the glass begins below
  // that (serum), its rim lies a little inside the glass. The moving mesh keeps to the cavity, so the
  // difference is taken in over the first millimetre of movement instead of at once.
  initRest() {
    this.d = [0, 0, 0, 0, 0, 0, 0];
    this.blend = null;
    this.c = this.fill;
    this.writeMesh();
    const { position } = this.mesh.attributes;
    const W = N_AZ + 1;
    const s = this.contact[0].s;
    const turn = this.wall.findLastIndex((q) => q.r > this.R - 1e-3);
    const rim = this.fill + this.rise;
    if (this.contact[0].r > this.R - 0.02) return;
    const dr = new Float32Array(this.nRings); const dy = new Float32Array(this.nRings); const straight = new Uint8Array(this.nRings);
    for (let k = 0; k < this.nRings; k++) {
      const r = position.getX(k * W) / MM; const y = position.getY(k * W) / MM;
      if (k <= this.wall.length) {                          // up the wall: the same share of the way, on the cylinder
        const a = Math.min(k < this.wall.length ? this.arc[k] : s, s);
        if (a <= this.arc[turn]) continue;
        const t = (a - this.arc[turn]) / (s - this.arc[turn]);
        dr[k] = this.R - r; dy[k] = this.wall[turn].y + (rim - this.wall[turn].y) * t - y; straight[k] = 1;
      } else {                                              // the rim of the surface moves out with it
        const t = Math.max(0, (r - (this.contact[0].r - this.lip)) / this.lip);
        dr[k] = (this.R - this.contact[0].r) * Math.min(t, 1);
      }
    }
    this.blend = { dr, dy, straight };
  }

  takeIn() {
    const { dr, dy, straight } = this.blend;
    const d = this.d;
    const moved = this.R * (Math.hypot(d[0], d[1]) + Math.hypot(d[2], d[3])) + Math.abs(d[4]) + Math.hypot(d[5], d[6]);
    const k = 1 - THREE.MathUtils.smoothstep(moved, 0, 1.2);
    if (k === 0) return;
    const p = this.mesh.attributes.position.array;
    const n = this.mesh.attributes.normal.array;
    const W = N_AZ + 1;
    for (let i = 0; i < this.nRings; i++) {
      if (!dr[i] && !dy[i]) continue;
      for (let j = 0; j < W; j++) {
        const v = (i * W + j) * 3;
        p[v] += dr[i] * k * COS[j] * MM; p[v + 1] += dy[i] * k * MM; p[v + 2] += dr[i] * k * SIN[j] * MM;
        if (straight[i]) { n[v] += (COS[j] - n[v]) * k; n[v + 1] -= n[v + 1] * k; n[v + 2] += (SIN[j] - n[v + 2]) * k; }
      }
    }
  }

  // where the surface meets the wall in one column: first place, from the floor up, where the wall is above it
  findContact(j) {
    const { wall, arc, first } = this;
    const at = this.contact[j];
    let g0 = wall[first].y - this.height(wall[first].r, COS[j], SIN[j]) - this.rise;
    for (let i = first + 1; i < wall.length; i++) {
      const g1 = wall[i].y - this.height(wall[i].r, COS[j], SIN[j]) - this.rise;
      if (g1 >= 0) {
        const t = g1 === g0 ? 1 : clamp(-g0 / (g1 - g0), 0, 1);
        at.s = arc[i - 1] + (arc[i] - arc[i - 1]) * t;
        at.r = wall[i - 1].r + (wall[i].r - wall[i - 1].r) * t;
        at.y = wall[i - 1].y + (wall[i].y - wall[i - 1].y) * t;
        at.nr = wall[i - 1].nr + (wall[i].nr - wall[i - 1].nr) * t;
        at.ny = wall[i - 1].ny + (wall[i].ny - wall[i - 1].ny) * t;
        return at;
      }
      g0 = g1;
    }
    const q = wall[wall.length - 1];
    Object.assign(at, { s: arc[arc.length - 1], r: q.r, y: q.y, nr: q.nr, ny: q.ny });
    return at;
  }

  // the place on the wall at an arc length from the middle of the floor
  onWall(s, out) {
    const { wall, arc } = this;
    let a = 0;
    let b = arc.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (arc[m] <= s) a = m; else b = m; }
    const t = clamp((s - arc[a]) / Math.max(arc[b] - arc[a], 1e-9), 0, 1);
    out.r = wall[a].r + (wall[b].r - wall[a].r) * t;
    out.y = wall[a].y + (wall[b].y - wall[a].y) * t;
    out.nr = wall[a].nr + (wall[b].nr - wall[a].nr) * t;
    out.ny = wall[a].ny + (wall[b].ny - wall[a].ny) * t;
    return out;
  }

  writeMesh() {
    const pos = this.mesh.attributes.position.array;
    const nor = this.mesh.attributes.normal.array;
    const surf = this.mesh.attributes.aSurf.array;
    const W = N_AZ + 1;
    const line = this.line.image.data;
    const put = (k, j, r, y, nx, ny, nz, h) => {
      const i = (k * W + j) * 3;
      pos[i] = r * COS[j] * MM; pos[i + 1] = y * MM; pos[i + 2] = r * SIN[j] * MM;
      const l = 1 / Math.hypot(nx, ny, nz);
      nor[i] = nx * l; nor[i + 1] = ny * l; nor[i + 2] = nz * l;
      surf[i / 3] = h;
    };
    for (let j = 0; j <= N_AZ; j++) {
      const c = COS[j];
      const s = SIN[j];
      const at = j === N_AZ ? Object.assign(this.contact[j], this.contact[0]) : this.findContact(j);
      const hWall = at.y - this.rise;
      if (j < N_AZ) line[j] = hWall - this.fill;
      let k = 0;
      for (; k < this.wall.length; k++) {
        const q = this.arc[k] <= at.s ? this.wall[k] : at;
        put(k, j, q.r, q.y, q.nr * c, q.ny, q.nr * s, hWall);
      }
      put(k++, j, at.r, at.y, at.nr * c, at.ny, at.nr * s, hWall);
      // surface: plane, modes and meniscus, never above the inside of the shoulder
      const cap = (r, men, dMen) => {
        const h = this.height(r, c, s);
        const hi = this.ceilAt(r);
        const y = h + men;
        if (y >= hi) { put(k++, j, r, hi, 0, 1, 0, hi); return; }
        const e = 0.05;
        const dr = (this.height(r + e, c, s) - this.height(Math.max(r - e, 0), c, s)) / (r < e ? r + e : 2 * e) + dMen;
        const da = r < 0.5 ? 0 : (this.height(r, c - s * e, s + c * e) - this.height(r, c + s * e, s - c * e)) / (2 * e * r);
        put(k++, j, r, y, -(dr * c - da * s), 1, -(dr * s + da * c), h);
      };
      const lip = Math.min(this.lip, at.r * 0.5);
      for (let i = 0; i <= this.men; i++) {
        const t = i / this.men;
        const up = (1 - t) ** 3 * this.rise;
        if (i === 0) {
          const sl = (3 * this.rise) / lip;
          put(k++, j, at.r, at.y, -sl * c, 1, -sl * s, hWall);
        } else cap(at.r - lip * t, up, (3 * this.rise * (1 - t) ** 2) / lip);
      }
      for (const r of this.capRings) cap(Math.min(r, at.r - lip), 0, 0);
    }
    if (this.blend) this.takeIn();
    for (const n of ['position', 'normal', 'aSurf']) this.mesh.attributes[n].needsUpdate = true;
    this.line.needsUpdate = true;
  }

  // ---------------------------------------------------------------- bubbles
  // Each bubble keeps its shape and its place beside the wall, and goes along with the liquid line above
  // it: fully in the row at the line, less the deeper it hangs. None are added.
  initBubbles(mesh) {
    const g = mesh.geometry;
    const p = g.attributes.position;
    const { of, count } = shells(g);
    const mid = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, n: 0 }));
    for (let i = 0; i < p.count; i++) { const m = mid[of[i]]; m.x += p.getX(i) / MM; m.y += p.getY(i) / MM; m.z += p.getZ(i) / MM; m.n++; }
    const list = mid.map((m) => {
      const x = m.x / m.n; const y = m.y / m.n; const z = m.z / m.n;
      const az = (Math.atan2(z, x) / TAU + 1) % 1;
      // arc length of the place on the wall at the same height
      let s = 0;
      for (let i = this.first + 1; i < this.wall.length; i++) { const a = this.wall[i - 1]; const b = this.wall[i]; if (b.y >= y) { s = this.arc[i - 1] + (this.arc[i] - this.arc[i - 1]) * clamp((y - a.y) / Math.max(b.y - a.y, 1e-9), 0, 1); break; } }
      const w = this.onWall(s, {});
      const depth = Math.max(this.fill - y, 0);
      const r = Math.hypot(x, z);
      const gap = w.r - r;
      return { y, r, off: r - (w.r - gap * w.nr), j: az * N_AZ, s, in: gap, wy: w.y, ny: w.ny, w: Math.exp(-((depth / 9) ** 2)), c: Math.cos(az * TAU), sn: Math.sin(az * TAU), room: this.nearWall(r, y, {}).d };
    });
    p.setUsage(THREE.DynamicDrawUsage);
    g.computeBoundingSphere();
    g.boundingSphere.radius *= 1.4;
    this.bubbles = { p, of, list, base: p.array.slice(), move: new Float32Array(count * 3), rest: true };
    // arc length of the liquid line at rest
    this.d = [0, 0, 0, 0, 0, 0, 0];
    this.restArc = this.findContact(0).s;
  }

  // nearest place on the wall to a point of the section, and how far it is
  nearWall(r, y, out) {
    const { wall } = this;
    let best = Infinity;
    for (let i = this.first; i < wall.length; i++) {
      const a = wall[i - 1]; const b = wall[i];
      const dr = b.r - a.r; const dy = b.y - a.y;
      const t = clamp(((r - a.r) * dr + (y - a.y) * dy) / (dr * dr + dy * dy || 1), 0, 1);
      const x = a.r + dr * t - r; const z = a.y + dy * t - y;
      const d = x * x + z * z;
      if (d < best) { best = d; out.r = x; out.y = z; }
    }
    out.d = Math.sqrt(best);
    return out;
  }

  writeBubbles() {
    const { p, of, list, base, move } = this.bubbles;
    const w = {};
    const near = {};
    list.forEach((b, i) => {
      const j = Math.floor(b.j) % N_AZ;
      const t = b.j - Math.floor(b.j);
      const s = this.contact[j].s + (this.contact[j + 1].s - this.contact[j].s) * t;
      this.onWall(b.s + (s - this.restArc) * b.w, w);
      // the same distance from the wall as before, straight in from it
      let r = w.r - b.in * w.nr + b.off;
      let y = w.y - b.in * w.ny + (b.y - b.wy + b.in * b.ny);
      for (let k = 0; k < 3; k++) {                          // where the shoulder curves in, no closer to it than before
        this.nearWall(r, y, near);
        if (near.d >= b.room - 1e-6 || near.d < 1e-6) break;
        const step = (b.room - near.d) / near.d;
        r -= near.r * step;
        y -= near.y * step;
      }
      move[i * 3] = (r - b.r) * b.c * MM;
      move[i * 3 + 1] = (y - b.y) * MM;
      move[i * 3 + 2] = (r - b.r) * b.sn * MM;
    });
    const a = p.array;
    for (let i = 0; i < of.length; i++) { const m = of[i] * 3; const v = i * 3; a[v] = base[v] + move[m]; a[v + 1] = base[v + 1] + move[m + 1]; a[v + 2] = base[v + 2] + move[m + 2]; }
    p.needsUpdate = true;
    this.bubbles.rest = false;
  }

  // ---------------------------------------------------------------- cream
  initCream(mesh, fill) {
    const p = mesh.geometry.attributes.position;
    p.setUsage(THREE.DynamicDrawUsage);
    let top = 0;
    let R = 0;
    for (let i = 0; i < p.count; i++) { top = Math.max(top, p.getY(i) / MM); R = Math.max(R, Math.hypot(p.getX(i), p.getZ(i)) / MM); }
    this.R = R;
    const share = Float32Array.from({ length: p.count }, (_, i) => {
      const r = Math.hypot(p.getX(i), p.getZ(i)) / MM / R;
      const y = clamp((p.getY(i) / MM - fill + 1) / (top - fill + 1), 0, 1);
      return y * Math.max(0, 1 - r * r);
    });
    this.cream = { mesh, p, base: p.array.slice(), share };
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.boundingSphere.radius *= 1.1;
  }

  writeCream(x, z) {
    const { p, base, share } = this.cream;
    for (let i = 0; i < share.length; i++) { p.array[i * 3] = base[i * 3] + share[i] * x * MM; p.array[i * 3 + 2] = base[i * 3 + 2] + share[i] * z * MM; }
    p.needsUpdate = true;
  }

  // ---------------------------------------------------------------- motion
  // Forget all motion: the surface is where it rests in this pose. Used when the product is put somewhere
  // without travelling there (another product or view, a hidden page) and by the static fallback.
  settle(pose) {
    this.read(pose);
    this.slope = [...this.level]; this.rate = [0, 0];
    this.b = this.db = 0;
    this.q = [0, 0]; this.dq = [0, 0];
    this.still = true;
    this.write();
  }

  // The jar is closed: the cream lies as it was filled. Returns true if the picture changes.
  clear() {
    const was = this.active;
    this.slope = [0, 0]; this.rate = [0, 0]; this.last = null; this.still = true; this.active = false;
    if (was) this.writeCream(0, 0);
    return was;
  }

  // pose: { at: middle of the rest line in the world (m), lean: rotation without the turn (Quaternion), turn: rad }
  read(pose) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(pose.lean.clone().invert());
    this.level = [-up.x / up.y + 0, -up.z / up.y + 0];
    this.turn = pose.turn;
    this.last = { at: pose.at.clone(), v: new THREE.Vector3(), turn: pose.turn };
  }

  // One frame. Returns true while the picture still changes.
  step(dt, pose) {
    if (!this.last || dt <= 0) { this.settle(pose); return true; }
    const was = this.last;
    const same = was.at.equals(pose.at) && was.turn === pose.turn;
    if (same && this.still && was.v.lengthSq() === 0) return false;
    const from = this.level;
    const v = pose.at.clone().sub(was.at).divideScalar(dt);
    this.read(pose);
    this.last.v.copy(v);
    if (this.frozen) { this.settle(pose); this.last.v.set(0, 0, 0); return !same; }
    const f = this.f;
    // sudden change of speed in the bottle's frame, cut off beyond MAX_G
    const jolt = v.clone().sub(was.v).clampLength(0, MAX_G * G * dt).applyQuaternion(pose.lean.clone().invert());
    const most = Math.tan(rad(f.most[0]));
    const dTurn = pose.turn - was.turn;
    if (dTurn && f.carry) {                       // turning drags the liquid along a little
      const c = Math.cos(dTurn * f.carry); const s = Math.sin(dTurn * f.carry);
      const spin = (a) => [a[0] * c + a[1] * s, -a[0] * s + a[1] * c];
      this.slope = spin(this.slope); this.rate = spin(this.rate);
    }
    if (f.cream) return this.stepCream(dt, jolt, from);
    const { w } = this;
    const z = f.damping;
    const n = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / n;
    for (let a = 0; a < 2; a++) {
      const push = a ? jolt.z : jolt.x;
      this.slope[a] += (this.level[a] - from[a]) * f.follow;
      this.rate[a] -= ((f.inertia * w * w) / G) * push;
      // what is left of the lean comes late
      for (let i = 0; i < n; i++) {
        const goal = from[a] + ((this.level[a] - from[a]) * (i + 1)) / n;
        this.rate[a] += h * (-2 * z * w * this.rate[a] - w * w * (this.slope[a] - goal));
        this.slope[a] += h * this.rate[a];
      }
    }
    // Never more than a gentle swing: the speed is held back, the place of the surface never jumps.
    const off = Math.hypot(this.slope[0] - this.level[0], this.slope[1] - this.level[1]);
    const speed = Math.hypot(...this.rate) / w;
    const room = Math.sqrt(Math.max(most * most - Math.min(off, most) ** 2, (0.35 * most) ** 2));
    if (z < 1 && speed > room) { this.rate[0] *= room / speed; this.rate[1] *= room / speed; }
    const wb = w * 1.44;
    const wq = w * 1.29;
    this.db += f.bulge * jolt.y * wb;
    const j = Math.hypot(jolt.x, jolt.z);
    if (f.wave && j > 1e-6) { this.dq[0] += (f.wave * wq * (jolt.x * jolt.x - jolt.z * jolt.z)) / j; this.dq[1] += (f.wave * wq * 2 * jolt.x * jolt.z) / j; }
    this.db = clamp(this.db, -f.most[1] * wb, f.most[1] * wb);
    const lim = f.most[2] * wq;
    for (let a = 0; a < 2; a++) this.dq[a] = clamp(this.dq[a], -lim, lim);
    for (let i = 0; i < n; i++) {
      this.db += h * (-2 * z * wb * this.db - wb * wb * this.b);
      this.b += h * this.db;
      for (let a = 0; a < 2; a++) { this.dq[a] += h * (-2 * z * wq * this.dq[a] - wq * wq * this.q[a]); this.q[a] += h * this.dq[a]; }
    }
    const quiet = Math.max(off * this.R, speed * this.R, Math.abs(this.b), Math.abs(this.db) / wb, ...this.q.map(Math.abs), ...this.dq.map((x) => Math.abs(x) / wq));
    if (same && quiet < STILL) {
      this.slope = [...this.level]; this.rate = [0, 0]; this.b = this.db = 0; this.q = [0, 0]; this.dq = [0, 0];
      this.still = true;
    } else this.still = false;
    this.write();
    return true;
  }

  stepCream(dt, jolt, from) {
    const { f, w } = this;
    const n = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / n;
    let quiet = 0;
    for (let a = 0; a < 2; a++) {
      const goal = this.level[a] * f.sag;                    // mm the peak leans at rest
      this.rate[a] -= f.inertia * (a ? jolt.z : jolt.x) * 12;
      for (let i = 0; i < n; i++) { this.rate[a] += h * (-2 * f.damping * w * this.rate[a] - w * w * (this.slope[a] - goal)); this.slope[a] += h * this.rate[a]; }
      this.rate[a] = clamp(this.rate[a], -f.most[0] * w, f.most[0] * w);
      this.slope[a] = clamp(this.slope[a], -f.most[0], f.most[0]);
      quiet = Math.max(quiet, Math.abs(this.slope[a] - goal), Math.abs(this.rate[a]) / w);
    }
    this.still = quiet < STILL && from[0] === this.level[0] && from[1] === this.level[1] && this.last.v.lengthSq() === 0;
    if (this.still) { this.slope = this.level.map((l) => l * f.sag); this.rate = [0, 0]; }
    this.write();
    return true;
  }

  // Hand the surface to the meshes.
  write() {
    const spin = (x, y) => { const c = Math.cos(this.turn); const s = Math.sin(this.turn); return [x * c - y * s + 0, x * s + y * c + 0]; };     // into the turned bottle
    if (this.f.cream) {
      const [x, z] = this.still ? this.level.map((l) => l * this.f.sag) : this.slope;
      // the cream leans the way gravity pulls it: down the slope of the level plane
      const [a, b] = spin(x, z);
      this.active = a !== 0 || b !== 0;
      this.writeCream(a, b);
      return;
    }
    const upright = this.still && this.level[0] === 0 && this.level[1] === 0;
    if (upright) {
      if (this.active) { this.body.geometry = this.rest.geometry; this.body.material = this.rest.material; }
      if (this.bubbles && !this.bubbles.rest) { this.bubbles.p.array.set(this.bubbles.base); this.bubbles.p.needsUpdate = true; this.bubbles.rest = true; }
      this.line.image.data.fill(0);
      this.line.needsUpdate = true;
      this.active = false;
      this.c = this.fill;
      return;
    }
    const [lx, lz] = spin(this.level[0], this.level[1]);
    const [dx, dz] = spin(this.slope[0] - this.level[0], this.slope[1] - this.level[1]);
    const c2 = Math.cos(2 * this.turn); const s2 = Math.sin(2 * this.turn);
    this.d = [lx, lz, dx, dz, this.b, this.q[0] * c2 - this.q[1] * s2, this.q[0] * s2 + this.q[1] * c2];
    this.solve();
    this.writeMesh();
    if (this.bubbles) this.writeBubbles();
    if (!this.active) { this.body.geometry = this.mesh; this.body.material = this.material; this.active = true; }
  }
}
