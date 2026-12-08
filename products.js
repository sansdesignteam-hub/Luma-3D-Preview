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

// ------------------------------------------------------------------ cartons (D-022)
// Reference pictures: the handover's "V5 Clean" renders of its provisional carton model, 1024 × 1024,
// all drawn with an orthographic camera (matched here with a long lens from 8 m).
//   front, back, top, bottom: straight views, placed from the carton's box in the picture
//   angled views: azimuth, elevation, scale and position fitted on the carton's outline by
//     tools/carton_refs.py (refs.json, `iso_fit`). Closed views can be laid over the reference.
//     Open views are fitted on the body only and their flaps stand at other angles, and the three
//     close-ups are set by eye: those are marked `approx` and are only shown side by side.
const CARTON_FULL = [1024, 1024];
const FAR = 8000;
// front: pixels per mm of the straight front and back views (on the carton's axis), baseRow: the row of the table,
// cap: pixels per mm of the top and bottom views. All read off the carton's box in the picture (refs.json, `straight`).
function cartonCamera({ H, W, D, front, axisX = 512, baseRow, height = (baseRow - 512) / front, cap, centre = [512, 512], under = centre }) {
  const side = { full: CARTON_FULL, pxPerMm: front, axisX, baseRow, dist: FAR, height };
  const top = { full: CARTON_FULL, pxPerMm: cap, centre, dist: FAR };
  const bottom = { ...top, centre: under };
  // az: degrees from the front toward the right-hand side, el: degrees above the horizon, px: pixels per mm,
  // at: a point of the carton in mm (default its centre) and where it sits in the picture
  const iso = (id, label, ref, { az, el, px, at = [0, H / 2, 0], full = CARTON_FULL, on = [full[0] / 2, full[1] / 2] }, caption, more = {}) => {
    const a = az * Math.PI / 180, e = el * Math.PI / 180;
    const dir = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    const right = [Math.cos(a), 0, -Math.sin(a)];
    const up = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)];
    const target = at.map((v, i) => v + right[i] * (full[0] / 2 - on[0]) / px + up[i] * (on[1] - full[1] / 2) / px);
    return {
      id, label, ref, group: 'Angles', kind: 'free', full, open: 0, caption,
      eye: target.map((v, i) => v + dir[i] * FAR), target, fov: 2 * Math.atan(full[1] / 2 / px / FAR) * 180 / Math.PI, ...more,
    };
  };
  return { side, top, bottom, iso, H, W, D };
}
// Cameras of the Product + carton view, from a few numbers per product: how far, how high, where
// it looks. `home` is the first view (D-023): 30 degrees from above, so that the logo on the lid shows
// its shape and its relief, filling the stage with the carton closed (tools/home_frame.mjs). Front,
// Back, Left and Right sit on the camera dial like the carton's own Front and Back.
function bothCamera({ dist, height, targetY, minAspect = 0.86, liftZoom = 0.6, liftRise = 60, angle = -22, opening, home }) {
  const lift = { liftZoom, liftRise };
  const base = { kind: 'home', dist, targetY, fov: 22, minAspect, ...lift };
  const level = targetY + Math.round(dist * 0.24);       // the four straight angles: a little above level, so the top still shows
  return {
    homeBoth: { angle, fov: 22, ...home },
    bothPresets: [
      { id: 'both-front', label: 'Front', group: 'Angles', dial: 0, angle: 0, height: level, ...base },
      { id: 'both-left', label: 'Left', group: 'Angles', dial: 90, angle: 90, height: level, ...base },
      { id: 'both-back', label: 'Back', group: 'Angles', dial: 180, angle: 180, height: level, ...base },
      { id: 'both-right', label: 'Right', group: 'Angles', dial: 270, angle: 270, height: level, ...base },
      { id: 'both-34', label: 'Three-quarter', group: 'Angles', angle, height, ...base },
      { id: 'both-above', label: 'From above', group: 'Angles', angle: angle + 4, height: Math.round(dist * 0.95), ...base, targetY: targetY + 20, liftZoom: liftZoom - 0.1 },
      { id: 'both-opening', label: 'Top opening', group: 'Details', kind: 'home', angle: -12, fov: 22, minAspect: 0.9, liftZoom: 1.1, liftRise, ...opening },
    ],
  };
}
const FITTED = ' The camera is fitted on the carton’s outline in this picture.';
const BY_EYE = ' The view is set by eye and shown side by side only.';
const OTHER_FLAPS = ' The reference opens its flaps to other angles than the model.';

// One carton from its numbers. `camera` and `fitted` come from tools/carton_refs.py (refs.json), `eye` is set
// by eye per carton, `measured` holds what the checks in reports/d022/<product>/ read on this model.
function carton({ id, size: [W, D, H], paper, ink, interior, camera, fitted, eye, home, both, groundShadow, fit = {}, look = {}, text, measured }) {
  const C = cartonCamera({ W, D, H, ...camera });
  const dims = `${W} × ${D} × ${H} mm`;
  return {
    model: `assets/models/${id}-carton.glb`,
    metaUrl: `assets/models/${id}-carton.meta.json`,
    height: `assets/models/${id}-carton-height.png`,
    outlines: [`assets/vector/${id}-carton.bin`, `assets/vector/${id}-carton-inside.bin`],
    refBase: `assets/ref/${id}-carton/`,
    groundShadow,
    fit,
    look,
    home,
    ...bothCamera(both),
    presets: [
      { id: 'front', label: 'Front', group: 'Angles', kind: 'side', angle: 0, ...C.side, ref: 'front.webp', open: 0,
        caption: 'Front panel, closed. Reference: handover render “01 Closed Front”, orthographic; the model is matched to it.' },
      { id: 'back', label: 'Back', group: 'Angles', kind: 'side', angle: 180, ...C.side, ref: 'back.webp', open: 0,
        caption: 'Back panel with the QR code, closed. Reference: handover render “05 Back”, orthographic.' },
      { id: 'top', label: 'Top', group: 'Angles', kind: 'top', ...C.top, planeY: H, ref: 'top.webp', open: 0,
        caption: 'Top lid with the logo mark, closed. Reference: handover render “04 Top”, orthographic.' },
      { id: 'bottom', label: 'Bottom', group: 'Angles', kind: 'bottom', ...C.bottom, planeY: 0, ref: 'bottom.webp', open: 0,
        caption: 'Bottom lid with barcode and batch block. Reference: handover render “06 Bottom”, orthographic.' },
      C.iso('elevated', 'Closed ¾', 'elevated.webp', fitted.elevated,
        `Closed, front and ingredients side. Reference: “03 Closed Elevated”.${FITTED}`),
      C.iso('rear', 'Closed ¾ rear', 'rear.webp', fitted.rear,
        `Closed, back and side. Reference: “03 Closed Rear Elevated”.${FITTED}`),
      C.iso('open', 'Open', 'open.webp', fitted.open,
        `Fully open: lid with the inner flap print, tongue and both dust flaps. Reference: “07 Open Top”. The camera is fitted on the body; the reference opens its flaps to other angles than the model, so it is shown side by side only.`, { open: 1, approx: true }),
      C.iso('partly', 'Partly open', 'partly.webp', fitted.partly,
        `Lid lifted, dust flaps still down. Reference: “14 Partly Open Inspection”. The camera is fitted on the body; the lid and tongue stand at other angles than in the reference, so it is shown side by side only.`, { open: 0.22, approx: true }),
      C.iso('wordmark', 'Front wordmark', 'emboss.webp', eye.wordmark,
        `Raised wordmark on the front panel, seen at a slant so the light and the dark side of the letters show. Reference: “11 Matte Emboss Soft”, where the relief is fainter.${BY_EYE}`, { group: 'Details', approx: true }),
      C.iso('logo', 'Top logo', 'logo.webp', { full: [960, 840], ...eye.logo, at: [0, H, 0] },
        `Raised logo mark on the top lid, seen at a slant so the relief shows. Reference: crop of “04 Top”, which looks straight down.${BY_EYE}`, { group: 'Details', approx: true }),
      C.iso('inner', 'Inner flap', 'inner.webp', eye.inner,
        `Print on the inside of the lid, seen over the front panel. Reference: “09 Inner Branding”.${BY_EYE}${OTHER_FLAPS}`, { group: 'Details', open: 1, approx: true }),
      { id: 'interior', label: 'Inside', group: 'Details', kind: 'top', full: CARTON_FULL, ...eye.interior, dist: FAR, planeY: H,
        ref: 'interior.webp', open: 1, approx: true,
        caption: `Open carton from straight above: inside colour and the lid print. Reference: “08 Interior Top Down”.${BY_EYE}${OTHER_FLAPS}` },
      C.iso('closure', 'Fold and edge', 'closure.webp', fitted.closure,
        `Top closure, closed: lid fold, corner and thumb notch. Reference: “10 Corrected Closure Detail”.${FITTED}`, { group: 'Details' }),
      C.iso('dust', 'Dust flap', 'dust.webp', eye.dust,
        `Open top from the side: dust flap, lid and the board edge. Reference: “12 Dust Flap Detail”.${BY_EYE}${OTHER_FLAPS}`, { group: 'Details', open: 1, approx: true }),
    ],
    sizesIntro: 'Outside sizes are the handover’s carton sizes, used as given. The board thickness and the fold radius are assumptions; nothing here was measured on a printed carton.',
    notes: [
      `Concept carton, not a production proof. The outside sizes (${dims}) are the handover’s; board 0.45 mm and all fold behaviour are assumed.`,
      `Colour, text, logo and QR code are the handover’s V8 artwork, used as it is and not redrawn. The print is drawn as two flat colours (paper ${paper}, ink ${ink}). The board has its own studio light, apart from the page’s film-like tone curve: a soft box from the upper left, a frontal fill and light from above, held so that no panel reads lighter than its printed colour. Seen straight on, a panel reads a few levels under its printed colour, with a soft gradient down the panel; a side panel is darker and slightly warmer.`,
      'The board has a real thickness. Each fold turns about the line where the inside faces meet and the outside goes round it on a 0.45 mm arc. The dust flaps fold one board thickness below the lid, so the closed lid lies on them; the flat dieline draws both folds on one line. The round of each fold carries the artwork that lies on its crease line (about 0.7 mm); on the flat panels the print sits where the dieline puts it.',
      'Warm-ivory board shows only on cut edges, also where the lid’s cut edge lies on top of the side panels. Folds are printed through.',
      `Closed, the carton is not sealed at its closure corners: the dieline tapers the lid by 0.6 mm and ends the tuck tongue and dust flaps short of the corners. That leaves slits up to 0.5 mm wide (about ${measured.gap} mm² in total), drawn as they are.`,
      'The raised wordmark on the front and logo mark on the lid are real geometry, 0.40 mm high with rounded edges, from the handover’s own emboss shapes. The height is a screen enhancement so the relief reads from the first view; it is not a print specification, and the emboss depth still has to be set with a carton maker. The light and dark side of the letters and the fine shadow beside them are drawn stronger from a distance, and strongest on the lid, whose mark is then lit from the top left of the picture, not from the front left like the rest of the carton. Ink stays matte and keeps its colour.',
      'Close up, text, logo, QR code and barcode are drawn from the outlines of the handover’s SVG files, so their edges stay one screen pixel wide at any zoom. From a distance the picture of the same artwork is used, with a soft change between the two.',
      'Opening order is lid and tuck tongue first, then the two dust flaps. The tongue slides out along the front panel; its path is computed so that it does not cut through the board. No paper spring-back, friction or bending is simulated: panels stay flat. Fully open, lid and dust flaps bend back past upright (105° and 135°); these angles are chosen by eye.',
      text.fit,
      'The product is lifted straight up, across and down on a fixed path. It is not held by anything and no hand, insert or tray is shown.',
      'Inside the carton only the light that comes through the opening is drawn (a simple falloff with depth). The product inside is not darkened to match.',
      `Reference pictures are the handover’s own 3D renders of a provisional carton model that still had open issues (white fold lines, edge colour, corner gaps, panels cutting through each other). They show intent, not a finished carton. ${text.referenceLight}`,
      'The glue seam is shown as one clean board edge on the back right corner; the glue tab is trimmed so it stays clear of the flaps. The matte paper carries a fine drawn grain that shows in close-ups only; it is not scanned from a paper sample. Glue, varnish and coating are not shown.',
    ],
    status_list: [
      ['pass', 'Artwork position', text.artwork],
      ['pass', 'Colour, straight on', text.colour],
      ['pass', 'QR decode', `A software decoder reads the QR from a straight close-up of the back panel: “${text.qr}”.`],
      ['open', 'QR phone scan', `Not scanned with a real phone camera. ${text.qrPlain ?? 'The decoder does not read it at the plain Back view size.'}`],
      ['pass', 'Movement', 'Open–close and in–out checked step by step on a 0.25 mm grid: no panel passes through another, and the product does not touch the board.'],
      ['open', 'Closure corners', `Slits up to 0.5 mm wide remain at the closure corners (${measured.gap} mm² in total). They follow the dieline; whether they are acceptable needs review.`],
      ['open', 'Physical size', 'Handover sizes used as given. No measured carton or product exists; fit is computed between two unmeasured models.'],
      ['open', 'Production', 'Not checked by a carton maker: no board spec, crease allowance, glue or tolerance review.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Needs visual review against the handover renders.'],
    ],
  };
}

const CLEANSER_CARTON = carton({
  id: 'cleanser', size: [58, 54, 165], paper: '#F5E5E0', ink: '#85403A', interior: '#B57469',
  camera: { front: 4.4522, baseRow: 512 + 85 * 4.4522, height: 85, cap: 7.4 },
  fitted: {
    elevated: { az: 33.876, el: 23.306, px: 4.184, on: [512.1, 521.8] },
    rear: { az: 213.985, el: 23.113, px: 4.178, on: [512.3, 521.9] },
    open: { az: 34.5, el: 28.24, px: 3.416, on: [512, 610.7] },
    partly: { az: 34.612, el: 28.272, px: 3.404, on: [511.8, 611.6] },
    closure: { az: 32, el: 34.448, px: 11.22, on: [689, 1085.5] },
  },
  eye: {
    wordmark: { az: 34, el: 17, px: 15, at: [8, 70, 27] },
    logo: { az: -28, el: 42, px: 38 },
    inner: { az: 0, el: 8, px: 11.9, at: [0, 165, 27], on: [510, 760] },
    interior: { pxPerMm: 3.81, centre: [510, 528] },
    dust: { az: -40, el: 30, px: 11, at: [-29, 165, 27], on: [754, 750] },
  },
  groundShadow: [0.15, 0.086, 0.014, 0.005],
  // the pump points over the logo (D-013) and is deeper than the carton: inside, the bottle is turned a quarter turn
  fit: { yaw: 90 },
  home: { angle: -28, el: 30, dist: 597, targetY: 84, side: 0, fov: 22, minAspect: 0.6, openZoom: 0.17, openRise: 38 },
  both: { dist: 660, height: 330, targetY: 98, minAspect: 0.86, liftZoom: 0.6, liftRise: 60,
    home: { el: 30, dist: 605, targetY: 87, side: 0, minAspect: 0.79, openZoom: 0.17, openRise: 38, liftZoom: 0.3, liftRise: 52 }, opening: { dist: 330, height: 420, targetY: 168 } },
  measured: { gap: '2.7' },
  text: {
    fit: 'The cleanser does not fit facing front: with the pump over the logo (D-013) it is 56.5 mm deep and the carton is 53.1 mm inside. In the carton the whole bottle is turned a quarter turn so the pump lies along the width, with about 0.3 mm to spare on each side. It turns back to face front when it is taken out.',
    referenceLight: 'They were lit darker than this page: in the closed three-quarter view the front panel reads about 25 levels lighter here and the side about 15.',
    artwork: 'The V8 atlas laid over straight renders of each panel: the print follows it (correlation 0.98 on the front and the left side, 0.93 on the top, where the raised mark casts its own small shadow, 0.95 and 0.94 on the back and the right side, which carry small text). Close-ups of the wordmark, the small text and the QR code reach 0.93 to 0.99, within 0.04 mm of where the atlas puts them.',
    colour: 'On Reference white the paper reads #EFE0DB to #F1E1DC against #F5E5E0 (ΔE 1.4 to 1.9) and the ink #813E38 to #843F39 against #85403A (ΔE 0.4 to 1.4, measured on the front, the top and the left side; the back and the right side carry no solid ink area). In the closed three-quarter view the front panel reads #EBDCD6, and its lightest parts, the lit edges of the raised wordmark, reach the paper colour. The inside reads #B57469 where it faces the light and darker where a flap leans away.',
    qr: 'LUMA BEAUTÉ / Purifying Gel Cleanser / 120 mL / LM-CL-120',
    qrPlain: 'The decoder also reads it at the plain Back view size, but not in the three-quarter rear view.',
  },
});

const TONER_CARTON = carton({
  id: 'toner', size: [58, 54, 168], paper: '#F5ECDA', ink: '#80501F', interior: '#AA7947',
  camera: { front: 4.4644, baseRow: 892, cap: 7.3748 },
  fitted: {
    elevated: { az: 34.03, el: 23.502, px: 4.186, on: [512.1, 515.7] },
    rear: { az: 214.614, el: 23.239, px: 4.181, on: [512.1, 515.8] },
    open: { az: 35.142, el: 26.831, px: 3.404, on: [511.8, 605.5] },
    partly: { az: 35.142, el: 26.831, px: 3.404, on: [511.8, 605.5] },
    closure: { az: 32, el: 34.246, px: 11.205, on: [688.1, 1100] },
  },
  eye: {
    wordmark: { az: 34, el: 17, px: 15, at: [8, 71, 27] },
    logo: { az: -28, el: 42, px: 38 },
    inner: { az: 0, el: 8, px: 11.9, at: [0, 168, 27], on: [510, 760] },
    interior: { pxPerMm: 3.81, centre: [510, 528] },
    dust: { az: -40, el: 30, px: 11, at: [-29, 168, 27], on: [754, 750] },
  },
  groundShadow: [0.15, 0.086, 0.014, 0.005],
  home: { angle: -28, el: 30, dist: 605, targetY: 86, side: 0, fov: 22, minAspect: 0.6, openZoom: 0.17, openRise: 38 },
  both: { dist: 670, height: 335, targetY: 100, minAspect: 0.86, liftZoom: 0.6, liftRise: 60,
    home: { el: 30, dist: 619, targetY: 88, side: 0, minAspect: 0.79, openZoom: 0.16, openRise: 38, liftZoom: 0.31, liftRise: 56 }, opening: { dist: 330, height: 423, targetY: 171 } },
  measured: { gap: '2.9' },
  text: {
    fit: 'The toner stands in the middle of the carton floor, facing front, at its real size: 48.9 mm across in a space of 57.1 × 53.1 mm. That leaves about 4.1 mm on each side across the width, 2.1 mm in front and behind, and 19.5 mm above the cap. Nothing holds it in place and no insert is shown.',
    referenceLight: 'They were lit darker than this page: in the closed three-quarter view the front panel reads about 24 levels lighter here and the side about 14.',
    artwork: 'The V8 atlas laid over straight renders of each panel: the print follows it (correlation 0.93 to 0.98 on the front, the top and the left side, 0.96 and 0.75 on the back and the right side, which carry small text that is a pixel or two thin at that size). Close-ups of the wordmark, the small text and the QR code reach 0.93 to 0.99, within 0.07 mm of where the atlas puts them.',
    colour: 'On Reference white the paper reads #EFE7D5 to #F1E8D6 against #F5ECDA (ΔE 1.4 to 1.9) and the ink #7D4E1E to #7F4F1F against #80501F (ΔE 0.6 to 1.1, measured on the front, the top and the left side; the back and the right side carry no solid ink area). In the closed three-quarter view the front panel reads #EBE2D0, and its lightest parts, the lit edges of the raised wordmark, reach the paper colour. The inside reads #AA7947 where it faces the light and darker where a flap leans away.',
    qr: 'LUMA BEAUTÉ / Hydrating Essence Toner / 150 mL / LM-TN-150',
    qrPlain: 'The decoder also reads it at the plain Back view size, but not in the three-quarter rear view.',
  },
});

const SERUM_CARTON = carton({
  id: 'serum', size: [44, 42, 125], paper: '#EFE3EB', ink: '#70465E', interior: '#946D80',
  camera: { front: 4.4743, baseRow: 891, cap: 7.395 },
  fitted: {
    elevated: { az: 34, el: 24.255, px: 4.2, on: [512, 598] },
    rear: { az: 215, el: 23.169, px: 4.182, on: [512.3, 598.2] },
    open: { az: 34, el: 26.058, px: 3.421, on: [511.9, 667.3] },
    partly: { az: 34, el: 26.058, px: 3.421, on: [511.9, 667.3] },
    closure: { az: 32, el: 38.567, px: 10.83, on: [635.3, 894.5] },
  },
  eye: {
    wordmark: { az: 34, el: 17, px: 18, at: [6, 53, 21] },
    logo: { az: -28, el: 42, px: 45 },
    inner: { az: 0, el: 8, px: 15.7, at: [0, 125, 21], on: [510, 760] },
    interior: { pxPerMm: 3.81, centre: [510, 528] },
    dust: { az: -40, el: 30, px: 11.7, at: [-22, 125, 21], on: [696, 696] },
  },
  groundShadow: [0.114, 0.065, 0.011, 0.004],
  home: { angle: -28, el: 30, dist: 453, targetY: 64, side: 0, fov: 22, minAspect: 0.6, openZoom: 0.18, openRise: 29 },
  both: { dist: 530, height: 265, targetY: 76, minAspect: 0.86, liftZoom: 0.6, liftRise: 50,
    home: { el: 30, dist: 458, targetY: 66, side: -1, minAspect: 0.78, openZoom: 0.18, openRise: 29, liftZoom: 0.24, liftRise: 33 }, opening: { dist: 260, height: 330, targetY: 128 } },
  measured: { gap: '2.7' },
  text: {
    fit: 'The serum stands in the middle of the carton floor, facing front, at its real size: 32.3 mm across in a space of 43.1 × 41.1 mm. That leaves about 5.4 mm on each side across the width, 4.4 mm in front and behind, and 22.5 mm above the dropper bulb. Nothing holds it in place and no insert is shown.',
    referenceLight: 'They were lit darker than this page: in the closed three-quarter view the front panel reads about 25 levels lighter here and the side about 15.',
    artwork: 'The V8 atlas laid over straight renders of each panel: the print follows it (correlation 0.95 to 0.98 on the front, the top and the left side, 0.85 and 0.96 on the back and the right side, which carry small text). Close-ups of the wordmark, the small text and the QR code reach 0.96 to 0.98, within 0.04 mm of where the atlas puts them.',
    colour: 'On Reference white the paper reads #EADEE6 to #EBDFE7 against #EFE3EB (ΔE 1.4 to 1.8) and the ink #6D445C to #6F455D against #70465E (ΔE 0.4 to 1.0, measured on the front, the top and the left side; the back and the right side carry no solid ink area). In the closed three-quarter view the front panel reads #E5D9E0, and its lightest parts, the lit edges of the raised wordmark, reach the paper colour. The inside reads #946D80 where it faces the light and darker where a flap leans away.',
    qr: 'LUMA BEAUTÉ / Brightening Serum / 30 mL / LM-SR-030',
  },
});

const MOISTURIZER_CARTON = carton({
  id: 'moisturizer', size: [82, 78, 76], paper: '#E9ECDF', ink: '#4F5A37', interior: '#808268',
  camera: { front: 4.4786, baseRow: 893, cap: 7.3624 },
  fitted: {
    elevated: { az: 34, el: 24.516, px: 4.189, on: [511.9, 692.1] },
    rear: { az: 214.452, el: 23.549, px: 4.187, on: [512, 691.8] },
    open: { az: 35.144, el: 28.828, px: 3.425, on: [511.9, 744.4] },
    partly: { az: 35, el: 28.923, px: 3.425, on: [512, 744.2] },
    closure: { az: 37.044, el: 40.154, px: 10.969, on: [773.1, 582.8] },
  },
  eye: {
    wordmark: { az: 30, el: 17, px: 17, at: [4, 18, 39] },
    logo: { az: -28, el: 42, px: 28 },
    inner: { az: 0, el: 8, px: 9, at: [0, 76, 39], on: [510, 760] },
    interior: { pxPerMm: 3.81, centre: [510, 528] },
    dust: { az: -40, el: 30, px: 10.5, at: [-41, 76, 39], on: [920, 880] },
  },
  groundShadow: [0.2, 0.13, 0.012, 0.004],
  home: { angle: -28, el: 30, dist: 425, targetY: 33, side: 3, fov: 22, minAspect: 0.95, openZoom: 0.4, openRise: 51 },
  both: { dist: 520, height: 300, targetY: 40, minAspect: 0.86, liftZoom: 0.6, liftRise: 50,
    home: { el: 30, dist: 522, targetY: 40, side: 1, minAspect: 1.17, openZoom: 0.28, openRise: 50, liftZoom: 0, liftRise: 6 }, opening: { dist: 300, height: 330, targetY: 79 } },
  measured: { gap: '3.2' },
  text: {
    fit: 'The jar stands in the middle of the carton floor, facing front, at its real size: 56.5 mm across in a space of 81.1 × 77.1 mm. That leaves about 12.3 mm on each side across the width, 10.3 mm in front and behind, and 25.4 mm above the lid. The jar is not scaled up to fill the carton, nothing holds it in place and no insert is shown, so in a real carton it would be loose.',
    referenceLight: 'They were lit darker than this page: in the closed three-quarter view the front panel reads about 27 levels lighter here and the side about 21.',
    artwork: 'The V8 atlas laid over straight renders of each panel: the print follows it (correlation 0.96 to 0.98 on the front, the top and the left side, 0.96 and 0.84 on the back and the right side, which carry small text). Close-ups of the wordmark, the small text and the QR code reach 0.93 to 0.98, within 0.08 mm of where the atlas puts them.',
    colour: 'On Reference white the paper reads #E4E7DB to #E5E8DB against #E9ECDF (ΔE 1.4 to 1.8) and the ink #4D5835 to #4E5936 against #4F5A37 (ΔE 0.4 to 1.0, measured on the front, the top and the left side; the back and the right side carry no solid ink area). In the closed three-quarter view the front panel reads #E1E3D6, and its lightest parts, the lit edges of the raised wordmark, reach the paper colour. The inside reads #808268 where it faces the light and darker where a flap leans away.',
    qr: 'LUMA BEAUTÉ / Barrier Repair Moisturizer / 50 mL / LM-MO-050',
    qrPlain: 'The decoder also reads it at the plain Back view size, but not in the three-quarter rear view.',
  },
});

export const PRODUCTS = [
  {
    id: 'cleanser',
    carton: CLEANSER_CARTON,
    name: 'Cleanser',
    title: 'Purifying Gel Cleanser',
    meta: '120 mL · LM-CL-120 · Rose Clay #C77E73',
    color: '#C77E73',
    status: 'ready',
    model: 'assets/models/cleanser.glb',
    metaUrl: 'assets/models/cleanser.meta.json',
    outlines: 'assets/vector/cleanser-label.bin',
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
      'Close up, the label print is drawn from the outlines of the V4 SVG file, so its edges stay one screen pixel wide at any zoom. From a distance the V4 texture is used as before.',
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
      ['open', 'Liquid movement', 'The gel follows the product late and without waves. This is tuned by eye, not from a measured viscosity; the volume stays the same within 0.1% in the check.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Purifying Gel Cleanser / 120 mL / LM-CL-120”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye against the master; needs visual review.'],
    ],
  },
  {
    id: 'toner',
    carton: TONER_CARTON,
    name: 'Toner',
    title: 'Hydrating Essence Toner',
    meta: '150 mL · LM-TN-150 · Honey Amber #BA8242',
    color: '#BA8242',
    status: 'ready',
    model: 'assets/models/toner.glb',
    metaUrl: 'assets/models/toner.meta.json',
    outlines: 'assets/vector/toner-label.bin',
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
      'Close up, the label print is drawn from the outlines of the V4 SVG file, so its edges stay one screen pixel wide at any zoom. From a distance the V4 texture is used as before.',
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
      ['open', 'Liquid movement', 'The toner swings gently and settles in about two seconds. This is tuned by eye, not from a measured viscosity; the volume stays the same within 0.1% in the check.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Hydrating Essence Toner / 150 mL / LM-TN-150”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye and by sampled colours against the master; needs visual review.'],
    ],
  },
  {
    id: 'serum',
    carton: SERUM_CARTON,
    name: 'Serum',
    title: 'Brightening Serum',
    meta: '30 mL · LM-SR-030 · Muted Plum #906074',
    color: '#906074',
    status: 'ready',
    model: 'assets/models/serum.glb',
    metaUrl: 'assets/models/serum.meta.json',
    outlines: 'assets/vector/serum-label.bin',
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
      'Close up, the label print is drawn from the outlines of the V4 SVG file, so its edges stay one screen pixel wide at any zoom. From a distance the V4 texture is used as before.',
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
      ['open', 'Liquid movement', 'The serum answers more slowly than the toner, with little swing. This is tuned by eye, not from a measured viscosity; the volume stays the same within 0.1% in the check.'],
      ['open', 'Physical size', 'No measured dimensions exist. All sizes are assumptions.'],
      ['pass', 'QR decode', 'A software decoder reads the QR from a straight-on 3D close-up: “LUMA BEAUTÉ / Brightening Serum / 30 mL / LM-SR-030”.'],
      ['open', 'QR phone scan', 'Not scanned with a real phone camera, and not at normal viewing size.'],
      ['open', 'Devices', 'Checked in desktop Chrome only. Safari, Android and iPhone not tested.'],
      ['open', 'Sign-off', 'Material match is by eye and by sampled colours against the master; needs visual review.'],
    ],
  },
  {
    id: 'moisturizer',
    carton: MOISTURIZER_CARTON,
    name: 'Moisturizer',
    title: 'Barrier Repair Moisturizer',
    meta: '50 mL · LM-MO-050 · Olive Sage #85876A',
    color: '#85876A',
    status: 'ready',
    model: 'assets/models/moisturizer.glb',
    metaUrl: 'assets/models/moisturizer.meta.json',
    outlines: 'assets/vector/moisturizer-label.bin',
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
      'Close up, the label print is drawn from the outlines of the V4 SVG file, so its edges stay one screen pixel wide at any zoom. From a distance the V4 texture is used as before.',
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
      ['open', 'Liquid movement', 'The cream lies still. Only with the lid off does its soft peak bend, by less than a millimetre, when the product is tilted. This is tuned by eye, not measured.'],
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
