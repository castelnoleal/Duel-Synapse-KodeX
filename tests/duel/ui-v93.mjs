// Arena v93 (KodeX 10.5.11): How to play. #tutorial starts a guided duel with the beginner deck (Harpie Ladies)
// against Synapse AI; the coach tours the table (Next / Back / Skip), then points at what to tap: Pot of Greed first,
// the menu, the Normal Summon, the zone, Traps to Set, EP; it can be hidden and brought back, and exited.
// usage: node tests/duel/ui-v93.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || "/tmp";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
for (const [w, h, tag] of [[412, 915, "p"], [915, 412, "l"]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
  await page.goto(`${base}/duel/?app=1&embed=1#tutorial`);
  // the coach and its first words, once the duel has started
  await page.waitForSelector("#tut .tut-card h4", { timeout: 90000 });
  await page.waitForFunction(() => /Welcome to your first duel/.test(document.querySelector("#tut h4").textContent), null, { timeout: 90000 }).catch(() => fail("no welcome: " + document?.title));
  const s0 = await page.evaluate(() => ({ deck: window.__duel.deck.name, hand: window.__duel.packet.state.teams[window.__duel.team].hand.map((c) => c.code).sort(), opp: window.__duel.lastSolo.names[1 - window.__duel.team] }));
  ok(s0.deck === "Beginner: Harpie Ladies" && s0.opp === "Synapse AI", "a duel with the beginner deck against Synapse AI " + JSON.stringify(s0));
  ok([91932350, 55144522, 45778932, 90219263, 44095762].every((c) => s0.hand.map(Number).includes(c)), "the lesson's opening hand " + s0.hand);
  // the tour of the table
  const seen = [];
  for (let i = 0; i < 8; i++) {
    seen.push(await page.evaluate(() => document.querySelector("#tut h4").textContent));
    if (i === 3) { ok(await page.evaluate(() => !document.querySelector("#tut .tut-ring").hidden && document.querySelector("#tut .tut-ring").classList.contains("dim")), "the tour lights up what it talks about"); if (tag === "p") await page.screenshot({ path: `${out}/v93-tour-${tag}.png` }); }
    await page.click("#tut [data-t=next]"); await page.waitForTimeout(350);
  }
  ok(["Life Points", "Your hand", "Monster Zones", "Spell & Trap Zones", "The turn, phase by phase"].every((t) => seen.includes(t)), "the table, part by part " + seen.join(" | "));
  // then the duel: Pot of Greed first
  await page.waitForFunction(() => /Play Pot of Greed/.test(document.querySelector("#tut h4").textContent), null, { timeout: 15000 }).catch(async () => fail("no Pot of Greed tip: " + await page.evaluate(() => document.querySelector("#tut h4").textContent)));
  const ring = await page.evaluate(() => { const r = document.querySelector("#tut .tut-ring").getBoundingClientRect(), idx = window.__duel.packet.state.teams[window.__duel.team].hand.findIndex((c) => Number(c.code) === 55144522), c = document.querySelector(`#myHand .card:nth-child(${idx + 1})`).getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - (c.left + c.width / 2)) < 12; });
  ok(ring, "the ring is on Pot of Greed");
  if (tag === "p") await page.screenshot({ path: `${out}/v93-pot-${tag}.png` });
  // waits for a tip; a chain prompt that comes up meanwhile (chaining to your own card) is let go, as the coach says
  const until = async (re, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const t = await page.evaluate(() => document.querySelector("#tut h4").textContent); if (re.test(t)) return t; if (/Respond or let it go/.test(t)) { const b = [...await page.$$("#sheetActions button")]; for (const x of b) if (/Don't chain/.test(await x.textContent())) { await x.click(); break; } } await page.waitForTimeout(400); } fail("waited for " + re + ", got: " + await page.evaluate(() => document.querySelector("#tut h4").textContent)); };
  const tap = async (code) => { const idx = await page.evaluate((c) => window.__duel.packet.state.teams[window.__duel.team].hand.findIndex((x) => Number(x.code) === c), code); await page.click(`#myHand .card:nth-child(${idx + 1})`, { force: true }); await page.waitForTimeout(400); };
  await tap(55144522);
  ok(await page.evaluate(() => /Choose what to do/.test(document.querySelector("#tut h4").textContent) && /Activate/.test(document.querySelector("#tut p").textContent)), "tapping it: the coach explains the menu");
  for (const b of await page.$$("#menu button")) if (/^Activate/.test(await b.textContent())) { await b.click(); break; }
  await page.waitForTimeout(600);
  if (await page.$(".zone.free")) { ok(await page.evaluate(() => /Pick a zone/.test(document.querySelector("#tut h4").textContent)), "a zone to pick: the coach says so"); await (await page.$(".zone.free")).click({ force: true }); }
  // the Field Spell next, then the Normal Summon
  const t2 = await until(/Rising Air Current|Normal Summon/);
  ok(true, "next tip: " + t2);
  if (/Rising/.test(t2)) { await tap(45778932); for (const b of await page.$$("#menu button")) if (/^Activate/.test(await b.textContent())) { await b.click(); break; } await page.waitForTimeout(600); const z = await page.$(".zone.free"); if (z) await z.click({ force: true }); }
  await until(/Normal Summon a monster/);
  ok(true, "then: Normal Summon a monster");
  // hide and bring back the coach
  await page.click("#tut [data-t=hide]"); await page.waitForTimeout(400);
  ok(await page.evaluate(() => document.querySelector("#tut .tut-card").hidden && !document.querySelector("#tut .tut-chip").hidden), "the coach hides to a chip");
  await page.click("#tut .tut-chip"); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !document.querySelector("#tut .tut-card").hidden), "and comes back");
  // the summon: menu, then the zone
  await page.evaluate(() => { const r = document.querySelector("#tut .tut-ring").getBoundingClientRect(); document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => e.classList.contains("card")).click(); });
  await page.waitForTimeout(400);
  for (const b of await page.$$("#menu button")) if (/Normal Summon/.test(await b.textContent())) { await b.click(); break; }
  await page.waitForTimeout(500);
  const zt = await page.evaluate(() => document.querySelector("#tut h4").textContent);
  if (/Pick a zone/.test(zt)) { ok(true, "the coach says to pick a zone"); await (await page.$(".zone.free")).click({ force: true }); }
  // Elegant Egotist, then the Trap, then EP (skipping what the test doesn't follow)
  let steps = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(900);
    const t = await page.evaluate(() => document.querySelector("#tut h4").textContent); steps.push(t);
    if (/End your turn/.test(t)) break;
    if (/Respond or let it go/.test(t)) { for (const x of await page.$$("#sheetActions button")) if (/Don't chain/.test(await x.textContent())) { await x.click(); break; } continue; }
    const notNow = await page.$("#tut [data-t^='seen:']"); if (notNow) { await notNow.click(); continue; }
    if (/Special Summon|Play |Set /.test(t)) { await page.evaluate(() => { const r = document.querySelector("#tut .tut-ring").getBoundingClientRect(); const c = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => e.classList.contains("card")); if (c) c.click(); }); await page.waitForTimeout(400); const b = await page.$("#menu button"); if (b) await b.click(); await page.waitForTimeout(600); for (let k = 0; k < 4; k++) { const z = await page.$(".zone.free"); const pk = await page.$("#sheetBody .card"); if (z) await z.click({ force: true }); else if (pk && await pk.isVisible()) { await pk.click({ force: true }); const go = await page.$("#sheetActions .btn.primary:not([disabled])"); if (go) await go.click(); } else break; await page.waitForTimeout(500); } }
  }
  ok(steps.some((t) => /End your turn/.test(t)), "the turn ends with: End your turn " + steps.join(" | "));
  ok(await page.evaluate(() => /can.t attack on turn 1/.test(document.querySelector("#tut p").textContent)), "and why there is no attack on turn 1");
  if (tag === "p") await page.screenshot({ path: `${out}/v93-ep-${tag}.png` });
  await page.click('#phases button[data-k="EP"]');
  await page.waitForFunction(() => /opponent's turn|resolving|Respond|Spring/.test(document.querySelector("#tut h4").textContent), null, { timeout: 20000 }).catch(() => {});
  ok(true, "then: " + await page.evaluate(() => document.querySelector("#tut h4").textContent));
  // exit
  await page.click("#tut [data-t=exit]"); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !document.querySelector("#tut") && window.__duel.chainMode), "Exit removes the coach");
  if (errors.length) fail("page errors");
  await page.close();
}
await browser.close();
console.log("OK: v93");
