#!/usr/bin/env node
// Builds server/names.js: Japanese card and archetype names -> official English ones, learned from KodeX's own rulings.
//   node scripts/build_names.mjs
// Cards: the older text of a ruling has the Japanese name where the newer one has the card's number.
// Archetypes: rulings published in both languages, where one quoted Japanese term stands for one quoted English term.
// Only clear cases are kept; a name that isn't here stays Japanese in a translation (server/translate.js).
import fs from "node:fs";
const dir = "data/rulings/cards/", JA = /[\u3040-\u30FF\u4E00-\u9FFF]/;
const index = JSON.parse(fs.readFileSync("indexes/search.json", "utf8"));
const cards = new Map(index.filter((c) => c.konami_id).map((c) => [String(c.konami_id), c.name]));
const votes = { card: new Map(), arch: new Map() }, seen = new Set();
const vote = (m, ja, en) => { const v = m.get(ja) || new Map(); v.set(en, (v.get(en) || 0) + 1); m.set(ja, v); };
const flat = (s) => String(s || "").replace(/\s+/g, "").replace(/[ａ-ｚＡ-Ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

for (const f of fs.readdirSync(dir)) for (const r of JSON.parse(fs.readFileSync(dir + f, "utf8")).records) {
  if (seen.has(r.id)) continue; seen.add(r.id);
  const ja = r.api?.qaData?.ja, en = r.api?.qaData?.en, old = r.history;
  for (const k of ["title", "question", "answer"]) {
    if (ja?.[k] && old?.[k]) {
      // The same sentence, once with names and once with numbers: everything around them must match exactly.
      const a = flat(old[k]).split(/「([^「」]+)」/), b = flat(ja[k]).split(/「((?:<<\d+>>)|[^「」]+)」/);
      if (a.length === b.length && a.every((x, i) => i % 2 || x === b[i])) for (let i = 1; i < a.length; i += 2) { const id = /^<<(\d+)>>$/.exec(b[i]); if (id && cards.has(id[1]) && JA.test(a[i])) vote(votes.card, a[i], cards.get(id[1])); }
    }
    if (ja?.[k] && en?.[k]) {
      const j = new Set([...ja[k].matchAll(/「([^「」<>]{1,24})」/g)].map((m) => m[1]).filter((x) => JA.test(x) && !/[をはが、。]|する/.test(x)));
      const e = new Set([...en[k].matchAll(/"([^"<>]{2,40})"/g)].map((m) => m[1].replace(/[.,]$/, "")));
      if (j.size === 1 && e.size === 1) vote(votes.arch, flat([...j][0]), /トークン$/.test([...j][0]) ? [...e][0].replace(/Tokens$/, "Token") : [...e][0]);
    }
  }
}
const pick = (m, min, share) => { const out = {}; for (const [ja, v] of m) { const total = [...v.values()].reduce((a, b) => a + b), [en, n] = [...v].sort((a, b) => b[1] - a[1])[0]; if (n >= min && n / total >= share) out[ja] = en; } return out; };
const arch = pick(votes.arch, 3, 0.8), card = pick(votes.card, 1, 0.9), names = { ...arch, ...card };
const sorted = Object.fromEntries(Object.entries(names).sort(([a], [b]) => (a < b ? -1 : 1)));
fs.writeFileSync("server/names.js", `// Made by scripts/build_names.mjs: do not edit by hand.\nexport default ${JSON.stringify(sorted, null, 0).replace(/","/g, '",\n"')};\n`);
console.log(`${Object.keys(card).length} cards, ${Object.keys(arch).length} archetypes and other terms`);
if (process.argv.includes("--show")) console.log(Object.entries(arch).map((x) => x.join(" = ")).join("\n"));
