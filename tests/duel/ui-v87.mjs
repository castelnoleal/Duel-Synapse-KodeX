// Arena v87 (KodeX 10.5.5): the banlist for duels.
// - Duel settings › Banlist: the deck's own list (from KodeX), OCG, TCG, Asian-English or No limits
// - a deck over the chosen list is told so, and nothing is taken out; No limits shows no banlist problems
// - a KodeX deck built for No limits starts on its own list
// - the room tells the guest the host's list
// usage: node tests/duel/ui-v87.mjs http://localhost:8787 [outdir]
import fs from "node:fs";
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8787", out = process.argv[3] || ".";
const raw = JSON.parse(fs.readFileSync(new URL("../../duel/data/cards.json", import.meta.url))).cards;
const bans = JSON.parse(fs.readFileSync(new URL("../../duel/data/banlists.json", import.meta.url)));
const byName = (n) => Number(Object.entries(raw).find(([c, r]) => r[12] === n && !r[0])[0]);
const pog = byName("Pot of Greed");
const pool = Object.entries(raw).filter(([c, r]) => !r[0] && r[2] & 0x1 && !(r[2] & (0x40 | 0x2000 | 0x800000 | 0x4000000 | 0x4000))).slice(0, 39).map(([c, r]) => [Number(c), r[12], 1]);
const mk = (b) => Buffer.from(JSON.stringify({ n: "Ban test", m: [...pool, [pog, "Pot of Greed", 1]], e: [], s: [], ...(b ? { b } : {}) })).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const browser = await chromium.launch();
const errors = [];
const fail = (m) => { console.error("FAIL:", m, errors); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok:", m); };
ok(bans.ocg[String(pog)] === 0 && Object.keys(bans.tcg).length > 50, "the lists are there (Pot of Greed Forbidden in the OCG list)");
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on("pageerror", (e) => errors.push(String(e)));
await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
await page.goto(`${base}/duel/#deck=${mk()}`);
await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready") && window.__duel && window.__duel.banlists, null, { timeout: 60000 });
await page.waitForSelector(".ban-line");
await page.evaluate(() => { const d = document.querySelector("#optBan").closest("details"); if (d) d.open = true; });
const opts = await page.evaluate(() => [...document.querySelectorAll("#optBan option")].map((o) => o.textContent));
ok(opts.join("|") === "The deck's own list|OCG|TCG|Asian-English|No limits", "Duel settings › Banlist offers every list " + opts.join(", "));
const warn = () => page.evaluate(() => ({ line: document.querySelector(".ban-line")?.textContent, warn: document.querySelector(".deck-body .warn, #deckBody .warn, .warn")?.textContent || "" }));
let w = await warn();
ok(/Banlist: OCG/.test(w.line) && /Pot of Greed/.test(w.warn) && /Forbidden in the OCG list/.test(w.warn) && /nothing is taken out/.test(w.warn), "a Forbidden card is told, not removed " + JSON.stringify(w));
ok(await page.evaluate((pog) => window.__duel.deck.main.includes(pog), pog), "the deck still has it");
await page.selectOption("#optBan", "none");
await page.waitForTimeout(200);
w = await warn();
ok(/No limits/.test(w.line) && !/Forbidden/.test(w.warn), "No limits: no banlist problem " + JSON.stringify(w));
ok(await page.evaluate(() => document.querySelector("#rulesSummary").textContent.includes("No limits")), "the settings summary says No limits");
await page.selectOption("#optBan", "tcg");
w = await warn();
ok(/Banlist: TCG/.test(w.line), "TCG chosen " + w.line);
await page.selectOption("#optBan", "deck");
await page.screenshot({ path: `${out}/v87-banlist.png` });
// a KodeX deck built for No limits
await page.goto(`${base}/duel/#deck=${mk("none")}`);
await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready") && window.__duel && window.__duel.banlists, null, { timeout: 60000 });
await page.waitForSelector(".ban-line");
w = await warn();
ok(/No limits/.test(w.line) && /deck's own list|play any card/.test(w.line) && !/Forbidden/.test(w.warn), "a KodeX deck built for No limits uses its own list " + JSON.stringify(w));
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close();
console.log("OK: v87");
