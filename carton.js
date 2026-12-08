// Luma 3D preview, D-022: the secondary carton. Loaded by app.js; the GLB of a carton is only
// fetched when its view is opened. Geometry, hinges and motion tables come from
// design/3d/common/carton_kit.py through the carton's meta file, so this module has no numbers
// of its own for a product: the other three cartons only need their GLB, meta and reference crops.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadOutlines, FADE, OUTLINE_GLSL } from './vector.js';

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
// Mark left in the stencil buffer where the carton is the nearest surface (D-023, see app.js).
export const CARTON_STENCIL = 1;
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
// Raised print (D-023). The shape is geometry; these numbers only say how strongly the studio
// answers to its slopes, so that a rise of 0.4 mm reads from across the table:
//   lift   extra light on a slope turned to the key, less on one turned away
//   sheen  light added to the ink on the slope turned to the key, between the ink's and the paper's
//          colour: the ink is too dark to show a rise by shading alone. Broad and weak, as on matte board
//   shade  the fine shadow on the side away from the key; low: the light is taken to come in this much lower
//   far    from a distance a slope is hardly a pixel wide and half lost: there all of it is drawn this much stronger
//   deep   the most a slope or its shadow may take away: on matte board it never goes black
//   glow   the most the sheen may add: the ink keeps its colour on the lit side
//   calm   what is left of the light edge (lift and sheen) where the front panel lies in the shade or is seen at an
//          angle (D-025): there a light edge of full strength stands out from the darker board like the border of a sticker
//   lid    from a distance more of it, and a longer fine shadow, for the lid: the first views see it at a low angle
const RELIEF = { lift: 1.0, sheen: 0.36, shade: 0.55, low: 0.4, far: 2.8, deep: 0.5, lid: 1.6, glow: 0.15, calm: 0.16 };
const RELIEF_GLSL = `
  uniform sampler2D uLumaHeight; uniform vec4 uLumaRelief; uniform float uLumaLid; uniform vec3 uLumaLidKey; uniform vec2 uLumaPx; uniform vec3 uLumaRise;         // height (mm), slope at the end of the picture's range, strength from a distance
  varying vec3 vLumaFlat; varying vec3 vLumaRight; varying vec3 vLumaDown;
  // walks from here toward the light over the height picture: does the print stand in the way?
  float lumaFineShade(vec2 uv, vec3 toLight, vec3 flatN, float stretch) {
    vec2 dir = vec2(dot(toLight, normalize(vLumaRight)), dot(toLight, normalize(vLumaDown)));
    float len = max(length(dir), 1e-4);
    float climb = uLumaRelief.w / stretch * max(dot(toLight, flatN), 0.05) / len;
    float here = texture2D(uLumaHeight, uv).b * uLumaRise.x; float most = 0.0;
    for (int i = 1; i <= 7; i++) {
      float t = 0.15 * stretch * float(i);
      most = max(most, texture2D(uLumaHeight, uv + dir / len * t / uLumaBlank).b * uLumaRise.x - here - climb * t);
    }
    return smoothstep(0.0, 0.45, most / uLumaRise.x);
  }
`;
const PAPER_GLSL = `
  uniform vec4 uLumaCavity; uniform vec4 uLumaCavityBox;
  uniform vec3 uLumaKeyDir; uniform vec3 uLumaView; uniform vec3 uLumaSky; uniform vec3 uLumaMid;
  uniform vec4 uLumaStudio;                       // soft box distance (m), fibre slope, grain, key shadow on/off
  uniform sampler2D uLumaGrain; uniform vec2 uLumaBlank; uniform float uLumaFold; uniform vec3 uLumaEdge;
  varying vec3 vLumaWorld; varying vec3 vLumaLocal;
  // The round of a fold is thinner than a pixel from a distance. Where it turns away at the carton's
  // outline it goes dark over a fraction of a pixel, and the one shading value a pixel gets then hits or
  // misses that strip: a row of dark dots along the outline. So a pixel that holds much of the round takes
  // the direction the round has on average over the pixel: n is turned toward the eye until it faces it as
  // much as the last pixel of a round of this radius does. Close up, and on flat board, nothing changes.
  vec3 lumaRound(vec3 n, vec3 eye, float most) {
    float d = dot(n, eye);
    if (d >= most) return n;
    vec3 side = n - d * eye;
    return normalize(side / max(length(side), 1e-4) * sqrt(1.0 - most * most) + eye * most);
  }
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

// `art`: the outlines of the print on this face (vector.js), or null if they did not load; then
// the print comes from its picture at every distance.
// `piece`: for the raised print, its flat panel (meta.relief) and the height picture.
// Flat everywhere: the paper grain is added in the code that reads a normal map, so there has to be one.
const LEVEL = new THREE.DataTexture(new Float32Array([0.5, 0.5, 1, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
LEVEL.needsUpdate = true;
function paper(face, old, shared, look, maxAniso, art, piece) {
  const raised = face === 'relief';
  const kind = raised ? 'exterior' : face;
  const m = new THREE.MeshStandardMaterial({
    name: old.name, metalness: 0, toneMapped: false, envMapIntensity: 0, roughness: 1,
    stencilWrite: true, stencilRef: CARTON_STENCIL, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  if (kind === 'edge') m.color.set(look.edge);
  if (old.map) {
    m.map = old.map;
    m.map.anisotropy = maxAniso;
    m.map.wrapS = m.map.wrapT = THREE.ClampToEdgeWrapping;
    m.map.colorSpace = THREE.NoColorSpace;      // outside the map is ink coverage, inside it is mixed back from display values
    m.map.needsUpdate = true;
  }
  if (kind === 'exterior') m.normalMap = LEVEL;
  const printed = !!m.map;                     // every face but the cut edge
  const asIs = (hex) => ({ value: new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace) });
  const [ground, ink] = kind === 'exterior' ? [look.paper, look.ink] : [look.interior, look.branding];
  const u = printed ? { ...shared, ...art?.uniforms, uLumaPaper: asIs(ground), uLumaInk: asIs(ink) } : shared;
  if (raised) Object.assign(u, piece.uniforms);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLumaWorld; varying vec3 vLumaLocal;${raised ? 'uniform mat3 uLumaPanel; varying vec3 vLumaFlat; varying vec3 vLumaRight; varying vec3 vLumaDown;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLumaWorld = (modelMatrix * vec4(position, 1.0)).xyz; vLumaLocal = position;
        ${raised ? 'mat3 lTurn = mat3(modelMatrix); vLumaRight = lTurn * uLumaPanel[0]; vLumaDown = lTurn * uLumaPanel[1]; vLumaFlat = lTurn * uLumaPanel[2];' : ''}`);
    let f = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PAPER_GLSL}${printed ? 'uniform vec3 uLumaPaper; uniform vec3 uLumaInk;' : ''}${printed && art ? OUTLINE_GLSL : ''}${raised ? RELIEF_GLSL : ''}`);
    if (printed) {
      // two printed colours, mixed the way the artwork file mixes them (in display values). Near by
      // the ink comes from the outlines of the artwork, from a distance from its picture (D-023).
      const picture = kind === 'exterior' ? 'texture2D(map, vMapUv).r'
        : 'clamp(dot(texture2D(map, vMapUv).rgb - uLumaPaper, uLumaInk - uLumaPaper) / dot(uLumaInk - uLumaPaper, uLumaInk - uLumaPaper), 0.0, 1.0)';
      f = f.replace('#include <map_fragment>', `float lInk = ${art ? `vaInk(vMapUv, ${picture})` : picture};
        diffuseColor.rgb = lumaToLinear(mix(uLumaPaper, uLumaInk, lInk));
        ${kind === 'exterior' ? 'vec3 lGrain = lumaGrain(vMapUv * uLumaBlank);' : ''}`);
      if (raised) {
        f = f.replace('#include <normal_fragment_maps>', `
          vec2 lRise = (texture2D(uLumaHeight, vMapUv).rg * 255.0 - 128.0) / 127.0 * uLumaRise.y;
          vec3 lFace = vLumaFlat + (lGrain.x * uLumaStudio.y - lRise.x) * vLumaRight + (lGrain.y * uLumaStudio.y - lRise.y) * vLumaDown;
          normal = normalize((viewMatrix * vec4(lFace, 0.0)).xyz);`);
      } else if (kind === 'exterior') f = f.replace('#include <normal_fragment_maps>', NORMAL_CHUNK);
    }
    // faces without the print's coordinates take the grain from where they are on their own panel
    const grainHere = kind === 'exterior' ? '' : `
          vec3 lGrain = lumaGrain(vec2(vLumaLocal.x + 0.37 * vLumaLocal.z, vLumaLocal.y + 0.61 * vLumaLocal.z) * 1000.0);`;
    // inside the box only the part of the studio seen through the opening lights the board
    const cavity = kind === 'cavity' ? `
          float lD = max(uLumaCavity.x - vLumaWorld.y, 0.0) / (uLumaCavity.y * uLumaCavity.z);
          // only between the walls. In the groove it lies in the shade of the fold above it (0.45, by eye)
          lB *= mix(mix(0.45, 1.0 / (1.0 + lD * lD), lIn.x * lIn.y), 1.0, lGroove);` : `
          float lUp = 1.0 - abs(lG.y);
          lB += ${STUDIO.bounce.toFixed(3)} * lUp * exp(-max(vLumaWorld.y, 0.0) / 0.05);
          lB *= 1.0 - ${STUDIO.contact.toFixed(3)} * lUp * exp(-max(vLumaWorld.y, 0.0) / 0.005);${kind === 'edge' ? `
          // the cut edges between the walls (glue tab, bottom tongue) get no more light than the board they
          // stand on (D-025); those that face down are only seen from below, where the light comes from the other side
          vec2 lIn = step(abs(vLumaWorld.xz - uLumaCavityBox.xy), uLumaCavityBox.zw);
          float lD = max(uLumaCavity.x - vLumaWorld.y, 0.0) / (uLumaCavity.y * uLumaCavity.z);
          lB *= mix(1.0, 1.0 / (1.0 + lD * lD), lIn.x * lIn.y * step(2.0 * uLumaFold, vLumaWorld.y) * step(-0.5, lG.y));` : ''}`;
    shader.fragmentShader = f.replace('#include <opaque_fragment>', `
        {${grainHere}
          vec3 lN = normalize(inverseTransformDirection(normal, viewMatrix));
          vec3 lG = ${raised ? 'normalize(vLumaFlat)' : 'normalize(inverseTransformDirection(nonPerturbedNormal, viewMatrix))'};
${raised ? '' : `
          // a = how much of the fold's outside radius one pixel spans; only a round has normals that turn
          float lA = min(length(vec2(dFdx(vViewPosition.x), dFdy(vViewPosition.x))) / uLumaFold, 1.0);
          float lTurns = smoothstep(0.0, 0.5 * lA, length(vec2(length(dFdx(vNormal)), length(dFdy(vNormal)))));
          vec3 lEye = normalize(cameraPosition - vLumaWorld);
          float lMost = lTurns * sqrt(lA) * (0.943 - 0.158 * lA);
          lN = lumaRound(lN, lEye, lMost); lG = lumaRound(lG, lEye, lMost);`}${kind === 'cavity' ? `
          // The strip of the bottom lid that shows in the groove under the rounded dust-flap folds lies outside the
          // walls (lIn = 0). The groove is real, but from a distance it is a few hundredths of a pixel to a quarter
          // of one wide: dark, it would come out as dots. There it takes the colour of the cut edge right below it.
          vec2 lOver = vLumaWorld.xz - uLumaCavityBox.xy;
          vec2 lIn = step(abs(lOver), uLumaCavityBox.zw);
          // A pixel is shaded at its middle, which can lie behind the wall although only the groove shows: board at
          // the table that is not seen through the top opening is seen through the groove.
          vec2 lRim = abs(lOver + lEye.xz * (uLumaCavity.x - vLumaWorld.y) / max(lEye.y, 1e-3)) - uLumaCavityBox.zw;
          float lGroove = step(vLumaWorld.y, 0.0025) * step(0.0, max(lRim.x, lRim.y)) * smoothstep(0.15, 0.45, lA);
          diffuseColor.rgb = mix(diffuseColor.rgb, uLumaEdge, lGroove);
          vec2 lWall = abs(lOver) - uLumaCavityBox.zw;
          vec3 lOut = lWall.x > lWall.y ? vec3(sign(lOver.x), 0.0, 0.0) : vec3(0.0, 0.0, sign(lOver.y));      // the side whose groove it is
          lN = normalize(mix(lN, lOut, lGroove)); lG = lN;` : ''}
          vec3 lTo = uLumaKeyDir * uLumaStudio.x + uLumaMid - vLumaWorld;
          float lDist = length(lTo);
          lTo /= lDist;
          float lSh = 1.0;
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            DirectionalLightShadow lS = directionalLightShadows[ 0 ];
            // Inside the box the usual bias let a strip of key light, 0.4 mm wide, through at the upright corners: a light line
            // on printed board (D-025). The walls cast with their far side, 0.45 mm behind, so the bias may go the other way there.
            lSh = receiveShadow ? getShadow(directionalShadowMap[ 0 ], lS.shadowMapSize, lS.shadowIntensity, ${kind === 'cavity' ? '0.0004' : 'lS.shadowBias'}, lS.shadowRadius, vDirectionalShadowCoord[ 0 ]) : 1.0;
            // a face turned away from the key is not in its own cast shadow; the wrapped light stays soft
            lSh = mix(1.0, lSh, uLumaStudio.w * smoothstep(0.0, 0.12, dot(lG, lTo)));
          #endif
          float lK = max((dot(lN, lTo) + ${STUDIO.wrap.toFixed(2)}) / ${(1 + STUDIO.wrap).toFixed(2)}, 0.0) * (uLumaStudio.x * uLumaStudio.x) / (lDist * lDist) * lSh;
          float lF = 0.5 + 0.5 * dot(lN, uLumaView);
          // the top strip reaches the foot of the carton a little less than its top
          float lT = (0.5 + 0.5 * dot(lN, uLumaSky)) * (${(1 - STUDIO.foot).toFixed(2)} + ${STUDIO.foot.toFixed(2)} * clamp(vLumaWorld.y / (2.0 * uLumaMid.y), 0.0, 1.0));
          float lB = ${STUDIO.key.toFixed(3)} * lK + ${STUDIO.fill.toFixed(3)} * lF * lF + ${STUDIO.sky.toFixed(3)} * lT;${cavity}
${raised ? `
          vec2 lW = fwidth(vMapUv * uLumaBlank);
          // how far away: millimetres on the sheet per pixel of the screen. The lid counts in page pixels, so that its
          // mark, small in the first views, reads the same on every screen
          float lOff = smoothstep(0.1, 0.45, max(lW.x, lW.y) * uLumaPx.x);
          float lLid = uLumaLid > 1.0 ? smoothstep(0.2, 0.42, max(lW.x, lW.y) * uLumaPx.y) : 0.0;
          lOff = max(lOff, lLid);
          float lFar = mix(1.0, uLumaRise.z * uLumaLid, lOff);
          // The lid, from a distance, takes its relief from a light at the top left of the picture, as it is seen from
          // above (app.js, TOP_LIGHT): lit from the front, the near edges are light and the mark reads as flat or sunk.
          vec3 lRe = uLumaLid > 1.0 ? normalize(mix(lTo, uLumaLidKey, lLid)) : lTo;
          float lSlope = (dot(lN, lRe) - dot(lG, lRe)) * lFar;
          // The light edge of the wordmark: all of it while the panel faces the key and the camera, as in the first views.
          // Turned away from either it fades and draws back to the foot of the letter, so it is also thinner (D-025).
          float lCalm = 1.0, lNear = 1.0;
          if (uLumaLid <= 1.0) {
            float lFull = smoothstep(0.45, 0.65, dot(lG, lTo)) * smoothstep(0.45, 0.70, dot(lG, normalize(cameraPosition - vLumaWorld))) * smoothstep(0.0, 0.9, lSh);
            lCalm = mix(${RELIEF.calm.toFixed(2)}, 1.0, lFull);
            lNear = mix(smoothstep(0.28, 0.62, texture2D(uLumaHeight, vMapUv).b), 1.0, lFull);
            // what the plain studio light already gives the slope over the flat panel fades with it
            float lK0 = max((dot(lG, lTo) + ${STUDIO.wrap.toFixed(2)}) / ${(1 + STUDIO.wrap).toFixed(2)}, 0.0) * (uLumaStudio.x * uLumaStudio.x) / (lDist * lDist) * lSh;
            float lF0 = 0.5 + 0.5 * dot(lG, uLumaView);
            float lMore = ${STUDIO.key.toFixed(3)} * (lK - lK0) + ${STUDIO.fill.toFixed(3)} * (lF * lF - lF0 * lF0) + ${STUDIO.sky.toFixed(3)} * 0.5 * dot(lN - lG, uLumaSky);
            lB -= max(lMore, 0.0) * (1.0 - lCalm * lNear);
          }
          float lLess = (1.0 + min(uLumaRelief.x * lSlope, 0.0) / lB) * (1.0 - uLumaRelief.z * lFar * lSh * lumaFineShade(vMapUv, lRe, lG, mix(1.0, uLumaLid, lOff)));
          lB = (lB + uLumaRelief.x * lCalm * lNear * max(lSlope, 0.0)) * (1.0 - ${RELIEF.deep.toFixed(2)} * tanh((1.0 - lLess) / ${RELIEF.deep.toFixed(2)}));` : ''}
          lB *= 1.0 + lGrain.z * uLumaStudio.z;
          // soft shoulder: the brightest panel comes up to the printed colour and never passes it
          lB = lB < 0.9 ? lB : 0.9 + 0.1 * tanh((lB - 0.9) / 0.1);
          vec3 lWarm = mix(vec3(1.0), vec3(${STUDIO.warm.map((v) => v.toFixed(2)).join(', ')}), clamp(1.0 - lB / 0.95, 0.0, 1.0));
          outgoingLight = diffuseColor.rgb * lB * lWarm;${raised ? `
          outgoingLight += ${RELIEF.glow.toFixed(2)} * tanh(uLumaRelief.y * lCalm * lSh * max(lSlope, 0.0) / ${RELIEF.glow.toFixed(2)}) * lInk * (0.7 * lumaToLinear(uLumaPaper) + 1.3 * diffuseColor.rgb);` : ''}
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `luma-carton-${face}-12${art ? '' : '-picture'}`;
  return m;
}

// The page's studio turns with the camera (app.js, syncRig). This sets the carton's own lights
// to match: `keyDir` is the key light's direction in the rig, `lidDir` the one it has seen from above, `az` the rig's turn, `view` the
// unit vector from the orbit target to the camera, `px` drawn pixels per screen pixel and per page pixel.
const Y_UP = new THREE.Vector3(0, 1, 0);
export function studioCarton(entry, { keyDir, lidDir, az, view, px }) {
  const s = entry.shared;
  const up = view.y;
  // from below the table the studio is mirrored, so the bottom lid is lit like the top
  const below = THREE.MathUtils.smoothstep(-up, 0.5, 0.9);
  const k = s.uLumaKeyDir.value.copy(keyDir).normalize();
  k.y *= 1 - 2 * below;
  k.normalize().applyAxisAngle(Y_UP, az);
  entry.relief.uLumaPx.value.set(...px);
  entry.relief.uLumaLidKey.value.copy(lidDir).normalize().applyAxisAngle(Y_UP, az);
  s.uLumaView.value.copy(view);
  // seen from above or below, "up" in the picture is level with the table: the top strip of the
  // studio stays at the top of the picture, as the key light does (D-019)
  const steep = THREE.MathUtils.smoothstep(Math.abs(up), 0.5, 0.9);
  const sign = up < 0 ? 1 : -1;
  s.uLumaSky.value.set(sign * Math.sin(az) * steep, 1 - steep, sign * Math.cos(az) * steep).normalize();
  s.uLumaMid.value.set(entry.root.position.x, entry.meta.outer_mm[2] * MM / 2, 0);
  s.uLumaStudio.value.w = 1 - below;
}

const KIND = { LumaCartonExterior: 'exterior', LumaCartonInterior: 'interior', LumaCartonCavity: 'cavity', LumaCartonEdge: 'edge', LumaCartonRelief: 'relief' };

// ------------------------------------------------------------------ loading
const loaded = new Map();
const TMP = new THREE.Vector3();

export function loadCarton(product, renderer) {
  if (loaded.has(product.id)) return loaded.get(product.id).promise;
  const cfg = product.carton;
  const entry = { id: product.id, root: null, nodes: {}, axes: {}, rest: {}, back: {}, meta: null, triangles: 0, open: 0, shared: null };
  entry.promise = (async () => {
    const [gltf, meta, outside, inside, height] = await Promise.all([
      new GLTFLoader().loadAsync(cfg.model),
      fetch(cfg.metaUrl).then((r) => r.json()),
      loadOutlines(cfg.outlines[0], FADE.carton),
      loadOutlines(cfg.outlines[1], FADE.carton),
      new THREE.TextureLoader().loadAsync(cfg.height),
    ]);
    entry.art = { outside, inside };
    entry.meta = meta;
    const look = { paper: meta.colours.paper, ink: meta.colours.ink, interior: meta.colours.interior, branding: meta.colours.branding, edge: meta.colours.edge, ...cfg.look };
    const ex = meta.textures.exterior;
    const blank = [ex.px[0] / ex.px_per_mm, ex.px[1] / ex.px_per_mm];        // the sheet in millimetres
    entry.shared = {
      uLumaKeyDir: { value: new THREE.Vector3(-0.26, 0.41, 0.42).normalize() },
      uLumaView: { value: new THREE.Vector3(0, 0, 1) },
      uLumaSky: { value: new THREE.Vector3(0, 1, 0) },
      uLumaMid: { value: new THREE.Vector3(0, meta.outer_mm[2] * MM / 2, 0) },
      uLumaStudio: { value: new THREE.Vector4(STUDIO.distance, STUDIO.fibre, STUDIO.grain, 1) },
      uLumaGrain: { value: grain() },
      uLumaFold: { value: meta.board_mm * MM },                 // outside radius of a fold (m)
      uLumaEdge: { value: new THREE.Color(look.edge) },
      uLumaBlank: { value: new THREE.Vector2(blank[0], blank[1]) },
      // rim height (m), how far the studio light reaches down (m), how open the top is
      uLumaCavity: { value: new THREE.Vector4(meta.cavity.rim_y * MM, 0.42 * Math.min(meta.inner_mm[0], meta.inner_mm[1]) * MM, 1, 0) },
      // where the cavity is on the table: centre x, z and half sizes (m)
      uLumaCavityBox: { value: new THREE.Vector4(0, 0, (meta.cavity.x[1] + 0.02) * MM, (meta.cavity.z[1] + 0.02) * MM) },
    };
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    Object.assign(height, { colorSpace: THREE.NoColorSpace, flipY: false, anisotropy: maxAniso });
    entry.relief = { uLumaPx: { value: new THREE.Vector2(1, 1) }, uLumaLidKey: { value: new THREE.Vector3(0, 1, 0) }, uLumaHeight: { value: height }, uLumaRise: { value: new THREE.Vector3(meta.relief.height_mm, meta.relief.picture.slope, RELIEF.far) }, uLumaRelief: { value: new THREE.Vector4(RELIEF.lift, RELIEF.sheen, RELIEF.shade, RELIEF.low) } };
    const cache = new Map();
    const root = gltf.scene;
    root.traverse((o) => {
      if (!o.isMesh) return;
      const kind = KIND[o.material.name];
      if (kind === 'relief') {
        const { right, down, normal } = meta.relief.pieces.find((q) => q.node === o.name);
        const panel = new THREE.Matrix3().set(right[0], down[0], normal[0], right[1], down[1], normal[1], right[2], down[2], normal[2]);
        o.material = paper(kind, o.material, entry.shared, look, maxAniso, outside, { uniforms: { ...entry.relief, uLumaPanel: { value: panel }, uLumaLid: { value: normal[1] > 0.5 ? RELIEF.lid : 1 } } });
        o.receiveShadow = true;                        // it is too low to cast one on the table; the fine shadow is in the shader
        entry.triangles += o.geometry.index.count / 3;
        return;
      }
      if (!cache.has(o.material)) cache.set(o.material, kind ? paper(kind, o.material, entry.shared, look, maxAniso, kind === 'exterior' ? outside : inside) : o.material);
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
