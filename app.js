// Luma 3D preview (D-012 / D-013, materials D-015, four products D-016). Prototype for review, not part of web/.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PRODUCTS, BACKGROUNDS } from './products.js';
import { LOOKS } from './looks.js';
import { loadOutlines, FADE, OUTLINE_GLSL } from './vector.js';
import { CARTON_STENCIL, loadCarton, poseCarton, moveCarton, makeFit, hingeAngles, cartonRequested, studioCarton } from './carton.js';
import { Liquid, FLUIDS } from './liquid.js';
import { Pace } from './pace.js';

const MM = 0.001;
const T0 = performance.now();
const $ = (sel) => document.querySelector(sel);
const rad = THREE.MathUtils.degToRad;
const deg = THREE.MathUtils.radToDeg;
// D-020 hooks: the page UI (ui.js, motion.js) listens to these events; the single-file build maps asset paths.
const emit = (type) => document.dispatchEvent(new CustomEvent(type, { detail: { product, state, ready: !!cur, presets: activePresets() } }));
const asset = (url) => window.__lumaAsset?.(url) ?? url;

const READY = PRODUCTS.filter((p) => p.status === 'ready');
// ?product=toner opens that product; the GLB of a product is fetched only when it is selected
let product = READY.find((p) => p.id === new URLSearchParams(location.search).get('product')) || READY[0];
// D-022: ?view=product|carton|both. Product is the default; a product without a carton only has that view.
const VIEWS = ['product', 'carton', 'both'];
const viewParam = new URLSearchParams(location.search).get('view');
const state = {
  view: product.carton && VIEWS.includes(viewParam) ? viewParam : 'product',
  mode: 'view',
  layout: 'side',
  preset: product.presets[0],
  viewPreset: null,             // a preset without a reference picture, used as a camera in Orbit view
  pump: 'logo',
  label: 'true',
  bg: { view: 'ivory', compare: 'white' },
  mix: 50,
  moved: false,
  open: 0,                      // carton: 0 closed, 1 open (what the slider asks for)
  out: 1,                       // product: 0 in the carton, 1 beside it
  drag: 'camera',               // D-024: what a drag on the stage moves, 'camera' or 'product'
  tilt: 0,                      // D-024: product, degrees to the right in the picture
  turn: 0,                      // D-024: product about its own axis, degrees
};
// What belongs to the view on screen: the product alone, its carton, or both.
const inProduct = () => state.view === 'product';
function activePresets() {
  if (inProduct()) return product.presets;
  return state.view === 'carton' ? product.carton.presets : product.carton.bothPresets;
}
const activeRefBase = () => (inProduct() ? product.refBase : product.carton.refBase);
const activeToggles = () => (inProduct() ? product.toggles : {});
state.preset = activePresets()[0];

const el = {
  stage: $('#stage'), pane3d: $('#pane-3d'), paneRef: $('#pane-ref'), canvas: $('#gl'),
  refImg: $('#ref-img'), tag3d: $('#tag-3d'), tagRef: $('#tag-ref'), loading: $('#loading'),
  caption: $('#caption'), presets: $('#presets'), mix: $('#mix'), mixOut: $('#mix-out'),
  mixLabel: $('#mix-label'), mixWrap: $('#mix-wrap'), pumpHint: $('#pump-hint'),
  pumpHintText: $('#pump-hint-text'), snap: $('#snap'), stats: $('#stats'),
  viewSeg: $('#view-seg'), viewPick: $('#view-pick'), kinetic: $('#kinetic'), openRow: $('#open-row'), outRow: $('#out-row'),
  open: $('#open'), openOut: $('#open-out'), out: $('#out'), outOut: $('#out-out'), kineticHint: $('#kinetic-hint'),
  pose: $('#pose'), dragSeg: $('#drag-seg'), poseSet: $('#pose-set'), tilt: $('#tilt'), tiltOut: $('#tilt-out'), turn: $('#turn'), turnOut: $('#turn-out'), upright: $('#upright'),
};

// ------------------------------------------------------------------ renderer
// Without WebGL (or while its context is lost) `still` is true: the page shows a picture of the product and view
// that are chosen (assets/still, drawn by this viewer), and what needs the 3D model is not on the page (styles.css).
const GL = { antialias: true, stencil: true, powerPreference: 'high-performance' };
const NO_GL = { setPixelRatio() {}, getPixelRatio: () => 1, setSize() {}, shadowMap: {}, getContext: () => null, info: { render: { calls: 0 }, programs: [] } };
let renderer = NO_GL;
let still = true;
// asked for here first, as three.js asks for it: it gets this same context, or is not asked at all
if (el.canvas.getContext('webgl2', { alpha: true, depth: true, premultipliedAlpha: true, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false, ...GL })) {
  try {
    renderer = new THREE.WebGLRenderer({ canvas: el.canvas, ...GL });
    still = false;
  } catch (err) { console.warn(err); }
}
const screenRatio = () => Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(screenRatio());
// D-023: the carton's folds, cut edges and slits are thinner than a pixel of a plain (DPR 1) screen and come out
// as dotted lines. There the views with a carton are drawn twice as fine and the browser averages them, unless
// the device is too slow for it (pace.js).
const pace = new Pace();
function applyPixelRatio() {
  const want = !inProduct() && !pace.coarse ? Math.max(screenRatio(), 2) : screenRatio();
  if (renderer.getPixelRatio() !== want) renderer.setPixelRatio(want);
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#F8F1E7');
const camera = new THREE.PerspectiveCamera(22, 1, 0.05, 6);
const controls = new OrbitControls(camera, el.canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.09;
controls.enablePan = false;
controls.minDistance = 0.16;
controls.maxDistance = 1.4;
controls.rotateSpeed = 0.9;

// ------------------------------------------------------------------ studio lighting
// Controlled studio: big soft key front-left and above, weaker fill on the right,
// top strip and a soft back wall. Built locally, no HDR download.
const ENV = { wall: [0.36, 0.25, 0.17], key: 4.2, front: 0.8, fill: 0.15, top: 3.2, back: 0.9, floor: 0.9, sun: 1.2 };
function buildEnvironment() {
  const s = new THREE.Scene();
  const wall = new THREE.Mesh(
    new THREE.SphereGeometry(12, 32, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(...ENV.wall), side: THREE.BackSide }),
  );
  s.add(wall);
  const panel = (w, h, pos, intensity, tint = [1, 1, 1]) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint[0] * intensity, tint[1] * intensity, tint[2] * intensity), side: THREE.DoubleSide }),
    );
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(10, 10, [-5.5, 4.5, 7.5], ENV.key, [1, 0.99, 0.98]);   // key, front left and above
  panel(7, 9, [3.5, 2, 9], ENV.front);                            // broad frontal wrap
  panel(4, 8, [9, 1.5, 2], ENV.fill, [1, 0.93, 0.86]);            // weak warm fill on the right
  panel(10, 4, [0, 9, 1], ENV.top);                               // top strip
  panel(8, 8, [0, 2, -9], ENV.back);                              // back wall
  panel(14, 14, [0, -9, 0], ENV.floor, [1, 0.97, 0.94]);          // bounce from the sweep
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.035).texture;
  pmrem.dispose();
  return tex;
}
if (!still) scene.environment = buildEnvironment();

// Lights and ground shadow turn with the camera, like a turntable with a fixed studio.
const rig = new THREE.Group();
scene.add(rig);
const key = new THREE.DirectionalLight(0xfff6ec, ENV.sun);
key.position.set(-0.26, 0.5, 0.42);
key.target.position.set(0, 0.09, 0);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -0.09, right: 0.09, top: 0.1, bottom: -0.1, near: 0.2, far: 1.2 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.0006;
key.shadow.radius = 5;
rig.add(key, key.target);

function makeGroundShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 4, 128, 128, 126);
  grad.addColorStop(0, 'rgba(40,22,24,0.55)');
  grad.addColorStop(0.32, 'rgba(40,22,24,0.26)');
  grad.addColorStop(0.7, 'rgba(40,22,24,0.06)');
  grad.addColorStop(1, 'rgba(40,22,24,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.set(0.115, 0.062, 1);
  mesh.position.set(0.012, -0.0004, 0.004);
  mesh.renderOrder = -1;
  return mesh;
}
const groundShadow = makeGroundShadow();
rig.add(groundShadow);
function applyGroundShadow() {
  const g = product.groundShadow;
  groundShadow.scale.set(g[0], g[1], 1);
  groundShadow.position.set(g[2], -0.0004, g[3]);
}
// D-022: the carton stands in the same studio, so it gets the same soft contact shadow, and the
// key light's shadow map is widened to hold the carton, its open lid and the product on its way out.
const cartonShadow = makeGroundShadow();
cartonShadow.visible = false;
rig.add(cartonShadow);
// D-023: the pane has the colour of the page, so a shadow that runs past its edge would end in a straight
// line. In the orbit views with a carton it fades out over the last part of the pane instead.
const shadowEdge = { value: new THREE.Vector3(1, 1, 0) };          // pane in pixels, on/off
for (const m of [groundShadow.material, cartonShadow.material]) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uEdge = shadowEdge;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uEdge;')
      .replace('#include <opaque_fragment>', `if (uEdge.z > 0.5) {
          vec2 e = min(gl_FragCoord.xy, uEdge.xy - gl_FragCoord.xy) / min(uEdge.x, uEdge.y);
          diffuseColor.a *= smoothstep(0.0, 0.14, e.x) * smoothstep(0.0, 0.06, e.y);
        }
        #include <opaque_fragment>`);
  };
}
const SHADOW_RIG = {
  product: { left: -0.09, right: 0.09, top: 0.1, bottom: -0.1, size: 1024 },
  carton: { left: -0.17, right: 0.17, top: 0.24, bottom: -0.14, size: 2048 },
  both: { left: -0.21, right: 0.21, top: 0.32, bottom: -0.16, size: 2048 },
};
function applyShadowRig() {
  const want = SHADOW_RIG[state.view];
  const cam = key.shadow.camera;
  if (cam.left === want.left && cam.top === want.top && key.shadow.mapSize.x === want.size) return;
  Object.assign(cam, { left: want.left, right: want.right, top: want.top, bottom: want.bottom });
  cam.updateProjectionMatrix();
  key.shadow.mapSize.set(want.size, want.size);
  if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
}

// ------------------------------------------------------------------ materials
// Look values live in looks.js, one set per product. The studio is fixed to the camera, so
// the measured left-to-right light profile of the masters is written in view space:
// u = -1 at the left silhouette, +1 at the right.
const lin = (hex) => new THREE.Color(hex);
const PROFILE_GLSL = `
  uniform vec4 uProfA; uniform vec2 uProfB;
  float lumaDip(float u) { float t = (u - uProfA.x) / uProfA.y; return exp(-t * t); }
  float lumaStreak(float u) { float t = (u - uProfA.z) / uProfA.w; return exp(-t * t); }
  float lumaStreakR(float u) { float t = (u - uProfB.x) / uProfB.y; return exp(-t * t); }
`;
const profileUniforms = (look) => ({
  uProfA: { value: new THREE.Vector4(...look.profile.dip, ...look.profile.streak) },
  uProfB: { value: new THREE.Vector2(...look.profile.streakR) },
});

// Studio light map (D-019). The painted profiles above only vary left to right. What is left of
// the master's studio light (how it changes with height: shoulder sheen, the thick base, the
// bands on a cap) is measured on the 0° master and stored per product as a small gain texture:
// x = where the surface sits between the left and right silhouette, y = height. Like the lights
// it stays fixed to the camera, and it fades out when the camera looks from above or below.
// Built by design/3d/tools/light_map.py.
// uLmOrigin (D-022): where the product stands. Zero in Product view; beside or inside the carton
// the light map and the bubbles keep reading from the product's own axis.
// D-024: a product held at an angle takes its painted light along, as if it stood upright in the studio.
// uLmBack undoes the lean in the world, uLmView does the same for a direction in the picture, uLmUp is
// how far the product's axis points to the camera. Upright they are the unit matrices and the camera's own value.
const LM_VERT_DECL = 'uniform vec3 uLmOrigin; uniform mat3 uLmBack; varying vec3 vLmRad; varying float vLmH;';
const LM_VERT = `{ vec4 lmW = modelMatrix * vec4(position, 1.0); lmW.xyz = uLmBack * (lmW.xyz - uLmOrigin);
  vLmRad = (viewMatrix * vec4(lmW.x, 0.0, lmW.z, 0.0)).xyz; vLmH = lmW.y * 1000.0; }`;
const LM_FRAG_DECL = 'uniform sampler2D uLmMap; uniform vec4 uLmY; uniform mat3 uLmView; uniform float uLmUp; varying vec3 vLmRad; varying float vLmH;';
const LM_FRAG = `{
  float lmU = vLmRad.x / max(length(vLmRad), 1e-6);
  vec2 lmUv = vec2(lmU * 0.5 + 0.5, (LM_HEIGHT - uLmY.x) * uLmY.y);
  float lmK = uLmY.z * (1.0 - smoothstep(0.3, 0.75, abs(uLmUp)));
  gl_FragColor.rgb *= mix(vec3(1.0), texture2D(uLmMap, lmUv).rgb * (255.0 / 128.0), lmK);
  if (uLmY.w > 0.5) gl_FragColor = vec4(lmUv, fract(lmUv.y * 16.0), 1.0);   // probe for light_map.py
}`;
const LM_NEUTRAL = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
LM_NEUTRAL.needsUpdate = true;
// D-024: the liquid line is in the measured light too (a light edge under it, a darker band over it). When
// the line moves, that part of the map goes with it and the light further up and down is stretched, so
// that no second line stays behind; what belongs to the glass above it stays. uLine: how far the line has moved, mm, round the bottle.
const LINE_GLSL = `
  uniform highp sampler2D uLine;
  float lineMove(vec2 p) {
    int n = textureSize(uLine, 0).x;
    float a = fract(atan(p.y, p.x) / 6.283185307) * float(n);
    float h0 = texelFetch(uLine, ivec2(int(a) % n, 0), 0).r;
    return h0 + (texelFetch(uLine, ivec2((int(a) + 1) % n, 0), 0).r - h0) * fract(a);
  }
  float lineHeight(float y, float fill, float move) {
    float top = fill + 3.5;                       // above this the map shows the shoulder and the collar's shade: they stay
    if (y - move > top) return move < 0.0 ? max(y, top) : min(y, top + 4.0 * (y - move - top));
    return y - move * clamp((y - (fill - 38.0)) / (33.0 + move), 0.0, 1.0);
  }
`;
const NO_LINE = new THREE.DataTexture(new Float32Array(1), 1, 1, THREE.RedFormat, THREE.FloatType);
NO_LINE.needsUpdate = true;
const withLightMap = (shader, lm, height = 'vLmH') => {
  Object.assign(shader.uniforms, lm);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${LM_VERT_DECL}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${LM_VERT}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${LM_FRAG_DECL}`)
    .replace('#include <dithering_fragment>', `${LM_FRAG.replace('LM_HEIGHT', height)}\n#include <dithering_fragment>`);
};

// D-023: what is in front, the carton or the product? Bubbles are drawn with their depth pulled
// 7.5 mm toward the camera, so that they pass the glass and the gel they sit in, and the label is
// pulled a little too. In a carton that is more than the room between the product and the panel,
// and they came out on the printed side. The pull only has to settle the order inside the product.
// So every surface also leaves a mark where it is the nearest one: the carton CARTON_STENCIL, the
// product 0. What is drawn with a pulled depth skips the pixels (samples) marked by the carton.
const MARK_PRODUCT = { stencilWrite: true, stencilRef: 0, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp };
const NOT_OVER_CARTON = { stencilWrite: true, stencilWriteMask: 0, stencilRef: CARTON_STENCIL, stencilFunc: THREE.NotEqualStencilFunc };
const pulledDepth = (name) => ['bubble', 'label'].includes(roleOf(name));

function roleOf(name) {
  if (name === 'LumaLabelInkV4') return 'label';
  if (name === 'LumaGelBubble' || name === 'LumaLiquidBubble') return 'bubble';
  if (name === 'LumaGelCleanser' || name.startsWith('LumaLiquid')) return 'gel';
  if (name.startsWith('LumaGlass')) return 'glass';
  if (name.startsWith('LumaMetal')) return 'metal';
  if (name === 'LumaPumpOrifice') return 'orifice';
  if (name === 'LumaDipTube' || name === 'LumaPipetteGlass') return 'tube';
  if (name === 'LumaCreamIvory') return 'cream';
  if (name.endsWith('Ivory')) return 'plastic';
  return 'other';
}

function makeMaterial(old, maxAniso, look, mm, lm, art) {
  switch (roleOf(old.name)) {
    case 'glass': {
      // Frosted tinted glass. Part of the light is scattered by the frosting (diffuse),
      // the rest is transmitted with a soft blur so the fill line and bubbles stay readable.
      const m = new THREE.MeshPhysicalMaterial({
        name: old.name, color: look.glass, roughness: look.glassRoughness, metalness: 0,
        transmission: look.glassTransmission, ior: 1.5, thickness: look.glassThickness * MM,
        specularIntensity: 1, envMapIntensity: look.glassEnv,
        sheen: 0.45, sheenRoughness: 0.55, sheenColor: look.glassSheen,
      });
      if (old.normalMap) {
        m.normalMap = old.normalMap;
        m.normalScale = new THREE.Vector2(look.frost, look.frost);
      }
      const u = {
        uTransmissionBlur: { value: look.glassBlur },
        uLumaGlow: { value: lin(look.glassGlow) },
        uLumaRim: { value: new THREE.Vector3(look.rim[0], look.rim[1], look.rimPower) },
        uLumaStreak: { value: new THREE.Vector4(...look.streak) },
        uLumaY: { value: new THREE.Vector4(mm.fill, mm.base, look.baseDip, look.shoulder) },
        uLumaLine: { value: look.baseLine },
        uLumaDipColor: { value: new THREE.Vector3(...look.baseDipColor) },
        uLumaShade: { value: new THREE.Vector4(...look.shade, look.baseTint) },
        uLumaEdge: { value: new THREE.Vector4(...(look.footEdge || [0, 0, 0, 0])) },
        uLumaAbove: { value: new THREE.Vector4(...(look.glassFromAbove || [0, 0, 0, 0])) },
        uLumaBelow: { value: new THREE.Vector4(...(look.glassFromBelow || [0, 0, 0, 0])) },
        ...profileUniforms(look),
      };
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLumaPos; varying float vLumaUp;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLumaPos = position; vLumaUp = normal.y;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            ${LINE_GLSL}
            uniform float uTransmissionBlur; uniform vec3 uLumaGlow; uniform vec3 uLumaRim;
            uniform vec4 uLumaStreak; uniform vec4 uLumaY; uniform float uLumaLine;
            uniform vec3 uLumaDipColor; uniform vec4 uLumaShade; uniform vec4 uLumaEdge; uniform vec4 uLumaAbove; uniform vec4 uLumaBelow; varying vec3 vLumaPos; varying float vLumaUp;
            ${PROFILE_GLSL}`)
          .replace('#include <transmission_fragment>', THREE.ShaderChunk.transmission_fragment.replace(
            'n, v, material.roughness, material.diffuseColor',
            'n, v, uTransmissionBlur, material.diffuseColor',
          ) + `
            {
              // Studio terms the real-time environment cannot give: edge light on both
              // silhouettes, the key-light streak, and the thick base that gathers light.
              vec3 lN = normalize(mix(normalize(vNormal), normal, 0.6));
              float lNdv = saturate(dot(lN, normalize(vViewPosition)));
              float lU = (uLmView * lN).x;
              float lY = vLumaPos.y * 1000.0;
              float lBase = 1.0 - smoothstep(uLumaY.y - 1.5, uLumaY.y + 2.5, lY);
              float lHead = smoothstep(uLumaY.x - 0.5, uLumaY.x + 2.0, lY - lineMove(vLumaPos.xz));
              float lRim = pow(1.0 - lNdv, uLumaRim.z) * mix(uLumaRim.x, uLumaRim.y, smoothstep(-0.3, 0.3, lU))
                * (1.0 - smoothstep(0.15, 0.6, abs(vLumaUp)))
                * (1.0 - smoothstep(0.3, 0.75, abs(uLmUp)));   // studio edge light of the side views only
              float lStreak = lumaStreak(lU) * (uLumaStreak.x + uLumaStreak.y * lHead + uLumaStreak.z * lBase)
                + lumaStreakR(lU) * uLumaStreak.w * lBase;
              // the base keeps the liquid colour where the light does not gather
              totalDiffuse *= pow(uLumaDipColor, vec3((uLumaY.z * lumaDip(lU) + uLumaShade.w) * lBase));
              // optional darker band just inside both silhouettes (wide jars)
              float lBand = (abs(lU) - uLumaShade.y) / uLumaShade.z;
              totalDiffuse *= 1.0 - uLumaShade.x * exp(-lBand * lBand);
              // thin highlight along the base, as on a thick glass foot
              float lFoot = (lY - 0.68 * uLumaY.y) / 0.6;
              float lLine = exp(-lFoot * lFoot) * (0.2 + lumaStreak(lU) + 0.7 * lumaStreakR(lU)) * uLumaLine;
              // soft band where the shoulder turns toward the top light, stronger on the key side
              float lUp = (vLumaUp - 0.62) / 0.18;
              float lKey = (lU + 0.3) / 0.32;
              float lShoulder = exp(-lUp * lUp) * lHead * (0.1 + exp(-lKey * lKey)) * uLumaY.w;
              totalEmissiveRadiance += uLumaGlow * (lRim + lStreak + lShoulder + lLine);
            }`);
        withLightMap(shader, lm, 'lineHeight(vLmH, uLumaY.x, lineMove(vLumaPos.xz))');
        // where the foot meets the table the thick glass shows the pure liquid colour as a thin
        // saturated line (footEdge: display colour, height in mm); drawn over the light map
        shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `
          if (uLumaEdge.w > 0.0 && uLmY.w < 0.5) {
            float lE = 1.0 - smoothstep(0.45 * uLumaEdge.w, uLumaEdge.w, vLumaPos.y * 1000.0);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uLumaEdge.rgb, lE * (1.0 - smoothstep(0.3, 0.75, abs(uLmUp))));
          }
          // Top and bottom concept views: at these angles the real-time glass turns grey or picks
          // up the studio wall. Painted toward the colour of the concept (display colour, amount).
          if (uLmY.w < 0.5) {
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uLumaAbove.rgb, uLumaAbove.a * smoothstep(0.45, 0.85, uLmUp));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uLumaBelow.rgb, uLumaBelow.a * smoothstep(0.45, 0.85, -uLmUp));
          }
          #include <dithering_fragment>`);
      };
      m.customProgramCacheKey = () => 'luma-glass-10';
      return m;
    }
    case 'gel': {
      // D-024: while the liquid moves it is drawn from a mesh that carries the height of the surface itself
      const gel = (moving) => new THREE.ShaderMaterial({
      // Translucent gel or liquid, drawn opaque and self-lit: depth is painted from the master's
      // light profile (deeper right of centre, lifted toward both walls), a darker meniscus line
      // under the fill level and a soft lift where the liquid meets the thick glass base.
        name: old.name, defines: moving ? { MOVING: 1 } : {},
        uniforms: {
          uDeep: { value: lin(look.gelDeep) }, uLight: { value: lin(look.gelLight) },
          uGel: { value: new THREE.Vector4(...look.gel) }, uKeySide: { value: new THREE.Vector2(look.gelKeySide, look.gelFillSide) },
          uTop: { value: new THREE.Vector4(...look.gelTop) },
          uLow: { value: new THREE.Vector4(...look.gelLow, look.gelLip, look.gelCloud) }, uLowColor: { value: lin(look.gelLowColor) },
          uDown: { value: new THREE.Vector4(...lin(look.gelDownColor || look.gelLowColor).toArray(), look.gelDown ?? look.gelLow[0]) },
          uY: { value: new THREE.Vector2(mm.fill, mm.base) }, uLmView: lm.uLmView,
          ...profileUniforms(look),
        },
        vertexShader: `
          varying vec3 vN; varying vec3 vP; varying float vDown;
          #ifdef MOVING
            attribute float aSurf; varying float vSurf;
          #endif
          void main() {
            #ifdef MOVING
              vSurf = aSurf;
            #endif
            vN = normalize(normalMatrix * normal);
            vP = position * 1000.0;
            vDown = -normal.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 uDeep; uniform vec3 uLight; uniform vec4 uGel; uniform vec4 uTop; uniform vec4 uLow; uniform vec3 uLowColor; uniform vec2 uY; uniform vec2 uKeySide; uniform vec4 uDown; uniform mat3 uLmView;
          varying vec3 vN; varying vec3 vP; varying float vDown;
          #ifdef MOVING
            varying float vSurf;
            #define FILL vSurf
          #else
            #define FILL uY.x
          #endif
          float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
          float cloud(vec3 p) {
            vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                       mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
          }
          ${PROFILE_GLSL}
          void main() {
            float u = (uLmView * normalize(vN)).x;
            float l = uGel.x - uGel.y * lumaDip(u) + uGel.z * lumaStreak(u) + uGel.w * pow(abs(u), 4.0)
              - uKeySide.x * (1.0 - smoothstep(-0.9, -0.05, u)) + uKeySide.y * smoothstep(0.3, 0.85, u);
            // slow cloudiness inside the gel
            l += uLow.w * (cloud(vP * vec3(0.075, 0.05, 0.075)) + 0.5 * cloud(vP * 0.17) - 0.75);
            // meniscus: a light lip at the fill level, a darker line just under it, then a soft band
            float d = max(FILL + 1.0 - vP.y, 0.0);
            float line = (d - uTop.y) / 1.5;
            float side = smoothstep(-0.6, 0.2, u);       // 0 on the key side, 1 toward the fill side
            float lip = d / mix(1.9, 0.8, side);
            l -= (uTop.x * exp(-line * line) + uTop.z * exp(-d / uTop.w)) * (0.12 + 0.88 * side);
            l += uLow.z * mix(1.5, 0.8, side) * exp(-lip * lip);
            vec3 c = max(mix(uDeep, uLight, l), vec3(0.0));
            // toward the thick base the gel thins out against the glass and lightens
            c = mix(c, uLowColor, uLow.x * exp(-max(vP.y - uY.y, 0.0) / uLow.y));
            // seen from below through the base: its own colour and amount (gelDown), else as above
            c = mix(c, uDown.rgb, uDown.w * smoothstep(0.3, 0.9, vDown));
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const m = gel(false);
      m.userData.moving = () => gel(true);
      return m;
    }
    case 'bubble':
      // Air bubbles and foam, drawn after the glass. As in the masters' shoulder crops they read
      // as soap film behind frosted glass: a light translucent core, a soft darker line where
      // the film turns away, and a bright rim that catches the key light (top left) with a
      // weaker counter-light bottom right. No hard outline.
      return new THREE.ShaderMaterial({
        name: old.name, transparent: true, depthWrite: false,
        uniforms: {
          uCore: { value: lin(look.bubbleCore) },
          uRim: { value: lin(look.bubbleRim) },
          uLight: { value: new THREE.Vector3(-0.5, 0.62, 0.6).normalize() },
          uPull: { value: look.bubblePull * MM },
          uTopFade: { value: look.bubbleTopFade },
          uBubble: { value: new THREE.Vector4(...look.bubble) },
          uLmOrigin: lm.uLmOrigin, uLmBack: lm.uLmBack,
        },
        vertexShader: `
          uniform float uPull; uniform float uTopFade; uniform vec3 uLmOrigin; uniform mat3 uLmBack;
          varying vec3 vN; varying vec3 vV; varying float vFace;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vec4 mv = viewMatrix * wp;
            vN = normalize(normalMatrix * normal);
            vV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
            // Bubbles sit in the gel behind the glass wall. Bias their depth toward the
            // camera so the near ones pass the wall and the opaque gel; far ones stay hidden.
            vec4 pulled = projectionMatrix * vec4(mv.xy, mv.z + uPull, 1.0);
            gl_Position.z = pulled.z / pulled.w * gl_Position.w;
            // fade bubbles on the far side of the bottle (seen through the headspace)
            vec3 at = uLmBack * (wp.xyz - uLmOrigin);
            vec3 toCam = uLmBack * (cameraPosition - uLmOrigin) - vec3(0.0, at.y, 0.0);
            float flat_ = length(toCam.xz) / max(length(toCam), 1e-5);
            float facing = dot(normalize(at.xz + vec2(1e-6)), toCam.xz / max(length(toCam.xz), 1e-5));
            vFace = mix(1.0, smoothstep(0.02, 0.3, facing), smoothstep(0.25, 0.6, flat_));
            // seen from above the whole ring would show through the shoulder: soften it
            vFace *= 1.0 - uTopFade * (1.0 - smoothstep(0.3, 0.75, flat_));
          }`,
        fragmentShader: `
          uniform vec3 uCore; uniform vec3 uRim; uniform vec3 uLight; uniform vec4 uBubble;
          varying vec3 vN; varying vec3 vV; varying float vFace;
          void main() {
            vec3 n = normalize(vN);
            vec3 v = normalize(vV);
            float f = 1.0 - max(dot(n, v), 0.0);
            vec2 d = normalize(n.xy + vec2(1e-5));
            float toward = max(dot(d, vec2(-0.6, 0.8)), 0.0);       // side that faces the key light
            float away = max(dot(d, vec2(0.6, -0.8)), 0.0);
            float dl = (f - 0.62) / 0.16;
            float dark = exp(-dl * dl) * (0.3 + 0.7 * away) * uBubble.y;
            float ll = (f - 0.82) / 0.1;
            float lit = exp(-ll * ll) * (0.2 + 0.8 * toward + 0.25 * away) * uBubble.z;
            float core = uBubble.x * (0.75 + 0.5 * dot(n.xy, vec2(-0.6, 0.8))) * (1.0 - smoothstep(0.6, 0.85, f));
            float key = pow(max(dot(n, normalize(uLight + v)), 0.0), 60.0) * uBubble.w;
            vec3 c = mix(uCore, uRim, clamp(dark / max(dark + core, 1e-4), 0.0, 1.0));
            float a = max(core, dark);
            float hl = clamp(lit + key, 0.0, 1.0);
            c = mix(c, mix(uCore, vec3(1.0), 0.7), hl);
            a = max(a, hl) * (1.0 - 0.7 * smoothstep(0.9, 1.0, f));
            gl_FragColor = vec4(c, a * vFace);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
    case 'plastic': {
      const m = new THREE.MeshPhysicalMaterial({
        name: old.name, color: look.plastics[old.name], roughness: 0.48, metalness: 0,
        sheen: 0.2, sheenRoughness: 0.6, sheenColor: '#FFF4EA', envMapIntensity: 1.0,
      });
      const sh = look.plasticShade;
      const mapped = !!look.lightMap?.plastic;
      if (mapped && !sh) {
        m.onBeforeCompile = (shader) => withLightMap(shader, lm);
        m.customProgramCacheKey = () => 'luma-plastic-map-2';
      }
      if (sh) {
        // Soft studio falloff of a matte part, painted from the master: a shaded band on the
        // side away from the key light and a faint bounce on the far silhouette.
        const u = { uShade: { value: new THREE.Vector4(...sh.dip, sh.rim) }, uShadeTint: { value: lin(sh.tint) }, uLmView: lm.uLmView };
        m.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, u);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform vec4 uShade; uniform vec3 uShadeTint;${mapped ? '' : ' uniform mat3 uLmView;'}`)
            .replace('#include <opaque_fragment>', `
              {
                vec3 lN = uLmView * normalize(vNormal);
                float lU = lN.x;
                float lD = (lU - uShade.x) / uShade.y;
                float lS = uShade.z * exp(-lD * lD) * step(0.0, lD) + uShade.z * exp(-lD * lD * 0.35) * step(lD, 0.0);
                // only on the wall: surfaces that face up are lit by the studio lights
                lS *= 1.0 - smoothstep(0.35, 0.9, dot(lN, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
                outgoingLight *= mix(vec3(1.0), uShadeTint, lS);
                outgoingLight += uShadeTint * uShade.w * smoothstep(0.8, 1.0, lU);
              }
              #include <opaque_fragment>`);
          if (mapped) withLightMap(shader, lm);
        };
        m.customProgramCacheKey = () => (mapped ? 'luma-plastic-shade-map-2' : 'luma-plastic-shade-2');
      }
      return m;
    }
    case 'orifice':
      return new THREE.MeshStandardMaterial({ name: old.name, color: '#BF9A83', roughness: 0.75, metalness: 0 });
    case 'tube':
      // Clear tube: in the master it cannot be seen through the frosted glass. It is in the
      // transparent queue, so the glass (which writes depth) hides it; with Glass switched
      // off it is drawn normally.
      return new THREE.MeshPhysicalMaterial({
        name: old.name, color: look.tube, roughness: 0.5, metalness: 0, emissive: look.tube, emissiveIntensity: 0.18,
        transparent: true,
      });
    case 'metal': {
      // Satin champagne metal. The top and underside are plain PBR metal lit by the studio
      // environment. On the wall the reflection of the studio is painted from the profile
      // measured on the masters: broad key highlight, dark band right of centre, second
      // highlight near the right edge, optionally a thin third line. It stays fixed to the
      // camera like the lights.
      const k = look.metal;
      const m = new THREE.MeshStandardMaterial({
        name: old.name, color: k.color, metalness: 1, roughness: k.roughness, envMapIntensity: k.env,
      });
      const u = {
        uMetalDeep: { value: lin(k.deep) }, uMetalGlow: { value: lin(k.glow).multiplyScalar(k.glowGain) },
        uMetalA: { value: new THREE.Vector4(k.level, k.paint, k.rim, k.edgeDark) },
        uMetalB: { value: new THREE.Vector4(...k.top, k.under, k.rimRight) },
        uMetalKey: { value: new THREE.Vector3(...k.key) },
        uMetalSecond: { value: new THREE.Vector3(...k.second) },
        uMetalDark: { value: new THREE.Vector3(...k.dark) },
        uMetalThird: { value: new THREE.Vector3(...k.third) },
        uMetalEdge: { value: new THREE.Vector4(...k.edge) },
        uMetalAO: { value: new THREE.Vector3(...k.ao) },
        uMetalGrain: { value: new THREE.Vector2(...k.grain) },
      };
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vLumaUp; varying vec3 vLumaObj;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLumaUp = normal.y; vLumaObj = position * 1000.0;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform vec3 uMetalDeep; uniform vec3 uMetalGlow; uniform vec4 uMetalA; uniform vec4 uMetalB;
            uniform vec3 uMetalKey; uniform vec3 uMetalSecond; uniform vec3 uMetalDark; uniform vec3 uMetalThird; uniform vec4 uMetalEdge; uniform vec3 uMetalAO; uniform vec2 uMetalGrain; varying float vLumaUp; varying vec3 vLumaObj;
            float lumaHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
            float lumaNoise(vec3 p) {
              vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
              return mix(mix(mix(lumaHash(i), lumaHash(i + vec3(1, 0, 0)), f.x), mix(lumaHash(i + vec3(0, 1, 0)), lumaHash(i + vec3(1, 1, 0)), f.x), f.y),
                         mix(mix(lumaHash(i + vec3(0, 0, 1)), lumaHash(i + vec3(1, 0, 1)), f.x), mix(lumaHash(i + vec3(0, 1, 1)), lumaHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
            }`)
          .replace('#include <opaque_fragment>', `
            {
              float lU = (uLmView * normalize(vNormal)).x;
              float lWall = 1.0 - smoothstep(0.35, 0.85, abs(vLumaUp));
              float lK = (lU - uMetalKey.x) / uMetalKey.y;
              float lS = (lU - uMetalSecond.x) / uMetalSecond.y;
              float lD = (lU - uMetalDark.x) / uMetalDark.y;
              float lE = (abs(lU) - uMetalEdge.x) / uMetalEdge.y;
              float lT = (lU - uMetalThird.x) / uMetalThird.y;
              float l = uMetalA.x + uMetalKey.z * exp(-lK * lK) + uMetalSecond.z * exp(-lS * lS) + uMetalThird.z * exp(-lT * lT)
                - uMetalDark.z * exp(-lD * lD) - uMetalA.w * exp(-lE * lE) * mix(uMetalEdge.z, 1.0, step(0.0, lU))
                + uMetalA.z * smoothstep(uMetalEdge.w, 1.0, abs(lU)) * mix(1.0, uMetalB.w, step(0.0, lU));
              vec3 lPaint = mix(uMetalDeep, diffuseColor.rgb, clamp(l, 0.0, 1.0));
              lPaint = mix(lPaint, uMetalGlow, clamp(l - 1.0, 0.0, 1.0));
              outgoingLight = mix(outgoingLight, lPaint, uMetalA.y * lWall);
              // top face: soft, slightly lifted champagne; underside: in its own shadow
              vec3 lTop = mix(diffuseColor.rgb, uMetalGlow, uMetalB.y);
              outgoingLight = mix(outgoingLight, lTop, uMetalB.x * smoothstep(0.6, 0.95, vLumaUp));
              // soft shadow of the part that stands on the top face (a dropper bulb), heavier on
              // the side away from the key light: radius mm, width mm, depth
              float lAoR = length(vLmRad) * 1000.0;
              float lAo = uMetalAO.z * (1.0 - smoothstep(uMetalAO.x, uMetalAO.x + uMetalAO.y, lAoR))
                * (0.45 + 0.55 * max(dot(normalize(vLmRad.xy + vec2(1e-6)), vec2(0.6, -0.8)), 0.0));
              outgoingLight *= 1.0 - lAo * smoothstep(0.6, 0.95, vLumaUp);
              // satin grain of a blasted or brushed lid (grain: depth, cells per mm). It belongs to
              // the part, so it turns with it; it fades out when a cell gets smaller than a pixel.
              if (uMetalGrain.x > 0.0) {
                vec3 lG = vLumaObj * uMetalGrain.y;
                float lGw = max(length(dFdx(lG)), length(dFdy(lG)));
                float lGn = lumaNoise(lG) + 0.5 * lumaNoise(lG * 2.03 + 7.1) - 0.75;
                outgoingLight *= 1.0 + uMetalGrain.x * lGn * (1.0 - smoothstep(0.7, 1.8, lGw));
              }
              outgoingLight = mix(outgoingLight, uMetalDeep * 0.7, uMetalB.z * smoothstep(0.5, 0.9, -vLumaUp));
            }
            #include <opaque_fragment>`);
        withLightMap(shader, lm);
      };
      m.customProgramCacheKey = () => 'luma-metal-7';
      return m;
    }
    case 'cream':
      return new THREE.MeshPhysicalMaterial({
        name: old.name, color: look.cream, roughness: 0.34, metalness: 0, emissive: look.cream, emissiveIntensity: look.creamGlow,
        sheen: 0.35, sheenRoughness: 0.5, sheenColor: '#FFFFFF', envMapIntensity: 0.9, clearcoat: 0.35, clearcoatRoughness: 0.3,
      });
    case 'label': {
      // V4 UV artwork used as is. Its only opaque colour is #F8F1E7; coverage comes from
      // the texture alpha, so filtering never bleeds the black behind transparent pixels.
      // The ink is mostly self-lit so it stays clean and even on the glass, like the master.
      const map = old.map;
      map.anisotropy = maxAniso;
      map.wrapS = THREE.RepeatWrapping;
      map.needsUpdate = true;
      const m = new THREE.MeshStandardMaterial({
        name: old.name, color: '#24221F', map, roughness: 0.7, metalness: 0, toneMapped: false,
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        emissive: look.ink, emissiveIntensity: 0.95, envMapIntensity: 0.6,
      });
      // Near by the ink comes from the outlines of the same artwork (D-023); from a distance the
      // picture is used as before.
      m.onBeforeCompile = (shader) => {
        const picture = 'min( texture2D( map, vMapUv, -0.35 ).a * 1.12, 1.0 )';
        if (art) Object.assign(shader.uniforms, art.uniforms);
        shader.fragmentShader = (art ? `#define VA_WRAP\n${shader.fragmentShader.replace('#include <common>', `#include <common>\n${OUTLINE_GLSL}`)}` : shader.fragmentShader)
          .replace('#include <map_fragment>', `diffuseColor.a *= ${art ? `vaInk( vMapUv, ${picture} )` : picture};`);
      };
      m.customProgramCacheKey = () => `luma-label-3${art ? '' : '-picture'}`;
      return m;
    }
    default:
      return old;
  }
}

// Far inner wall of the bottle, seen through the headspace above the liquid: frosted glass
// lit from inside reads as a soft tinted surface with the same key-light profile.
function makeInnerWall(look, lm) {
  return new THREE.ShaderMaterial({
    name: 'LumaGlassInnerWall',
    uniforms: {
      uDeep: { value: lin(look.innerDeep) }, uLight: { value: lin(look.innerLight) },
      uInner: { value: new THREE.Vector3(...look.inner) }, uLmView: lm.uLmView,
      ...profileUniforms(look),
    },
    vertexShader: `
      varying vec3 vN;
      void main() {
        vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uDeep; uniform vec3 uLight; uniform vec3 uInner; uniform mat3 uLmView;
      varying vec3 vN;
      ${PROFILE_GLSL}
      void main() {
        float u = -(uLmView * normalize(vN)).x;          // the wall faces the camera, so mirror its normal
        float l = uInner.x - uInner.y * lumaDip(u) + uInner.z * lumaStreak(u);
        gl_FragColor = vec4(mix(uDeep, uLight, l), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ------------------------------------------------------------------ models
// One entry per product that has been asked for. The GLB of a product is fetched the first
// time it is selected; after that its scene graph stays in memory and is only shown or hidden.
const loaded = new Map();
let cur = null;                 // entry of the product on screen
const partNode = (name) => cur?.parts[name];

function loadProduct(p) {
  if (loaded.has(p.id)) return loaded.get(p.id).promise;
  const entry = { id: p.id, root: null, parts: {}, meta: null, triangles: 0, t0: performance.now(), firstFrameMs: null };
  entry.promise = (async () => {
    const look = LOOKS[p.id];
    const [gltf, metaJson, lightMap, art] = await Promise.all([
      new GLTFLoader().loadAsync(p.model),
      fetch(p.metaUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      look.lightMap ? new THREE.TextureLoader().loadAsync(look.lightMap.url) : null,
      loadOutlines(p.outlines, FADE.label),
    ]);
    entry.meta = metaJson;
    entry.art = art;
    if (lightMap) {
      lightMap.colorSpace = THREE.NoColorSpace;
      lightMap.generateMipmaps = false;
      lightMap.minFilter = THREE.LinearFilter;
    }
    const [lmY0, lmY1] = look.lightMap?.y || [0, 1];
    // shared by every material of this product: map, [bottom mm, 1 / height mm, amount, probe]
    entry.lm = {
      uLmMap: { value: lightMap || LM_NEUTRAL },
      uLmY: { value: new THREE.Vector4(lmY0, 1 / (lmY1 - lmY0), lightMap ? (look.lightMap.amount ?? 1) : 0, 0) },
      uLmOrigin: { value: new THREE.Vector3() },
      uLmBack: { value: new THREE.Matrix3() }, uLmView: { value: new THREE.Matrix3() }, uLmUp: { value: 0 },
      uLine: { value: NO_LINE },
    };
    const mm = metaJson
      ? { fill: metaJson.derived_from_master.fill_line_z, base: metaJson.assumed.base_thickness }
      : { fill: 99.55, base: 7.2 };
    const root = gltf.scene;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const cache = new Map();
    root.traverse((o) => {
      if (o.isMesh) {
        if (!cache.has(o.material)) {
          const made = makeMaterial(o.material, maxAniso, look, mm, entry.lm, art);
          made.setValues(pulledDepth(o.material.name) ? NOT_OVER_CARTON : MARK_PRODUCT);
          cache.set(o.material, made);
        }
        o.material = cache.get(o.material);
        entry.triangles += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
      }
    });
    for (const name of new Set(Object.values(p.parts).flat())) entry.parts[name] = root.getObjectByName(name);
    for (const [name, node] of Object.entries(entry.parts)) {
      node?.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = p.shadowParts.includes(name);
        o.receiveShadow = p.shadowParts.includes(name);
      });
    }
    if (entry.parts.Label) entry.parts.Label.renderOrder = 2;
    if (entry.parts.GlassInner) {
      const innerWall = makeInnerWall(look, entry.lm);
      innerWall.setValues(MARK_PRODUCT);
      entry.parts.GlassInner.traverse((o) => { if (o.isMesh) o.material = innerWall; });
    }
    if (entry.parts.Bubbles) entry.parts.Bubbles.renderOrder = 1;
    root.visible = false;
    scene.add(root);
    entry.root = root;
    // outline of the product in millimetres, for placing it in and beside its carton (D-022)
    const bb = new THREE.Box3().setFromObject(root, true);
    entry.size = { min: bb.min.clone().divideScalar(MM), max: bb.max.clone().divideScalar(MM) };
    entry.hull = outline(root);
    entry.liquid = makeLiquid(entry, p, mm);
    return entry;
  })();
  loaded.set(p.id, entry);
  return entry.promise;
}

// D-024: the liquid of a product, with what it needs to know about the glass round it
function makeLiquid(entry, p, mm) {
  const meshOf = (name) => { let m = null; entry.parts[name]?.traverse((o) => { if (o.isMesh) m ||= o; }); return m; };
  const fluid = FLUIDS[p.id];
  if (fluid.cream) return new Liquid({ fluid, cream: meshOf('CreamTop'), fill: mm.fill });
  const body = meshOf('Gel') || meshOf('Liquid');
  const movingMaterial = body.material.userData.moving();
  movingMaterial.setValues(MARK_PRODUCT);
  const top = new THREE.Box3().setFromObject(entry.parts.GlassInner).max.y / MM;
  const stop = entry.parts.Reducer ? new THREE.Box3().setFromObject(entry.parts.Reducer).min.y / MM : top;     // the closure ends the room for the liquid
  body.geometry.computeBoundingBox();
  const liquid = new Liquid({
    fluid, body, inner: meshOf('GlassInner'), bubbles: meshOf('Bubbles'), fill: mm.fill,
    rise: body.geometry.boundingBox.max.y / MM - mm.fill, top: Math.min(top, stop), movingMaterial,
  });
  entry.lm.uLine.value = liquid.line;
  return liquid;
}
// Points on the outside of a product (mm, its own frame): the farthest one for every 4 mm of height and 15 degrees.
function outline(root) {
  const far = new Map();
  const v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).divideScalar(MM);
      const r = Math.hypot(v.x, v.z);
      const k = `${v.y < 6 ? `f${Math.round(v.y * 2)}` : Math.floor(v.y / 4)},${Math.floor((Math.atan2(v.z, v.x) / Math.PI + 1) * 12)}`;
      if (!far.has(k) || r > far.get(k).r) far.set(k, { r, at: v.clone() });
    }
  });
  return [...far.values()].map((q) => q.at);
}

// ------------------------------------------------------------------ carton (D-022)
// `kin` is what is on screen; state.open / state.out are what the sliders ask for. The product
// only passes through the top opening while the carton is fully open: asking for it opens the
// carton first, and the carton cannot be closed while the product is on its way.
let box = null;                 // carton entry on screen
let fit = null;                 // path of the product out of that carton
const kin = { open: 0, out: 1 };
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const zone = (v) => (v <= 1e-4 ? 'in' : v < (fit?.free ?? 1) ? 'way' : 'out');
const mustStayOpen = () => state.view === 'both' && !!fit
  && (zone(kin.out) === 'way' || zone(state.out) === 'way' || zone(kin.out) !== zone(state.out));

function placeScene() {
  const both = state.view === 'both' && box && fit;
  if (box) {
    box.root.visible = !inProduct();
    moveCarton(box, both ? -fit.shift * MM : 0);
    poseCarton(box, kin.open);
  }
  if (cur) {
    const r = cur.root;
    if (both) {
      const p = fit.at(kin.out);
      r.position.set(box.root.position.x + p.x * MM, p.y * MM, p.z * MM);
      r.rotation.set(0, p.yaw, 0);
    } else {
      r.position.set(0, 0, 0);
      r.rotation.set(0, 0, 0);
    }
    holdProduct(r, !!both);
    r.visible = state.view !== 'carton';
    cur.lm.uLmOrigin.value.copy(r.position);
  }
  cartonShadow.visible = !!box && !inProduct();
}

// ------------------------------------------------------------------ product held at an angle (D-024)
// state.tilt and state.turn are what the sliders ask for, `pose` is what is on screen. Tilt leans the
// product to the side of the picture, as seen when it was first tilted; Turn turns it about its own axis.
// Only in Orbit view, and beside the carton only when it stands there: not inside it and not on its way.
const TILT = 30;                  // most, degrees
const pose = { tilt: 0, turn: 0, vTilt: 0, vTurn: 0, az: 0, lean: new THREE.Quaternion(), yaw: 0, shift: new THREE.Vector3() };
const canPose = () => !!cur && state.mode === 'view' && (inProduct() || (state.view === 'both' && !!fit && kin.out === 1 && state.out === 1));
const posed = () => pose.tilt !== 0 || pose.turn !== 0;
const dragNow = () => (canPose() ? state.drag : 'camera');

function holdProduct(r, both) {
  pose.yaw = r.rotation.y + rad(pose.turn);
  pose.lean.identity();
  pose.shift.set(0, 0, 0);
  if (!posed()) return;
  pose.lean.setFromAxisAngle(new THREE.Vector3(-Math.sin(pose.az), 0, -Math.cos(pose.az)), rad(pose.tilt));
  r.quaternion.setFromAxisAngle(Y_AXIS, pose.yaw).premultiply(pose.lean);
  // about the middle of the product, its lowest point on the table
  const up = Y_AXIS.clone().applyQuaternion(pose.lean);
  const mid = cur.size.max.y / 2;
  const v = new THREE.Vector3();
  let low = 0;
  let left = 1e3;
  for (const q of cur.hull) { v.copy(q).applyQuaternion(r.quaternion); low = Math.min(low, v.y); left = Math.min(left, v.x - up.x * mid); }
  const s = Math.abs(Math.sin(rad(pose.tilt)));
  pose.shift.set(-up.x * mid, -low * THREE.MathUtils.smoothstep(s, 0, 0.05), -up.z * mid);
  if (both) {                     // away from the carton by what it now takes up on that side; at most 6 of the 10 mm between them are used
    const need = Math.max(0, cur.size.min.x - left);
    pose.shift.x += (need * need) / (need + 6);
  }
  r.position.addScaledVector(pose.shift, MM);
}
// a follower without a start or stop jerk, and with a top speed
function follow(now, goal, speed, dt, top, time = 0.15) {
  const w = 2 / time;
  const d = THREE.MathUtils.clamp(now - goal, -top * time, top * time);
  const t = (speed + w * d) * dt;
  const e = 1 / (1 + w * dt + 0.48 * (w * dt) ** 2 + 0.235 * (w * dt) ** 3);
  return [now - d + (d + t) * e, (speed - w * t) * e];
}
function stepPose(dt) {
  if (pose.tilt === state.tilt && pose.turn === state.turn) return false;
  for (const [k, v, top] of [['tilt', 'vTilt', 110], ['turn', 'vTurn', 300]]) {
    if (reducedMotion.matches) { pose[k] = state[k]; pose[v] = 0; continue; }
    [pose[k], pose[v]] = follow(pose[k], state[k], pose[v], dt, top);
    if (Math.abs(pose[k] - state[k]) < 0.02 && Math.abs(pose[v]) < 0.5) { pose[k] = state[k]; pose[v] = 0; }
  }
  placeScene();
  framePose();
  return true;
}
function setUpright(now) {
  state.tilt = state.turn = 0;
  if (now) Object.assign(pose, { tilt: 0, turn: 0, vTilt: 0, vTurn: 0 });
}
// A leaning product is wider. Where the pane is too narrow for it, the first view steps back as far as needed.
function poseReach(spec, aspect) {
  if (!cur || !posed() || !canPose()) return spec;
  const out = spec.position.clone().sub(spec.target);
  const dist = out.length();
  out.divideScalar(dist);
  const right = Y_AXIS.clone().cross(out).normalize();
  const tan = Math.tan(rad(spec.fov) / 2) * aspect * 0.94;
  const v = new THREE.Vector3();
  const r = cur.root;
  const need = (rest) => {
    let most = 0;
    for (const q of cur.hull) {
      v.copy(q).multiplyScalar(MM);
      if (rest) v.applyAxisAngle(Y_AXIS, pose.yaw - rad(pose.turn)); else v.applyQuaternion(r.quaternion);
      v.add(r.position);
      if (rest) v.addScaledVector(pose.shift, -MM);
      v.sub(spec.target);
      most = Math.max(most, Math.abs(v.dot(right)) / tan + v.dot(out));
    }
    return most;
  };
  const more = Math.max(0, need(false) - Math.max(dist, need(true)));
  return more ? { ...spec, position: spec.position.clone().addScaledVector(out, more), more } : spec;
}
function framePose() {
  if (state.mode !== 'view' || !cameraAtHome) return;
  const aspect = paneSize.w / paneSize.h;
  const spec = poseReach(homeSpec(aspect), aspect);
  if (camera.position.distanceTo(spec.position) > 1e-6) applySpec(spec, aspect);
}
function updatePoseUi() {
  const can = canPose();
  el.pose.hidden = !can;
  const show = can && (state.drag === 'product' || state.tilt !== 0 || state.turn !== 0);
  el.poseSet.hidden = !show;
  setPressed(el.dragSeg, 'drag', state.drag);
  const say = (v, a, b) => (v === 0 ? '0°' : `${Math.abs(v)}° ${v < 0 ? a : b}`);
  for (const [k, a, b] of [['tilt', 'left', 'right'], ['turn', 'left', 'right']]) {
    const v = Math.round(state[k]);
    el[k].value = String(v);
    el[`${k}Out`].textContent = say(v, a, b);
    el[k].setAttribute('aria-valuetext', say(v, a, b));
  }
  el.upright.disabled = state.tilt === 0 && state.turn === 0;
  const product3d = dragNow() === 'product';
  controls.enableRotate = !product3d;
  el.canvas.setAttribute('aria-label', product3d ? 'Interactive 3D model. Drag sideways to tilt the product, up or down to turn it; scroll or pinch to zoom.' : 'Interactive 3D model. Drag to orbit, scroll or pinch to zoom.');
}

// The liquid follows the product, never the camera: its only input is where the product is and how it leans.
let seen = true;                  // the stage is on screen
const liquidPose = () => ({
  at: new THREE.Vector3(0, cur.liquid.fill * MM, 0).applyQuaternion(pose.lean).add(cur.root.position), lean: pose.lean, turn: pose.yaw,
});
function settleLiquid() {
  if (!cur?.liquid) return;
  if (cur.liquid.f.cream && partNode('Lid')?.visible) cur.liquid.clear(); else cur.liquid.settle(liquidPose());
}
function stepLiquid(dt) {
  if (!cur?.liquid || !cur.root.visible) return false;
  const q = cur.liquid;
  if (q.f.cream && partNode('Lid')?.visible) return q.clear();          // the cream is only free while the jar is open
  q.frozen = pace.calm || reducedMotion.matches || !seen || document.hidden;
  return q.step(dt, liquidPose());
}

const approach = (now, goal, dt, perSecond) => {
  const d = goal - now;
  if (Math.abs(d) < 4e-4 || reducedMotion.matches) return goal;
  const step = Math.min(Math.abs(d) * (1 - Math.exp(-dt * 10)) + dt * 0.04, dt * perSecond);
  return now + Math.sign(d) * Math.min(step, Math.abs(d));
};
function stepKinetics(dt) {
  if (inProduct() || !box) return false;
  let openGoal = state.open;
  let outGoal = state.view === 'both' ? state.out : kin.out;
  if (mustStayOpen()) {
    openGoal = 1;
    if (state.open !== 1) { state.open = 1; updateKineticUi(); }
    if (kin.open < 0.999) outGoal = zone(kin.out) === 'in' ? 0 : zone(kin.out) === 'out' ? Math.max(outGoal, fit.free) : kin.out;
  }
  if (posed()) outGoal = kin.out;                         // D-024: upright first, then on its way
  if (kin.open === openGoal && kin.out === outGoal) return false;
  kin.open = approach(kin.open, openGoal, dt, 1 / 1.1);
  kin.out = approach(kin.out, outGoal, dt, 1 / 2.4);
  placeScene();
  if (state.mode === 'view') followKinetics();
  if (kin.open === openGoal && kin.out === outGoal) updateKineticUi();
  return true;
}
// put the carton and the product where the sliders say, without the animation
function settleKinetics() {
  if (mustStayOpen()) state.open = 1;
  kin.open = state.open;
  kin.out = state.view === 'both' ? state.out : kin.out;
  placeScene();
  if (!inProduct() && state.mode === 'view') followKinetics();
  settleLiquid();
  updateKineticUi();
}

function updateKineticUi() {
  updatePoseUi();
  const off = inProduct();
  el.kinetic.hidden = off;
  if (off) return;
  el.outRow.hidden = state.view !== 'both';
  const locked = mustStayOpen();
  el.open.value = String(Math.round(state.open * 100));
  el.openOut.textContent = `${Math.round(state.open * 100)}%`;
  el.out.value = String(Math.round(state.out * 100));
  el.outOut.textContent = state.out <= 1e-4 ? 'In' : state.out >= 1 - 1e-4 ? 'Out' : `${Math.round(state.out * 100)}%`;
  for (const n of el.openRow.querySelectorAll('button, input')) n.disabled = locked;
  el.kineticHint.hidden = !locked;
}

function applyPump() {
  const head = partNode('PumpHead');
  if (!head) return;
  // GLB default = nozzle over the logo (D-013). Master 0° = 90° clockwise seen from above.
  head.rotation.y = state.pump === 'master' ? -Math.PI / 2 : 0;
}

function applyLabel() {
  const node = partNode('Label');
  if (!node) return;
  const lab = cur.meta?.label;
  if (state.label === 'master' && lab && product.toggles.labelScale) {
    const s = lab.master_front_artwork.scale_vs_true_wrap;
    node.scale.y = s;
    node.position.y = (lab.master_front_artwork.top_z - lab.true_wrap.top_z * s) * MM;
  } else {
    node.scale.y = 1;
    node.position.y = 0;
  }
}

// ------------------------------------------------------------------ cameras
function sideSpec(p) {
  const [W, H] = p.full;
  const mmPerPx = 1 / p.pxPerMm;
  const a = rad(p.angle);
  const right = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const toward = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
  const xoff = (W / 2 - p.axisX) * mmPerPx * MM;
  const yMid = (p.baseRow - H / 2) * mmPerPx * MM;
  const target = right.clone().multiplyScalar(xoff).add(new THREE.Vector3(0, yMid, 0));
  const position = right.clone().multiplyScalar(xoff).addScaledVector(toward, p.dist * MM).add(new THREE.Vector3(0, p.height * MM, 0));
  const fov = deg(2 * Math.atan((H * mmPerPx * MM / 2) / position.distanceTo(target)));
  return { position, target, fov, full: p.full, crop: p.crop || null };
}

function capSpec(p, sign) {
  const [W, H] = p.full;
  const mmPerPx = 1 / p.pxPerMm;
  const dx = (p.centre[0] - W / 2) * mmPerPx * MM;
  const dy = (p.centre[1] - H / 2) * mmPerPx * MM;
  // top: screen right = +X, screen down = +Z (logo side at the bottom of the picture)
  // bottom: screen right = +X, screen down = -Z
  const target = new THREE.Vector3(-dx, p.planeY * MM, sign > 0 ? -dy : dy);
  if (p.flip) { target.x = -target.x; target.z = -target.z; }     // picture turned half a turn (D-022 carton top)
  // tilt (degrees): the AI concept views are not shot straight down. The camera leans toward
  // the bottom edge of the picture, so the side of a dome, a collar or a jar rim shows.
  const t = rad(p.tilt || 0);
  const position = target.clone().add(new THREE.Vector3(0, sign * p.dist * MM * Math.cos(t), sign * p.dist * MM * Math.sin(t) + (p.flip ? -1e-5 : 1e-5)));
  const fov = deg(2 * Math.atan((H * mmPerPx * MM / 2) / (p.dist * MM)));
  return { position, target, fov, full: p.full, crop: p.crop || null };
}

// D-022: a camera given directly (eye and target in mm), for reference pictures whose camera is not known
function freeSpec(p) {
  return {
    position: new THREE.Vector3(...p.eye).multiplyScalar(MM), target: new THREE.Vector3(...p.target).multiplyScalar(MM),
    fov: p.fov, full: p.full, crop: p.crop || null,
  };
}

function presetSpec(p) {
  if (p.kind === 'free') return freeSpec(p);
  if (p.kind === 'top') return capSpec(p, 1);
  if (p.kind === 'bottom') return capSpec(p, -1);
  return sideSpec(p);
}

function presetAspect(p) {
  return p.crop ? p.crop[2] / p.crop[3] : p.full[0] / p.full[1];
}

const homeNow = () => state.viewPreset || (inProduct() ? product.home : state.view === 'carton' ? product.carton.home : product.carton.homeBoth);
// D-023: the first views of the carton are framed on the closed carton. The camera steps back and looks
// higher while the lid opens, and further while the product is on its way out (zoom: how far, rise: mm).
function homeFrame(h) {
  const lid = THREE.MathUtils.smoothstep(kin.open, 0, 0.45);
  const lift = state.view === 'both' && fit ? fit.at(kin.out).lift : 0;
  return { zoom: 1 + lid * h.openZoom + lift * (h.liftZoom ?? 0), rise: lid * h.openRise + lift * (h.liftRise ?? 0) };
}
function homeSpec(aspect) {
  const h = homeNow();
  const a = rad(h.angle);
  if (h.el) {                       // given by its elevation in degrees; the angle stays the same at every distance
    const { zoom, rise } = homeFrame(h);
    const e = rad(h.el);
    const target = new THREE.Vector3(Math.cos(a) * (h.side ?? 0), h.targetY + rise, Math.sin(a) * (h.side ?? 0)).multiplyScalar(MM);    // side: mm to the right in the picture
    const reach = h.dist * Math.max(1, h.minAspect / aspect) * zoom * MM;
    return { position: new THREE.Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(reach).add(target), target, fov: h.fov, full: null, crop: null };
  }
  const minAspect = h.minAspect || 0.62;
  const widen = aspect < minAspect ? minAspect / aspect : 1;   // keep the whole product in frame on narrow panes
  // D-022: while the product is lifted out of the carton the camera steps back and looks higher
  const lift = state.view === 'both' && fit ? fit.at(kin.out).lift : 0;
  const zoom = 1 + lift * (h.liftZoom ?? 0);
  const rise = lift * (h.liftRise ?? 0);
  const target = new THREE.Vector3(0, (h.targetY + rise) * MM, 0);
  const position = new THREE.Vector3(-Math.sin(a) * h.dist * widen * zoom * MM, (h.height + rise) * MM, Math.cos(a) * h.dist * widen * zoom * MM);
  return { position, target, fov: h.fov, full: null, crop: null };
}

function applySpec(spec, aspect) {
  camera.position.copy(spec.position);
  controls.target.copy(spec.target);
  camera.fov = spec.fov;
  // D-022: the carton's front and back references are orthographic; they are matched with a long lens from far away
  const reach = spec.position.distanceTo(spec.target);
  camera.near = reach > 2 ? reach - 1 : 0.05;
  camera.far = reach > 2 ? reach + 1 : 6;
  controls.maxDistance = Math.max(1.4, reach * 1.3);
  if (spec.crop) {
    camera.aspect = spec.full[0] / spec.full[1];
    camera.setViewOffset(spec.full[0], spec.full[1], ...spec.crop);
  } else {
    camera.clearViewOffset();
    camera.aspect = spec.full ? spec.full[0] / spec.full[1] : aspect;
  }
  camera.updateProjectionMatrix();
  controls.update();
  state.moved = false;
  el.snap.hidden = true;
  requestRender();
}

let cameraAtHome = false;         // the camera has not been moved since the home view was set
let framed = null;                // what homeFrame gave when the camera was last set
// Keeps the open lid and the product on its way out in the picture. A camera the visitor has turned
// keeps its direction and steps back by the same share; one that was moved in close stays where it is.
function followKinetics() {
  const aspect = paneSize.w / paneSize.h;
  if (cameraAtHome) { applySpec(poseReach(homeSpec(aspect), aspect), aspect); return; }
  const h = homeNow();
  if (!h.el || !framed) return;
  const now = homeFrame(h);
  const away = camera.position.clone().sub(controls.target);
  if (away.length() > 0.9 * h.dist * Math.max(1, h.minAspect / aspect) * framed.zoom * MM) {
    controls.target.y += (now.rise - framed.rise) * MM;
    controls.maxDistance = Math.max(controls.maxDistance, away.length() * now.zoom / framed.zoom * 1.3);
    camera.position.copy(controls.target).addScaledVector(away, now.zoom / framed.zoom);
    requestRender();
  }
  framed = now;
}
function applyCamera() {
  const { w, h } = paneSize;
  if (state.mode === 'compare') applySpec(presetSpec(state.preset), w / h);
  else applySpec(poseReach(homeSpec(w / h), w / h), w / h);
  framed = null;
  cameraAtHome = state.mode !== 'compare';
}
const layoutNow = () => (state.mode === 'compare' && state.preset.approx ? 'side' : state.layout);

// ------------------------------------------------------------------ layout
const paneSize = { w: 300, h: 300 };

function fitStage() {
  const cs = getComputedStyle(el.stage);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const gap = parseFloat(cs.columnGap) || 12;
  const availW = el.stage.clientWidth - padX;
  // D-020: the stage box sets the height (--fit: box); on phones in compare it grows with the panes (--fit: auto)
  const boxH = cs.getPropertyValue('--fit').trim() === 'auto'
    ? Math.max(260, window.innerHeight * 0.62)
    : el.stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  let w;
  let h;
  if (state.mode === 'compare') {
    const ar = presetAspect(state.preset);
    const cols = layoutNow() === 'side' ? 2 : 1;
    w = Math.min((availW - gap * (cols - 1)) / cols, boxH * ar);
    h = w / ar;
  } else {
    w = availW;
    h = boxH;
  }
  w = Math.max(120, Math.floor(w));
  h = Math.max(120, Math.floor(h));
  for (const pane of [el.pane3d, el.paneRef]) {
    pane.style.width = `${w}px`;
    pane.style.height = `${h}px`;
  }
  if (state.mode === 'compare' && layoutNow() !== 'side') {
    // exactly over the 3D pane, to the fraction of a pixel (offsetLeft rounds to whole pixels)
    const box = el.stage.getBoundingClientRect();
    const over = el.pane3d.getBoundingClientRect();
    el.paneRef.style.left = `${over.left - box.left - el.stage.clientLeft}px`;
    el.paneRef.style.top = `${over.top - box.top - el.stage.clientTop}px`;
  } else {
    el.paneRef.style.left = '';
    el.paneRef.style.top = '';
  }
  const changed = paneSize.w !== w || paneSize.h !== h;
  paneSize.w = w;
  paneSize.h = h;
  applyPixelRatio();
  renderer.setSize(w, h, false);
  if (!camera.view) {
    camera.aspect = state.mode === 'compare' ? presetAspect(state.preset) : w / h;
    camera.updateProjectionMatrix();
  }
  requestRender();
  return changed;
}

// ------------------------------------------------------------------ render loop
let needsRender = true;
let benchRunning = false;
const frameTimes = [];
let lastFrame = 0;

function requestRender() { needsRender = true; }
controls.addEventListener('change', requestRender);
controls.addEventListener('start', () => {
  if (cameraAtHome && homeNow().el) framed = homeFrame(homeNow());
  cameraAtHome = false;
  if (state.mode === 'compare' && !state.moved) {
    state.moved = true;
    el.snap.hidden = false;
  }
});

const KEY_HOME = key.position.clone();
const TOP_LIGHT = -116;                // degrees the key light swings when the camera looks from above
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const KEY_DIR = new THREE.Vector3();
const LID_DIR = KEY_HOME.clone().applyAxisAngle(Y_AXIS, rad(TOP_LIGHT)).sub(key.target.position);
const VIEW_DIR = new THREE.Vector3();
function syncRig() {
  const dx = camera.position.x - controls.target.x;
  const dz = camera.position.z - controls.target.z;
  const flat = Math.hypot(dx, dz);
  const az = flat < 1e-4 ? 0 : Math.atan2(dx, dz);
  rig.rotation.y = az;
  // Seen from above, "front left" is the bottom of the picture, and a dome lit from below reads
  // as a hollow. The key light and the studio swing around so that the light still comes from
  // the top left of the picture (D-019). The ground shadow stays.
  const up = (camera.position.y - controls.target.y) / Math.max(Math.hypot(flat, camera.position.y - controls.target.y), 1e-6);
  const swing = rad(TOP_LIGHT) * THREE.MathUtils.smoothstep(up, 0.5, 0.9);
  key.position.copy(KEY_HOME).applyAxisAngle(Y_AXIS, swing);
  scene.environmentRotation.y = az + swing;
  if (cur) {
    camera.updateMatrixWorld();
    const V = new THREE.Matrix3().setFromMatrix4(camera.matrixWorldInverse);
    const { uLmBack, uLmView, uLmUp } = cur.lm;
    if (pose.tilt) {
      uLmBack.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(pose.lean.clone().invert()));
      uLmView.value.copy(V).multiply(uLmBack.value).multiply(V.clone().transpose());
      uLmUp.value = Y_AXIS.clone().applyQuaternion(pose.lean).applyMatrix3(V).z;
    } else {
      uLmBack.value.identity();
      uLmView.value.identity();
      uLmUp.value = V.elements[5];
    }
    if (inProduct()) placeFoot(az);
  }
  if (!inProduct()) {
    placeBlobs(az);
    // the carton's paper has its own studio, set from the same key light and camera (carton.js)
    if (box) studioCarton(box, { keyDir: KEY_DIR.copy(key.position).sub(key.target.position), lidDir: LID_DIR, az, view: VIEW_DIR.copy(camera.position).sub(controls.target).normalize(), px: [renderer.getPixelRatio() / screenRatio(), renderer.getPixelRatio()] });
  }
}
// D-024: the contact shadow stays under the edge a leaning product stands on, wider and lighter
let footPlaced = false;
function placeFoot(az) {
  if (!pose.tilt) { if (footPlaced) { applyGroundShadow(); groundShadow.material.opacity = currentBg().id === 'espresso' ? 0.75 : 1; footPlaced = false; } return; }
  const f = footShadow();
  const g = product.groundShadow;
  const c = Math.cos(az);
  const s = Math.sin(az);
  groundShadow.scale.set(g[0] * f.wide, g[1] * f.wide, 1);
  groundShadow.position.set(f.x * c - f.z * s + g[2], -0.0004, f.x * s + f.z * c + g[3]);
  groundShadow.material.opacity = (currentBg().id === 'espresso' ? 0.75 : 1) * f.ink;
  footPlaced = true;
}
function footShadow() {
  const s = Math.abs(Math.sin(rad(pose.tilt)));
  const up = Y_AXIS.clone().applyQuaternion(pose.lean);
  const to = cur.size.max.y * MM * 0.16;                  // from the foot toward what hangs over
  return { x: pose.shift.x * MM + up.x * to, z: pose.shift.z * MM + up.z * to, wide: 1 + 0.35 * s, ink: 1 - 0.45 * s };
}
// D-022: contact shadows under the carton and under the product beside it. The rig turns with
// the camera, so a place on the table is turned back into the rig's own frame.
function placeBlobs(az) {
  const c = Math.cos(az);
  const s = Math.sin(az);
  const put = (mesh, x, z, g) => {
    mesh.scale.set(g[0], g[1], 1);
    mesh.position.set(x * c - z * s + g[2], -0.0004, x * s + z * c + g[3]);
  };
  const base = currentBg().id === 'espresso' ? 0.75 : 1;
  if (box) {
    put(cartonShadow, box.root.position.x, 0, product.carton.groundShadow);
    cartonShadow.material.opacity = base;
  }
  groundShadow.visible = state.view === 'both' && !!cur;
  if (groundShadow.visible) {
    const g = product.groundShadow;
    const f = pose.tilt ? footShadow() : null;
    if (f) put(groundShadow, cur.root.position.x - pose.shift.x * MM + f.x, cur.root.position.z - pose.shift.z * MM + f.z, [g[0] * f.wide, g[1] * f.wide, g[2], g[3]]);
    else put(groundShadow, cur.root.position.x, cur.root.position.z, g);
    groundShadow.material.opacity = base * (fit ? fit.at(kin.out).ground : 1) * (f ? f.ink : 1);
  }
}

let drawn = 0;                    // frames drawn (checks)
function renderFrame() {
  if (still) return;
  drawn++;
  syncRig();
  shadowEdge.value.set(el.canvas.width, el.canvas.height, !inProduct() && state.mode === 'view' ? 1 : 0);
  renderer.render(scene, camera);
}

// One time step: the carton and the product on its way, how the product is held, then its liquid.
let flows = 0;                    // frames in which the liquid moved (checks)
function advance(dt) {
  // at fewer than 60 frames a second in steps of a sixtieth: a screen held at 30 shows the same movement as one at 60
  const n = Math.max(1, Math.ceil(dt * 60 - 0.25));
  let flowing = false;
  for (let i = 0; i < n; i++) {
    const a = stepKinetics(dt / n);
    const b = stepPose(dt / n);
    const c = stepLiquid(dt / n);
    if (a || b || c) needsRender = true;
    flowing ||= c;
  }
  if (flowing) flows++;
  return flowing;
}

let lastTick = 0;
let byHand = false;               // checks and recordings take the time steps themselves
function loop(now) {
  requestAnimationFrame(loop);
  if (benchRunning || byHand || still) return;
  const dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  const flowing = advance(dt);
  controls.update();
  if (!needsRender) {
    lastFrame = 0;
    if (!pace.rest(now)) return;
    fitStage();                                           // fine again: drawn once more, at rest
  }
  needsRender = false;
  renderFrame();
  if (cur && cur.firstFrameMs === null) {
    cur.firstFrameMs = performance.now() - cur.t0;
    updateStats();
  }
  if (lastFrame) {
    frameTimes.push(now - lastFrame);
    if (frameTimes.length > 45) frameTimes.shift();
    if (frameTimes.length >= 20) liveFps = 1000 / (frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length);
    if (pace.frame(now - lastFrame, now, { finer: renderer.getPixelRatio() > screenRatio(), flowing })) fitStage();
  } else {
    frameTimes.length = 0;
  }
  lastFrame = now;
}
let liveFps = null;
let benchResult = null;
setInterval(() => updateStats(), 500);

// Orbit the camera for a few seconds, rendering every frame, and report the frame rate.
function bench(seconds = 3) {
  if (benchRunning || still) return Promise.resolve(benchResult);
  benchRunning = true;
  const offset = camera.position.clone().sub(controls.target);
  const start = performance.now();
  let last = start;
  const dts = [];
  // D-022: with a carton on screen the test also moves it (and the product) through its whole range
  const moving = !inProduct() && box ? { open: kin.open, out: kin.out } : null;
  if (moving) { setUpright(true); updatePoseUi(); }
  return new Promise((resolve) => {
    const step = (now) => {
      const dt = now - last;
      last = now;
      if (dt > 0 && now !== start) dts.push(dt);
      const t = (now - start) / 1000;
      const o = offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), t * Math.PI * 2 / seconds);
      camera.position.copy(controls.target).add(o);
      camera.lookAt(controls.target);
      if (moving) {
        const k = Math.min(1, t / seconds);
        if (state.view === 'both') {
          kin.open = Math.min(1, k * 4, (1 - k) * 4);
          kin.out = 1 - Math.max(0, 1 - Math.abs(k - 0.5) * 4);
        } else {
          kin.open = 1 - Math.abs(1 - 2 * k);
        }
        placeScene();
      }
      stepLiquid(Math.min(dt / 1000, 0.05));
      renderFrame();
      if (t < seconds) { requestAnimationFrame(step); return; }
      if (moving) { Object.assign(kin, moving); placeScene(); }
      settleLiquid();
      camera.position.copy(controls.target).add(offset);
      controls.update();
      dts.sort((a, b) => a - b);
      const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
      const p95 = dts[Math.floor(dts.length * 0.95)];
      benchResult = { fps: 1000 / avg, fpsP95: 1000 / p95, frames: dts.length, seconds, size: [el.canvas.width, el.canvas.height], view: state.view, moving: moving ? (state.view === 'both' ? 'carton and product' : 'carton') : 'camera only' };
      benchRunning = false;
      requestRender();
      updateStats();
      resolve(benchResult);
    };
    requestAnimationFrame(step);
  });
}

// ------------------------------------------------------------------ UI
function setPressed(container, attr, value) {
  for (const b of container.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[attr] === value));
}

function currentBg() { return BACKGROUNDS.find((b) => b.id === (still ? 'ivory' : state.bg[state.mode])); }

function applyBackground() {
  const bg = currentBg();
  scene.background.set(bg.hex);
  document.documentElement.style.setProperty('--stage-bg', bg.hex);
  setPressed($('#bg-swatches'), 'bg', bg.id);
  const dark = bg.id === 'espresso';
  groundShadow.material.opacity = dark ? 0.75 : 1;          // a leaning product's is set again before drawing
  requestRender();
}

function applyMix() {
  el.stage.style.setProperty('--mix', String(state.mix / 100));
  el.stage.style.setProperty('--wipe', `${state.mix}%`);
  el.mixOut.textContent = `${state.mix}%`;
  el.mix.value = String(state.mix);
}

function updateCompareUi() {
  const p = state.preset;
  const compare = state.mode === 'compare';
  el.stage.dataset.mode = state.mode;
  el.stage.dataset.layout = layoutNow();
  document.documentElement.dataset.view = state.view;
  for (const n of document.querySelectorAll('.compare-only')) n.dataset.off = String(!compare);
  // D-022: a reference whose camera is not known is only shown side by side
  if (compare && p.approx) $('#layout-seg').dataset.off = 'true';
  el.viewPick.hidden = !product.carton;
  el.viewPick.parentElement.classList.toggle('has-carton', !!product.carton);
  setPressed(el.viewSeg, 'view', state.view);
  $('.toolbar').hidden = state.view === 'both';        // no reference pictures show product and carton together: nothing to switch
  setPressed($('#mode-seg'), 'mode', state.mode);
  setPressed($('#layout-seg'), 'layout', layoutNow());
  setPressed(el.presets, 'preset', p.id);
  setPressed($('#pump-seg'), 'pump', state.pump);
  setPressed($('#label-seg'), 'label', state.label);
  el.mixWrap.hidden = !compare || layoutNow() === 'side';
  el.mixLabel.textContent = state.layout === 'wipe' ? 'Wipe position' : 'Reference opacity';
  if (compare) {
    const src = asset(activeRefBase() + p.ref);
    if (!el.refImg.src.endsWith(src)) el.refImg.src = src;
    el.refImg.alt = `Reference image: ${p.label}`;
    el.tagRef.textContent = `Reference · ${p.label}`;
    el.tag3d.textContent = `3D model · ${p.label}`;
    el.caption.textContent = p.caption;
    const mismatch = activeToggles().pump && p.pump !== state.pump;
    el.pumpHint.hidden = !mismatch;
    el.pumpHintText.textContent = p.pump === 'master'
      ? 'This reference shows the pump as in the master. '
      : 'This reference shows the pump over the logo. ';
  } else {
    el.tag3d.textContent = '3D model';
    el.caption.textContent = inProduct()
      ? 'Drag to orbit, scroll or pinch to zoom. Studio lights stay fixed to the camera, like a turntable.'
      : state.view === 'carton'
        ? 'Drag to orbit, scroll or pinch to zoom. The slider under the stage opens the carton: lid and tuck tongue first, then the two dust flaps.'
        : 'Drag to orbit, scroll or pinch to zoom. The second slider lifts the product out through the top or puts it back; the carton opens first and stays open while the product passes.';
    el.pumpHint.hidden = true;
  }
  updateKineticUi();
  if (!compare && dragNow() === 'product') {
    el.caption.textContent = `Drag sideways to tilt the product, up or down to turn it. Scroll or pinch to zoom.${inProduct() ? '' : ' “Put in” stands the product upright first, then moves it back over the open carton.'}`;
  }
  if (still) el.caption.textContent = 'Interactive 3D is not available in this browser, so this is a still picture. You can change the product and the view.';
  applyMix();
}

function refresh({ camera: resetCamera = false } = {}) {
  updateCompareUi();
  applyBackground();
  fitStage();
  if (resetCamera) applyCamera();
  requestRender();
  emit('luma:state');
}

function set(patch) {
  if (patch.view && patch.view !== state.view) {        // D-022: changes what is loaded, so it goes through selectProduct
    const { view, ...rest } = patch;
    return selectProduct(product.id, view).then(() => { if (Object.keys(rest).length) set(rest); });
  }
  let resetCamera = false;
  let refPose = false;
  if (patch.mode && patch.mode !== state.mode && !(patch.mode === 'compare' && state.view === 'both')) {
    state.mode = patch.mode;
    state.viewPreset = null;
    resetCamera = true;
    refPose = true;
    if (state.mode === 'compare') patch = { ...patch, tilt: 0, turn: 0, upright: true };     // a reference is compared with the product as it stands
  }
  if (patch.preset) {
    const p = activePresets().find((x) => x.id === patch.preset);
    if (p && p.kind === 'home') { state.viewPreset = p; state.mode = 'view'; resetCamera = true; }
    else if (p) { state.preset = p; resetCamera = true; refPose = true; }
  }
  // a carton reference shows the carton closed, open or half open: the model takes that pose
  if (refPose && state.view === 'carton' && state.mode === 'compare' && typeof state.preset.open === 'number') {
    state.open = state.preset.open;
    patch = { ...patch, immediate: true };
  }
  if (typeof patch.open === 'number' && !inProduct() && !mustStayOpen()) state.open = Math.min(1, Math.max(0, patch.open));
  if (typeof patch.out === 'number' && state.view === 'both') state.out = Math.min(1, Math.max(0, patch.out));
  // D-024: the product held at an angle. Taking it along the carton's path puts it upright first.
  if (typeof patch.out === 'number' && state.view === 'both' && state.out < 1) { setUpright(patch.immediate); state.drag = 'camera'; }
  if (patch.drag) state.drag = patch.drag === 'product' ? 'product' : 'camera';
  if (canPose()) {
    if (!posed() && state.tilt === 0) {
      const dx = camera.position.x - controls.target.x;
      const dz = camera.position.z - controls.target.z;
      if (Math.hypot(dx, dz) > 1e-4) pose.az = Math.atan2(dx, dz);
    }
    if (typeof patch.tilt === 'number') state.tilt = THREE.MathUtils.clamp(patch.tilt, -TILT, TILT);
    if (typeof patch.turn === 'number') state.turn = THREE.MathUtils.clamp(patch.turn, -180, 180);
  }
  if (patch.upright) setUpright(true);
  if (patch.immediate || patch.upright) { if (patch.immediate) Object.assign(pose, { tilt: state.tilt, turn: state.turn, vTilt: 0, vTurn: 0 }); settleKinetics(); if (!patch.upright) framePose(); }
  if (patch.layout) state.layout = patch.layout;
  if (patch.pump) { state.pump = patch.pump; applyPump(); }
  if (patch.label) { state.label = patch.label; applyLabel(); }
  if (patch.bg) state.bg[state.mode] = patch.bg;
  if (typeof patch.mix === 'number') state.mix = Math.max(0, Math.min(100, Math.round(patch.mix)));
  if (patch.parts) {
    for (const [group, on] of Object.entries(patch.parts)) togglePart(group, on);
  }
  if (patch.camera) { state.viewPreset = null; resetCamera = true; }
  refresh({ camera: resetCamera });
  return undefined;
}

function togglePart(group, on) {
  for (const name of product.parts[group] || []) { const node = partNode(name); if (node) node.visible = on; }
  const box = document.querySelector(`#parts input[data-part="${group}"]`);
  if (box) box.checked = on;
  requestRender();
}

// Controls that do not depend on the product: built once.
function buildUi() {
  const nav = $('#products');
  for (const p of PRODUCTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.product = p.id;
    b.style.setProperty('--dot', p.color);
    b.innerHTML = '<span class="dot"></span>';
    b.append(p.name);
    if (p.status === 'ready') b.addEventListener('click', () => { if (p !== product) selectProduct(p.id); });
    else {
      b.disabled = true;
      const soon = document.createElement('span');
      soon.className = 'soon';
      soon.textContent = 'soon';
      b.append(soon);
    }
    nav.append(b);
  }

  const sw = $('#bg-swatches');
  for (const bg of BACKGROUNDS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.bg = bg.id;
    b.style.setProperty('--c', bg.hex);
    b.innerHTML = '<i></i>';
    b.append(bg.name);
    b.addEventListener('click', () => set({ bg: bg.id }));
    sw.append(b);
  }

  for (const b of el.viewSeg.querySelectorAll('button')) b.addEventListener('click', () => { if (b.dataset.view !== state.view) set({ view: b.dataset.view }); });
  el.open.addEventListener('input', () => set({ open: Number(el.open.value) / 100 }));
  el.out.addEventListener('input', () => set({ out: Number(el.out.value) / 100 }));
  for (const b of el.kinetic.querySelectorAll('button[data-open]')) b.addEventListener('click', () => set({ open: Number(b.dataset.open) }));
  for (const b of el.kinetic.querySelectorAll('button[data-out]')) b.addEventListener('click', () => set({ out: Number(b.dataset.out) }));
  for (const b of el.dragSeg.querySelectorAll('button')) b.addEventListener('click', () => set({ drag: b.dataset.drag }));
  el.tilt.addEventListener('input', () => set({ tilt: Number(el.tilt.value) }));
  el.turn.addEventListener('input', () => set({ turn: Number(el.turn.value) }));
  el.upright.addEventListener('click', () => { set({ tilt: 0, turn: 0 }); el.tilt.focus({ preventScroll: true }); });
  for (const b of $('#mode-seg').querySelectorAll('button')) b.addEventListener('click', () => set({ mode: b.dataset.mode }));
  for (const b of $('#layout-seg').querySelectorAll('button')) b.addEventListener('click', () => set({ layout: b.dataset.layout }));
  for (const b of $('#pump-seg').querySelectorAll('button')) b.addEventListener('click', () => set({ pump: b.dataset.pump }));
  for (const b of $('#label-seg').querySelectorAll('button')) b.addEventListener('click', () => set({ label: b.dataset.label }));
  el.mix.addEventListener('input', () => set({ mix: Number(el.mix.value) }));
  $('#pump-match').addEventListener('click', () => set({ pump: state.preset.pump }));
  el.snap.addEventListener('click', () => applyCamera());
  $('#reset-view').addEventListener('click', () => set({ camera: true }));
  $('#run-bench').addEventListener('click', () => bench(3));
}

// Everything that belongs to the selected product: title, presets, toggles, part list, notes.
function buildProductUi() {
  $('#product-title').textContent = product.title;
  $('#product-meta').textContent = product.meta;
  for (const b of $('#products').querySelectorAll('button')) {
    if (b.dataset.product === product.id) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
  $('#pump-row').hidden = !activeToggles().pump;
  $('#label-row').hidden = !activeToggles().labelScale;
  $('#parts-row').hidden = !inProduct();
  const info = inProduct() ? product : product.carton;     // notes, status and sizes of the view on screen

  el.presets.textContent = '';
  const groups = new Map();
  for (const p of activePresets()) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group).push(p);
  }
  for (const [name, list] of groups) {
    const g = document.createElement('div');
    g.className = 'group';
    const label = document.createElement('span');
    label.className = 'group-name';
    label.textContent = name;
    g.append(label);
    for (const p of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.preset = p.id;
      if (p.ref) b.dataset.ref = '1';
      b.textContent = p.label;
      b.addEventListener('click', () => set({ preset: p.id }));
      g.append(b);
    }
    el.presets.append(g);
  }

  const partsBox = $('#parts');
  partsBox.textContent = '';
  for (const group of Object.keys(product.parts)) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    input.dataset.part = group;
    input.addEventListener('change', () => togglePart(group, input.checked));
    label.append(input, group);
    partsBox.append(label);
  }

  const notes = $('#notes');
  notes.textContent = '';
  for (const n of info.notes) {
    const li = document.createElement('li');
    li.textContent = n;
    notes.append(li);
  }
  const status = $('#status');
  status.textContent = '';
  for (const [kind, name, text] of info.status_list) {
    const li = document.createElement('li');
    li.className = kind;
    const b = document.createElement('b');
    b.textContent = kind === 'pass' ? 'Checked' : 'Open';
    const span = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = `${name}. `;
    span.append(strong, text);
    li.append(b, span);
    status.append(li);
  }
  $('#dims-intro').textContent = info.sizesIntro;
  $('#dims').textContent = '';
  emit('luma:product');
}

function row(dl, k, v, note) {
  const dt = document.createElement('dt');
  dt.textContent = k;
  const dd = document.createElement('dd');
  dd.textContent = v;
  if (note) {
    const em = document.createElement('em');
    em.textContent = ` ${note}`;
    dd.append(em);
  }
  dl.append(dt, dd);
}

function buildDims(meta = cur?.meta, carton = box?.meta) {
  const dl = $('#dims');
  dl.textContent = '';
  if (!inProduct()) {                                // D-022: the carton lists its own rows
    if (!carton) return;
    for (const [k, v, note] of carton.dims) row(dl, k, v, note);
    if (fit) {
      const f = (v) => `${v.toFixed(1)} mm`;
      row(dl, 'Product in the carton, spare room per side', `${f(fit.spare.x)} × ${f(fit.spare.z)}`, 'computed from the two models');
      row(dl, 'Spare height above the product', f(fit.spare.top), 'computed from the two models');
    }
    return;
  }
  if (!meta) { row(dl, 'Sizes', 'meta file missing'); return; }
  if (meta.dims) {                                   // D-016 builds list their own rows
    for (const [k, v, note] of meta.dims) row(dl, k, v, note);
    return;
  }
  const a = meta.assumed;
  const d = meta.derived_from_master;
  const f = (v, n = 1) => `${v.toFixed(n)} mm`;
  row(dl, 'Total height', f(d.total_height), 'from master');
  row(dl, 'Body diameter', f(a.body_outer_diameter), 'assumed');
  row(dl, 'Body height', f(d.body_height_to_shoulder_top), 'from master');
  row(dl, 'Glass wall', f(a.wall_thickness), 'assumed');
  row(dl, 'Glass base', f(a.base_thickness), 'assumed');
  row(dl, 'Collar diameter', f(d.collar_diameter), 'from master');
  row(dl, 'Pump stem diameter', f(d.stem_diameter), 'from master');
  row(dl, 'Nozzle reach from axis', f(d.nozzle_reach_from_axis), 'from master');
  row(dl, 'Gel volume in model', `${meta.volumes_ml.gel.toFixed(1)} mL`, 'computed');
  row(dl, 'Label height, true wrap', f(meta.label.true_wrap.height), 'computed');
}

function updateStats() {
  const dl = el.stats;
  dl.textContent = '';
  if (cur && cur.firstFrameMs !== null) row(dl, 'Model on screen after', `${(cur.firstFrameMs / 1000).toFixed(2)} s`);
  const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
  if (inProduct()) {
    if (cur?.triangles) row(dl, 'Triangles', Math.round(cur.triangles).toLocaleString('en-US'));
    if (cur?.meta?.glb_bytes) row(dl, 'Model file', mb(cur.meta.glb_bytes));
  } else if (box) {
    const withProduct = state.view === 'both' && cur;
    row(dl, 'Triangles', Math.round(box.triangles + (withProduct ? cur.triangles : 0)).toLocaleString('en-US'));
    row(dl, 'Carton file', mb(box.meta.glb_bytes));
    if (withProduct && cur.meta?.glb_bytes) row(dl, 'Product file', mb(cur.meta.glb_bytes));
  }
  if (benchResult) row(dl, benchResult.moving === 'camera only' ? 'Orbit test' : `Orbit test, ${benchResult.moving} moving`, `${benchResult.fps.toFixed(0)} fps avg, ${benchResult.fpsP95.toFixed(0)} fps slowest 5%`);
  else if (liveFps && needsRenderRecently()) row(dl, 'While moving', `${liveFps.toFixed(0)} fps`);
}
function needsRenderRecently() { return performance.now() - lastFrameWall < 800; }
let lastFrameWall = 0;
controls.addEventListener('change', () => { lastFrameWall = performance.now(); });

// ------------------------------------------------------------------ products
let selectSeq = 0;

function showLoading(text, error = false) {
  el.loading.textContent = text || '';
  el.loading.hidden = !text;
  el.loading.classList.toggle('error', error);
}

// The picture that stands in for the 3D model. Its <img> is only made, and a picture only fetched, when it is needed.
const STILL_OF = { product: 'the product, seen from the front', carton: 'its closed carton, front and right side', both: 'the product standing beside its closed carton' };
let picture = null;
async function showStill(seq) {
  if (!picture) {
    picture = new Image();
    picture.className = 'still';
    picture.decoding = 'async';
    el.pane3d.prepend(picture);
    el.caption.setAttribute('role', 'status');
  }
  picture.alt = `${product.title}, ${product.meta.split(' · ')[0]}: ${STILL_OF[state.view]}. Still picture of the 3D model.`;
  picture.src = asset(`assets/still/${product.id}-${state.view}.webp`);
  const [, meta] = await Promise.all([
    picture.decode().catch(() => null),
    fetch(inProduct() ? product.metaUrl : product.carton.metaUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  if (seq !== selectSeq) return;
  showLoading(picture.naturalWidth ? '' : 'The picture could not be loaded.', !picture.naturalWidth);
  buildDims(meta, meta);
}
// The browser can take the context away (a driver restart, too many pages) and give it back later.
function setStill(on) {
  still = on;
  if (!on) scene.environment = buildEnvironment();        // drawn on the graphics card, so it went with the context
  selectProduct(product.id).catch(() => {});              // a failed download is already shown on the stage
}
el.canvas.addEventListener('webglcontextlost', () => { if (!still) setStill(true); });
el.canvas.addEventListener('webglcontextrestored', () => { if (still) setStill(false); });

// Switch to a product. Its GLB is fetched on the first selection only; later switches just
// show the scene graph that is already in memory, so no shader is compiled again.
// D-022: `view` picks the product alone, its carton, or both. The carton's GLB is only fetched
// when one of the two carton views is opened for that product.
const cartons = new Set();
async function selectProduct(id, view = state.view) {
  const next = READY.find((p) => p.id === id);
  if (!next) return null;
  const seq = ++selectSeq;
  if (next !== product) { state.open = 0; state.out = 1; kin.open = 0; kin.out = 1; }
  if (next !== product || view !== state.view) state.drag = 'camera';
  setUpright(true);
  product = next;
  state.view = product.carton && VIEWS.includes(view) ? view : 'product';
  if (state.view === 'both' || still) state.mode = 'view';
  document.documentElement.toggleAttribute('data-still', still);
  state.viewPreset = null;
  state.preset = activePresets()[0];
  state.pump = 'logo';
  state.label = 'true';
  benchResult = null;
  for (const e of loaded.values()) if (e.root) e.root.visible = false;
  for (const e of cartons) e.root.visible = false;
  cur = null;
  box = null;
  fit = null;
  cartonShadow.visible = false;
  groundShadow.visible = true;
  buildProductUi();
  applyGroundShadow();
  applyShadowRig();
  const url = new URL(location.href);
  if (product === READY[0]) url.searchParams.delete('product'); else url.searchParams.set('product', product.id);
  if (inProduct()) url.searchParams.delete('view'); else url.searchParams.set('view', state.view);
  history.replaceState(null, '', url);
  if (still) showLoading('Loading picture…');
  else if (!loaded.get(id)?.root) showLoading('Loading model…');
  refresh({ camera: true });
  if (still) return showStill(seq);
  let entry;
  try {
    entry = await loadProduct(product);
  } catch (err) {
    console.error(err);
    loaded.delete(id);
    if (seq === selectSeq) showLoading('The 3D model could not be loaded. Serve this folder over http(s) and reload.', true);
    throw err;
  }
  if (seq !== selectSeq) return entry;                 // another product was chosen meanwhile
  if (!inProduct()) {
    showLoading('Loading carton…');
    let carton;
    try {
      carton = await loadCarton(product, renderer);
    } catch (err) {
      console.error(err);
      if (seq === selectSeq) showLoading('The carton could not be loaded. Serve this folder over http(s) and reload.', true);
      throw err;
    }
    if (seq !== selectSeq) return entry;
    if (!cartons.has(carton)) { cartons.add(carton); scene.add(carton.root); }
    box = carton;
    fit = makeFit(carton.meta, entry.size, product.carton.fit);
    fit.shift = (fit.side + entry.size.max.x - carton.meta.outer_mm[0] / 2) / 2;   // centres carton + product on the stage
  }
  cur = entry;
  for (const node of Object.values(entry.parts)) if (node) node.visible = true;
  entry.root.visible = true;
  applyPump();
  applyLabel();
  settleKinetics();
  showLoading('');
  buildDims();
  updateStats();
  refresh({ camera: true });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return entry;
}

// D-024: with Product chosen, a drag on the stage moves the product: sideways it leans, up and down it
// turns. The first few pixels settle which of the two. Wheel and pinch still zoom (OrbitControls).
function dragProduct() {
  const down = new Set();
  let from = null;
  el.canvas.addEventListener('pointerdown', (e) => {
    down.add(e.pointerId);
    from = down.size === 1 && e.button === 0 && dragNow() === 'product' ? { id: e.pointerId, x: e.clientX, y: e.clientY, tilt: state.tilt, turn: state.turn, axis: null } : null;
  });
  window.addEventListener('pointermove', (e) => {
    if (!from || e.pointerId !== from.id) return;
    const x = e.clientX - from.x;
    const y = e.clientY - from.y;
    if (!from.axis) { if (Math.hypot(x, y) < 5) return; from.axis = Math.abs(x) >= Math.abs(y) ? 'tilt' : 'turn'; }
    if (from.axis === 'tilt') set({ tilt: from.tilt + x * 0.2 });
    else set({ turn: from.turn + y * 0.6 });
  });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (e) => { down.delete(e.pointerId); if (from?.id === e.pointerId) from = null; });
}

// ------------------------------------------------------------------ start
buildUi();
dragProduct();
// D-024: nothing swings where nobody sees it
document.addEventListener('visibilitychange', () => { if (document.hidden) settleLiquid(); else requestRender(); });
new IntersectionObserver((list) => { seen = list[list.length - 1].isIntersecting; if (!seen) { settleLiquid(); requestRender(); } }).observe(el.stage);
// The stage also changes size when the hint under the carton's sliders does: a camera the visitor has turned stays.
const refit = () => { if (fitStage() && !state.moved && (inProduct() || state.mode === 'compare' || cameraAtHome)) applyCamera(); };
new ResizeObserver(refit).observe(el.stage);
window.addEventListener('resize', refit);
requestAnimationFrame(loop);

const ready = selectProduct(product.id);
if (!still) loaded.get(product.id).t0 = T0;                        // first product: count from page start

// Hook for automated captures and checks (reports/d012, reports/d015, reports/d016).
window.__luma = {
  ready,
  set,
  select: selectProduct,
  products: READY.map((p) => p.id),
  // one-off camera built on the master calibration, e.g. custom({ angle: 115, crop: [384, 600, 260, 220] })
  custom: (p) => {
    state.preset = { ...activePresets().find((x) => x.ref) || product.presets[0], caption: '', ...p, id: 'custom', label: p.label || 'Custom' };
    state.mode = 'compare';
    refresh({ camera: true });
  },
  // camera that looks straight at the QR code (U 0.93 of the label)
  qrView: () => product.qr,
  bench,
  // D-022: what the checks need to read the carton and the product on their way (tools/check_d022.mjs)
  snap: (type = 'image/png') => { renderFrame(); return el.canvas.toDataURL(type); },     // the 3D pane as drawn, no page around it
  draw: renderFrame,
  current: () => ({ product, presets: activePresets() }),
  kin,
  carton: () => box,
  floorShadows: () => [cartonShadow, groundShadow].filter((m) => m.visible),
  fit: () => fit,
  entry: () => cur,
  pose,                                                   // D-024: how the product is held, and its liquid
  liquid: () => cur?.liquid,
  drag: dragNow,
  byHand: (on) => { byHand = on; },
  advance: (dt) => { advance(dt); const was = needsRender; needsRender = false; return was; },       // true: there is something new to draw
  counts: () => ({ drawn, flows }),
  calm: (on) => { if (typeof on === 'boolean') pace.calm = on; return pace.calm; },
  pace: () => pace,
  still: () => still,
  hingeAngles,
  cartonRequested,
  THREE,
  // light_map.py probe: draw where each mapped surface reads the studio light map instead of its colour
  lightProbe: (on) => { if (cur) { cur.lm.uLmY.value.w = on ? 1 : 0; requestRender(); } },
  state,
  camera,
  controls,
  info: () => {
    const gl = renderer.getContext();
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown',
      product: product.id, view: state.view, loaded: [...loaded.keys()], cartons: cartonRequested(), parts: Object.keys(product.parts),
      toggles: product.toggles,
      triangles: cur?.triangles ?? 0, firstFrameMs: cur?.firstFrameMs ?? null,
      canvas: [el.canvas.width, el.canvas.height], dpr: renderer.getPixelRatio(),
      calls: renderer.info.render.calls, programs: renderer.info.programs.length, bench: benchResult,
    };
  },
  whenIdle: () => new Promise((resolve) => {
    requestRender();
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }),
};
