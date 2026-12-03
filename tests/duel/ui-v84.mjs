// Arena v84 (KodeX 10.5.2), at a phone held sideways (915×360, touch):
// - a long Extra Deck list scrolls with a finger, also while a card's details are open beside it
// - the card details: slim stat chips; Rulings with its two buttons on one line, the same size
// - the prompt's words sit on a solid panel and are never cut at two lines
// - piles (Deck, Extra Deck, GY) stand as 3D stacks on the tilted field, flat in the flat view
// - effects every phone draws the same: no filters on the field while an effect plays
// - Pendulum Summon: opening, then the monsters one by one, then the close
// usage: node tests/duel/ui-v84.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || ".";
const raw = JSON.parse(fs.readFileSync(new URL("../../duel/data/cards.json", import.meta.url))).cards;
const ex = Object.entries(raw).filter(([c, r]) => r[2] & 0x4000000 && !r[0]).slice(0, 26).map(([c]) => Number(c));
const pend = Object.entries(raw).filter(([c, r]) => r[2] & 0x1000000 && r[2] & 0x1 && !r[0]).slice(0, 3).map(([c]) => Number(c));
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
const ctx = await browser.newContext({ viewport: { width: 915, height: 360 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(String(e)));
await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
await page.goto(`${base}/duel/`);
await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready"), null, { timeout: 60000 });
await page.evaluate((c) => window.__arena.watchCombo(c), { title: "x", hand: [ex[0]], extra: ex, speed: 1, lines: [[{ cards: [{ c: ex[0], a: "ns" }] }]], intro: { ms: 0 } });
await page.waitForFunction(() => window.__duel.packet?.combo?.last, null, { timeout: 60000 });
await page.waitForTimeout(900);
const cdp = await ctx.newCDPSession(page);
const swipe = async (x, y, dy) => {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * i) / 10 }] }); await page.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(350);
};
// piles: a 3D stack under the top card on the tilted field, none in the flat view
const stk = await page.evaluate(() => [...document.querySelectorAll("#field .zone > .stk:not([hidden])")].map((s) => ({ d: getComputedStyle(s).display, t: s.style.getPropertyValue("--t") })));
ok(stk.length >= 2 && stk.every((s) => s.d === "block" && parseInt(s.t) >= 2), "the Deck and Extra Deck stand as stacks " + JSON.stringify(stk));
const flat = await page.evaluate(() => { document.body.classList.add("view-flat"); const d = [...document.querySelectorAll("#field .zone > .stk")].map((s) => getComputedStyle(s).display); document.body.classList.remove("view-flat"); return d; });
ok(flat.every((d) => d === "none"), "and lie flat in the flat view");
// a long Extra Deck: scrolls by finger
await page.evaluate((ex) => { window.__duel.packet.state.teams[0].extra = ex.map((code) => ({ code, position: 1, hidden: false })); window.__arena.openPile(0, "extra"); }, ex);
await page.waitForTimeout(600);
const pb = await page.evaluate(() => { const b = document.querySelector("#pileBody"), r = b.getBoundingClientRect(); return { sh: b.scrollHeight, ch: b.clientHeight, x: r.left + r.width / 2, y: r.top + r.height * 0.7 }; });
ok(pb.sh > pb.ch, "the list is longer than its box " + JSON.stringify(pb));
await swipe(Math.round(pb.x), Math.round(pb.y), -100);
ok(await page.evaluate(() => document.querySelector("#pileBody").scrollTop > 20), "a finger scrolls it");
await page.evaluate(() => { document.querySelector("#pileBody").scrollTop = 0; document.querySelectorAll("#pileBody .card")[2].click(); });
await page.waitForTimeout(600);
const inf = await page.evaluate(() => { const i = document.querySelector("#info"), r = i.getBoundingClientRect(), p = document.querySelector("#pile").getBoundingClientRect();
  return { open: i.classList.contains("open"), inPile: i.parentElement.id === "pile", top: !!document.querySelector("#infoTop[open]"), beside: r.right <= p.left + 2, name: i.querySelector(".info-name")?.textContent }; });
ok(inf.open && inf.inPile && !inf.top && inf.beside, "a card's details open beside the list " + JSON.stringify(inf));
const pb2 = await page.evaluate(() => { const r = document.querySelector("#pileBody").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.7 }; });
await swipe(Math.round(pb2.x), Math.round(pb2.y), -100);
ok(await page.evaluate(() => document.querySelector("#pileBody").scrollTop > 20), "and the list still scrolls by finger");
const ib = await page.evaluate(() => { const r = document.querySelector("#infoBody").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 }; });
await swipe(Math.round(ib.x), Math.round(ib.y), -100);
ok(await page.evaluate(() => document.querySelector("#infoBody").scrollTop > 20), "so do the details");
// the details: slim stat chips, rulings buttons side by side
const det = await page.evaluate(() => { const s = [...document.querySelectorAll("#infoBody .stats .stat")].map((x) => x.getBoundingClientRect()); const h = document.querySelector("#infoBody .rulings-head"); const bs = [...h.querySelectorAll(".btn")].map((x) => x.getBoundingClientRect());
  return { h: s.map((r) => Math.round(r.height)), oneRow: s.every((r) => Math.abs(r.top - s[0].top) < 2), btnTops: bs.map((r) => Math.round(r.top)), btnH: bs.map((r) => Math.round(r.height)), n: bs.length }; });
ok(det.h.length && det.h.every((h) => h <= 30) && det.oneRow, "stats are slim chips on one line " + JSON.stringify(det.h));
ok(det.n === 2 && det.btnTops[0] === det.btnTops[1] && det.btnH[0] === det.btnH[1], "Show rulings and Open in KodeX side by side, the same size " + JSON.stringify(det));
await page.screenshot({ path: `${out}/v84-pile.png` });
await page.evaluate(() => document.querySelector("#pile").close());
await page.waitForTimeout(300);
ok(await page.evaluate(() => document.querySelector("#info").parentElement.id !== "pile" && !document.body.classList.contains("info-over")), "closing the list puts the details back");
// the prompt: its words on a solid panel, all of them
const sh = await page.evaluate(() => { const A = window.__arena; A.openSheet("Activate the Trigger Effect?", "2 Insect monsters. You cannot Special Summon monsters, except Insect monsters. You can only use each of the following effects once per turn. During your Main Phase, you can: Immediately after this effect resolves, Normal Summon 1 Insect monster. If this card is in your GY: You can banish 3 other Insect monsters from your GY; Special Summon this card.");
  const t = document.querySelector("#sheetText"), cs = getComputedStyle(t); const r = { bg: cs.backgroundColor, clamp: cs.webkitLineClamp, oy: cs.overflowY, sh: t.scrollHeight, ch: t.clientHeight }; A.closeSheet && A.closeSheet(); return r; });
ok(/rgba\(11, 15, 34, 0\.9/.test(sh.bg) && (sh.clamp === "none" || !sh.clamp) && (sh.sh <= sh.ch + 1 || sh.oy === "auto"), "the prompt's words sit on a solid panel, never cut " + JSON.stringify(sh));
// effects: no filter on the field's parts while one plays
const fl = await page.evaluate(() => { const B = document.body, cls = ["cf-frozen", "cf-sepia", "cf-inv", "cf-redshift", "cf-shadowed", "cf-golden"]; const res = [];
  for (const c of cls) { B.classList.add(c); const f = [...document.querySelectorAll("#table > *")].map((e) => getComputedStyle(e).filter).filter((f) => f && f !== "none"); res.push(c + ":" + f.length); B.classList.remove(c); } return res; });
ok(fl.every((x) => x.endsWith(":0")), "effects tint the screen without filtering the field " + fl.join(" "));
// Pendulum: opening, then one by one, then the close
const pz = await page.evaluate(async ([a, b, c]) => {
  const M = (await import("./engine/constants.js")).MSG, S = window.__duel, A = window.__arena;
  const st = S.packet.state.teams[0];
  st.szone[0] = { code: a, position: 1, hidden: false }; st.szone[4] = { code: b, position: 1, hidden: false };
  const mk = (seq, code) => { const p = structuredClone(S.packet); p.events = [{ type: M.MOVE, code, from: { controller: 0, location: 2, sequence: 0 }, to: { controller: 0, location: 4, sequence: seq }, reason: 0x800 }, { type: M.SPSUMMONING, code, controller: 0, location: 4, sequence: seq }]; p.smChecked = false; p.combo = null; return p; };
  const free = st.mzone.map((x, i) => (!x || !x.code ? i : -1)).filter((i) => i >= 0 && i < 5);
  S.pq.push(mk(free[1], c));
  A.summonFirst(mk(free[0], c));
  // when each monster card first shows (its keyframes run over the whole animation)
  const mons = [...document.querySelectorAll(".pz-mon")].map((m) => { const a = m.getAnimations()[0], T = a.effect.getTiming().duration, k = a.effect.getKeyframes().find((f) => +f.opacity > 0); return Math.round(k.computedOffset * T); });
  return { mons, cards: document.querySelectorAll(".pz-card").length, threeD: [...document.querySelectorAll(".card-fx *")].filter((e) => /matrix3d|rotateX|perspective/.test(getComputedStyle(e).transform + e.style.transform)).length };
}, pend);
ok(pz.mons.length === 2 && pz.mons[0] >= 1500 && pz.mons[1] > pz.mons[0] + 300, "the monsters come one by one after the opening " + JSON.stringify(pz.mons));
ok(pz.cards === 2 && pz.threeD === 0, "both Scales show, drawn without 3D transforms " + JSON.stringify(pz));
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/v84-pendulum.png` });
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close();
console.log("OK: v84");
