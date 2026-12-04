// Product registry for the preview page (cleanser: D-012 to D-015, the others: D-016).
// All sizes are in millimetres; pixel values refer to the reference images.

const K = 46 / 408;            // mm per pixel of the 0° master (body = 408 px = assumed Ø 46.0 mm)

// Camera fitted to the 0° master: perspective, 692 mm from the axis, 53 mm above the base.
const MASTER = { full: [1024, 1536], pxPerMm: 1 / K, axisX: 514.5, baseRow: 1370, dist: 692, height: 53 };

const angle = (deg, caption) => ({
  id: String(deg).padStart(3, '0'), label: `${deg}°`, group: 'Angles', kind: 'side', angle: deg,
  ...MASTER, ref: `${String(deg).padStart(3, '0')}.webp`, pump: 'master', caption,
});
const detail = (id, label, crop, caption) => ({
  id, label, group: 'Details', kind: 'side', angle: 0, ...MASTER, crop, ref: `${id}.webp`, pump: 'master', caption,
});
const COMPOSITE = 'Handover composite: the V4 artwork projected in 2D onto the master body, with the pump redrawn for this angle. Body lighting and bubbles do not rotate in it.';

const COMPOSITE_PLAIN = 'Handover composite: the V4 artwork projected in 2D onto the master body. Body lighting, the closure and the bubbles do not rotate in it.';

// Presets of a product whose 0° master was shot with the shared studio camera: 6137 px from
// the axis, horizon on row `horizon` (900 in the 1024×1536 masters), checked per product.
function sideCamera({ full, mmPerPx, axisX, baseRow, distPx = 6137, horizon = 900 }) {
  const M = { full, pxPerMm: 1 / mmPerPx, axisX, baseRow, dist: distPx * mmPerPx, height: (baseRow - horizon) * mmPerPx };
  return {
    angle: (deg, caption) => ({
      id: String(deg).padStart(3, '0'), label: `${deg}°`, group: 'Angles', kind: 'side', angle: deg,
      ...M, ref: `${String(deg).padStart(3, '0')}.webp`, pump: 'logo', caption,
    }),
    detail: (id, label, crop, caption) => ({
      id, label, group: 'Details', kind: 'side', angle: 0, ...M, crop, ref: `${id}.webp`, pump: 'logo', caption,
    }),
  };
}
const TONER = sideCamera({ full: [1024, 1536], mmPerPx: 48.8 / 420, axisX: 511.5, baseRow: 1388.5 });
const SERUM = sideCamera({ full: [1024, 1536], mmPerPx: 32.3 / 402, axisX: 511.5, baseRow: 1370 });
const MOIST = sideCamera({ full: [1536, 1024], mmPerPx: 56.5 / 808.2, axisX: 764.3, baseRow: 897, horizon: 570 });

export const PRODUCTS = [
  {
    id: 'cleanser',
    name: 'Cleanser',
    title: 'Purifying Gel Cleanser',
    meta: '120 mL · LM-CL-120 · Rose Clay #C77E73',
    color: '#C77E73',
    status: 'ready',
    model: 'assets/models/cleanser.glb',
    metaUrl: 'assets/models/cleanser.meta.json',
    refBase: 'assets/ref/cleanser/',
    // Parts list: label in the page -> nodes of the GLB
    parts: {
      Glass: ['Glass', 'GlassInner', 'NeckThread'],
      Gel: ['Gel', 'Bubbles'],
      Label: ['Label'],
      Pump: ['PumpHead', 'Collar'],
      'Dip tube': ['DipTube'],
    },
    shadowParts: ['PumpHead', 'Collar'],
    toggles: { pump: true, labelScale: true },
    groundShadow: [0.115, 0.062, 0.012, 0.004],   // width, depth, x, z in metres
    qr: { angle: 115, crop: [384, 590, 260, 220] },
    sizesIntro: 'Scale comes from one assumption: body Ø 46.0 mm, which puts the gel at the master fill line at 120 mL. Everything else is read off the front master.',
    // free-orbit default: three-quarter view like the user reference of D-013
    home: { angle: 40, dist: 480, height: 62, targetY: 71, fov: 22 },
    presets: [
      angle(0, 'Front master, the only appearance reference. Pump in the master points left.'),
      angle(45, COMPOSITE), angle(90, COMPOSITE), angle(135, COMPOSITE), angle(180, COMPOSITE),
      angle(225, COMPOSITE), angle(270, COMPOSITE), angle(315, COMPOSITE),
      {
        id: 'top', label: 'Top', group: 'Angles', kind: 'top', full: [370, 334], pxPerMm: 212 / 46,
        centre: [190.5, 164], planeY: 102, dist: 700, ref: 'top.webp', pump: 'master',
        caption: 'AI construction concept, not a photo. Framing matched on the bottle outline only.',
      },
      {
        id: 'bottom', label: 'Bottom', group: 'Angles', kind: 'bottom', full: [365, 334], pxPerMm: 212 / 46,
        centre: [174.5, 166], planeY: 0, dist: 700, ref: 'bottom.webp', pump: 'master',
        caption: 'AI construction concept, not a photo. Framing matched on the bottle outline only.',
      },
      detail('detail-closure', 'Closure', [210, 65, 440, 345], 'Crop of the master: pump head, stem and collar.'),
      detail('detail-shoulder', 'Shoulder / rim', [300, 400, 420, 155], 'Crop of the master: shoulder, headspace and gel line.'),
      detail('detail-label', 'Label & surface', [385, 545, 265, 560], 'Crop of the master: logo and product name on frosted glass.'),
      detail('detail-base', 'Glass base', [300, 1290, 425, 105], 'Crop of the master: thick glass base below the gel.'),
      {
        id: 'user-d013', label: '¾ pump over logo', group: 'D-013', kind: 'side', angle: 40,
        full: [960, 1280], pxPerMm: 7.38, axisX: 481.5, baseRow: 1113, dist: 520, height: 62,
        ref: 'user-d013.webp', pump: 'logo',
        caption: 'User reference for the default pump direction (D-013). Ignore the water drops, puddle and backdrop. Framed on overall height; this image shows a slightly shorter, wider bottle than the master.',
      },
    ],
    notes: [
      'Geometry is inferred, not measured. Scale is fixed by one assumption (body Ø 46.0 mm) so that the gel up to the master fill line is 120 mL.',
      'Default pump points over the logo (D-013). That is 90° counter-clockwise, seen from above, from the master, where it points left. Use the Pump toggle to compare silhouettes.',
      'The pump sits on the bottle axis. In the master it is about 0.7 mm (6.5 px) to the right of the axis.',
      'Label is a true 360° wrap of the V4 artwork with no stretch. The front artwork in the master is 16% larger than a true wrap allows, so text here is smaller and only the middle of the label lines up. “Master size, stretched” shows the handover composites’ vertical stretch for review only.',
      'The foam band and the meniscus are modelled, not copied from the photo, so individual bubbles sit in different places.',
      '045–315° references are 2D composites on the master body: body lighting and bubbles do not rotate, and the pump is redrawn per angle with a shape that changes between angles. The 3D model rotates one fixed shape, so highlights and the pump outline differ there; the pump direction agrees at every angle.',
      'Top and bottom references are AI concepts. The model shows what the measured side profile implies.',
      'Glass is real-time screen-space transmission, not ray-traced refraction. Wall and base thickness read approximately. Edge light, the shoulder and base highlights and the depth of the gel are painted from the light profile measured on the master; they stay fixed to the camera and were tuned on a white background.',
      'Part of the studio light is a light map measured on the 0° master: it sets how bright and warm the glass and the closure are at each height and across the width. It stays fixed to the camera, fades out in the top and bottom views, and leaves out label text and single bubbles.',
      'Dip tube, pump housing and neck thread are assumed constructions. The dip tube is hidden behind the frosted glass, as in the master. Untick Glass and Gel under Parts to see it.',
    ],
    status_list: [
      ['pass', 'Silhouette', 'Model outline vs 0° master: 98% overlap (IoU), checked automatically.'],
      ['pass', 'Label mapping', 'Front at U 0.25, back at U 0.75, seam on the left side at 0°; not mirrored; aspect preserved.'],
      ['pass', 'Artwork file', 'Label texture inside the model is byte-identical to Cleanser-V4-UV-Transparent.png.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Purifying Gel Cleanser / 120 mL / LM-CL-120”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye against the master; needs visual review.'],
    ],
  },
  {
    id: 'toner',
    name: 'Toner',
    title: 'Hydrating Essence Toner',
    meta: '150 mL · LM-TN-150 · Honey Amber #BA8242',
    color: '#BA8242',
    status: 'ready',
    model: 'assets/models/toner.glb',
    metaUrl: 'assets/models/toner.meta.json',
    refBase: 'assets/ref/toner/',
    parts: {
      Glass: ['Glass', 'GlassInner', 'NeckThread'],
      Essence: ['Liquid', 'Bubbles'],
      Label: ['Label'],
      Cap: ['Cap'],
      Reducer: ['Reducer'],
    },
    shadowParts: ['Cap'],
    toggles: { pump: false, labelScale: true },
    groundShadow: [0.122, 0.066, 0.012, 0.004],
    qr: { angle: 115, crop: [382, 558, 260, 220] },
    sizesIntro: 'Scale comes from the volume: with a 2.5 mm glass wall and an 8 mm base (both assumed), a body of Ø 48.8 mm holds 150 mL up to the fill line of the master. Everything else is read off the front master.',
    home: { angle: -22, dist: 540, height: 84, targetY: 73, fov: 22 },
    presets: [
      TONER.angle(0, 'Front master, the only appearance reference.'),
      ...[45, 90, 135, 180, 225, 270, 315].map((d) => TONER.angle(d, COMPOSITE_PLAIN)),
      {
        id: 'top', label: 'Top', group: 'Angles', kind: 'top', full: [478, 493], pxPerMm: 390.5 / 48.8,
        centre: [250.5, 272], planeY: 112, dist: 700, ref: 'top.webp', pump: 'logo',
        caption: 'AI construction concept, not a photo, seen slightly from the side. Framing matched on the bottle outline only.',
      },
      {
        id: 'bottom', label: 'Bottom', group: 'Angles', kind: 'bottom', full: [483, 512], pxPerMm: 397 / 48.8,
        centre: [254, 263], planeY: 0, dist: 700, ref: 'bottom.webp', pump: 'logo',
        caption: 'AI construction concept, not a photo, seen slightly from the side. Framing matched on the bottle outline only.',
      },
      TONER.detail('detail-closure', 'Closure', [350, 95, 320, 304], 'Crop of the master: champagne metal cap.'),
      TONER.detail('detail-shoulder', 'Shoulder / rim', [295, 385, 435, 115], 'Crop of the master: cap edge, shoulder and the bubbles on the essence line.'),
      TONER.detail('detail-label', 'Label & surface', [380, 520, 270, 560], 'Crop of the master: logo and product name on frosted glass.'),
      TONER.detail('detail-base', 'Glass base', [295, 1300, 435, 120], 'Crop of the master: thick glass base below the essence.'),
    ],
    notes: [
      'Geometry is inferred, not measured. Proportions come from the front master; scale comes from the volume (150 mL up to the master fill line with an assumed 2.5 mm wall and 8 mm base).',
      'Label is a true 360° wrap of the V4 artwork with no stretch. The front artwork in the master is 10% larger than a true wrap allows, so text here is smaller and only the middle of the label lines up. “Master size, stretched” shows that vertical stretch for review only.',
      'Champagne metal is drawn as satin metal with the studio reflection painted from the master: key highlight left of centre, dark band right of centre, second highlight near the right edge. The reflection stays fixed to the camera and is not a ray-traced mirror image of the room.',
      'Bubbles and the essence line are modelled, not copied from the photo, so individual bubbles sit in different places.',
      '045–315° references are 2D composites on the master body: body lighting, the cap reflection and the bubbles do not rotate in them.',
      'Top and bottom references are AI concepts seen slightly from the side. The model shows what the measured side profile implies, seen straight on.',
      'Glass is real-time screen-space transmission, not ray-traced refraction. Wall and base thickness read approximately. Edge light, the shoulder and base highlights and the depth of the essence are painted from the light profile measured on the master; they stay fixed to the camera and were tuned on a white background.',
      'Part of the studio light is a light map measured on the 0° master: it sets how bright and warm the glass and the closure are at each height and across the width. It stays fixed to the camera, fades out in the top and bottom views, and leaves out label text and single bubbles.',
      'Neck, thread, reducer and the inside of the cap are assumed constructions; the handover calls the reducer “proposed, not an engineered part”. The neck is drawn in the same frosted glass as the body, the open-packaging concept shows it clear. Untick Cap under Parts to see them.',
    ],
    status_list: [
      ['pass', 'Silhouette', 'Model outline vs 0° master: 99% overlap (IoU), checked automatically.'],
      ['pass', 'Label mapping', 'Front at U 0.25, back at U 0.75, seam on the left side at 0°; not mirrored; aspect preserved.'],
      ['pass', 'Artwork file', 'Label texture inside the model is byte-identical to Toner-V4-UV-Transparent.png.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Hydrating Essence Toner / 150 mL / LM-TN-150”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye and by sampled colours against the master; needs visual review.'],
    ],
  },
  {
    id: 'serum',
    name: 'Serum',
    title: 'Brightening Serum',
    meta: '30 mL · LM-SR-030 · Muted Plum #906074',
    color: '#906074',
    status: 'ready',
    model: 'assets/models/serum.glb',
    metaUrl: 'assets/models/serum.meta.json',
    refBase: 'assets/ref/serum/',
    parts: {
      Glass: ['Glass', 'GlassInner', 'NeckThread'],
      Serum: ['Liquid', 'Bubbles'],
      Label: ['Label'],
      Dropper: ['Collar', 'Bulb', 'Pipette'],
    },
    shadowParts: ['Collar', 'Bulb'],
    toggles: { pump: false, labelScale: false },
    groundShadow: [0.082, 0.045, 0.008, 0.003],
    qr: { angle: 115, crop: [401, 680, 220, 186] },
    sizesIntro: 'Scale comes from the volume: with a 2.5 mm glass wall and a 6 mm base (both assumed), a body of Ø 32.3 mm holds 30 mL up to the fill line of the master. Everything else is read off the front master.',
    home: { angle: -22, dist: 385, height: 60, targetY: 50, fov: 22 },
    presets: [
      SERUM.angle(0, 'Front master, the only appearance reference.'),
      ...[45, 90, 135, 180, 225, 270, 315].map((d) => SERUM.angle(d, COMPOSITE_PLAIN)),
      {
        id: 'top', label: 'Top', group: 'Angles', kind: 'top', full: [440, 464], pxPerMm: 324 / 32.3,
        centre: [220, 238], planeY: 56, dist: 480, tilt: 5, ref: 'top.webp', pump: 'logo',
        caption: 'AI construction concept, not a photo, seen slightly from the side. Framing matched on the bottle outline only.',
      },
      {
        id: 'bottom', label: 'Bottom', group: 'Angles', kind: 'bottom', full: [452, 481], pxPerMm: 336 / 32.3,
        centre: [226, 240.5], planeY: 0, dist: 480, ref: 'bottom.webp', pump: 'logo',
        caption: 'AI construction concept, not a photo, seen slightly from the side. Framing matched on the bottle outline only.',
      },
      SERUM.detail('detail-closure', 'Closure', [355, 100, 315, 490], 'Crop of the master: ivory bulb and champagne metal collar.'),
      SERUM.detail('detail-shoulder', 'Shoulder / rim', [305, 575, 415, 117], 'Crop of the master: collar edge, shoulder and the bubbles on the serum line.'),
      SERUM.detail('detail-label', 'Label & surface', [405, 690, 220, 455], 'Crop of the master: logo and product name on frosted glass.'),
      SERUM.detail('detail-base', 'Glass base', [300, 1300, 425, 96], 'Crop of the master: thick glass base below the serum.'),
    ],
    notes: [
      'Geometry is inferred, not measured. Proportions come from the front master; scale comes from the volume (30 mL up to the master fill line with an assumed 2.5 mm wall and 6 mm base).',
      'Label is a true 360° wrap of the V4 artwork with no stretch. The front artwork in the master is about 5% smaller than a true wrap, so text here is slightly larger and only the middle of the label lines up. The master is not stretched, so there is no review toggle for it.',
      'The pipette is not visible in the master. It is an assumed straight glass tube with a rounded tip, after the open-packaging concept. Untick Glass and Serum under Parts to see it; untick Dropper to see the neck.',
      'Champagne metal is drawn as satin metal with the studio reflection painted from the master: key highlight left of centre, dark band right of centre, second highlight near the right edge. The reflection stays fixed to the camera and is not a ray-traced mirror image of the room.',
      'Bubbles and the serum line are modelled, not copied from the photo, so individual bubbles sit in different places than in the master.',
      '045–315° references are 2D composites on the master body: body lighting, the dropper and the bubbles do not rotate in them.',
      'Top and bottom references are AI concepts seen slightly from the side. The model shows what the measured side profile implies. Its top view is tilted 5° like the concept, with the light from the top left, so the bulb reads as a dome; the collar is wider relative to the body than in the concept.',
      'Glass is real-time screen-space transmission, not ray-traced refraction. Wall and base thickness read approximately. Edge light, the shoulder and base highlights and the depth of the serum are painted from the light profile measured on the master; they stay fixed to the camera and were tuned on a white background.',
      'Part of the studio light is a light map measured on the 0° master: it sets how bright and warm the glass and the closure are at each height and across the width. It stays fixed to the camera, fades out in the top and bottom views, and leaves out label text and single bubbles.',
      'Neck, thread and the inside of the collar are assumed constructions. The neck is drawn in the same frosted glass as the body, the open-packaging concept shows it clear.',
    ],
    status_list: [
      ['pass', 'Silhouette', 'Model outline vs 0° master: 99% overlap (IoU), checked automatically.'],
      ['pass', 'Label mapping', 'Front at U 0.25, back at U 0.75, seam on the left side at 0°; not mirrored; aspect preserved.'],
      ['pass', 'Artwork file', 'Label texture inside the model is byte-identical to Serum-V4-UV-Transparent.png.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Brightening Serum / 30 mL / LM-SR-030”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye and by sampled colours against the master; needs visual review.'],
    ],
  },
  {
    id: 'moisturizer',
    name: 'Moisturizer',
    title: 'Barrier Repair Moisturizer',
    meta: '50 mL · LM-MO-050 · Olive Sage #85876A',
    color: '#85876A',
    status: 'ready',
    model: 'assets/models/moisturizer.glb',
    metaUrl: 'assets/models/moisturizer.meta.json',
    refBase: 'assets/ref/moisturizer/',
    parts: {
      Glass: ['Glass', 'GlassInner', 'NeckThread'],
      Cream: ['Cream', 'CreamTop'],
      Label: ['Label'],
      Lid: ['Lid', 'Liner'],
    },
    shadowParts: ['Lid'],
    toggles: { pump: false, labelScale: false },
    groundShadow: [0.141, 0.076, 0.012, 0.004],
    qr: { angle: 115, crop: [589, 390, 350, 296] },
    sizesIntro: 'Scale comes from the volume: with a 4.5 mm glass wall and a 6 mm base (both assumed), a jar of Ø 56.5 mm holds 50 mL of cream up to the top of its shoulder. Everything else is read off the front master.',
    home: { angle: -22, dist: 330, height: 46, targetY: 24, fov: 22, minAspect: 0.95 },
    presets: [
      MOIST.angle(0, 'Front master, the only appearance reference.'),
      ...[45, 90, 135, 180, 225, 270, 315].map((d) => MOIST.angle(d, COMPOSITE_PLAIN)),
      {
        id: 'top', label: 'Top', group: 'Angles', kind: 'top', full: [487, 496], pxPerMm: 398 / 56.5,
        centre: [223, 267], planeY: 34, dist: 760, tilt: 6, ref: 'top.webp', pump: 'logo',
        caption: 'AI construction concept, not a photo, seen slightly from the side. Framing matched on the jar outline only.',
      },
      {
        id: 'bottom', label: 'Bottom', group: 'Angles', kind: 'bottom', full: [486, 512], pxPerMm: 399 / 56.5,
        centre: [221.5, 249], planeY: 0, dist: 760, ref: 'bottom.webp', pump: 'logo',
        caption: 'AI construction concept, not a photo, seen slightly from the side. Framing matched on the jar outline only.',
      },
      MOIST.detail('detail-closure', 'Closure', [355, 160, 820, 240], 'Crop of the master: champagne metal lid.'),
      MOIST.detail('detail-shoulder', 'Shoulder / rim', [355, 375, 820, 125], 'Crop of the master: lid edge and the rounded jar shoulder.'),
      MOIST.detail('detail-label', 'Label & surface', [630, 410, 270, 385], 'Crop of the master: logo and product name on frosted glass.'),
      MOIST.detail('detail-base', 'Glass base', [350, 790, 830, 138], 'Crop of the master: thick glass base below the cream.'),
    ],
    notes: [
      'Geometry is inferred, not measured. Proportions come from the front master; scale comes from the volume (50 mL of cream up to the top of the jar shoulder with an assumed 4.5 mm wall and 6 mm base).',
      'The cream is not visible in the master, where the lid is closed. Its level and its surface (a soft peak with one spiral ridge) are assumptions after the open-packaging concept. Untick Lid under Parts to see it.',
      'Label is a true 360° wrap of the V4 artwork with no stretch. The front artwork in the master already has that size, so there is no review toggle.',
      'Champagne metal is drawn as satin metal with a fine procedural grain and the studio reflection painted from the master. The reflection stays fixed to the camera and is not a ray-traced mirror image of the room.',
      '045–315° references are 2D composites on the master body: body lighting and the lid reflection do not rotate in them.',
      'Top and bottom references are AI concepts seen slightly from the side. The model shows what the measured side profile implies. Its top view is tilted 6° like the concept, so the jar shows under the lid. In the top and bottom views the glass colour is painted toward the concept; the rings of the glass base in the bottom concept are not modelled.',
      'Glass is real-time screen-space transmission, not ray-traced refraction. Wall and base thickness read approximately. Edge light and the light profile of the body are painted from the master; they stay fixed to the camera and were tuned on a white background.',
      'Part of the studio light is a light map measured on the 0° master: it sets how bright and warm the glass and the closure are at each height and across the width. It stays fixed to the camera, fades out in the top and bottom views, and leaves out label text and single bubbles.',
      'Neck, thread and the inside of the lid are assumed constructions. The neck is drawn in the same frosted glass as the body, the open-packaging concept shows it clearer.',
    ],
    status_list: [
      ['pass', 'Silhouette', 'Model outline vs 0° master: 99% overlap (IoU), checked automatically.'],
      ['pass', 'Label mapping', 'Front at U 0.25, back at U 0.75, seam on the left side at 0°; not mirrored; aspect preserved.'],
      ['pass', 'Artwork file', 'Label texture inside the model is byte-identical to Moisturizer-V4-UV-Transparent.png.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Barrier Repair Moisturizer / 50 mL / LM-MO-050”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye and by sampled colours against the master; needs visual review.'],
    ],
  },
];

export const BACKGROUNDS = [
  { id: 'ivory', name: 'Warm Ivory', hex: '#F8F1E7' },
  { id: 'white', name: 'Reference white', hex: '#FFFFFF' },
  { id: 'rose', name: 'Rose Clay', hex: '#C77E73' },
  { id: 'espresso', name: 'Espresso Plum', hex: '#3D272B' },
];
