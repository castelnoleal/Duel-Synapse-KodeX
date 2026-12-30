// kodex.meiocg.org/rulebook routes (server/worker.js) with GitHub and the cache replaced by the files in this repo.
// usage: node tests/server/rulebook-route.test.mjs
import { readFileSync } from "node:fs";
const root = new URL("../../", import.meta.url);
globalThis.caches = { open: async () => ({ match: async () => undefined, put: async () => {} }) };
globalThis.fetch = async (u) => {
  const m = String(u).match(/\/contents\/(.+?)\?/);
  if (!m) return new Response("no", { status: 404 });
  try { return new Response(readFileSync(new URL(decodeURIComponent(m[1]), root))); } catch { return new Response("no", { status: 404 }); }
};
const worker = (await import("../../server/worker.js")).default;
const env = { GITHUB_TOKEN: "t" };
const get = (p) => worker.fetch(new Request("https://kodex.meiocg.org" + p), env, { waitUntil() {}, passThroughOnException() {} });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
let r = await get("/rulebook/KD-007"), h = await r.text();
ok(r.status === 200 && /text\/html/.test(r.headers.get("content-type")), "a shared ruling link serves the Rulebook");
ok(h.includes('<meta property="og:title" content="Negate activation">') && h.includes('href="https://kodex.meiocg.org/rulebook/KD-007"'), "with that ruling's title and link for previews");
ok(h.includes("const DB="), "and the whole Rulebook");
r = await get("/rulebook/KD-99999"); h = await r.text();
ok(r.status === 200 && h.includes('content="MEIOCG Perfect Rulebook · KodeX"'), "an unknown ruling keeps the Rulebook's own preview");
r = await get("/rulebook/");
ok(r.status === 200 && (await r.text()).includes("<!--og-->"), "/rulebook/");
r = await get("/rulebook");
ok(r.status === 301 && r.headers.get("location").endsWith("/rulebook/"), "/rulebook redirects to /rulebook/");
r = await get("/data/rulebook.json");
ok(r.status === 200 && (await r.json()).entries.length > 400, "/data/rulebook.json");
r = await get("/og/rulebook.png");
ok(r.status === 200 && r.headers.get("content-type") === "image/png", "the Rulebook's preview picture");
process.exit(fails ? 1 : 0);
