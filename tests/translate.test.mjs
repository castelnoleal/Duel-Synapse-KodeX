// The Worker's /translate with stand-ins for Cloudflare's AI, its cache and the outside services.
import test from "node:test";
import assert from "node:assert/strict";
import { handleTranslate, split, detect, usable, official } from "../server/translate.js";

const JA = "自分はデッキからカードを１枚手札に加えます。";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s });
const store = new Map();
globalThis.caches = { open: async () => ({ match: async (k) => store.get(k.url)?.clone(), put: async (k, v) => void store.set(k.url, v) }) };
const ctx = { waitUntil: (p) => p };
let ipN = 0;
const ask = async (body, env, ip = `10.0.0.${ipN++}`) => { const r = await handleTranslate(new Request("https://x/translate", { method: "POST", headers: { "CF-Connecting-IP": ip }, body: JSON.stringify(body) }), env, ctx, json); return { status: r.status, ...(await r.json()) }; };
const ai = (f) => { const calls = []; return { calls, AI: { run: async (m, i) => { calls.push(m); return f(m, i); } } }; };
const chat = (content, finish_reason = "stop") => ({ choices: [{ message: { content }, finish_reason }] });
test.beforeEach(() => { store.clear(); globalThis.fetch = async () => new Response("", { status: 429 }); });

test("Cloudflare AI translates, and the second time comes from the cache", async () => {
  const env = ai(() => chat("Add 1 card from your Deck to your hand."));
  const a = await ask({ q: JA, source: "ja", target: "en" }, env);
  assert.deepEqual([a.status, a.translatedText, a.provider], [200, "Add 1 card from your Deck to your hand.", "cloudflare-ai"]);
  assert.equal((await ask({ q: JA, source: "ja" }, env)).translatedText, a.translatedText);
  assert.equal(env.calls.length, 1);
});
test("the older answer shape works too", async () => assert.equal((await ask({ q: JA }, ai(() => ({ response: "Add 1 card." })))).translatedText, "Add 1 card."));
test("the daily allowance is used up: the backups translate", async () => {
  globalThis.fetch = async (u) => (String(u).includes("mymemory") ? json({ responseStatus: 200, responseData: { translatedText: "Add a card." } }) : new Response("", { status: 429 }));
  const r = await ask({ q: JA, source: "auto" }, ai(() => { throw new Error("4006: daily free allocation used"); }));
  assert.deepEqual([r.status, r.provider, r.translatedText], [200, "mymemory", "Add a card."]);
});
test("untranslated, cut short or empty answers are not passed on", async () => {
  for (const bad of [chat(JA + JA), chat("Add 1", "length"), chat("")]) assert.equal((await ask({ q: JA }, ai((m) => (m.includes("gemma") ? bad : { translated_text: "" })))).status, 503);
});
test("without the AI binding it still answers", async () => assert.equal((await ask({ q: JA }, {})).status, 503));
test("the requests every KodeX version sends are accepted, others are not", async () => {
  const env = ai(() => chat("Some English text."));
  for (const source of ["auto", "ja", "ko", "zh-CN", "zh-TW", "zh"]) assert.equal((await ask({ q: JA, source }, env)).status, 200, source);
  assert.equal((await ask({ q: JA, target: "fr" }, env)).status, 400);
  assert.equal((await ask({ q: "" }, env)).status, 400);
  assert.equal((await ask({ q: "あ".repeat(6001) }, env)).status, 413);
  assert.equal((await ask({ q: "Already English" }, env)).translatedText, "Already English");
});
test("one visitor can't use up the allowance", async () => {
  const env = ai(() => chat("English text."));
  let last; for (let i = 0; i < 61; i++) last = await ask({ q: JA + i }, env, "9.9.9.9");
  assert.equal(last.status, 429);
  assert.equal((await ask({ q: JA + "x" }, env, "8.8.8.8")).status, 200);
});
test("long texts are cut between sentences and nothing is lost", () => {
  const t = JA.repeat(200), parts = split(t);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1500 && p.endsWith("。")));
  assert.equal(parts.join(""), t);
  assert.deepEqual([detect(JA, "auto"), detect("한국어", "auto"), detect("中文", "zh-cn")], ["ja", "ko", "zh"]);
  assert.equal(usable("You can activate 「Japanese名」.", JA), "You can activate 「Japanese名」.");
});
test("official names are used, unknown ones stay Japanese", async () => {
  assert.equal(official("「強欲で謙虚な壺」と「デストーイ」").text, "「Pot of Duality」と「Frightfur」");
  let sent;
  const env = ai((m, i) => { sent = i.messages[1].content; return chat("You can activate <<N1>>, then <<N2>> and <<N1>> with <<12950>>."); });
  const r = await ask({ q: "「謎の新カードあ」の後に「謎の新カードい」と「謎の新カードあ」と<<12950>>を発動できます。" }, env);
  assert.ok(sent.startsWith("<<N1>>の後に<<N2>>と<<N1>>と<<12950>>"));
  assert.equal(r.translatedText, "You can activate 「謎の新カードあ」, then 「謎の新カードい」 and 「謎の新カードあ」 with <<12950>>.");
  store.clear();
  assert.equal((await ask({ q: "「謎の新カードあ」を発動できます。" }, ai((m) => (m.includes("gemma") ? chat("You can activate Pot of Greed.") : { translated_text: "You can activate it." })))).status, 503);
});
