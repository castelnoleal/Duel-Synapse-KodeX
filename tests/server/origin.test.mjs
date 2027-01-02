// server/worker.js reads repository files from the public copy (raw.githubusercontent.com) first, so rulings and
// other files don't use up the token's GitHub API allowance; the API is used only when the public copy fails.
// usage: node tests/server/origin.test.mjs
import { readFileSync } from "node:fs";
const root = new URL("../../", import.meta.url);
let api = 0, raw = 0, rawDown = false;
globalThis.caches = { open: async () => ({ match: async () => undefined, put: async () => {} }) };
globalThis.fetch = async (u) => {
  u = String(u);
  let m = u.match(/^https:\/\/raw\.githubusercontent\.com\/castelnoleal\/Duel-Synapse-KodeX\/main\/(.+)$/);
  if (m) { raw++; if (rawDown) return new Response("rate limited", { status: 429 }); try { return new Response(readFileSync(new URL(m[1], root))); } catch { return new Response("404", { status: 404 }); } }
  m = u.match(/\/contents\/(.+?)\?/);
  if (m) { api++; try { return new Response(readFileSync(new URL(decodeURIComponent(m[1]), root))); } catch { return new Response("no", { status: 404 }); } }
  return new Response("no", { status: 404 });
};
const worker = (await import("../../server/worker.js")).default;
const get = (p) => worker.fetch(new Request("https://kodex.meiocg.org" + p), { GITHUB_TOKEN: "t" }, { waitUntil() {}, passThroughOnException() {} });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
let r = await get("/data/rulings/cards/12950.json"), j = await r.json();
ok(r.status === 200 && j.records.length > 10 && raw === 1 && api === 0, "a ruling comes from the public copy, not the API");
ok(/json/.test(r.headers.get("content-type")) && r.headers.get("access-control-allow-origin") === "*", "as JSON the app can read");
rawDown = true;
r = await get("/data/rulings/cards/12950.json"); j = await r.json();
ok(r.status === 200 && j.records.length > 10 && api === 1, "when the public copy fails, the API with the token");
rawDown = false;
r = await get("/data/rulebook.json");
ok(r.status === 200 && (await r.json()).entries.length > 400, "other files too");
r = await get("/data/rulings/cards/999999999.json");
ok(r.status === 404, "a card with no rulings file is 404 (the app then says it has no rulings), not 503");
process.exit(fails ? 1 : 0);
