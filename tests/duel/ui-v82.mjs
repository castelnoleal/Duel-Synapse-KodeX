// Arena v82 (KodeX 10.5): summoning-method animations (a combo's Xyz Summon gets its "XYZ SUMMON" moment over the
// zone, from its materials, before the monster lands), Xyz Materials and counters drawn on the card, Pendulum Scales,
// and the new showdowns (old saved choices still play).
// usage: node tests/duel/ui-v82.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || ".";
const raw = JSON.parse(fs.readFileSync(new URL("../../duel/data/cards.json", import.meta.url))).cards;
const byName = (n) => { for (const [c, r] of Object.entries(raw)) if (r[12] === n && !r[0]) return Number(c); throw new Error("no card " + n); };
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
page.on("pageerror", (e) => errors.push(String(e)));
await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
await page.goto(`${base}/duel/`);
await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready"), null, { timeout: 60000 });
const GAGA = byName("Gagaga Magician"), GOB = byName("Goblindbergh"), UTOPIA = byName("Number 39: Utopia");
const combo = { title: "Xyz", hand: [GAGA, GOB], extra: [UTOPIA], speed: 1,
  lines: [[{ cards: [{ c: GAGA, a: "ns" }] }, { cards: [{ c: GOB, a: "ss" }] }, { cards: [{ c: GAGA, a: "mat" }, { c: GOB, a: "mat" }, { c: UTOPIA, a: "ss" }] }]], intro: { ms: 0 } };
await page.evaluate((c) => window.__arena.watchCombo(c), combo);
await page.waitForFunction(() => /XYZ SUMMON/.test(document.querySelector(".sm-ban")?.textContent || ""), null, { timeout: 60000, polling: 40 });
const at = await page.evaluate(() => ({ ban: document.querySelector(".sm-ban").textContent, orbs: document.querySelectorAll(".sm-orb").length, landed: !!document.querySelector('#field .card[data-code]') && [...document.querySelectorAll("#field .card[data-code]")].some((c) => /Utopia/.test(window.__duel.db?.name?.(c.dataset.code) || "")) }));
ok(/NUMBER 39: UTOPIA|Number 39: Utopia/i.test(at.ban), "XYZ SUMMON, with the monster's name " + JSON.stringify(at));
ok(at.orbs >= 2, "its materials are drawn in");
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/v82-xyz.png` });
await page.waitForFunction(() => !document.querySelector(".sm-ban") && window.__duel.packet.state.teams[0].mzone.some((c) => c && c.code && window.__duel.db.name(c.code) === "Number 39: Utopia"), null, { timeout: 20000 });
ok(true, "then the Xyz Monster lands");
// marks on the card: materials, counters, a Pendulum Scale
const marks = await page.evaluate(() => {
  const S = window.__duel, p = structuredClone(S.packet), z = p.state.teams[0], i = z.mzone.findIndex((c) => c && c.code);
  z.mzone[i].overlays = [z.mzone[i].code, z.mzone[i].code]; z.mzone[i].counters = [[0x1, 3]];
  window.__arena.render(p);
  const c = document.querySelector(`#field .card[data-key$="${i}"].has-ovl`) || document.querySelector("#field .card.has-ovl");
  return { ovl: !!c, mats: c ? c.querySelectorAll(".ovl-mat").length : 0, units: c ? c.querySelectorAll(".ovl-u").length : 0, badge: c?.querySelector(".xyz-b")?.textContent, ctr: c?.querySelector(".ctr-m")?.title };
});
ok(marks.ovl && marks.mats === 2 && marks.units === 2 && marks.badge === "◈2", "Xyz Materials under the card and circling it " + JSON.stringify(marks));
ok(/Spell Counter ×3/.test(marks.ctr || ""), "a Spell Counter marker on top " + marks.ctr);
await page.screenshot({ path: `${out}/v82-marks.png` });
// showdowns: the new set, and an old saved choice
const sd = await page.evaluate(async () => { const m = await import("./cardfx.js"); return { n: m.SHOWS.length, keep: ["menacing", "timestop", "domain", "destiny"].every((k) => m.SHOWS.includes(k)), old: m.pickShow("spotlight"), gone: !m.SHOWS.includes("rush") }; });
ok(sd.n === 10 && sd.keep && sd.gone && sd.old === "solid", "showdowns: the four kept, six new, old choices mapped " + JSON.stringify(sd));
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close();
console.log("OK: v82");
