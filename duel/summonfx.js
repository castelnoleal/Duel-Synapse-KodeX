// Summoning methods: each has its own moment before the monster arrives (Fusion, Synchro, Xyz, Link, Ritual,
// Pendulum, Tribute). It plays over the zone the monster is summoned to, drawing in the materials from where they are
// on the table. In a turn it comes first: the summoning method, then the card's Ace showdown (KodeX Premium), then the
// entrance its player chose for it.
// Only transforms and opacity are animated; everything sits on one fixed layer that ignores taps.
import { play, vibrate } from "./audio.js";

export const METHODS = ["fusion", "synchro", "xyz", "link", "ritual", "pendulum", "tribute"];
export const METHOD_NAMES = { fusion: "Fusion Summon", synchro: "Synchro Summon", xyz: "Xyz Summon", link: "Link Summon", ritual: "Ritual Summon", pendulum: "Pendulum Summon", tribute: "Tribute Summon" };
const COL = { fusion: "#c77dff", synchro: "#7dffb0", xyz: "#ffd46b", link: "#3ac8ff", ritual: "#5ee6e0", pendulum: "#ff8ad8", tribute: "#ffcf5a" };
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const px = (n) => Math.round(n) + "px";

function layer() {
  let l = document.getElementById("smFx");
  if (!l) { l = document.createElement("div"); l.id = "smFx"; l.className = "sm-fx"; l.setAttribute("aria-hidden", "true"); document.body.append(l); }
  return l;
}
function div(cls, css, text) {
  const d = document.createElement("div"); d.className = cls;
  if (css) for (const [k, v] of Object.entries(css)) { if (k.startsWith("--")) d.style.setProperty(k, v); else d.style[k] = v; }
  if (text != null) d.textContent = text;
  return d;
}
const svgEl = (html, cls) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", cls); s.setAttribute("viewBox", "-100 -100 200 200"); s.innerHTML = html; return s; };
let SPD = 1;
function A(el, frames, o) {
  const opts = typeof o === "number" ? { duration: o } : { ...o };
  if (opts.duration) opts.duration *= SPD; if (opts.delay) opts.delay *= SPD;
  const { easing, ...rest } = opts;
  return el.animate(easing ? frames.map((f) => ({ easing, ...f })) : frames, { fill: "both", ...rest });
}
const after = (ms, f) => setTimeout(f, ms * SPD);
const gone = (n, ms) => after(ms + 60, () => n.remove());

/** The method's banner: its name in big letters on a stripe of its colour, with the card's name under it. */
function banner(L, method, title, T) {
  const b = div("sm-ban " + method, { "--c": COL[method] });
  b.append(div("sm-ban-w", null, METHOD_NAMES[method].toUpperCase()));
  if (title) b.append(div("sm-ban-t", null, title));
  L.append(b); gone(b, T);
  // Fusion and Synchro: the name comes up as the monster comes out (the screen is busy with the materials before)
  const late = { fusion: .64, synchro: .74 }[method];
  if (late) {
    A(b, [{ transform: "translate(-50%,-50%) skewX(-12deg) scaleX(0)", opacity: 0 }, { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(0)", opacity: 0, offset: late }, { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1.08)", opacity: 1, offset: late + .06 },
      { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1)", opacity: 1, offset: late + .1 }, { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1)", opacity: 1, offset: .95 }, { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1.2)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
    return b;
  }
  A(b, [{ transform: "translate(-50%,-50%) skewX(-12deg) scaleX(0)", opacity: 0 }, { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1.08)", opacity: 1, offset: .14 },
    { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1)", opacity: 1, offset: .22 }, { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1)", opacity: 1, offset: .82 },
    { transform: "translate(-50%,-50%) skewX(-12deg) scaleX(1.2)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
  return b;
}
function veil(L, method, T) {
  const v = div("sm-veil " + method, { "--c": COL[method] }); L.append(v); gone(v, T);
  A(v, [{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .84 }, { opacity: 0 }], { duration: T });
}
function flash(L, at, col, size, delay) {
  const f = div("sm-flash", { left: px(at.x), top: px(at.y), "--c": col, width: px(size), height: px(size) }); L.append(f); gone(f, delay + 700);
  A(f, [{ transform: "translate(-50%,-50%) scale(.1)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(.1)", opacity: 0, offset: .01 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: .25 }, { transform: "translate(-50%,-50%) scale(1.8)", opacity: 0 }], { duration: 700, delay, easing: "ease-out" });
}
function shock(L, at, col, delay, big = 1) {
  const r = div("sm-shock", { left: px(at.x), top: px(at.y), "--c": col }); L.append(r); gone(r, delay + 800);
  A(r, [{ transform: "translate(-50%,-50%) scale(.05)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(.05)", opacity: 1, offset: .01 }, { transform: `translate(-50%,-50%) scale(${big})`, opacity: 0 }], { duration: 800, delay, easing: "cubic-bezier(.1,.7,.3,1)" });
}
/** Materials: a glowing orb rises from each material's place and flies along `path` into the summon. */
function orbs(L, from, at, col, { t0 = 0, dur = 700, spiral = 0, cls = "" } = {}) {
  from.slice(0, 6).forEach((f, i) => {
    const o = div("sm-orb " + cls, { left: px(f.x), top: px(f.y), "--c": col }); L.append(o); gone(o, t0 + dur + i * 90 + 100);
    const dx = at.x - f.x, dy = at.y - f.y, mx = dx * .5 + (spiral ? -dy * .5 * spiral : 0), my = dy * .5 + (spiral ? dx * .5 * spiral : 0) - 60;
    A(o, [{ transform: "translate(-50%,-50%) scale(.2)", opacity: 0 }, { transform: "translate(-50%,-50%) translateY(-30px) scale(1.1)", opacity: 1, offset: .25 },
      { transform: `translate(-50%,-50%) translate(${px(mx)}, ${px(my)}) scale(1)`, opacity: 1, offset: .6 }, { transform: `translate(-50%,-50%) translate(${px(dx)}, ${px(dy)}) scale(.3)`, opacity: .9 }],
    { duration: dur, delay: t0 + i * 90, easing: "cubic-bezier(.4,0,.6,1)" });
  });
}
function sparks(L, at, col, n, delay, spread = 140) {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), d = rnd(spread * .4, spread), s = div("sm-spark", { left: px(at.x), top: px(at.y), "--c": col }); L.append(s); gone(s, delay + 900);
    A(s, [{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(-50%,-50%) translate(${px(Math.cos(a) * d)}, ${px(Math.sin(a) * d)}) scale(.2)`, opacity: 0 }], { duration: rnd(500, 850), delay: delay + rnd(0, 120), easing: "cubic-bezier(.1,.7,.3,1)" });
  }
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** A card (its picture, or a plain card back if there is none) with a glow of its colour. */
function cardDiv(cls, art, w, h, glow) {
  const c = div(cls, { width: px(w), height: px(h), "--g": glow || "#fff" });
  if (art) c.style.backgroundImage = `url("${art}")`;
  return c;
}
/** The summoned monster comes out of the light in the middle of the screen (from t0), holds, then goes down to its
 *  zone and fades as the real card appears there (by the end, T). */
function emerge(L, art, C, w, h, cx, at, col, t0, hold, T) {
  const k = (t) => Math.min(.999, Math.max(0, t / T));
  const halo = div("sm-halo", { left: px(C.x - w), top: px(C.y - w), width: px(w * 2), height: px(w * 2), "--c": col }); L.append(halo); gone(halo, T);
  A(halo, [{ transform: "scale(0) rotate(0deg)", opacity: 0 }, { transform: "scale(0) rotate(0deg)", opacity: 0, offset: k(t0) }, { transform: "scale(1.1) rotate(40deg)", opacity: 1, offset: k(t0 + 200) }, { transform: "scale(1) rotate(120deg)", opacity: .9, offset: k(hold) }, { transform: "scale(.3) rotate(160deg)", opacity: 0, offset: k(hold + 200) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
  const c = cardDiv("sm-mon", art, w, h, col); c.style.left = px(C.x - w / 2); c.style.top = px(C.y - h / 2); L.append(c); gone(c, T);
  const zs = Math.min(at.w, at.h * 59 / 86) / w;
  A(c, [{ transform: "scale(.1) rotate(-10deg)", opacity: 0 }, { transform: "scale(.1) rotate(-10deg)", opacity: 0, offset: k(t0) }, { transform: "scale(1.12) rotate(2deg)", opacity: 1, offset: k(t0 + 220) },
    { transform: "scale(1) rotate(0deg)", opacity: 1, offset: k(t0 + 340) }, { transform: "scale(1.02)", opacity: 1, offset: k(hold) }, { transform: `translate(${px(cx.x - C.x)}, ${px(cx.y - C.y)}) scale(${zs})`, opacity: 1, offset: k(T - 90) }, { transform: `translate(${px(cx.x - C.x)}, ${px(cx.y - C.y)}) scale(${zs})`, opacity: 0 }], { duration: T, easing: "cubic-bezier(.5,0,.3,1)" });
}
function quake(T0, ms) { after(T0, () => { document.body.classList.remove("sm-quake"); void document.body.offsetWidth; document.body.classList.add("sm-quake"); after(ms, () => document.body.classList.remove("sm-quake")); }); }

/** Plays a summoning method's moment. at: the zone's rectangle on screen; from: where the materials are; level: the
 *  monster's Level or Rank; links: its Link Arrows; title: its name. Returns how long it lasts (ms). */
export function summonFx(method, opts = {}) {
  const s = opts, { at, from = [], level = 0, links = 0, quick = false } = opts;
  let title = opts.title || "";
  if (reduced() || !METHODS.includes(method) || !at) return 0;
  SPD = quick ? .55 : 1;
  const L = layer(), col = COL[method], cx = { x: at.x + at.w / 2, y: at.y + at.h / 2 }, S = Math.max(at.w, at.h, Math.min(innerWidth, innerHeight) * .15);
  const nLand = Math.max(1, Math.min(7, (s.landing || []).length || 1));
  const base = { fusion: 2800, synchro: 3000, xyz: 2400, link: 2300, ritual: 2400, pendulum: 2100 + nLand * 460 + 260 + 900, tribute: 1400 }[method];
  const T = base, real = Math.round(T * SPD);
  play("sm_" + method);
  veil(L, method, T);
  banner(L, method, title, T);
  switch (method) {
    case "fusion": {
      // Polymerization: the materials leave the field and circle the middle of the screen inside a two-coloured
      // vortex, closer and closer, until they melt into one point of light; it bursts and the Fusion Monster comes
      // out of it, then goes down to its zone.
      const W = innerWidth, H = innerHeight, m = Math.min(W, H), C = { x: W / 2, y: H * .46 };
      const cw = Math.round(Math.min(W * .19, H * .24, 170)), ch = Math.round(cw * 86 / 59), k = (t) => Math.min(.999, Math.max(0, t / T));
      const mats = (from.length ? from : [{ x: cx.x - S * 1.6, y: cx.y + S, w: at.w, h: at.h }, { x: cx.x + S * 1.6, y: cx.y + S, w: at.w, h: at.h }]).slice(0, 6), n = mats.length;
      const FLY = 560, MERGE = 1760, OUT = 1820, HOLD = 2380;
      // the vortex: two swirls turning against each other, growing while the materials circle, collapsing at the merge
      [["a", m * 1.05, -900], ["b", m * .82, 1100], ["c", m * .5, -1500]].forEach(([c2, size, turn]) => {
        const v = div("fz-swirl " + c2, { left: px(C.x - size / 2), top: px(C.y - size / 2), width: px(size), height: px(size) }); L.append(v); gone(v, T);
        A(v, [{ transform: "scale(.05) rotate(0deg)", opacity: 0 }, { transform: "scale(.6) rotate(" + turn * .2 + "deg)", opacity: 1, offset: k(FLY) },
          { transform: "scale(1) rotate(" + turn * .75 + "deg)", opacity: 1, offset: k(MERGE - 220) }, { transform: "scale(.04) rotate(" + turn + "deg)", opacity: .9, offset: k(MERGE) }, { transform: "scale(0)", opacity: 0, offset: k(MERGE + 40) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.45,0,.55,1)" });
      });
      const glyph = svgEl(`<circle class="fzr" r="94"/><circle class="fzr thin" r="80"/><circle class="fzr dash" r="64"/>${[...Array(12)].map((_, i) => `<path class="fzt" transform="rotate(${i * 30}) translate(0 -87)" d="M0-5 4 0 0 5-4 0Z"/>`).join("")}`, "fz-glyph");
      const gs = m * .78; glyph.style.left = px(C.x - gs / 2); glyph.style.top = px(C.y - gs / 2); glyph.style.width = glyph.style.height = px(gs); L.append(glyph); gone(glyph, T);
      A(glyph, [{ transform: "scale(.3) rotate(0deg)", opacity: 0 }, { transform: "scale(1) rotate(90deg)", opacity: .9, offset: k(FLY + 200) }, { transform: "scale(.9) rotate(240deg)", opacity: .9, offset: k(MERGE - 200) }, { transform: "scale(.1) rotate(300deg)", opacity: 0, offset: k(MERGE) }, { opacity: 0 }], { duration: T, easing: "ease-in-out" });
      // the materials: fly to their place on the circle, then circle the middle, closer and smaller, glowing
      const tint = ["#ff5a7a", "#5aa8ff", "#c77dff", "#ffb35a", "#5affc8", "#ff7ad9"], R0 = Math.min(m * .3, W * .3), TURN = 600;
      mats.forEach((f, i) => {
        const a0 = -90 + i * 360 / n + (n === 2 ? 0 : 15), rad = a0 * Math.PI / 180, sx = C.x + Math.cos(rad) * R0, sy = C.y + Math.sin(rad) * R0;
        const fw = f.w ? Math.min(f.w, f.h * 59 / 86) : cw * .5, sc0 = fw / cw;
        const fly = cardDiv("fz-card", f.art, cw, ch, tint[i % 6]); fly.style.left = px(sx - cw / 2); fly.style.top = px(sy - ch / 2); L.append(fly); gone(fly, FLY + 80);
        A(fly, [{ transform: `translate(${px(f.x - sx)}, ${px(f.y - sy)}) scale(${sc0})`, opacity: 0 }, { transform: `translate(${px(f.x - sx)}, ${px(f.y - sy)}) scale(${sc0 * 1.15})`, opacity: 1, offset: .15 },
          { transform: `translate(${px((f.x - sx) * .3)}, ${px((f.y - sy) * .3 - 30)}) scale(.9) rotate(${i % 2 ? 12 : -12}deg)`, opacity: 1, offset: .65 }, { transform: "translate(0,0) scale(.72) rotate(0deg)", opacity: 1 }], { duration: FLY, delay: i * 40, easing: "cubic-bezier(.3,.6,.3,1)" });
        const arm = div("fz-arm", { left: px(C.x), top: px(C.y) }); L.append(arm); gone(arm, T);
        const card = cardDiv("fz-card orbit", f.art, cw, ch, tint[i % 6]); card.style.left = px(-cw / 2); card.style.top = px(-ch / 2); arm.append(card);
        A(arm, [{ transform: `rotate(${a0}deg)`, opacity: 0 }, { transform: `rotate(${a0}deg)`, opacity: 0, offset: k(FLY + i * 40 - 1) }, { transform: `rotate(${a0}deg)`, opacity: 1, offset: k(FLY + i * 40) },
          { transform: `rotate(${a0 + TURN}deg)`, opacity: 1, offset: k(MERGE) }, { transform: `rotate(${a0 + TURN}deg)`, opacity: 0, offset: k(MERGE + 30) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.35,0,.75,.55)" });
        A(card, [{ transform: `translateX(${px(R0)}) rotate(${-a0}deg) scale(.72)` }, { transform: `translateX(${px(R0)}) rotate(${-a0}deg) scale(.72)`, offset: k(FLY + i * 40) },
          { transform: `translateX(${px(R0 * .55)}) rotate(${-a0 - TURN * .5}deg) scale(.5)`, offset: k((FLY + MERGE) / 2 + 120) }, { transform: `translateX(0px) rotate(${-a0 - TURN}deg) scale(.08)`, offset: k(MERGE) }, { transform: "translateX(0px) scale(0)" }], { duration: T, easing: "cubic-bezier(.4,0,.8,.6)" });
        after(FLY + 200 + i * 60, () => play("chain", Math.min(4, i + 1)));
      });
      // the core: a point of light that swells as the materials reach it, then the burst
      const core = div("fz-core", { left: px(C.x - m * .2), top: px(C.y - m * .2), width: px(m * .4), height: px(m * .4) }); L.append(core); gone(core, T);
      A(core, [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(.1)", opacity: .8, offset: k(FLY + 300) }, { transform: "scale(.55)", opacity: 1, offset: k(MERGE - 100) }, { transform: "scale(1.5)", opacity: 1, offset: k(MERGE + 60) }, { transform: "scale(.4)", opacity: 0, offset: k(OUT + 260) }, { opacity: 0 }], { duration: T, easing: "ease-in" });
      after(MERGE, () => { flash(L, C, "#fff0ff", m * 1.2, 0); shock(L, C, col, 0, 1.6); shock(L, C, "#5aa8ff", 90, 1.2); sparks(L, C, "#ffd0ff", 26, 0, m * .55); vibrate([40, 40, 90]); });
      quake(MERGE, 380);
      // the Fusion Monster comes out of the light, then down to its zone
      emerge(L, s.art, C, cw * 1.15, ch * 1.15, cx, at, col, OUT, HOLD, T);
      break;
    }
    case "synchro": {
      // Synchro Summon, as in 5D's: the Tuner turns into green rings, the other monsters fly through them, become
      // outlines and then their Level stars; the stars line up inside the rings, a beam of light goes through them
      // all and the Synchro Monster appears in it.
      const W = innerWidth, H = innerHeight, m = Math.min(W, H), C = { x: W / 2, y: H * .45 }, k = (t) => Math.min(.999, Math.max(0, t / T));
      const cw = Math.round(Math.min(W * .17, H * .22, 150)), ch = Math.round(cw * 86 / 59);
      const mats = from.slice(0, 6), tun = mats.find((f) => f.tuner) || mats[0] || { x: cx.x - S, y: cx.y + S, w: at.w, h: at.h, lv: Math.max(1, Math.round((level || 4) / 3)) };
      const others = mats.filter((f) => f !== tun).length ? mats.filter((f) => f !== tun) : [{ x: cx.x + S, y: cx.y + S, w: at.w, h: at.h, lv: Math.max(1, (level || 4) - (tun.lv || 1)) }];
      const nRing = Math.max(1, Math.min(8, tun.lv || Math.max(1, Math.round((level || 4) / 3))));
      const stars = Math.max(1, Math.min(12, others.reduce((a, f) => a + (f.lv || 0), 0) || (level || 4) - nRing));
      const top = H * .12, bot = H * .8, rw = Math.min(W * .42, m * .62), rh = rw * .26, gap = Math.min((bot - top - rh) / Math.max(1, nRing), rh * 1.25);
      const ringY = (i) => C.y + (i - (nRing - 1) / 2) * gap;
      const TUNE = 520, RINGS = 900, FLY = 480, WIRE = 1100, RISE = 1250, LINE = 2050, BEAM = 2120, OUT = 2260, HOLD = 2700;
      // the Tuner goes up to the middle and breaks into rings
      const tc = cardDiv("sy-card tuner", tun.art, cw, ch, "#7dffb0"); tc.style.left = px(C.x - cw / 2); tc.style.top = px(C.y - ch / 2); L.append(tc); gone(tc, TUNE + 200);
      const ts = tun.w ? Math.min(tun.w, tun.h * 59 / 86) / cw : .5;
      A(tc, [{ transform: `translate(${px(tun.x - C.x)}, ${px(tun.y - C.y)}) scale(${ts})`, opacity: 0 }, { transform: `translate(${px(tun.x - C.x)}, ${px(tun.y - C.y)}) scale(${ts * 1.1})`, opacity: 1, offset: .12 },
        { transform: "translate(0,0) scale(1)", opacity: 1, offset: .7 }, { transform: "scale(1.25)", opacity: 1, offset: .82 }, { transform: "scale(1.6)", opacity: 0 }], { duration: TUNE + 160, easing: "cubic-bezier(.3,.7,.3,1)" });
      after(TUNE, () => { flash(L, C, "#d8ffe6", m * .7, 0); play("chain", 2); });
      const rings = [];
      for (let i = 0; i < nRing; i++) {
        const r = div("sy-ring", { left: px(C.x - rw / 2), top: px(ringY(i) - rh / 2), width: px(rw), height: px(rh) }); L.append(r); gone(r, T); rings.push(r);
        A(r, [{ transform: `translateY(${px(C.y - ringY(i))}) scale(.1)`, opacity: 0 }, { transform: `translateY(${px(C.y - ringY(i))}) scale(.1)`, opacity: 0, offset: k(TUNE) },
          { transform: `translateY(${px(C.y - ringY(i))}) scale(1.1)`, opacity: 1, offset: k(TUNE + 140) }, { transform: "translateY(0) scale(1)", opacity: 1, offset: k(RINGS + i * 40) },
          { transform: "translateY(0) scale(1)", opacity: 1, offset: k(BEAM) }, { transform: "translateY(0) scale(.25, 1.6)", opacity: 1, offset: k(BEAM + 120) }, { transform: "translateY(0) scale(0, 2)", opacity: 0, offset: k(OUT) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.8,.3,1)" });
      }
      // the other materials fly in under the rings, turn into green outlines, then into their stars
      const baseY = Math.min(H - ch * .62, ringY(nRing - 1) + gap * .6 + ch * .55);
      let si = 0;
      others.forEach((f, j) => {
        const x = C.x + (j - (others.length - 1) / 2) * cw * .85, fs = f.w ? Math.min(f.w, f.h * 59 / 86) / cw : .5;
        const c = cardDiv("sy-card", f.art, cw, ch, "#7dffb0"); c.style.left = px(x - cw / 2); c.style.top = px(baseY - ch / 2); L.append(c); gone(c, WIRE + 300);
        A(c, [{ transform: `translate(${px(f.x - x)}, ${px(f.y - baseY)}) scale(${fs})`, opacity: 0 }, { transform: `translate(${px(f.x - x)}, ${px(f.y - baseY)}) scale(${fs})`, opacity: 0, offset: k(FLY) / k(WIRE + 300) },
          { transform: "translate(0,0) scale(.8)", opacity: 1, offset: k(WIRE - 150) / k(WIRE + 300) }, { transform: "scale(.8)", opacity: 1, offset: k(WIRE) / k(WIRE + 300) }, { transform: "scale(.9)", opacity: 0 }], { duration: WIRE + 300, easing: "cubic-bezier(.3,.7,.3,1)" });
        const wf = div("sy-wire", { left: px(x - cw * .4), top: px(baseY - ch * .4), width: px(cw * .8), height: px(ch * .8) }); L.append(wf); gone(wf, RISE + 300);
        A(wf, [{ opacity: 0 }, { opacity: 0, offset: k(WIRE - 60) / k(RISE + 300) }, { opacity: 1, offset: k(WIRE + 60) / k(RISE + 300) }, { opacity: 1, offset: k(RISE) / k(RISE + 300) }, { opacity: 0, transform: "scale(.6)" }], { duration: RISE + 300 });
        // its stars, one per Level, rise through the rings and line up inside them
        const own = Math.max(1, Math.min(12 - si, f.lv || Math.round(stars / others.length)));
        for (let q = 0; q < own && si < stars; q++, si++) {
          const st = div("sy-star", { left: px(C.x - 14), top: px(baseY - 14) }, "★"); L.append(st); gone(st, T);
          const yEnd = stars === 1 ? C.y : ringY(0) + (ringY(nRing - 1) - ringY(0)) * (si / (stars - 1)), t0 = RISE + si * 70, sx0 = x - C.x + (q - (own - 1) / 2) * 16;
          A(st, [{ transform: `translate(${px(sx0)}, 0) scale(0)`, opacity: 0 }, { transform: `translate(${px(sx0)}, 0) scale(0)`, opacity: 0, offset: k(t0 - 120) }, { transform: `translate(${px(sx0)}, ${px(-20)}) scale(1.3)`, opacity: 1, offset: k(t0) },
            { transform: `translate(0, ${px(ringY(0) - gap - baseY)}) scale(1)`, opacity: 1, offset: k(t0 + 520) }, { transform: `translate(0, ${px(yEnd - baseY)}) scale(1.1)`, opacity: 1, offset: k(LINE) },
            { transform: `translate(0, ${px(yEnd - baseY)}) scale(1.6)`, opacity: 1, offset: k(BEAM) }, { transform: `translate(0, ${px(C.y - baseY)}) scale(.2)`, opacity: 0, offset: k(OUT) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.4,0,.4,1)" });
        }
      });
      // each ring flashes as the stars pass through it
      rings.forEach((r, i) => after(RISE + 260 + (nRing - 1 - i) * 60, () => { r.classList.add("hit"); play("chain", 1); }));
      after(WIRE, () => play("chain", 3));
      // the beam: through every ring, top to bottom of the screen; the burst; the Synchro Monster
      const beam = div("sy-beam", { left: px(C.x - rw * .22), top: "0px", width: px(rw * .44), height: px(H) }); L.append(beam); gone(beam, T);
      A(beam, [{ transform: "scaleX(0)", opacity: 0 }, { transform: "scaleX(0)", opacity: 0, offset: k(BEAM - 40) }, { transform: "scaleX(1.4)", opacity: 1, offset: k(BEAM + 80) }, { transform: "scaleX(1)", opacity: 1, offset: k(OUT + 200) }, { transform: "scaleX(.1)", opacity: 0, offset: k(HOLD) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      after(BEAM + 60, () => { flash(L, C, "#eaffef", m * 1.1, 0); shock(L, C, col, 0, 1.4); sparks(L, C, "#d8ffe6", 22, 0, m * .5); vibrate([40, 40, 90]); });
      quake(BEAM + 60, 340);
      emerge(L, s.art, C, cw * 1.25, ch * 1.25, cx, at, col, OUT, HOLD, T);
      break;
    }
    case "xyz": {
      // a galaxy opens in the zone; the materials dive into it as lights, it explodes in starlight
      const g = div("sm-galaxy", { left: px(cx.x), top: px(cx.y), width: px(S * 3.8), height: px(S * 3.8) }); L.append(g); gone(g, T);
      A(g, [{ transform: "translate(-50%,-50%) scale(0) rotate(0)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1) rotate(200deg)", opacity: 1, offset: .3 },
        { transform: "translate(-50%,-50%) scale(1.05) rotate(560deg)", opacity: 1, offset: .7 }, { transform: "translate(-50%,-50%) scale(.1) rotate(720deg)", opacity: 0, offset: .8 }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.3,.6,.5,1)" });
      orbs(L, from.length ? from : [{ x: cx.x - S * 1.4, y: cx.y + S * .8 }, { x: cx.x + S * 1.4, y: cx.y + S * .8 }], cx, col, { t0: 300, dur: 900, spiral: -1.4, cls: "xyz" });
      // the rank: little black stars circle out
      const n = Math.max(1, Math.min(13, level || 4));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, s = div("sm-rank", { left: px(cx.x), top: px(cx.y) }, "★"); L.append(s); gone(s, T);
        A(s, [{ transform: "translate(-50%,-50%) scale(0)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(0)", opacity: 0, offset: .76 },
          { transform: `translate(-50%,-50%) translate(${px(Math.cos(a) * S * 1.2)}, ${px(Math.sin(a) * S * 1.2)}) scale(1)`, opacity: 1, offset: .86 }, { transform: `translate(-50%,-50%) translate(${px(Math.cos(a) * S * 1.6)}, ${px(Math.sin(a) * S * 1.6)}) scale(.6)`, opacity: 0 }], { duration: T });
      }
      flash(L, cx, "#fff6d6", S * 3.6, T * .76); shock(L, cx, col, T * .76, 1.5); sparks(L, cx, "#ffe9a8", 26, T * .77, S * 2.4); quake(T * .76, 420);
      break;
    }
    case "link": {
      // the Link circuit: eight arrows around the zone, the monster's own Link Arrows light up, the materials stream in
      const ar = [[0x40, -1, -1], [0x80, 0, -1], [0x100, 1, -1], [0x8, -1, 0], [0x20, 1, 0], [0x1, -1, 1], [0x2, 0, 1], [0x4, 1, 1]];
      const arrows = ar.map(([bit, x, y]) => {
        const rot = Math.atan2(y, x) * 180 / Math.PI + 90, on = links & bit;
        return `<g transform="translate(${x * 62} ${y * 62}) rotate(${rot})"><path class="la${on ? " on" : ""}" d="M-13 6 0-10 13 6Z"/></g>`;
      }).join("");
      const c = svgEl(`<rect class="lc-frame" x="-46" y="-46" width="92" height="92" rx="6"/><rect class="lc-in" x="-34" y="-34" width="68" height="68" rx="4"/>${arrows}<path class="lc-grid" d="M-90 0H90M0-90V90"/>`, "sm-circuit");
      c.style.left = px(cx.x); c.style.top = px(cx.y); c.style.width = c.style.height = px(S * 3.2); L.append(c); gone(c, T);
      A(c, [{ transform: "translate(-50%,-50%) scale(.2) rotate(-45deg)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1) rotate(0)", opacity: 1, offset: .25 },
        { transform: "translate(-50%,-50%) scale(1) rotate(0)", opacity: 1, offset: .74 }, { transform: "translate(-50%,-50%) scale(1.6)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      after(T * .5, () => c.classList.add("lit"));
      // data lines from each material
      from.slice(0, 6).forEach((f, i) => {
        const dx = cx.x - f.x, dy = cx.y - f.y, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI;
        const ln = div("sm-data", { left: px(f.x), top: px(f.y), width: px(len) }); L.append(ln); gone(ln, T);
        A(ln, [{ transform: `rotate(${ang}deg) scaleX(0)`, opacity: 0 }, { transform: `rotate(${ang}deg) scaleX(0)`, opacity: 1, offset: .14 + i * .04 }, { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 1, offset: .32 + i * .04 }, { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 0, offset: .6 }, { opacity: 0 }], { duration: T });
      });
      orbs(L, from, cx, col, { t0: 380, dur: 600, cls: "link" });
      for (let i = 0; i < 3; i++) { const sq = div("sm-scan", { left: px(cx.x), top: px(cx.y), width: px(S * 1.3), height: px(S * 1.3) }); L.append(sq); gone(sq, T); A(sq, [{ transform: "translate(-50%,-50%) scale(.3)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(.3)", opacity: 1, offset: .6 + i * .05 }, { transform: "translate(-50%,-50%) scale(2.4)", opacity: 0, offset: .82 + i * .05 }, { opacity: 0 }], { duration: T }); }
      flash(L, cx, "#d6f6ff", S * 3, T * .74); shock(L, cx, col, T * .74, 1.3); quake(T * .74, 300);
      break;
    }
    case "ritual": {
      // a magic circle of runes turns under the zone, the offerings burn away, a pillar of light rises
      const runes = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
      const ring = [...runes].map((r, i) => `<text class="rn" transform="rotate(${i * 15}) translate(0 -80)" text-anchor="middle">${r}</text>`).join("");
      const c = svgEl(`<circle class="mc" r="92"/><circle class="mc thin" r="70"/><circle class="mc thin" r="40"/>${ring}<path class="mc-star" d="M0-70 41 56-66-22H66L-41 56Z"/><path class="mc-star b" d="M0 70 41-56-66 22H66L-41-56Z"/>`, "sm-circle");
      c.style.left = px(cx.x); c.style.top = px(cx.y + at.h * .2); c.style.width = c.style.height = px(S * 3.4); L.append(c); gone(c, T);
      A(c, [{ transform: "translate(-50%,-50%) scaleY(0.47) scale(0) rotate(0)", opacity: 0 }, { transform: "translate(-50%,-50%) scaleY(0.47) scale(1) rotate(90deg)", opacity: 1, offset: .25 },
        { transform: "translate(-50%,-50%) scaleY(0.47) scale(1.05) rotate(220deg)", opacity: 1, offset: .78 }, { transform: "translate(-50%,-50%) scaleY(0.47) scale(1.4) rotate(260deg)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.8,.3,1)" });
      orbs(L, from, cx, "#ff9a5a", { t0: 200, dur: 800, cls: "ritual" });
      const p = div("sm-pillar ritual", { left: px(cx.x), top: px(cx.y + at.h * .3), width: px(S * 1.5), "--c": col }); L.append(p); gone(p, T);
      A(p, [{ transform: "translate(-50%,-100%) scaleY(0)", opacity: 0 }, { transform: "translate(-50%,-100%) scaleY(0)", opacity: 0, offset: .5 }, { transform: "translate(-50%,-100%) scaleY(1)", opacity: 1, offset: .64 }, { transform: "translate(-50%,-100%) scaleY(1) scaleX(.3)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      for (let i = 0; i < 16; i++) after(T * rnd(.5, .8), () => { const e = div("sm-ember", { left: px(cx.x + rnd(-S * .5, S * .5)), top: px(cx.y + at.h * .2) }); L.append(e); gone(e, 1000); A(e, [{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(-50%,-50%) translate(${px(rnd(-20, 20))}, ${px(-rnd(S, S * 2.4))}) scale(.2)`, opacity: 0 }], { duration: 950, easing: "ease-out" }); });
      flash(L, cx, "#e6fffe", S * 3, T * .66); shock(L, cx, col, T * .66, 1.2); quake(T * .66, 340);
      break;
    }
    case "pendulum": {
      // "Swing, Pendulum!" as in ARC-V. The opening: the sky opens, a pillar of blue light rises on the left and a red
      // one on the right with the two Pendulum Scales in them and their Scales in big numbers; between them the scale
      // markers light the Levels that can come out; the pendulum swings across, drawing an arc of light, and the
      // portal opens in the sky. Then the monsters come through the portal one by one, each on a beam of light, into
      // its zone. The closing: the portal seals with a flash and the sky clears. Flat (2D) transforms only.
      const W = innerWidth, H = innerHeight, m = Math.min(W, H);
      const land = (s.landing && s.landing.length ? s.landing : [{ ...cx, w: at.w, h: at.h }]).slice(0, 7), n = land.length;
      const OPEN = 2100, STEP = 460, t1 = OPEN, tEnd = OPEN + n * STEP + 260, f = (t) => Math.min(.999, Math.max(0, t / T));
      const P = { x: W / 2, y: Math.max(56, H * .19) };
      const sky = div("pz-sky"); L.append(sky); gone(sky, T);
      A(sky, [{ opacity: 0 }, { opacity: 1, offset: f(140) }, { opacity: 1, offset: f(1800) }, { opacity: .25, offset: f(OPEN) }, { opacity: .25, offset: f(tEnd) }, { opacity: 1, offset: f(tEnd + 160) }, { opacity: 0 }], { duration: T });
      const sc = (s.scales || []).slice(0, 2);
      while (sc.length < 2) sc.push({ n: sc.length ? 8 : 1, art: "" });
      const lo = Math.min(+sc[0].n || 0, +sc[1].n || 0), hi = Math.max(+sc[0].n || 0, +sc[1].n || 0);
      const cardW = Math.round(Math.min(W * .17, H * .24, 180)), cardH = Math.round(cardW * 86 / 59), colW = cardW * 1.5, gx = Math.min(W * .34, m * .7);
      sc.forEach((x, k) => {
        const side = k ? 1 : -1, t0 = k ? 520 : 160, xs = W / 2 + side * gx, hue = k ? "r" : "b";
        // the pillar of light rising from the bottom
        const pil = div("pz-col " + hue, { left: px(xs - colW / 2), top: "0px", width: px(colW), height: px(H) }); L.append(pil); gone(pil, T);
        A(pil, [{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(0)", opacity: 0, offset: f(t0) }, { transform: "scaleY(1)", opacity: 1, offset: f(t0 + 300) }, { transform: "scaleY(1)", opacity: 1, offset: f(1850) }, { transform: "scaleY(1) scaleX(.2)", opacity: 0, offset: f(OPEN + 100) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
        for (let q = 0; q < 6; q++) { const b = div("pz-bub " + hue, { left: px(xs + rnd(-colW * .35, colW * .35)), top: px(H * .95) }); L.append(b); gone(b, T); const tt = t0 + 200 + q * 180; A(b, [{ transform: "translateY(0) scale(.4)", opacity: 0 }, { transform: "translateY(0) scale(.4)", opacity: 0, offset: f(tt) }, { transform: `translateY(${px(-H * .45)}) scale(1)`, opacity: 1, offset: f(tt + 500) }, { transform: `translateY(${px(-H * .9)}) scale(.3)`, opacity: 0, offset: f(tt + 1000) }, { opacity: 0 }], { duration: T }); }
        // the Scale card floats up inside it
        const ys = H * .36, c = div("pz-card" + (k ? " r" : ""), { left: px(xs - cardW / 2), top: px(ys - cardH / 2), width: px(cardW), height: px(cardH) });
        if (x.art) c.style.backgroundImage = `url("${x.art}")`;
        L.append(c); gone(c, T);
        A(c, [{ transform: `translateY(${px(H * .5)}) scale(.5)`, opacity: 0 }, { transform: `translateY(${px(H * .5)}) scale(.5)`, opacity: 0, offset: f(t0 + 120) }, { transform: "translateY(-10px) scale(1.04)", opacity: 1, offset: f(t0 + 520) },
          { transform: "translateY(0) scale(1)", opacity: 1, offset: f(t0 + 680) }, { transform: "translateY(-8px) scale(1)", opacity: 1, offset: f(1300) }, { transform: "translateY(0) scale(1)", opacity: 1, offset: f(1850) }, { transform: "translateY(-30px) scale(.7)", opacity: 0, offset: f(OPEN + 150) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
        after(t0 + 420, () => { flash(L, { x: xs, y: ys }, k ? "#ffc0d0" : "#bfe0ff", cardW * 2.2, 0); play("chain", k ? 2 : 1); });
        // its Scale: SCALE and the number, in its colour, under the card
        const fs = Math.round(Math.min(cardW * .9, H * .2)), num = div("pz-num " + hue, { left: px(xs - fs), top: px(ys + cardH * .55), width: px(fs * 2) });
        num.innerHTML = `<small>${k ? "RIGHT" : "LEFT"} SCALE</small><b style="font-size:${fs}px">${esc(String(x.n ?? "?"))}</b>`;
        L.append(num); gone(num, T);
        A(num, [{ transform: "scale(2.4)", opacity: 0 }, { transform: "scale(2.4)", opacity: 0, offset: f(t0 + 600) }, { transform: "scale(.92)", opacity: 1, offset: f(t0 + 720) }, { transform: "scale(1)", opacity: 1, offset: f(t0 + 800) }, { transform: "scale(1)", opacity: 1, offset: f(1850) }, { transform: "scale(.6)", opacity: 0, offset: f(OPEN + 60) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,1.4,.4,1)" });
      });
      // the scale markers between the pillars: Levels 1 to 12, the ones between the two Scales light up
      const ruleW = gx * 2 - colW * .9, ry = H * .74, mk = div("pz-marks", { left: px(W / 2 - ruleW / 2), top: px(ry), width: px(ruleW) });
      mk.innerHTML = `<div class="pz-ticks">${[...Array(12)].map((_, i) => `<i class="${i + 1 > lo && i + 1 < hi ? "on" : ""}${i + 1 === lo ? " lo" : ""}${i + 1 === hi ? " hi" : ""}" style="--d:${i * 40}ms"><b>${i + 1}</b></i>`).join("")}</div><div class="pz-range">${hi - lo > 1 ? `LEVEL ${lo + 1}${hi - lo > 2 ? "–" + (hi - 1) : ""} · SUMMON AT THE SAME TIME` : "PENDULUM SCALE SET"}</div>`;
      L.append(mk); gone(mk, T);
      A(mk, [{ transform: "scaleX(0)", opacity: 0 }, { transform: "scaleX(0)", opacity: 0, offset: f(950) }, { transform: "scaleX(1)", opacity: 1, offset: f(1150) }, { transform: "scaleX(1)", opacity: 1, offset: f(1900) }, { transform: "scaleX(1)", opacity: 0, offset: f(OPEN + 100) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      after(1150, () => mk.classList.add("lit"));
      // the pendulum: from the top of the sky, swinging pillar to pillar and leaving an arc of light
      const len = Math.min(H * .62, gx * 1.25), ang = Math.min(62, Math.asin(Math.min(.98, gx / len)) * 180 / Math.PI), piv = { x: W / 2, y: H * .74 - len };
      const arc = div("pz-arc", { left: px(piv.x - len), top: px(piv.y - len), width: px(len * 2), height: px(len * 2), "--a": ang + "deg" }); L.append(arc); gone(arc, T);
      A(arc, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 0, offset: f(1050) }, { opacity: 1, transform: "scale(1)", offset: f(1450) }, { opacity: .85, offset: f(1900) }, { opacity: 0, offset: f(OPEN + 60) }, { opacity: 0 }], { duration: T, easing: "ease-out" });
      const sw = div("pz-swing", { left: px(piv.x - 3), top: px(piv.y), height: px(len) }); L.append(sw); gone(sw, T);
      A(sw, [{ transform: `rotate(${ang}deg)`, opacity: 0 }, { transform: `rotate(${ang}deg)`, opacity: 0, offset: f(940) }, { transform: `rotate(${ang}deg)`, opacity: 1, offset: f(1000) }, { transform: `rotate(${-ang}deg)`, offset: f(1330) }, { transform: `rotate(${ang * .7}deg)`, offset: f(1620) },
        { transform: `rotate(${-ang * .35}deg)`, offset: f(1830) }, { transform: "rotate(0deg)", opacity: 1, offset: f(1960) }, { transform: "rotate(0deg)", opacity: 0, offset: f(OPEN + 40) }, { opacity: 0 }], { duration: T, easing: "ease-in-out" });
      after(1000, () => play("chain", 2));
      // the portal: rings of light and a turning circle of runes; the gate opens in the middle
      const pw = Math.min(W * .3, m * .62), ph = pw * .42;
      const rune = svgEl(`<ellipse class="pr" rx="96" ry="96"/><ellipse class="pr thin" rx="84" ry="84"/><ellipse class="pr dash" rx="70" ry="70"/>${[...Array(16)].map((_, i) => `<path class="pt" transform="rotate(${i * 22.5}) translate(0 -90)" d="M0-6 3 0 0 6-3 0Z"/>`).join("")}`, "pz-runes");
      rune.style.left = px(P.x - pw * .62); rune.style.top = px(P.y - pw * .62); rune.style.width = rune.style.height = px(pw * 1.24); L.append(rune); gone(rune, T);
      A(rune, [{ transform: "scaleY(.42) scale(0) rotate(0deg)", opacity: 0 }, { transform: "scaleY(.42) scale(0) rotate(0deg)", opacity: 0, offset: f(1780) }, { transform: "scaleY(.42) scale(1) rotate(60deg)", opacity: 1, offset: f(2000) },
        { transform: `scaleY(.42) scale(1) rotate(${60 + (tEnd - 2000) * .09}deg)`, opacity: 1, offset: f(tEnd) }, { transform: `scaleY(.42) scale(0) rotate(${80 + (tEnd - 2000) * .09}deg)`, opacity: 0, offset: f(tEnd + 400) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      for (let i = 0; i < 3; i++) { const r = div("pz-ring", { left: px(P.x - pw * .7), top: px(P.y - ph * .7), width: px(pw * 1.4), height: px(ph * 1.4) }); L.append(r); gone(r, T); A(r, [{ transform: "scale(.1)", opacity: 0 }, { transform: "scale(.1)", opacity: 1, offset: f(1750 + i * 110) }, { transform: "scale(1.6)", opacity: 0, offset: f(2250 + i * 110) }, { opacity: 0 }], { duration: T, easing: "ease-out" }); }
      const portal = div("pz-portal", { left: px(P.x - pw / 2), top: px(P.y - ph / 2), width: px(pw), height: px(ph) }); L.append(portal); gone(portal, T);
      A(portal, [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(0)", opacity: 0, offset: f(1820) }, { transform: "scale(1.15)", opacity: 1, offset: f(2000) }, { transform: "scale(1)", opacity: 1, offset: f(OPEN) },
        { transform: "scale(1)", opacity: 1, offset: f(tEnd) }, { transform: "scale(1.25)", opacity: 1, offset: f(tEnd + 140) }, { transform: "scale(0)", opacity: 0, offset: f(tEnd + 420) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      after(1820, () => { play("chain", 3); vibrate([30]); });
      // the monsters, one by one: a beam, a comet rides it down into the zone and turns into the card
      const cols = ["#7fe0ff", "#ff8ad8", "#7dffb0", "#ffd46b", "#b98bff"];
      land.forEach((z, i) => {
        const t = t1 + i * STEP, c = cols[i % cols.length], zw = z.w || at.w, zh = z.h || at.h;
        const dx = z.x - P.x, dy = z.y - P.y, ln = Math.hypot(dx, dy), an = Math.atan2(dy, dx) * 180 / Math.PI;
        const ray = div("pz-beam", { left: px(P.x), top: px(P.y - 6), width: px(ln), background: `linear-gradient(90deg, #fff, ${c} 30%, ${c}55)`, boxShadow: `0 0 18px ${c}` }); L.append(ray); gone(ray, T);
        A(ray, [{ transform: `rotate(${an}deg) scaleX(0)`, opacity: 0 }, { transform: `rotate(${an}deg) scaleX(0)`, opacity: 1, offset: f(t) }, { transform: `rotate(${an}deg) scaleX(1)`, opacity: 1, offset: f(t + 220) }, { transform: `rotate(${an}deg) scaleX(1)`, opacity: .5, offset: f(t + 420) }, { transform: `rotate(${an}deg) scaleX(1)`, opacity: .25, offset: f(tEnd) }, { transform: `rotate(${an}deg) scaleX(1)`, opacity: 0, offset: f(tEnd + 200) }, { opacity: 0 }], { duration: T, easing: "ease-out" });
        const comet = div("pz-comet", { left: px(z.x - 16), top: px(z.y - 16), "--c": c }); L.append(comet); gone(comet, T);
        A(comet, [{ transform: `translate(${px(-dx)}, ${px(-dy)}) scale(.4)`, opacity: 0 }, { transform: `translate(${px(-dx)}, ${px(-dy)}) scale(.4)`, opacity: 1, offset: f(t + 40) }, { transform: "translate(0,0) scale(1.4)", opacity: 1, offset: f(t + 330) }, { transform: "scale(2.6)", opacity: 0, offset: f(t + 460) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.5,0,.8,.7)" });
        const cw2 = Math.round(Math.min(zw, zh * 59 / 86) * .92), ch2 = Math.round(cw2 * 86 / 59);
        const card = div("pz-mon", { left: px(z.x - cw2 / 2), top: px(z.y - ch2 / 2), width: px(cw2), height: px(ch2), borderColor: c, boxShadow: `0 0 16px ${c}, 0 0 4px #fff` });
        if (z.art) card.style.backgroundImage = `url("${z.art}")`;
        L.append(card); gone(card, T);
        A(card, [{ transform: "scale(.2)", opacity: 0 }, { transform: "scale(.2)", opacity: 0, offset: f(t + 320) }, { transform: "scale(1.2)", opacity: 1, offset: f(t + 420) }, { transform: "scale(1)", opacity: 1, offset: f(t + 520) }, { transform: "scale(1)", opacity: 1, offset: f(tEnd + 380) }, { transform: "scale(1)", opacity: 0, offset: f(tEnd + 620) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.3,.7,.3,1)" });
        after(t + 400, () => { shock(L, z, c, 0, .7); sparks(L, z, c, 10, 0, Math.max(zw, zh) * 1.2); const g = div("pz-land", { left: px(z.x - zw * .7), top: px(z.y - zh * .7), width: px(zw * 1.4), height: px(zh * 1.4), borderColor: c }); L.append(g); gone(g, 700); A(g, [{ transform: "scale(.5)", opacity: 1 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 650, easing: "ease-out" }); play("chain", Math.min(4, i + 1)); vibrate([25]); });
      });
      after(tEnd + 140, () => { flash(L, P, "#ffd0f0", pw * 2.4, 0); shock(L, P, "#ff8ad8", 0, .9); });
      after(tEnd + 120, () => { const w = div("pz-white"); L.append(w); gone(w, 600); A(w, [{ opacity: 0 }, { opacity: .55, offset: .2 }, { opacity: 0 }], { duration: 560 }); });
      quake(tEnd + 140, 300);
      break;
    }
    default: { // tribute: the offerings break into light that is drawn down into the zone; a golden seal stamps it
      orbs(L, from, cx, col, { t0: 80, dur: 520, cls: "tribute" });
      const seal = div("sm-seal", { left: px(cx.x), top: px(cx.y), width: px(S * 1.9), height: px(S * 1.9) }); L.append(seal); gone(seal, T);
      A(seal, [{ transform: "translate(-50%,-50%) scale(2.4) rotate(-60deg)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(2.4) rotate(-60deg)", opacity: 0, offset: .38 }, { transform: "translate(-50%,-50%) scale(1) rotate(0)", opacity: 1, offset: .55 }, { transform: "translate(-50%,-50%) scale(1.05)", opacity: 1, offset: .8 }, { transform: "translate(-50%,-50%) scale(1.4)", opacity: 0 }], { duration: T, easing: "cubic-bezier(.6,0,.4,1)" });
      shock(L, cx, col, T * .55, 1.1); sparks(L, cx, col, 14, T * .56, S * 1.6); quake(T * .55, 260);
    }
  }
  after(T * .74, () => vibrate(method === "tribute" ? [30] : [40, 40, 90]));
  return real;
}
