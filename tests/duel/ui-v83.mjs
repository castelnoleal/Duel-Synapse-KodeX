// Arena v83 (KodeX 10.5.1), at a phone held sideways (915×412):
// - the left of the table shows the card you tapped (not a panel over the field); the log takes its place while a
//   chain resolves and gives it back after; Settings can make it the log or the chat
// - the prompt sits on the right, see-through, and folds into a small glowing button (and back)
// - Defense Position cards fill their zone's width; an Xyz Monster's materials are labelled on the card
// - in a GY or Extra Deck list, tapping another card while the details are open shows that card
// - one Pendulum Summon plays once for all the monsters it summons
// usage: node tests/duel/ui-v83.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || ".";
const raw = JSON.parse(fs.readFileSync(new URL("../../duel/data/cards.json", import.meta.url))).cards;
const byName = (n) => { for (const [c, r] of Object.entries(raw)) if (r[12] === n && !r[0]) return Number(c); throw new Error("no card " + n); };
const pend = Object.entries(raw).filter(([c, r]) => r[2] & 0x1000000 && r[2] & 0x1 && !r[0]).slice(0, 3).map(([c]) => Number(c));
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
page.on("pageerror", (e) => errors.push(String(e)));
await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
await page.goto(`${base}/duel/`);
await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready"), null, { timeout: 60000 });
const GAGA = byName("Gagaga Magician"), GOB = byName("Goblindbergh"), UTOPIA = byName("Number 39: Utopia");
await page.evaluate((c) => window.__arena.watchCombo(c), { title: "Xyz", hand: [GAGA, GOB], extra: [UTOPIA], speed: 1,
  lines: [[{ cards: [{ c: GAGA, a: "ns" }] }, { cards: [{ c: GOB, a: "ss" }] }, { cards: [{ c: GAGA, a: "mat" }, { c: GOB, a: "mat" }, { c: UTOPIA, a: "ss" }] }]], intro: { ms: 0 } });
await page.waitForFunction(() => window.__duel.packet?.combo?.last, null, { timeout: 60000 });
await page.waitForTimeout(1500);
// an Xyz Monster with materials arrives: they are labelled on the card; one detached: that is labelled too
const xyz = await page.evaluate(async () => {
  const S = window.__duel, p = structuredClone(S.packet), z = p.state.teams[0], i = z.mzone.findIndex((c, k) => k < 5 && (!c || !c.code)), code = z.mzone.find((c) => c && c.code).code;
  z.mzone[i] = { code: 84013237, position: 1, attack: 2500, defense: 2000, hidden: false, overlays: [code, code], counters: [] };
  window.__arena.render(p);
  await new Promise((r) => setTimeout(r, 450));
  const a = [...document.querySelectorAll(".mat-float")].map((x) => x.textContent);
  const q = structuredClone(p); q.state.teams[0].mzone[i].overlays = [code];
  window.__arena.render(q);
  await new Promise((r) => setTimeout(r, 200));
  const b = [...document.querySelectorAll(".mat-float")].map((x) => x.textContent);
  window.__arena.render(S.packet);
  return { a, b, badge: document.querySelector("#field .xyz-b")?.textContent };
});
ok(xyz.a.some((t) => /XYZ · 2 MATERIALS/.test(t)), "an Xyz Monster arrives: XYZ · 2 MATERIALS " + JSON.stringify(xyz.a));
ok(xyz.b.some((t) => /−1 MATERIAL/.test(t)), "a material detached: −1 MATERIAL " + JSON.stringify(xyz.b));
// the left of the table: the card
const tapped = await page.evaluate(() => { const c = [...document.querySelectorAll("#field .card[data-code]")].find((x) => !x.classList.contains("back")); c.click(); return c.dataset.code; });
await page.waitForTimeout(400);
let st = await page.evaluate(() => ({ lpane: getComputedStyle(document.querySelector("#lpane")).display, name: document.querySelector("#lpaneBody .info-name")?.textContent, feed: getComputedStyle(document.querySelector("#feed")).display, info: document.querySelector("#info").classList.contains("open") }));
ok(st.lpane !== "none" && st.name && st.feed === "none" && !st.info, "a tapped card shows on the left, nothing opens over the field " + JSON.stringify(st));
const lr = await page.evaluate(() => { const a = document.querySelector("#lpane").getBoundingClientRect(), f = document.querySelector("#field").getBoundingClientRect(); return { a: a.right, f: f.left }; });
ok(lr.a <= lr.f + 40, "the card details stay beside the field " + JSON.stringify(lr));
await page.screenshot({ path: `${out}/v83-left-card.png` });
// a chain: the log takes its place, then gives it back
await page.evaluate(() => window.__arena.lpHold(true));
st = await page.evaluate(() => ({ lpane: getComputedStyle(document.querySelector("#lpane")).display, feed: getComputedStyle(document.querySelector("#feed")).display }));
ok(st.lpane === "none" && st.feed !== "none", "during a chain the log shows " + JSON.stringify(st));
await page.evaluate(() => window.__arena.lpHold(false));
await page.waitForTimeout(1900);
st = await page.evaluate(() => getComputedStyle(document.querySelector("#lpane")).display);
ok(st !== "none", "after the chain the card is back");
// Settings: the chat on the left
await page.evaluate(() => window.__arena.leftPane("chat"));
st = await page.evaluate(() => ({ chat: !!document.querySelector("#lchat .chat"), vis: getComputedStyle(document.querySelector("#lchat")).display, input: !!document.querySelector("#lchat #chatInput") }));
ok(st.chat && st.vis !== "none" && st.input, "Settings › Left of the table › Chat " + JSON.stringify(st));
await page.evaluate(() => window.__arena.leftPane("card"));
ok(await page.evaluate(() => !document.querySelector("#lchat .chat") && !!document.querySelector("#side .chat")), "and back: the chat returns to its panel");
// the prompt: on the right, see-through, folds into a glowing button
await page.evaluate(() => { window.__arena.openSheet("Use the effect of Rogue, the Dagger of Endymion?", ""); window.__arena.sheetButton("No", () => {}); window.__arena.sheetButton("Yes", () => {}, "primary"); });
await page.waitForTimeout(500);
const sh = await page.evaluate(() => { const r = document.querySelector("#sheet").getBoundingClientRect(), f = document.querySelector("#field").getBoundingClientRect(); return { left: r.left, right: r.right, W: innerWidth, fieldMid: (f.left + f.right) / 2, bg: getComputedStyle(document.querySelector("#sheet")).backgroundImage }; });
ok(sh.right >= sh.W - 12 && sh.left > sh.fieldMid, "the prompt is on the right " + JSON.stringify({ l: sh.left, r: sh.right, mid: sh.fieldMid }));
ok(/rgba\([^)]*0\.(6|7|8)\d/.test(sh.bg), "and see-through (its words on a solid panel) " + sh.bg.slice(0, 80));
await page.screenshot({ path: `${out}/v83-prompt.png` });
await page.evaluate(() => document.querySelector("#sheetMin").click());
await page.waitForTimeout(400);
const tiny = await page.evaluate(() => { const s = document.querySelector("#sheet"), r = s.getBoundingClientRect(); return { tiny: s.classList.contains("tiny"), h: r.height, w: r.width, title: s.querySelector("h3").textContent, acts: getComputedStyle(s.querySelector(".sheet-actions")).display }; });
ok(tiny.tiny && tiny.h < 56 && tiny.w <= 262 && tiny.acts === "none" && /Rogue/.test(tiny.title), "folded: a small button that still says what it asks " + JSON.stringify(tiny));
await page.screenshot({ path: `${out}/v83-prompt-folded.png` });
await page.evaluate(() => document.querySelector("#sheet h3").click());
await page.waitForTimeout(300);
ok(await page.evaluate(() => !document.querySelector("#sheet").classList.contains("tiny") && getComputedStyle(document.querySelector("#sheet .sheet-actions")).display !== "none"), "a tap opens it again");
await page.evaluate(() => window.__arena.closeSheet());
// Defense Position: as wide as the zone allows
const def = await page.evaluate(() => {
  const S = window.__duel, p = structuredClone(S.packet), z = p.state.teams[0], i = z.mzone.findIndex((c) => !c || !c.code);
  z.mzone[i] = { code: z.mzone.find((c) => c && c.code).code, position: 4, attack: 1000, defense: 1000, hidden: false, overlays: [], counters: [] };
  window.__arena.render(p);
  const c = document.querySelector("#field .card.def"), r = c.getBoundingClientRect(), zr = c.closest(".zone").getBoundingClientRect();
  return { cw: r.width, zw: zr.width };
});
ok(def.cw >= def.zw * 0.8 && def.cw <= def.zw * 1.02, "a Defense Position card fills its zone's width " + JSON.stringify(def));
// GY list: tapping another card while the details are open shows that card
await page.evaluate(() => window.__arena.openPile(0, "grave"));
await page.waitForTimeout(400);
const cards = await page.$$("#pileBody .card[data-code]");
ok(cards.length >= 2, "two cards in the GY");
await cards[0].click(); await page.waitForTimeout(350);
const n1 = await page.evaluate(() => document.querySelector("#infoBody .info-name")?.textContent);
const box = await cards[1].boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(450);
const n2 = await page.evaluate(() => ({ n: document.querySelector("#infoBody .info-name")?.textContent, open: document.querySelector("#info").classList.contains("open") }));
ok(n1 && n2.open && n2.n && n2.n !== n1, `the details follow the next card in the list: ${n1} → ${n2.n}`);
await page.keyboard.press("Escape"); await page.waitForTimeout(200);
await page.evaluate(() => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); });
await page.waitForTimeout(300);
// one Pendulum Summon, one animation, for every monster it summons
const pz = await page.evaluate(async ([a, b, c]) => {
  const M = (await import("./engine/constants.js")).MSG, S = window.__duel, A = window.__arena;
  const st = S.packet.state.teams[0];
  st.szone[0] = { code: a, position: 1, hidden: false }; st.szone[4] = { code: b, position: 1, hidden: false };
  const mk = (seq, code) => { const p = structuredClone(S.packet); p.events = [{ type: M.MOVE, code, from: { controller: 0, location: 2, sequence: 0 }, to: { controller: 0, location: 4, sequence: seq }, reason: 0x800 }, { type: M.SPSUMMONING, code, controller: 0, location: 4, sequence: seq }]; p.smChecked = false; p.combo = null; return p; };
  const free = st.mzone.map((x, i) => (!x || !x.code ? i : -1)).filter((i) => i >= 0 && i < 5);
  const p1 = mk(free[0], c), p2 = mk(free[1], c), p3 = mk(free[2] ?? free[1], c);
  S.pq.push(p2);
  const first = A.summonFirst(p1), skies = document.querySelectorAll(".pz-sky").length, beams = document.querySelectorAll(".pz-beam").length, nums = [...document.querySelectorAll(".pz-num")].map((x) => x.textContent);
  const again = A.summonFirst(p3);
  return { first, folded: !!p2.smChecked, skies, beams, nums, again, ban: document.querySelector(".sm-ban")?.textContent };
}, pend);
ok(pz.first && pz.folded && pz.skies === 1 && pz.beams === 2 && !pz.again, "one Pendulum Summon animation for both monsters, not one each " + JSON.stringify(pz));
ok(pz.nums.length === 2, "its Pendulum Scales in big numbers " + pz.nums.join(" / "));
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/v83-pendulum.png` });
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close();
console.log("OK: v83");
