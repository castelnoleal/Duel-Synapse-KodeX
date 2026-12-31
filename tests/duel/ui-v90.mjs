// Arena v90 (KodeX 10.5.8): card details show the materials attached, counters, status effects and the game's own
// rules on a card (summoned this turn, how it was summoned, equips...); the Fusion, Synchro and Pendulum Summon
// animations play their new acts (materials circling into the vortex; Tuner rings and stars; pillars, scale markers
// and the portal).
// (older header kept below)
//  • cards keep their element between updates (no blinking), the settings panel scrolls, the LP plates hold their numbers;
//  • the quick flag: restart (solo) and surrender; tapping outside closes panels (and the setting turns it off);
//  • the Deck riffles when it is shuffled; the new Time Stop showdown;
//  • a KodeX combo plays like a replay: title card, steps, back/forward, kept in the Replays list, recorded with its title card.
// usage: node tests/duel/ui-v63.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || ".";
const POT = 55144522, HINOTAMA = 46130346, MARSH = 31305911, AXE = 40619825, CUP = 37812118;
const raw = JSON.parse(fs.readFileSync(new URL("../../duel/data/cards.json", import.meta.url))).cards;
const byName = (n) => { for (const [c, r] of Object.entries(raw)) if (r[12] === n) return Number(c); throw new Error("no card " + n); };
const normals = Object.entries(raw).filter(([c, r]) => !r[0] && (r[2] & 0x11) === 0x11 && !(r[2] & 0x4000)).slice(0, 34).map(([c, r]) => [Number(c), r[12], 1]);
const deck = { n: "v64", m: [[POT, "Pot of Greed", 3], [MARSH, "Marshmallon", 3], [AXE, "Axe of Despair", 3], [CUP, "Cup of Ace", 3], ...normals.slice(0, 28)], e: [], s: [] };
const payload = Buffer.from(JSON.stringify(deck)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const CUTIA = byName("DoSolfachord Cutia"), HARM = byName("Solfachord Harmonia"), COOLIA = byName("DoSolfachord Coolia"), DREAM = byName("ReSolfachord Dreamia"), GRAN = byName("GranSolfachord Coolia");
const combo = { id: "t1", title: "Solfachord 1.5 Card Combo", deck: "Solfachord", hand: [CUTIA, POT], extra: [GRAN],
  lines: [[{ cards: [{ c: CUTIA }] }, { cards: [{ c: HARM }] }, { cards: [{ c: COOLIA, a: "ss" }, { c: DREAM, a: "add" }] }], [{ cards: [{ c: POT }] }, { cards: [{ c: GRAN }], note: "Link climb" }]],
  intro: { ms: 2400, key: GRAN, art: GRAN } };
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
async function open(w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
  await page.route(`${base}/wrap.html`, (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0"><iframe id="f" src="${base}/duel/?app=1&embed=1#deck=${payload}" style="border:0;width:100vw;height:100vh"></iframe><script>
window.__vib = [];
addEventListener("message", (e) => { const d = e.data || {}; if (d.kx === "ready") { const w = document.getElementById("f").contentWindow;
  w.postMessage({ kx: "skin", premium: true, aces: [${POT}], aceStyle: "timestop", showFx: {} }, "*");
  w.postMessage({ kx: "profile", p: { name: "Kasuteru Kun", title: "Solfachord main", icon: "crown", frame: "premium", premium: true, tier: "gold", stats: {} } }, "*"); }
  if (d.kx === "comboShown") window.__shown = (window.__shown || 0) + 1; if (d.kx === "vibrate") window.__vib.push(d.p); if (d.kx === "saveVideo") window.__video = { name: d.name, mime: d.mime, size: d.buf.byteLength }; });
</script></body>` }));
  await page.goto(`${base}/wrap.html`);
  const f = await (await page.waitForSelector("#f")).contentFrame();
  await f.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready"), null, { timeout: 60000 });
  await page.waitForTimeout(800);
  return { page, f };
}
async function start(f, page) {
  await f.evaluate(([a, b]) => { for (const c of a) window.__duel.testHand.add(c); }, [[POT, MARSH, AXE, CUP], 0]);
  await f.evaluate(() => { for (const [id, v] of [["#soloOpp", "passive"], ["#soloOppDeck", "same"], ["#soloFirst", "me"], ["#soloOrder", "built"]]) { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event("change")); } });
  await f.click("#soloStart");
  if (start.opening) await start.opening(f, page);
  await f.waitForFunction(() => window.__duel.packet && window.__duel.packet.prompt && window.__duel.packet.waitingFor === window.__duel.team, null, { timeout: 60000 });
  await page.waitForTimeout(1800);
}
async function activate(f, page, code) {
  const idx = await f.evaluate((code) => window.__duel.packet.state.teams[window.__duel.team].hand.findIndex((h) => Number(h.code) === code), code);
  if (idx < 0) fail("card not in hand: " + code);
  await f.click(`#myHand .card:nth-child(${idx + 1})`, { force: true });
  await page.waitForTimeout(300);
  for (const b of await f.$$("#menu button")) { if (/^Activate/.test(await b.textContent())) { await b.click(); break; } }
  await page.waitForTimeout(400);
  const z = await f.$(".zone.free");
  if (z) { await z.click({ force: true }); await page.waitForTimeout(200); const go = await f.$("#sheetActions .btn.primary:not([disabled])"); if (go && await go.isVisible()) await go.click(); }
}


const shot = process.env.SHOT;
async function menu(f, page, code, re) {
  const idx = await f.evaluate((code) => window.__duel.packet.state.teams[window.__duel.team].hand.findIndex((h) => Number(h.code) === code), code);
  if (idx < 0) fail("card not in hand: " + code);
  await f.click(`#myHand .card:nth-child(${idx + 1})`, { force: true });
  await page.waitForTimeout(300);
  let hit = false;
  for (const b of await f.$$("#menu button")) { if (re.test(await b.textContent())) { await b.click(); hit = true; break; } }
  if (!hit) fail("no menu entry " + re + " for " + code);
  await page.waitForTimeout(500);
}
const settle = async (f, page) => { let idle = 0; for (let i = 0; i < 14; i++) { const z = await f.$(".zone.free"); if (z) { await z.click({ force: true }); await page.waitForTimeout(350); continue; } const pk = await f.$("#sheetBody .card"); if (pk && await pk.isVisible() && !(await f.$("#sheetBody .picked, #sheetBody .sel, #sheetBody [aria-pressed=true]"))) { await pk.click({ force: true }); await page.waitForTimeout(350); } const go = await f.$("#sheetActions .btn.primary:not([disabled])"); if (go && await go.isVisible()) { await go.click(); await page.waitForTimeout(350); continue; } if (++idle > 4) break; await page.waitForTimeout(400); } };   // since 9.8 a question waits for its chain link

for (const [w, h, tag] of [[412, 915, "p"], [915, 412, "l"]]) {
  const { page, f } = await open(w, h);
  await start(f, page);
  // ----- a real Normal Summon: the game's rules on it -----
  await menu(f, page, MARSH, /Summon/); await settle(f, page);
  await f.waitForFunction((c) => window.__duel.packet.state.teams[window.__duel.team].mzone.some((x) => x && x.code === c && x.fx && x.fx.some((v) => v.rule)), MARSH, { timeout: 15000 }).catch(() => fail("no game rules on Marshmallon"));
  await page.waitForTimeout(800);
  await f.click("#myField .zone.mz.filled .card, .zone.me.mz.filled .card", { force: true }); await page.waitForTimeout(500);
  const g = await f.evaluate(() => [...document.querySelectorAll("#lpaneBody .info-status, #infoBody .info-status")].map((b) => b.textContent));
  ok(g.some((t) => /Game rules on this card/.test(t) && /Normal Summoned/.test(t) && /Summoned this turn/.test(t)), "card details: the game's rules on a summoned monster " + JSON.stringify(g));
  ok(g.some((t) => /Status effects/.test(t) && /Cannot be destroyed by battle/.test(t)), "and its status effects in their own block");
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  // ----- materials, counters, equips: a monster with all of them -----
  await f.evaluate(([m, a, p]) => window.__arena.showInfo({ code: m, overlays: [a, p, 0], counters: [[0x1, 3]], fx: [{ k: "sx", rule: true, by: 0 }, { k: "eqd", rule: true, by: a }, { k: "atk", by: a }] }, window.__duel.team, 4, true), [MARSH, AXE, POT]);
  await page.waitForTimeout(400);
  const d = await f.evaluate(() => { const root = [document.querySelector("#infoBody"), document.querySelector("#lpaneBody")].find((x) => x && x.querySelector(".is-mat")) || document.body;
    return { mats: [...root.querySelectorAll(".is-mat small")].map((x) => x.textContent), head: (root.querySelector(".info-sec .is-h") || {}).textContent, chips: [...root.querySelectorAll(".is-chip")].map((x) => x.textContent), blocks: [...root.querySelectorAll(".info-status")].map((b) => b.textContent) }; });
  ok(d.mats.length === 3 && d.mats[0] === "Axe of Despair" && d.mats[2] === "Face-down" && /Materials attached · 3/.test(d.head), "materials attached, with their names " + JSON.stringify(d));
  ok(d.chips.length === 1 && /× 3/.test(d.chips[0]), "counters as chips " + JSON.stringify(d.chips));
  ok(d.blocks.some((t) => /Xyz Summoned/.test(t) && /Equipped with/.test(t) && /Axe of Despair/.test(t)), "equips and how it was summoned " + JSON.stringify(d.blocks));
  if (shot || tag === "p") await page.screenshot({ path: `${out}/v90-details-${tag}.png` });
  await f.evaluate(() => [...document.querySelectorAll(".is-mat")][0].click()); await page.waitForTimeout(400);
  ok(await f.evaluate(() => [...document.querySelectorAll("#lpaneBody .info-name, #infoBody .info-name")].some((x) => /Axe of Despair/.test(x.textContent))), "tapping a material opens it");
  await page.close();
}
// ----- the summon animations: their acts are on screen at the right moments, and nothing breaks -----
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } }); page.on("pageerror", (e) => errors.push(String(e)));
  const at = async (style, ms, sel) => { await page.goto(`${base}/duel/preview.html?t=${style}#summon:${style}`); await page.waitForSelector("#smFx > *", { timeout: 10000 }); await page.waitForTimeout(ms); return page.evaluate((s) => s.map((q) => document.querySelectorAll("#smFx " + q).length), sel); };
  const fu = await at("fusion", 1200, [".fz-swirl", ".fz-arm .fz-card", ".fz-core"]);
  ok(fu[0] === 3 && fu[1] >= 2 && fu[2] === 1, "fusion: the vortex, the materials circling, the core " + fu);
  const sy = await at("synchro", 1500, [".sy-ring", ".sy-star", ".sy-beam"]);
  ok(sy[0] === 3 && sy[1] === 5 && sy[2] === 1, "synchro: rings from the Level 3 Tuner, 5 stars, the beam " + sy);
  const pe = await at("pendulum", 1500, [".pz-col", ".pz-num", ".pz-marks .pz-ticks i.on", ".pz-swing", ".pz-runes"]);
  ok(pe[0] === 2 && pe[1] === 2 && pe[2] === 6 && pe[3] === 1 && pe[4] === 1, "pendulum: two pillars, two Scales, Levels 2-7 lit, the pendulum, the portal " + pe);
  if (errors.length) fail("page errors");
  await page.close();
}
await browser.close();
console.log("OK: v90");
