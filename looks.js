// Material look per product. Values are tuned by sampled colours against each 0° master on
// white (cleanser: D-015, the others: D-016). The studio is fixed to the camera, so the
// measured left-to-right light profile of the masters is written in view space:
// u = -1 at the left silhouette, +1 at the right.

// Shared by all four masters: the deepest tone sits right of centre, the key-light streak
// left of centre, a second streak near the right edge. [centre, width] pairs.
const PROFILE = { dip: [0.26, 0.36], streak: [-0.34, 0.16], streakR: [0.78, 0.13] };

// Satin champagne metal (cap, collar, lid): one broad key highlight, a dark band right of
// centre and a narrower second highlight, as measured on the three metal parts.
const METAL = {
  color: '#C99A78', deep: '#5A3A26', glow: '#FFF8F0', glowGain: 1.3, roughness: 0.36, env: 0.6,
  level: 0.62, paint: 0.9, rim: 1.3, rimRight: 0.4, edgeDark: 0.55,
  key: [-0.45, 0.22, 1.5], second: [0.78, 0.12, 0.82], dark: [0.3, 0.24, 0.6],   // centre, width, amount
  third: [-0.8, 0.045, 0],                     // thin extra line (serum collar); amount 0 = off
  edge: [0.89, 0.05, 0.5, 0.93],               // dark line inside the silhouette: |u|, width, share on the left; where the rim light starts
  top: [0.7, 0.35], under: 0.8,                // top face: paint amount, lift toward the glow; underside shadow
  grain: [0, 4],                               // satin grain: depth, cells per mm (0 = smooth)
  ao: [0, 1, 0],                               // shadow on the top face around a part that stands on it: radius mm, width mm, depth
};

export const LOOKS = {
  cleanser: {
    lightMap: { url: './assets/light/cleanser.png', y: [-2, 147], amount: 1 },
    profile: PROFILE,
    glass: '#DDB0A7', glassRoughness: 0.4, glassTransmission: 0.88, glassThickness: 3.6, glassEnv: 1.5,
    glassBlur: 0.1, frost: 0.2, glassSheen: '#FFE6DF',
    glassGlow: '#FFE2DA',
    rim: [0.05, 0.42], rimPower: 2.0,         // extra edge light, left and right silhouette
    streak: [0.012, 0.14, 0.2, 0.26],            // key-light streak: body, shoulder, base; right streak in the base
    baseDip: 0.55, baseDipColor: [0.97, 0.72, 0.68], shoulder: 0.9, baseLine: 0.42,
    shade: [0, 0.85, 0.1], baseTint: 0,          // darker band inside both silhouettes: depth, |u|, width; even tint of the base
    innerDeep: '#B66C66', innerLight: '#F8CDC8', inner: [0.92, 0.36, 0.45],    // level, dip, streak
    gelDeep: '#C85D52', gelLight: '#FFB0A6',
    gel: [0.3, 0.19, 0.1, 0.5], gelKeySide: 0.07, gelFillSide: 0.13, // level, dip, streak, edge lift; darker on the key side
    gelTop: [0.26, 2.2, 0.09, 5.0],            // meniscus line depth, offset mm; soft band depth, length mm
    gelLip: 0.45, gelCloud: 0.04,
    gelLow: [0.96, 7.0], gelLowColor: '#FFEFEA', // lift toward the glass base, length mm
    bubbleCore: '#FFD9D0', bubbleRim: '#8E4339', bubble: [0.34, 1.3, 3.2, 2.2],   // foam: core, dark line, bright rim, key highlight
    bubblePull: 7.5, bubbleTopFade: 0.6,
    plastics: { LumaPumpIvory: '#F4E7DE' },
    tube: '#D2A49A', ink: '#F8F1E7',
  },
  toner: {
    lightMap: { url: './assets/light/toner.png', y: [-2, 149], amount: 1 },
    profile: PROFILE,
    glass: '#E6BE82', glassRoughness: 0.4, glassTransmission: 0.88, glassThickness: 3.6, glassEnv: 1.5,
    glassBlur: 0.1, frost: 0.2, glassSheen: '#FFEBD2',
    glassGlow: '#FFDDB0',
    rim: [0.05, 0.36], rimPower: 2.0,
    streak: [0.035, 0.14, 0.08, 0.14],
    baseDip: 0.8, baseDipColor: [0.97, 0.8, 0.58], shoulder: 0.5, baseLine: 0.42,
    shade: [0, 0.85, 0.1], baseTint: 1.1,
    innerDeep: '#B98658', innerLight: '#F6DFC8', inner: [0.92, 0.36, 0.45],
    gelDeep: '#C06A06', gelLight: '#FFBC5A',
    gel: [0.3, 0.19, 0.2, 0.5], gelKeySide: 0.05, gelFillSide: 0.3,
    gelTop: [0.2, 2.6, 0.07, 5.0],
    gelLip: 0.45, gelCloud: 0.02,
    gelLow: [0.9, 8.0], gelLowColor: '#DDAA70',
    bubbleCore: '#FFE6C2', bubbleRim: '#B4701C', bubble: [0.34, 1.3, 3.2, 2.2], bubblePull: 7.5, bubbleTopFade: 0.65,
    footEdge: [0.745, 0.44, 0.08, 0.5],          // display colour of the line along the foot, height mm
    plastics: { LumaReducerIvory: '#F1E8DC' },
    tube: '#E2B98A', ink: '#F8F1E7',
    metal: METAL,
  },
  serum: {
    lightMap: { url: './assets/light/serum.png', y: [-2, 103], amount: 1, plastic: true },
    profile: { dip: [0.24, 0.36], streak: [-0.36, 0.18], streakR: [0.8, 0.16] },
    glass: '#D6A8B4', glassRoughness: 0.4, glassTransmission: 0.88, glassThickness: 3.6, glassEnv: 1.5,
    glassBlur: 0.1, frost: 0.2, glassSheen: '#FFE4E8',
    glassGlow: '#FFD8DE',
    rim: [0.03, 0.36], rimPower: 2.0,
    streak: [0.03, 0.1, 0.1, 0.05],
    baseDip: 0.8, baseDipColor: [0.88, 0.75, 0.79], shoulder: 0.4, baseLine: 0.42,
    shade: [0, 0.85, 0.1], baseTint: 1.3,
    innerDeep: '#8E4E60', innerLight: '#DFA6B2', inner: [0.6, 0.36, 0.45],
    gelDeep: '#9C4456', gelLight: '#E8A2AE',
    gel: [0.22, 0.19, 0.2, 0.5], gelKeySide: 0.09, gelFillSide: 0.5,
    gelTop: [0.3, 1.2, 0.07, 4.0],
    gelLip: 0.45, gelCloud: 0.02,
    gelLow: [0.9, 3.5], gelLowColor: '#DDA8B4',
    bubbleCore: '#FFD9E0', bubbleRim: '#7E3348', bubble: [0.34, 1.3, 3.2, 2.2], bubblePull: 7.5, bubbleTopFade: 0.65,
    plastics: { LumaBulbIvory: '#F5ECE4' },
    plasticShade: { dip: [0.45, 0.42, 0.42], rim: 0.25, tint: '#D9B49C' },   // centre, width, depth; bounce on the far edge
    tube: '#E6C8CF', ink: '#F8F1E7',
    metal: {
      ...METAL, color: '#CDA38C', deep: '#6A4E44', edgeDark: 0.35, rimRight: 0.6, top: [0.3, 0.05], ao: [7.3, 3.5, 0.45],
      key: [-0.31, 0.29, 1.6], dark: [0.37, 0.2, 0.52], second: [0.72, 0.1, 0.62], third: [-0.8, 0.045, 0.9],
    },
  },
  moisturizer: {
    lightMap: { url: './assets/light/moisturizer.png', y: [-2, 51], amount: 1 },
    // this master is lit differently: the left half of the jar is lit, the right half is in
    // soft shadow, and the thick base gathers light in two streaks
    profile: { dip: [0.42, 0.4], streak: [-0.42, 0.22], streakR: [0.5, 0.2] },
    glass: '#BCB88F', glassRoughness: 0.45, glassTransmission: 0.88, glassThickness: 4.5, glassEnv: 1.2,
    glassBlur: 0.12, frost: 0.2, glassSheen: '#EEF0DC',
    glassGlow: '#F0E6C4',
    rim: [0.0, 0.08], rimPower: 2.0,
    streak: [0.0, 0.0, 0.25, 0.25],
    baseDip: 0.0, baseDipColor: [0.9, 0.89, 0.8], shoulder: 0.2, baseLine: 0.0,
    shade: [0.3, 0.9, 0.13], baseTint: 2.0,
    glassFromAbove: [0.43, 0.42, 0.29, 0.6], glassFromBelow: [0.58, 0.58, 0.43, 0.6],   // concept views: display colour, amount
    innerDeep: '#8E8C66', innerLight: '#D8D6BC', inner: [0.8, 0.36, 0.45],
    gelDeep: '#9C9072', gelLight: '#FFF8EA',                 // cream seen through the glass
    gel: [0.72, 0.6, 0.08, 0.0], gelKeySide: 0.12, gelFillSide: 0.0,
    gelTop: [0.0, 2.0, 0.15, 12.0],
    gelLip: 0.0, gelCloud: 0.0,
    gelLow: [0.2, 2.0], gelLowColor: '#FFF4DC', gelDown: 0.6, gelDownColor: '#D2D6C4',   // cream seen from below through the base
    bubbleCore: '#F4F0DC', bubbleRim: '#77754E', bubble: [0.3, 0.45, 0.7, 0.6], bubblePull: 7.5, bubbleTopFade: 0.65,
    plastics: { LumaLinerIvory: '#F1E8DC' },
    cream: '#F3EADB', creamGlow: 0.08,
    tube: '#D8D6BC', ink: '#F8F1E7',
    metal: {
      ...METAL, color: '#CDA38C', deep: '#6A4E44', glow: '#FFE8D6', top: [0.9, 0.0], under: 0.2, grain: [0.3, 8], edgeDark: 0.8, rim: 0.9, rimRight: 1.0, edge: [0.88, 0.07, 0.0, 0.82],
      key: [-0.4, 0.25, 1.6], dark: [0.18, 0.21, 0.55], second: [0.66, 0.16, 0.85], third: [-0.8, 0.09, -0.42],
    },
  },
};
