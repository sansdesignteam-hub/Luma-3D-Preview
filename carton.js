// Luma 3D preview, D-022: the secondary carton. Loaded by app.js; the GLB of a carton is only
// fetched when its view is opened. Geometry, hinges and motion tables come from
// design/3d/common/carton_kit.py through the carton's meta file, so this module has no numbers
// of its own for a product: the other three cartons only need their GLB, meta and reference crops.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MM = 0.001;
const rad = THREE.MathUtils.degToRad;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (k) => k * k * (3 - 2 * k);
const ramp = (v, a, b) => smooth(clamp01((v - a) / (b - a)));

// ------------------------------------------------------------------ motion
// Opening progress 0..1 -> hinge angles in degrees (0 = closed). Lid and tongue go first, the
// dust flaps follow; closing runs the same tables backwards.
export function hingeAngles(meta, open) {
  const at = ([[p0, a0], [p1, a1]]) => a0 + (a1 - a0) * ramp(open, p0, p1);
  const lid = at(meta.tracks.lid);
  const table = meta.hinges.tongue.by_lid_deg;
  const i = Math.min(table.length - 2, Math.max(0, Math.floor(lid / (table[1][0] - table[0][0]))));
  const k = clamp01((lid - table[i][0]) / (table[i + 1][0] - table[i][0]));
  const tongue = table[i][1] + (table[i + 1][1] - table[i][1]) * k;
  return { lid, tongue, dustA: at(meta.tracks.dustA), dustB: at(meta.tracks.dustB) };
}

// stand the carton at x (metres) on the table
export function moveCarton(entry, x) {
  entry.root.position.x = x;
  entry.shared.uLumaCavityBox.value.x = x;
}

export function poseCarton(entry, open) {
  const a = hingeAngles(entry.meta, open);
  for (const [name, hinge] of Object.entries(entry.meta.hinges)) {
    const node = entry.nodes[hinge.node];
    if (!node) continue;
    node.quaternion.setFromAxisAngle(entry.axes[name], rad(a[name]));
    // bent back past flat, the panel turns about the outside line of its fold (see carton_kit.py)
    const o = entry.back[name];
    if (o) node.position.copy(entry.rest[name]).add(o).sub(TMP.copy(o).applyAxisAngle(entry.axes[name], rad(Math.max(0, a[name] - hinge.flat_deg))));
  }
  entry.shared.uLumaCavity.value.z = 0.3 + 0.7 * clamp01(a.lid / 60);     // a closed lid shuts the light out
  entry.open = open;
  return a;
}

// Where the product is on its way out of the carton. `out` 0 = standing in the carton, 1 =
// standing beside it. Straight up through the top opening until the base is above the open dust
// flap, across, and down. Millimetres in the carton's own frame; yaw in radians.
export function makeFit(meta, size, cfg = {}) {
  const [W] = meta.outer_mm;
  const hinge = meta.hinges.dustB;
  const len = meta.closure.dust_len_mm.B;
  const openDeg = hinge.open_deg;
  const board = meta.board_mm;                        // a flap bent back turns about the outside of its fold
  const tipY = hinge.pivot_mm[1] + len * Math.sin(rad(openDeg)) + board;
  const tipX = hinge.pivot_mm[0] - len * Math.cos(rad(openDeg)) + board;
  const yawIn = rad(cfg.yaw || 0);
  // footprint of the product when it stands in the carton (turned by yawIn) and beside it
  const inX = yawIn ? [size.min.z, size.max.z] : [size.min.x, size.max.x];
  const inZ = yawIn ? [-size.max.x, -size.min.x] : [size.min.z, size.max.z];
  const seat = [-(inX[0] + inX[1]) / 2, meta.cavity.floor_y, -(inZ[0] + inZ[1]) / 2];
  const liftY = tipY + (cfg.clear ?? 3);
  const side = Math.max(tipX, W / 2) + (cfg.gap ?? 10) - size.min.x;
  const T = { lift: [0, 0.47], across: [0.4, 0.76], down: [0.7, 1] };
  const fit = {
    seat, liftY, side, yawIn, tipX, tipY,
    free: T.across[1],                       // from here on the product is clear of the carton
    spare: {
      x: (meta.cavity.x[1] - meta.cavity.x[0] - (inX[1] - inX[0])) / 2,
      z: (meta.cavity.z[1] - meta.cavity.z[0] - (inZ[1] - inZ[0])) / 2,
      top: meta.cavity.ceiling_y - meta.cavity.floor_y - size.max.y,
    },
    at(out) {
      const up = ramp(out, ...T.lift);
      const over = ramp(out, ...T.across);
      const down = ramp(out, ...T.down);
      return {
        x: seat[0] + (side - seat[0]) * over,
        y: seat[1] + (liftY - seat[1]) * up - liftY * down,
        z: seat[2] * (1 - over),
        yaw: yawIn * (1 - over),
        lift: up * (1 - down),               // 0 on the table or the carton floor, 1 at the top
        ground: out >= T.down[0] ? clamp01(1 - (liftY * (1 - down)) / 70) : 0,   // contact shadow on the table
      };
    },
  };
  return fit;
}

// ------------------------------------------------------------------ materials
// Paper is drawn without the page's tone mapping, like the label ink of the products, so the
// printed colours can be checked against the palette, and with its own small studio, so that the
// brightness of a panel is a number that can be set and measured:
//   key   the page's key light (same direction, it turns with the camera and casts the same
//         shadow), taken as a soft box at a finite distance: a panel is a little brighter toward
//         the box, which gives every panel its gradient
//   fill  a broad wall of light around the camera: a panel that faces the camera gets most of it
//   sky   the top strip of the studio, for faces that look up; a little weaker toward the table
//   table the light the sweep throws back on the foot of an upright panel, and the dark line of
//         contact right at the table
// The sum is 0.96 on a panel seen straight on and never goes past 1 (the printed colour itself):
// paper cannot read lighter than its HEX. Panels in the shade keep their hue and warm slightly.
// The weights were solved for: straight on 0.96, front panel of the three-quarter view 0.90, its
// side panel 0.60, its top just under 1.
const STUDIO = { key: 0.378, fill: 0.419, sky: 0.528, wrap: 0.3, distance: 0.75, foot: 0.1, bounce: 0.03, contact: 0.07, warm: [1.1, 1.0, 0.88], grain: 0.014, fibre: 0.03 };
const PAPER_GLSL = `
  uniform vec4 uLumaCavity; uniform vec4 uLumaCavityBox;
  uniform vec3 uLumaKeyDir; uniform vec3 uLumaView; uniform vec3 uLumaSky; uniform vec3 uLumaMid;
  uniform vec4 uLumaStudio;                       // soft box distance (m), fibre slope, grain, key shadow on/off
  uniform sampler2D uLumaGrain; uniform vec2 uLumaBlank;
  varying vec3 vLumaWorld; varying vec3 vLumaLocal;
  vec3 lumaToLinear(vec3 c) { return mix(pow(c * 0.9478672986 + 0.0521327014, vec3(2.4)), c * 0.0773993808, vec3(lessThanEqual(c, vec3(0.04045)))); }
  // Paper grain, fixed to the board (millimetres on the sheet): xy = slope of the fibres, z = how
  // much lighter or darker the spot is. Two scales so the tile does not show. It fades out when a
  // pixel covers more than a fibre, so from a distance the board is even and nothing shimmers.
  vec3 lumaGrain(vec2 mm) {
    vec2 w = fwidth(mm);
    float fade = 1.0 - smoothstep(0.09, 0.3, max(w.x, w.y));
    vec3 a = texture2D(uLumaGrain, mm / 16.0).rgb * 2.0 - 1.0;
    vec3 b = texture2D(uLumaGrain, mm.yx / 6.7 + 0.37).rgb * 2.0 - 1.0;
    return (a * 0.6 + vec3(b.y, b.x, b.z) * 0.4) * fade;
  }
`;
const NORMAL_CHUNK = THREE.ShaderChunk.normal_fragment_maps.replace(
  'mapN.xy *= normalScale;',
  'mapN.xy *= normalScale; mapN.xy += lGrain.xy * uLumaStudio.y; mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.0 ) );',
);

// A tile of paper grain, made once: smooth noise at three sizes (0.06 to 0.2 mm), a little longer
// along the sheet than across it. Seeded, so every load and every screenshot shows the same paper.
let grainTexture = null;
function grain() {
  if (grainTexture) return grainTexture;
  const n = 256;
  let seed = 20261207;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const h = new Float32Array(n * n);
  for (const [cx, cy, amp] of [[72, 96, 0.4], [128, 168, 0.35], [256, 256, 0.25]]) {
    const lat = new Float32Array(cx * cy);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd() * 2 - 1;
    const at = (ix, iy) => lat[((iy % cy) + cy) % cy * cx + ((ix % cx) + cx) % cx];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const fx = x * cx / n; const fy = y * cy / n;
        const ix = Math.floor(fx); const iy = Math.floor(fy);
        const tx = smooth(fx - ix); const ty = smooth(fy - iy);
        const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
        const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
        h[y * n + x] += (top + (bot - top) * ty) * amp;
      }
    }
  }
  const data = new Uint8Array(n * n * 4);
  const hAt = (x, y) => h[((y + n) % n) * n + ((x + n) % n)];
  const byte = (v) => Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * v)));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      data[i] = byte((hAt(x + 1, y) - hAt(x - 1, y)) * 2.2);
      data[i + 1] = byte((hAt(x, y + 1) - hAt(x, y - 1)) * 2.2);
      data[i + 2] = byte(hAt(x, y) * 1.6);
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  grainTexture = t;
  return t;
}

function paper(kind, old, shared, look, maxAniso) {
  const m = new THREE.MeshStandardMaterial({
    name: old.name, metalness: 0, toneMapped: false, envMapIntensity: 0, roughness: 1,
  });
  if (kind === 'edge') m.color.set(look.edge);
  if (old.map) {
    m.map = old.map;
    m.map.anisotropy = maxAniso;
    m.map.wrapS = m.map.wrapT = THREE.ClampToEdgeWrapping;
    if (kind === 'exterior') m.map.colorSpace = THREE.NoColorSpace;      // the map is ink coverage, not a colour
    m.map.needsUpdate = true;
  }
  if (kind === 'exterior' && old.normalMap) {
    m.normalMap = old.normalMap;
    m.normalMap.anisotropy = maxAniso;
    m.normalScale = new THREE.Vector2(look.emboss, look.emboss);
  }
  const u = kind === 'exterior'
    ? { ...shared, uLumaPaper: { value: new THREE.Color().setStyle(look.paper, THREE.LinearSRGBColorSpace) }, uLumaInk: { value: new THREE.Color().setStyle(look.ink, THREE.LinearSRGBColorSpace) } }
    : shared;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLumaWorld; varying vec3 vLumaLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLumaWorld = (modelMatrix * vec4(position, 1.0)).xyz; vLumaLocal = position;');
    let f = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PAPER_GLSL}${kind === 'exterior' ? 'uniform vec3 uLumaPaper; uniform vec3 uLumaInk;' : ''}`);
    if (kind === 'exterior') {
      // two printed colours, mixed the way the artwork file mixes them (in display values)
      f = f.replace('#include <map_fragment>', `diffuseColor.rgb = lumaToLinear(mix(uLumaPaper, uLumaInk, texture2D(map, vMapUv).r));
        vec3 lGrain = lumaGrain(vMapUv * uLumaBlank);`)
        .replace('#include <normal_fragment_maps>', NORMAL_CHUNK);
    }
    // faces without the print's coordinates take the grain from where they are on their own panel
    const grainHere = kind === 'exterior' ? '' : `
          vec3 lGrain = lumaGrain(vec2(vLumaLocal.x + 0.37 * vLumaLocal.z, vLumaLocal.y + 0.61 * vLumaLocal.z) * 1000.0);`;
    // inside the box only the part of the studio seen through the opening lights the board
    const cavity = kind === 'cavity' ? `
          float lD = max(uLumaCavity.x - vLumaWorld.y, 0.0) / (uLumaCavity.y * uLumaCavity.z);
          // only between the walls. The strip of the bottom lid that shows in the groove under the
          // rounded dust-flap folds is outside: it lies in the shade of the fold above it (0.45, by eye)
          vec2 lIn = step(abs(vLumaWorld.xz - uLumaCavityBox.xy), uLumaCavityBox.zw);
          lB *= mix(0.45, 1.0 / (1.0 + lD * lD), lIn.x * lIn.y);` : `
          float lUp = 1.0 - abs(lG.y);
          lB += ${STUDIO.bounce.toFixed(3)} * lUp * exp(-max(vLumaWorld.y, 0.0) / 0.05);
          lB *= 1.0 - ${STUDIO.contact.toFixed(3)} * lUp * exp(-max(vLumaWorld.y, 0.0) / 0.005);`;
    shader.fragmentShader = f.replace('#include <opaque_fragment>', `
        {${grainHere}
          vec3 lN = normalize(inverseTransformDirection(normal, viewMatrix));
          vec3 lG = normalize(inverseTransformDirection(nonPerturbedNormal, viewMatrix));
          vec3 lTo = uLumaKeyDir * uLumaStudio.x + uLumaMid - vLumaWorld;
          float lDist = length(lTo);
          lTo /= lDist;
          float lSh = 1.0;
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            DirectionalLightShadow lS = directionalLightShadows[ 0 ];
            lSh = receiveShadow ? getShadow(directionalShadowMap[ 0 ], lS.shadowMapSize, lS.shadowIntensity, lS.shadowBias, lS.shadowRadius, vDirectionalShadowCoord[ 0 ]) : 1.0;
            // a face turned away from the key is not in its own cast shadow; the wrapped light stays soft
            lSh = mix(1.0, lSh, uLumaStudio.w * smoothstep(0.0, 0.12, dot(lG, lTo)));
          #endif
          float lK = max((dot(lN, lTo) + ${STUDIO.wrap.toFixed(2)}) / ${(1 + STUDIO.wrap).toFixed(2)}, 0.0) * (uLumaStudio.x * uLumaStudio.x) / (lDist * lDist) * lSh;
          float lF = 0.5 + 0.5 * dot(lN, uLumaView);
          // the top strip reaches the foot of the carton a little less than its top
          float lT = (0.5 + 0.5 * dot(lN, uLumaSky)) * (${(1 - STUDIO.foot).toFixed(2)} + ${STUDIO.foot.toFixed(2)} * clamp(vLumaWorld.y / (2.0 * uLumaMid.y), 0.0, 1.0));
          float lB = ${STUDIO.key.toFixed(3)} * lK + ${STUDIO.fill.toFixed(3)} * lF * lF + ${STUDIO.sky.toFixed(3)} * lT;${cavity}
          lB *= 1.0 + lGrain.z * uLumaStudio.z;
          // soft shoulder: the brightest panel comes up to the printed colour and never passes it
          lB = lB < 0.9 ? lB : 0.9 + 0.1 * tanh((lB - 0.9) / 0.1);
          vec3 lWarm = mix(vec3(1.0), vec3(${STUDIO.warm.map((v) => v.toFixed(2)).join(', ')}), clamp(1.0 - lB / 0.95, 0.0, 1.0));
          outgoingLight = diffuseColor.rgb * lB * lWarm;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `luma-carton-${kind}-5`;
  return m;
}

// The page's studio turns with the camera (app.js, syncRig). This sets the carton's own lights
// to match: `keyDir` is the key light's direction in the rig, `az` the rig's turn, `view` the
// unit vector from the orbit target to the camera.
const Y_UP = new THREE.Vector3(0, 1, 0);
export function studioCarton(entry, { keyDir, az, view }) {
  const s = entry.shared;
  const up = view.y;
  // from below the table the studio is mirrored, so the bottom lid is lit like the top
  const below = THREE.MathUtils.smoothstep(-up, 0.5, 0.9);
  const k = s.uLumaKeyDir.value.copy(keyDir).normalize();
  k.y *= 1 - 2 * below;
  k.normalize().applyAxisAngle(Y_UP, az);
  s.uLumaView.value.copy(view);
  // seen from above or below, "up" in the picture is level with the table: the top strip of the
  // studio stays at the top of the picture, as the key light does (D-019)
  const steep = THREE.MathUtils.smoothstep(Math.abs(up), 0.5, 0.9);
  const sign = up < 0 ? 1 : -1;
  s.uLumaSky.value.set(sign * Math.sin(az) * steep, 1 - steep, sign * Math.cos(az) * steep).normalize();
  s.uLumaMid.value.set(entry.root.position.x, entry.meta.outer_mm[2] * MM / 2, 0);
  s.uLumaStudio.value.w = 1 - below;
}

const KIND = { LumaCartonExterior: 'exterior', LumaCartonInterior: 'interior', LumaCartonCavity: 'cavity', LumaCartonEdge: 'edge' };

// ------------------------------------------------------------------ loading
const loaded = new Map();
const TMP = new THREE.Vector3();

export function loadCarton(product, renderer) {
  if (loaded.has(product.id)) return loaded.get(product.id).promise;
  const cfg = product.carton;
  const entry = { id: product.id, root: null, nodes: {}, axes: {}, rest: {}, back: {}, meta: null, triangles: 0, open: 0, shared: null };
  entry.promise = (async () => {
    const [gltf, meta] = await Promise.all([
      new GLTFLoader().loadAsync(cfg.model),
      fetch(cfg.metaUrl).then((r) => r.json()),
    ]);
    entry.meta = meta;
    const look = { paper: meta.colours.paper, ink: meta.colours.ink, edge: meta.colours.edge, emboss: 1, ...cfg.look };
    const ex = meta.textures.exterior;
    const blank = [ex.px[0] / ex.px_per_mm, ex.px[1] / ex.px_per_mm];        // the sheet in millimetres
    entry.shared = {
      uLumaKeyDir: { value: new THREE.Vector3(-0.26, 0.41, 0.42).normalize() },
      uLumaView: { value: new THREE.Vector3(0, 0, 1) },
      uLumaSky: { value: new THREE.Vector3(0, 1, 0) },
      uLumaMid: { value: new THREE.Vector3(0, meta.outer_mm[2] * MM / 2, 0) },
      uLumaStudio: { value: new THREE.Vector4(STUDIO.distance, STUDIO.fibre, STUDIO.grain, 1) },
      uLumaGrain: { value: grain() },
      uLumaBlank: { value: new THREE.Vector2(blank[0], blank[1]) },
      // rim height (m), how far the studio light reaches down (m), how open the top is
      uLumaCavity: { value: new THREE.Vector4(meta.cavity.rim_y * MM, 0.42 * Math.min(meta.inner_mm[0], meta.inner_mm[1]) * MM, 1, 0) },
      // where the cavity is on the table: centre x, z and half sizes (m)
      uLumaCavityBox: { value: new THREE.Vector4(0, 0, (meta.cavity.x[1] + 0.02) * MM, (meta.cavity.z[1] + 0.02) * MM) },
    };
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const cache = new Map();
    const root = gltf.scene;
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (!cache.has(o.material)) cache.set(o.material, KIND[o.material.name] ? paper(KIND[o.material.name], o.material, entry.shared, look, maxAniso) : o.material);
      o.material = cache.get(o.material);
      o.castShadow = true;
      o.receiveShadow = true;
      entry.triangles += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
    });
    for (const [name, hinge] of Object.entries(meta.hinges)) {
      entry.nodes[hinge.node] = root.getObjectByName(hinge.node);
      entry.axes[name] = new THREE.Vector3(...hinge.axis).normalize();
      entry.rest[name] = entry.nodes[hinge.node].position.clone();
      if (hinge.back_mm) entry.back[name] = new THREE.Vector3(...hinge.back_mm).multiplyScalar(MM);
    }
    entry.nodes.CartonBody = root.getObjectByName('CartonBody');
    root.visible = false;
    entry.root = root;
    poseCarton(entry, 0);
    return entry;
  })();
  loaded.set(product.id, entry);
  entry.promise.catch(() => loaded.delete(product.id));
  return entry.promise;
}

export const cartonLoaded = (id) => loaded.get(id)?.root ? loaded.get(id) : null;
export const cartonRequested = () => [...loaded.keys()];
