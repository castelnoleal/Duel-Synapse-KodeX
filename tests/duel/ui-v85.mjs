// Arena v85 (KodeX 10.5.3):
// - the folded prompt (a small glowing button) never covers the LP plates, the phases, the buttons, the hands or the
//   field: on a phone held upright, held sideways, and on a computer
// - a face-down banished card its owner can see carries a FACE-DOWN ribbon (on the field and in the list); a face-up
//   one does not
// usage: node tests/duel/ui-v85.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || ".";
const cards = JSON.parse(fs.readFileSync(new URL("../../duel/data/cards.json", import.meta.url))).cards;
const pool = Object.entries(cards).filter(([c, r]) => !r[0] && r[2] & 0x1 && !(r[2] & (0x40 | 0x2000 | 0x800000 | 0x4000000 | 0x4000))).slice(0, 40).map(([c, r]) => [Number(c), r[12], 1]);
const payload = Buffer.from(JSON.stringify({ n: "T", m: pool, e: [], s: [] })).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
for (const [W, H, tag] of [[412, 915, "upright phone"], [915, 412, "sideways phone"], [1366, 768, "computer"]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: W < 1000, isMobile: W < 1000 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
  await page.goto(`${base}/duel/#deck=${payload}`);
  await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready"), null, { timeout: 60000 });
  await page.selectOption("#soloOpp", "random"); await page.selectOption("#soloOppDeck", "same");
  await page.click("#soloStart");
  await page.waitForFunction(() => window.__duel.packet && window.__duel.packet.state, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { const A = window.__arena; A.openSheet("Chain a card or effect?", ""); A.sheetButton("No", () => {}); A.sheetButton("Yes", () => {}, "primary"); });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector("#sheetMin").click());
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const s = document.querySelector("#sheet").getBoundingClientRect();
    const over = (q) => [...document.querySelectorAll(q)].filter((e) => e.offsetParent).some((e) => { const r = e.getBoundingClientRect(); return r.width && !(s.right <= r.left || s.left >= r.right || s.bottom <= r.top || s.top >= r.bottom); });
    return { s: [s.left, s.top, s.right, s.bottom].map(Math.round), W: innerWidth, H: innerHeight, hits: [".duelist.op", ".duelist.me", "#phases", ".turnbar button", "#field", "#myHand .card", "#lpane", "header"].filter(over) };
  });
  ok(!r.hits.length && r.s[0] >= 0 && r.s[2] <= r.W && r.s[1] >= 0 && r.s[3] <= r.H, `${tag}: the folded prompt covers nothing that matters ` + JSON.stringify(r));
  await page.screenshot({ path: `${out}/v85-tiny-${W}x${H}.png` });
  await page.evaluate(() => document.querySelector("#sheet").click());
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => { const s = document.querySelector("#sheet"); return !s.classList.contains("tiny") && !s.style.getPropertyValue("top"); }), `${tag}: opened again, it is back in its own place`);
  if (W === 1366) {
    // face-down banished
    const codes = pool.slice(0, 3).map((x) => x[0]);
    await page.evaluate((c) => { const S = window.__duel, p = structuredClone(S.packet), me = S.team === 1 ? 1 : 0;
      p.state.teams[me].banished = [{ code: c[0], position: 1, hidden: false }, { code: c[1], position: 0xA, hidden: false }];
      window.__arena.render(p); S.packet = p; }, codes);
    await page.waitForTimeout(400);
    const f = await page.evaluate(() => ({ field: [...document.querySelectorAll("#field .card.fd-ban .fd-tag")].map((x) => x.textContent) }));
    ok(f.field.length === 1 && f.field[0] === "FACE-DOWN", "a face-down banished card on top of the pile says FACE-DOWN " + JSON.stringify(f));
    await page.evaluate(() => window.__arena.openPile(window.__duel.team === 1 ? 1 : 0, "banished"));
    await page.waitForTimeout(500);
    const l = await page.evaluate(() => [...document.querySelectorAll("#pileBody .card")].map((c) => c.classList.contains("fd-ban")));
    ok(l.length === 2 && l.filter(Boolean).length === 1, "in the list only the face-down one is marked " + JSON.stringify(l));
    await page.screenshot({ path: `${out}/v85-banished.png` });
  }
  await ctx.close();
}
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close();
console.log("OK: v85");
