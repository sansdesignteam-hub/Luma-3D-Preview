// Luma 3D preview, D-023: printed artwork drawn from its outlines instead of from a picture.
// The outlines are the paths of the handover SVG files, joined and written by
// design/3d/tools/vector_art.py (format described there). Nothing is typed or drawn again.
//
// How a pixel is coloured: the sheet is divided into small cells and every cell has a list of the
// edges in and around it. The shader takes the nearest edge of the cell the pixel is in, measures
// how far away it is on the screen, and from that how much of the pixel is inked. The edge is
// therefore one pixel wide at any zoom. From a distance, where a pixel covers more than a stroke,
// the filtered picture is used as before, with a soft change between the two.
import * as THREE from 'three';

const CELL = 0.5;            // mm
const REACH = 0.15;          // mm around a cell: half of the widest pixel the outlines are used for
const ROW = 1024;            // width of the edge texture
// the point of a cell that is known to be inside or outside; the one farthest from any edge is used
export const REFS = [[0.5, 0.5], [0.23, 0.31], [0.79, 0.27], [0.29, 0.77]];

// null if the file cannot be had: the print then comes from its picture at every distance
// fade: size of a pixel on the sheet, in mm, where the change to the picture begins and ends. Set by
// comparing both with the same view drawn 8 x 8 times finer (reports/d023/sharpness): the carton's
// outlines stay ahead of its coarser picture longer than those of the label.
export const FADE = { carton: [0.2, 0.3], label: [0.09, 0.14] };
export async function loadOutlines(url, fade) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    const art = decode(await res.arrayBuffer());
    const built = buildGrid(art);
    built.uniforms.uVaFade.value.set(...fade);
    return { ...art, ...built };
  } catch (err) {
    console.warn(`outlines not used: ${url}`, err);
    return null;
  }
}

export function decode(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x3141564c) throw new Error('not an outline file');
  const contours = view.getUint32(4, true);
  const size = [view.getFloat32(8, true), view.getFloat32(12, true)];
  const b = new Uint8Array(buffer, 16);
  let i = 0;
  const varint = () => { let v = 0; let s = 1; let c; do { c = b[i++]; v += (c & 127) * s; s *= 128; } while (c > 127); return v; };
  const signed = () => { const v = varint(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const list = [];
  let points = 0;
  let x0 = 0; let y0 = 0;
  for (let k = 0; k < contours; k++) {
    const n = varint();
    const p = new Float64Array(n * 2);
    let x = x0; let y = y0;
    for (let j = 0; j < n; j++) {
      x += signed(); y += signed();
      p[2 * j] = x / 1000; p[2 * j + 1] = y / 1000;
      if (!j) { x0 = x; y0 = y; }
    }
    list.push(p);
    points += n;
  }
  return { size, contours: list, points };
}

function buildGrid({ size, contours, points }) {
  const nx = Math.ceil(size[0] / CELL); const ny = Math.ceil(size[1] / CELL);
  const cells = nx * ny;
  const seg = new Float64Array(points * 4);
  let n = 0;
  for (const p of contours) {
    const m = p.length;
    for (let j = 0; j < m; j += 2) {
      const k = (j + 2) % m;
      seg[n++] = p[j]; seg[n++] = p[j + 1]; seg[n++] = p[k]; seg[n++] = p[k + 1];
    }
  }
  const clampX = (v) => Math.min(nx - 1, Math.max(0, v));
  const clampY = (v) => Math.min(ny - 1, Math.max(0, v));
  // every cell whose box, grown by REACH, is touched by the edge
  const each = (s, fn) => {
    const ax = seg[s]; const ay = seg[s + 1]; const bx = seg[s + 2]; const by = seg[s + 3];
    const ix0 = clampX(Math.floor((Math.min(ax, bx) - REACH) / CELL)); const ix1 = clampX(Math.floor((Math.max(ax, bx) + REACH) / CELL));
    const iy0 = clampY(Math.floor((Math.min(ay, by) - REACH) / CELL)); const iy1 = clampY(Math.floor((Math.max(ay, by) + REACH) / CELL));
    const many = ix1 > ix0 && iy1 > iy0;
    const ex = bx - ax; const ey = by - ay;
    const r = (CELL / 2 + REACH) * (Math.abs(ex) + Math.abs(ey));
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        if (many && Math.abs(ex * ((iy + 0.5) * CELL - ay) - ey * ((ix + 0.5) * CELL - ax)) > r) continue;   // the line passes beside the box
        fn(iy * nx + ix);
      }
    }
  };
  const count = new Uint32Array(cells);
  for (let s = 0; s < n; s += 4) each(s, (c) => { count[c]++; });
  const start = new Uint32Array(cells + 1);
  for (let c = 0; c < cells; c++) start[c + 1] = start[c] + count[c];
  const total = start[cells];
  const fill = start.slice(0, cells);
  const list = new Uint32Array(total);
  for (let s = 0; s < n; s += 4) each(s, (c) => { list[fill[c]++] = s; });

  // inside or outside, for all points of one row of reference points at once: where the row cuts the outlines
  const inside = [];
  for (const [rx, ry] of REFS) {
    const cuts = Array.from({ length: ny }, () => []);
    for (let s = 0; s < n; s += 4) {
      const ay = seg[s + 1]; const by = seg[s + 3];
      if (ay === by) continue;
      const lo = Math.max(0, Math.ceil(Math.min(ay, by) / CELL - ry) - 1);
      const hi = Math.min(ny - 1, Math.floor(Math.max(ay, by) / CELL - ry) + 1);
      for (let iy = lo; iy <= hi; iy++) {
        const y = (iy + ry) * CELL;
        if ((ay > y) !== (by > y)) cuts[iy].push(seg[s] + (seg[s + 2] - seg[s]) * (y - ay) / (by - ay));
      }
    }
    const flag = new Uint8Array(cells);
    for (let iy = 0; iy < ny; iy++) {
      const row = cuts[iy].sort((a, b) => a - b);
      let k = 0;
      for (let ix = 0; ix < nx; ix++) {
        const x = (ix + rx) * CELL;
        while (k < row.length && row[k] < x) k++;
        flag[iy * nx + ix] = k & 1;
      }
    }
    inside.push(flag);
  }

  const height = Math.max(1, Math.ceil(total / ROW));
  const edges = new Float32Array(ROW * height * 4);
  const table = new Uint32Array(cells);
  let most = 0; let busy = 0;
  for (let c = 0; c < cells; c++) {
    const m = count[c];
    const ox = (c % nx) * CELL; const oy = Math.floor(c / nx) * CELL;
    let ref = 0; let best = -1;
    if (m) {
      busy++;
      if (m > most) most = m;
      REFS.forEach(([rx, ry], r) => {
        let near = Infinity;
        for (let k = start[c]; k < start[c + 1]; k++) {
          const s = list[k];
          const ex = seg[s + 2] - seg[s]; const ey = seg[s + 3] - seg[s + 1];
          const qx = ox + rx * CELL - seg[s]; const qy = oy + ry * CELL - seg[s + 1];
          const t = Math.min(1, Math.max(0, (qx * ex + qy * ey) / (ex * ex + ey * ey)));
          near = Math.min(near, Math.hypot(qx - ex * t, qy - ey * t));
        }
        if (near > best) { best = near; ref = r; }
      });
    }
    const rx = ox + REFS[ref][0] * CELL; const ry = oy + REFS[ref][1] * CELL;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const s = list[k];
      edges[4 * k] = seg[s] - rx; edges[4 * k + 1] = seg[s + 1] - ry; edges[4 * k + 2] = seg[s + 2] - rx; edges[4 * k + 3] = seg[s + 3] - ry;
    }
    // 20 bits start, 9 bits number of edges, 2 bits reference point, 1 bit inside
    table[c] = ((start[c] << 12) | (Math.min(m, 511) << 3) | (ref << 1) | inside[ref][c]) >>> 0;
  }
  if (total > 0xfffff || most > 511) throw new Error(`outline grid too dense: ${total} edges, ${most} in one cell`);

  const edgeTex = new THREE.DataTexture(edges, ROW, height, THREE.RGBAFormat, THREE.FloatType);
  const cellTex = new THREE.DataTexture(table, nx, ny, THREE.RedIntegerFormat, THREE.UnsignedIntType);
  cellTex.internalFormat = 'R32UI';
  for (const t of [edgeTex, cellTex]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 4; t.needsUpdate = true; }
  return {
    uniforms: { uVaEdge: { value: edgeTex }, uVaCell: { value: cellTex }, uVaSize: { value: new THREE.Vector2(...size) }, uVaFade: { value: new THREE.Vector2() } },
    grid: { cells: [nx, ny], busy, edges: total, most, bytes: edges.byteLength + table.byteLength },
  };
}

// float vaInk(vec2 uv, float picture): how much of this pixel is inked. uv runs 0..1 over the
// sheet, y down; `picture` is what the filtered texture says, used from a distance.
export const OUTLINE_GLSL = `
  uniform highp sampler2D uVaEdge; uniform highp usampler2D uVaCell; uniform vec2 uVaSize; uniform vec2 uVaFade;
  float vaInk(vec2 uv, float picture) {
    highp vec2 mm = uv * uVaSize;
    highp vec2 px = dFdx(mm); highp vec2 py = dFdy(mm);
    // size of this pixel on the sheet (its longer side): above uVaFade.y the picture is used alone
    float far = smoothstep(uVaFade.x, uVaFade.y, max(length(px), length(py)));
    if (far >= 1.0) return picture;
    #ifdef VA_WRAP
      mm.x = mod(mm.x, uVaSize.x);
    #endif
    ivec2 grid = textureSize(uVaCell, 0);
    highp vec2 cellAt = floor(mm / ${CELL.toFixed(3)});
    ivec2 ic = ivec2(cellAt);
    if (ic.x < 0 || ic.y < 0 || ic.x >= grid.x || ic.y >= grid.y) return picture * far;
    highp uint cell = texelFetch(uVaCell, ic, 0).r;
    int first = int(cell >> 12u); int count = int((cell >> 3u) & 511u); int ref = int((cell >> 1u) & 3u);
    bool inside = (cell & 1u) == 1u;
    float ink = inside ? 1.0 : 0.0;
    if (count > 0) {
      highp vec2 r = ref == 0 ? vec2(${REFS[0]}) : ref == 1 ? vec2(${REFS[1]}) : ref == 2 ? vec2(${REFS[2]}) : vec2(${REFS[3]});
      highp vec2 p = mm - (cellAt + r) * ${CELL.toFixed(3)};          // from the reference point
      highp float best = 1e9; highp vec2 away = vec2(1.0, 0.0);
      for (int i = first; i < first + count; i++) {
        highp vec4 s = texelFetch(uVaEdge, ivec2(i & ${ROW - 1}, i >> ${Math.log2(ROW)}), 0);
        highp vec2 e = s.zw - s.xy; highp vec2 q = p - s.xy;
        highp vec2 g = q - e * clamp(dot(q, e) / dot(e, e), 0.0, 1.0);
        highp float d = dot(g, g);
        if (d < best) { best = d; away = g; }
        // does the edge lie between the reference point and here?
        if (((p.x * s.y > p.y * s.x) != (p.x * s.w > p.y * s.z))
          && ((e.x * q.y > e.y * q.x) != (e.y * s.x > e.x * s.y))) inside = !inside;
      }
      highp float d = sqrt(best);
      vec2 n = d > 1e-7 ? vec2(away / d) : vec2(1.0, 0.0);
      float wide = max(length(vec2(dot(px, n), dot(py, n))), 1e-6);     // one pixel, measured across the edge
      ink = clamp(0.5 + (inside ? d : -d) / wide, 0.0, 1.0);
    }
    return mix(ink, picture, far);
  }
`;
