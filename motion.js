// Luma 3D preview, D-020: motion. GSAP for the moments, Lenis for the notes sheet.
// Rules kept here (brief D-020, design-taste-frontend motion.md, gsap-performance):
// - only transform and opacity move; nothing here asks the WebGL loop for a frame;
// - repeated tools (preset, toggle, mode) answer in 300 ms or less and never block input;
// - the page entrance and the product change are the two cinematic moments;
// - Lenis smooths the notes sheet only and never sees a wheel over the 3D stage;
// - prefers-reduced-motion: no Lenis, no entrance, changes land at once.
const gsap = window.gsap;
const Lenis = window.Lenis;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const live = () => !!gsap && !reduce.matches;
const html = document.documentElement;

const EASE_ENTER = 'expo.out';
const EASE_UI = 'power3.out';

let quickNeedle = null;

function init({ sheet, sheetIn }) {
  if (!gsap) { html.classList.remove('is-entering'); return; }
  gsap.defaults({ ease: EASE_UI, duration: 0.3 });
  if (!Lenis) return;
  const mm = gsap.matchMedia();
  // Desk: the sheet is its own scroller beside the stage, so Lenis listens on the sheet alone.
  // Phone: the page scrolls; the stage carries data-lenis-prevent, so a wheel or pinch there
  // stays with OrbitControls (zoom) and never scrolls the page.
  mm.add({
    desk: '(min-width: 1024px) and (prefers-reduced-motion: no-preference)',
    phone: '(max-width: 1023px) and (prefers-reduced-motion: no-preference)',
  }, (ctx) => {
    const lenis = ctx.conditions.desk
      ? new Lenis({ wrapper: sheet, content: sheetIn, lerp: 0.12, wheelMultiplier: 0.9 })
      : new Lenis({ lerp: 0.12, wheelMultiplier: 0.9 });
    const tick = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    window.__lumaLenis = lenis;
    return () => { gsap.ticker.remove(tick); lenis.destroy(); window.__lumaLenis = null; };
  });
}

// Page entrance, once: the ground fills from the bottom like the bottle to its fill line, the
// product name rises out of its mask, the tools and notes settle in reading order. About 1.2 s.
function enter() {
  const done = () => html.classList.remove('is-entering');
  // too late (the parts already show as written) or no motion wanted: no entrance
  if (!live() || !html.classList.contains('is-entering')) { done(); return Promise.resolve(); }
  const stage = document.querySelector('#stage');
  const cover = document.createElement('div');
  cover.className = 'enter-cover';
  cover.setAttribute('aria-hidden', 'true');
  stage.append(cover);
  const shelf = document.querySelectorAll('.shelf button');
  const title = document.querySelector('.title-line');
  // the camera rail only fades: a transform on #presets would become the containing block of the
  // dial ticks (absolutely placed in .camera) and move them while it runs
  const tools = document.querySelectorAll('.toolbar');
  const rail = document.querySelectorAll('.camera > *');
  const blocks = document.querySelectorAll('.sheet .facts, .sheet .block');
  gsap.set([shelf, tools, rail, blocks], { autoAlpha: 0 });
  gsap.set('.shelf', { autoAlpha: 1 });
  gsap.set(title, { yPercent: 108, autoAlpha: 1 });
  done();
  const tl = gsap.timeline({ defaults: { ease: EASE_ENTER } });
  tl.to(cover, { scaleY: 0, duration: 1.05, ease: 'expo.inOut' }, 0.05)
    .to(shelf, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.06, startAt: { y: 6 } }, 0.1)
    .to(title, { yPercent: 0, duration: 0.8 }, 0.2)
    .to(tools, { autoAlpha: 1, y: 0, duration: 0.52, startAt: { y: 10 } }, 0.42)
    .to(rail, { autoAlpha: 1, duration: 0.6, stagger: 0.08 }, 0.46)
    .to(blocks, { autoAlpha: 1, y: 0, duration: 0.52, stagger: 0.06, startAt: { y: 12 } }, 0.48)
    .add(() => cover.remove());
  return new Promise((resolve) => tl.eventCallback('onComplete', () => {
    gsap.set([shelf, tools, rail, blocks, title], { clearProps: 'transform,opacity,visibility' });
    resolve();
  }));
}

// Product change: the new tint rises through the stage and drains away from the top, the new
// name rises into the title. The veil never takes pointer events; the model loads behind it.
function productChange({ line, tint }) {
  if (!live()) {
    if (gsap) gsap.fromTo(line, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.15 });
    return;
  }
  const veil = document.querySelector('.veil');
  const panes = document.querySelectorAll('#stage .pane');
  veil.style.background = tint;
  gsap.killTweensOf([veil, panes]);
  // the old model is already gone and the new one may load within a frame or two, so the panes
  // step back at once and come back only under the veil
  gsap.timeline()
    .set(veil, { transformOrigin: '50% 100%', scaleY: 0 })
    .to(panes, { autoAlpha: 0, duration: 0.12, ease: 'none' }, 0)
    .to(veil, { scaleY: 1, duration: 0.3, ease: 'power2.in' }, 0)
    .set(panes, { autoAlpha: 1, clearProps: 'opacity,visibility' })
    .set(veil, { transformOrigin: '50% 0%' })
    .to(veil, { scaleY: 0, duration: 0.6, ease: 'expo.out' });
  gsap.fromTo(line, { yPercent: 108 }, { yPercent: 0, duration: 0.7, ease: EASE_ENTER, delay: 0.12 });
  gsap.fromTo('.sheet .facts, .sheet .block', { autoAlpha: 0.25 }, { autoAlpha: 1, duration: 0.4, stagger: 0.03, delay: 0.2, clearProps: 'opacity,visibility' });
}

// Compare: the reference settles in (200 to 300 ms). On a mode change it slides in from the right.
function reference(pane, img, { fromSide }) {
  if (!live()) return;
  gsap.killTweensOf(pane);
  const show = () => gsap.fromTo(pane,
    { autoAlpha: 0, x: fromSide ? 18 : 0 },
    { autoAlpha: 1, x: 0, duration: fromSide ? 0.3 : 0.2, clearProps: 'transform,opacity,visibility' });
  if (img.complete) show();
  else {
    gsap.set(pane, { autoAlpha: 0 });
    const go = () => { img.removeEventListener('load', go); img.removeEventListener('error', go); show(); };
    img.addEventListener('load', go);
    img.addEventListener('error', go);
  }
}

// The fill line under the current product, mode or layout: transform only.
function line(node, x, w, animate) {
  const props = { x, scaleX: w / 100 };
  if (gsap && animate && live()) gsap.to(node, { ...props, duration: 0.42, ease: 'expo.out', overwrite: true });
  else if (gsap) gsap.set(node, props);
  else node.style.transform = `translateX(${x}px) scaleX(${w / 100})`;
}

// The dial needle follows the camera. quickTo reuses one tween for a value that changes every frame.
function needle(node, deg, animate) {
  if (!gsap || !live() || !animate) {
    if (gsap) gsap.set(node, { rotation: deg }); else node.style.transform = `rotate(${deg}deg)`;
    return;
  }
  quickNeedle ||= gsap.quickTo(node, 'rotation', { duration: 0.25, ease: 'power3.out' });
  quickNeedle(deg);
}

export const motion = { init, enter, productChange, reference, line, needle };
