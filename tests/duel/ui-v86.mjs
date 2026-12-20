// Arena v86 (KodeX 10.5.4):
// - the card menu: the card's picture and name on top, an icon on every action, the first action stands out, big
//   touch targets
// - the phase bar says what a tap does on a phone held upright ("End Turn" in full)
// - the chain button says "Chain" above its setting
// - the lobby's deck stats read real lines ("Opens a line going first", the starters with how many cards they need)
// usage: node tests/duel/ui-v86.mjs http://localhost:8787 [outdir]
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
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(String(e)));
await page.route(/(ygoprodeck|fonts\.g)/, (r) => r.abort());
await page.goto(`${base}/duel/#deck=${payload}`);
await page.waitForFunction(() => document.querySelector("#engineDot")?.classList.contains("ready"), null, { timeout: 60000 });
await page.waitForSelector(".deck-sum", { timeout: 30000 });
const sum = await page.evaluate(() => document.querySelector(".deck-sum").innerText);
ok(/Opens a line going first/.test(sum) && /Still opens after Ash Blossom/.test(sum), "the deck stats count hands that really open " + sum.slice(0, 160).replace(/\n/g, " | "));
await page.selectOption("#soloOpp", "smart"); await page.selectOption("#soloOppDeck", "same");
await page.click("#soloStart");
await page.waitForFunction(() => window.__duel.packet && window.__duel.packet.state && window.__duel.packet.prompt, null, { timeout: 60000 });
// my turn, with the End Phase on offer (the AI may go first)
await page.waitForFunction(() => document.querySelector('#phases button.go[data-k="EP"]'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
const ch = await page.evaluate(() => { const b = document.querySelector("#chainBtn"); return { cap: b.querySelector(".cb-l small")?.textContent, val: b.querySelector("#chainBtnT")?.textContent }; });
ok(ch.cap === "Chain" && /ALL|LESS|OFF/.test(ch.val), "the chain button says what it is " + JSON.stringify(ch));
const ep = await page.evaluate(() => { const b = [...document.querySelectorAll("#phases button.go")].find((x) => x.dataset.k === "EP"); return b ? getComputedStyle(b, "::before").content : null; });
ok(ep && /End Turn/.test(ep), "the phase bar says End Turn in full " + ep);
const card = await page.$("#myHand .card");
await card.click();
await page.waitForSelector("#menu:not([hidden])");
const m = await page.evaluate(() => { const m = document.querySelector("#menu"); const bs = [...m.querySelectorAll("button")]; return { art: !!m.querySelector(".menu-title .menu-art"), name: m.querySelector(".menu-title span")?.textContent, icons: bs.every((b) => b.querySelector("svg, i")), pri: bs[0].classList.contains("pri"), h: Math.min(...bs.map((b) => b.getBoundingClientRect().height)), labels: bs.map((b) => b.textContent) }; });
ok(m.art && m.name && m.icons && m.pri && m.h >= 40, "the card menu has the card, icons, a first action that stands out, big buttons " + JSON.stringify(m));
await page.screenshot({ path: `${out}/v86-menu.png` });
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close();
console.log("OK: v86");
