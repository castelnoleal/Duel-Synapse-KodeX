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
  const base = { fusion: 2300, synchro: 2400, xyz: 2400, link: 2300, ritual: 2400, pendulum: 2100 + nLand * 460 + 260 + 900, tribute: 1400 }[method];
  const T = base, real = Math.round(T * SPD);
  play("sm_" + method);
  veil(L, method, T);
  banner(L, method, title, T);
  switch (method) {
    case "fusion": {
      // two currents of colour swirl together into a vortex over the zone, then burst
      const v = div("sm-vortex", { left: px(cx.x), top: px(cx.y), width: px(S * 4.2), height: px(S * 4.2) }); L.append(v); gone(v, T);
      A(v, [{ transform: "translate(-50%,-50%) scale(.1) rotate(0)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1) rotate(-360deg)", opacity: 1, offset: .45 },
        { transform: "translate(-50%,-50%) scale(.85) rotate(-760deg)", opacity: 1, offset: .7 }, { transform: "translate(-50%,-50%) scale(.05) rotate(-1080deg)", opacity: 0, offset: .78 }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.4,0,.6,1)" });
      const v2 = div("sm-vortex b", { left: px(cx.x), top: px(cx.y), width: px(S * 3), height: px(S * 3) }); L.append(v2); gone(v2, T);
      A(v2, [{ transform: "translate(-50%,-50%) scale(.1) rotate(0)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1) rotate(420deg)", opacity: .9, offset: .5 }, { transform: "translate(-50%,-50%) scale(.05) rotate(900deg)", opacity: 0, offset: .78 }, { opacity: 0 }], { duration: T });
      orbs(L, from.length ? from : [{ x: cx.x - S * 1.6, y: cx.y + S }, { x: cx.x + S * 1.6, y: cx.y + S }], cx, col, { t0: 250, dur: 1000, spiral: 1, cls: "fusion" });
      flash(L, cx, "#ffd9ff", S * 3.4, T * .74); shock(L, cx, col, T * .74, 1.4); sparks(L, cx, "#ffb3ff", 22, T * .75, S * 2.2); quake(T * .74, 380);
      break;
    }
    case "synchro": {
      // the Tuner turns into green rings, the other materials into stars that fly through them; a column of light
      const n = Math.max(2, Math.min(8, level || 4));
      for (let i = 0; i < n; i++) {
        const r = div("sm-ring", { left: px(cx.x), top: px(cx.y - S * .2 - i * S * .26), width: px(S * 2.1), height: px(S * .62) }); L.append(r); gone(r, T);
        A(r, [{ transform: "translate(-50%,-50%) scale(0)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(0)", opacity: 0, offset: .08 + i * .03 },
          { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: .2 + i * .03 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: .66 },
          { transform: `translate(-50%,-50%) translateY(${px(S * .9)}) scale(.2)`, opacity: 0, offset: .8 }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.8,.3,1)" });
      }
      // the stars: one per Level, falling through the rings
      for (let i = 0; i < n; i++) {
        const st = div("sm-star", { left: px(cx.x + rnd(-S * .3, S * .3)), top: px(cx.y - S * 2.6) }, "★"); L.append(st); gone(st, T);
        A(st, [{ transform: "translate(-50%,-50%) scale(.4)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(.4)", opacity: 0, offset: .34 + i * .025 },
          { transform: "translate(-50%,-50%) scale(1.2)", opacity: 1, offset: .4 + i * .025 }, { transform: `translate(-50%,-50%) translateY(${px(S * 2.6)}) scale(.5)`, opacity: 0, offset: .7 }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.5,0,.8,.6)" });
      }
      orbs(L, from, { x: cx.x, y: cx.y - S * 1.2 }, col, { t0: 120, dur: 650, cls: "synchro" });
      const col2 = div("sm-pillar", { left: px(cx.x), top: px(cx.y), width: px(S * 1.3), "--c": col }); L.append(col2); gone(col2, T);
      A(col2, [{ transform: "translate(-50%,-100%) scaleX(0)", opacity: 0 }, { transform: "translate(-50%,-100%) scaleX(0)", opacity: 0, offset: .64 }, { transform: "translate(-50%,-100%) scaleX(1.2)", opacity: 1, offset: .74 }, { transform: "translate(-50%,-100%) scaleX(.2)", opacity: 0 }], { duration: T });
      flash(L, cx, "#e9ffe9", S * 3, T * .72); shock(L, cx, col, T * .72, 1.2); sparks(L, cx, col, 18, T * .73, S * 2); quake(T * .72, 320);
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
      // Swing, Pendulum! In three acts. The opening: the sky opens, each Pendulum Scale swings in on its crystal with
      // its Scale in big gold numbers, the pendulum sweeps between them and the portal opens. Then the monsters come
      // through the portal one by one, each on its own beam of light, into its zone. The closing: the portal seals
      // with a flash and the sky clears. Flat (2D) transforms and plain gradients only, so every phone draws it the same.
      const W = innerWidth, H = innerHeight, m = Math.min(W, H);
      const land = (s.landing && s.landing.length ? s.landing : [{ ...cx, w: at.w, h: at.h }]).slice(0, 7), n = land.length;
      const OPEN = 2100, STEP = 460, t1 = OPEN, tEnd = OPEN + n * STEP + 260, CLOSE = 900;
      const P = { x: W / 2, y: Math.max(54, H * .2) };              // the portal
      const sky = div("pz-sky"); L.append(sky); gone(sky, T);
      A(sky, [{ opacity: 0 }, { opacity: 1, offset: 120 / T }, { opacity: 1, offset: 1800 / T }, { opacity: .2, offset: OPEN / T }, { opacity: .2, offset: tEnd / T }, { opacity: 1, offset: (tEnd + 160) / T }, { opacity: 0 }], { duration: T });
      for (let i = 0; i < 5; i++) { const r = div("pz-ray", { left: px((.1 + i * .2 + rnd(-.05, .05)) * W), width: px(rnd(.05, .11) * W) }); L.append(r); gone(r, T); A(r, [{ opacity: 0, transform: "skewX(-14deg) scaleY(.5)" }, { opacity: rnd(.3, .55), transform: "skewX(-14deg) scaleY(1)", offset: .2 * OPEN / T }, { opacity: 0, transform: "skewX(-14deg) scaleY(1)", offset: OPEN / T }, { opacity: 0 }], { duration: T }); }
      // the two Pendulum Scales
      const sc = (s.scales || []).slice(0, 2);
      while (sc.length < 2) sc.push({ n: sc.length ? 8 : 1, art: "" });
      const cardW = Math.round(Math.min(W * .2, H * .3, 210)), cardH = Math.round(cardW * 86 / 59);
      sc.forEach((x, k) => {
        const side = k ? 1 : -1, t0 = k ? 620 : 140, xs = W / 2 + side * Math.min(W * .3, m * .66), ys = H * .42;
        const xEnd = W / 2 + side * Math.min(W * .4, m * .9), yEnd = Math.max(cardH * .34 + 8, H * .2), f = (t) => Math.min(.999, t / T);
        // the crystal on its chain swings in from the top (a pendulum, pivoting at the top of the screen)
        const len = ys + cardH * .2, pend = div("pz-pend" + (k ? " r" : ""), { left: px(xs - 3), top: "0px", height: px(len) }); L.append(pend); gone(pend, T);
        A(pend, [{ transform: `rotate(${side * 75}deg)`, opacity: 0 }, { transform: `rotate(${side * 75}deg)`, opacity: 1, offset: f(t0) }, { transform: `rotate(${side * -24}deg)`, offset: f(t0 + 260) },
          { transform: `rotate(${side * 10}deg)`, offset: f(t0 + 420) }, { transform: "rotate(0deg)", opacity: 1, offset: f(t0 + 560) }, { transform: "rotate(0deg)", opacity: 1, offset: f(1800) }, { transform: "rotate(0deg)", opacity: 0, offset: f(OPEN) }, { opacity: 0 }], { duration: T, easing: "ease-in-out" });
        // the Scale card, in a frame of its colour
        const c = div("pz-card" + (k ? " r" : ""), { left: px(xs - cardW / 2), top: px(ys - cardH / 2), width: px(cardW), height: px(cardH) });
        if (x.art) c.style.backgroundImage = `url("${x.art}")`;
        L.append(c); gone(c, T);
        const dx = xEnd - xs, dy = yEnd - ys;
        A(c, [{ transform: "scale(.2) rotate(-20deg)", opacity: 0 }, { transform: "scale(.2) rotate(-20deg)", opacity: 0, offset: f(t0 + 300) }, { transform: "scale(1.1) rotate(0deg)", opacity: 1, offset: f(t0 + 480) },
          { transform: "scale(1)", opacity: 1, offset: f(t0 + 600) }, { transform: "scale(1)", opacity: 1, offset: f(1800) }, { transform: `translate(${px(dx)}, ${px(dy)}) scale(.5)`, opacity: 1, offset: f(OPEN + 200) },
          { transform: `translate(${px(dx)}, ${px(dy)}) scale(.5)`, opacity: 1, offset: f(tEnd) }, { transform: `translate(${px(dx)}, ${px(dy)}) scale(.3)`, opacity: 0, offset: f(tEnd + 400) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
        after(t0 + 360, () => { flash(L, { x: xs, y: ys }, k ? "#ffd0f0" : "#bfe6ff", cardW * 2.4, 0); play("chain", k ? 2 : 1); });
        // its Scale, stamped in gold under it
        const fs = Math.round(Math.min(cardW * .95, H * .28)), num = div("pz-num" + (k ? " r" : ""), { left: px(xs - fs), top: px(ys + cardH * .5 - fs * .3), width: px(fs * 2), fontSize: px(fs) }, String(x.n ?? "?"));
        L.append(num); gone(num, T);
        A(num, [{ transform: "scale(2.8) rotate(-12deg)", opacity: 0 }, { transform: "scale(2.8) rotate(-12deg)", opacity: 0, offset: f(t0 + 520) }, { transform: "scale(.9) rotate(0)", opacity: 1, offset: f(t0 + 640) },
          { transform: "scale(1)", opacity: 1, offset: f(t0 + 720) }, { transform: "scale(1)", opacity: 1, offset: f(1800) }, { transform: "scale(.6)", opacity: 0, offset: f(OPEN) }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,1.4,.4,1)" });
      });
      // the swing: a crystal sweeps from one Scale to the other, leaving an arc of light
      const R = Math.min(W * .3, m * .66), arc = div("pz-arc", { left: px(W / 2 - R), top: px(H * .42 - R * .7), width: px(R * 2), height: px(R * 1.25) }); L.append(arc); gone(arc, T);
      A(arc, [{ opacity: 0, transform: "scaleX(.1)" }, { opacity: 0, offset: 1150 / T }, { opacity: 1, transform: "scaleX(1)", offset: 1550 / T }, { opacity: .7, offset: 1850 / T }, { opacity: 0, offset: OPEN / T }, { opacity: 0 }], { duration: T, easing: "ease-out" });
      const sw = div("pz-swing", { left: px(W / 2 - 3), top: px(H * .42 - R * .7 - 10), height: px(R * 1.25 + 10) }); L.append(sw); gone(sw, T);
      A(sw, [{ transform: "rotate(62deg)", opacity: 0 }, { transform: "rotate(62deg)", opacity: 1, offset: 1150 / T }, { transform: "rotate(-62deg)", opacity: 1, offset: 1550 / T }, { transform: "rotate(0deg)", opacity: 1, offset: 1820 / T }, { transform: "rotate(0deg)", opacity: 0, offset: OPEN / T }, { opacity: 0 }], { duration: T, easing: "ease-in-out" });
      // the portal opens at the top: rings of light, then the gate itself
      const pw = Math.min(W * .34, m * .78), ph = pw * .36;
      for (let i = 0; i < 3; i++) { const r = div("pz-ring", { left: px(P.x - pw * .7), top: px(P.y - ph * .7), width: px(pw * 1.4), height: px(ph * 1.4) }); L.append(r); gone(r, T); A(r, [{ transform: "scale(.1)", opacity: 0 }, { transform: "scale(.1)", opacity: 1, offset: (1750 + i * 110) / T }, { transform: "scale(1.5)", opacity: 0, offset: (2250 + i * 110) / T }, { opacity: 0 }], { duration: T, easing: "ease-out" }); }
      const portal = div("pz-portal", { left: px(P.x - pw / 2), top: px(P.y - ph / 2), width: px(pw), height: px(ph) }); L.append(portal); gone(portal, T);
      A(portal, [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(0)", opacity: 0, offset: 1800 / T }, { transform: "scale(1.15)", opacity: 1, offset: 1980 / T }, { transform: "scale(1)", opacity: 1, offset: OPEN / T },
        { transform: "scale(1)", opacity: 1, offset: tEnd / T }, { transform: "scale(1.25)", opacity: 1, offset: (tEnd + 140) / T }, { transform: "scale(0)", opacity: 0, offset: (tEnd + 420) / T }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.2,.9,.3,1)" });
      after(1800, () => { play("chain", 3); vibrate([30]); });
      // the monsters, one by one: a beam, the card rides it down into its zone, the zone flashes
      const cols = ["#7fe0ff", "#ff8ad8", "#7dffb0", "#ffd46b", "#b98bff"];
      land.forEach((z, i) => {
        const t = t1 + i * STEP, c = cols[i % cols.length], zw = z.w || at.w, zh = z.h || at.h;
        const dx = z.x - P.x, dy = z.y - P.y, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI;
        const ray = div("pz-beam", { left: px(P.x), top: px(P.y - 6), width: px(len), background: `linear-gradient(90deg, #fff, ${c} 30%, ${c}55)`, boxShadow: `0 0 18px ${c}` }); L.append(ray); gone(ray, T);
        A(ray, [{ transform: `rotate(${ang}deg) scaleX(0)`, opacity: 0 }, { transform: `rotate(${ang}deg) scaleX(0)`, opacity: 1, offset: t / T }, { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 1, offset: (t + 220) / T }, { transform: `rotate(${ang}deg) scaleX(1)`, opacity: .55, offset: (t + 420) / T }, { transform: `rotate(${ang}deg) scaleX(1)`, opacity: .3, offset: tEnd / T }, { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 0, offset: (tEnd + 200) / T }, { opacity: 0 }], { duration: T, easing: "ease-out" });
        const cw = Math.round(Math.min(zw, zh * 59 / 86) * .92), ch = Math.round(cw * 86 / 59);
        const card = div("pz-mon", { left: px(z.x - cw / 2), top: px(z.y - ch / 2), width: px(cw), height: px(ch), borderColor: c, boxShadow: `0 0 16px ${c}, 0 0 4px #fff` });
        if (z.art) card.style.backgroundImage = `url("${z.art}")`;
        L.append(card); gone(card, T);
        A(card, [{ transform: `translate(${px(-dx)}, ${px(-dy)}) scale(.15) rotate(-180deg)`, opacity: 0 }, { transform: `translate(${px(-dx)}, ${px(-dy)}) scale(.15) rotate(-180deg)`, opacity: 0, offset: (t + 60) / T },
          { transform: `translate(${px(-dx * .3)}, ${px(-dy * .3)}) scale(.9) rotate(-20deg)`, opacity: 1, offset: (t + 300) / T }, { transform: "translate(0,0) scale(1.18) rotate(0deg)", opacity: 1, offset: (t + 400) / T },
          { transform: "scale(1)", opacity: 1, offset: (t + 500) / T }, { transform: "scale(1)", opacity: 1, offset: (tEnd + 380) / T }, { transform: "scale(1)", opacity: 0, offset: (tEnd + 620) / T }, { opacity: 0 }], { duration: T, easing: "cubic-bezier(.3,.7,.3,1)" });
        after(t + 400, () => { shock(L, z, c, 0, .7); sparks(L, z, c, 10, 0, Math.max(zw, zh) * 1.2); const g = div("pz-land", { left: px(z.x - zw * .7), top: px(z.y - zh * .7), width: px(zw * 1.4), height: px(zh * 1.4), borderColor: c }); L.append(g); gone(g, 700); A(g, [{ transform: "scale(.5)", opacity: 1 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 650, easing: "ease-out" }); play("chain", Math.min(4, i + 1)); vibrate([25]); });
      });
      // the closing: the portal seals with a flash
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
