#!/usr/bin/env node
// Builds live/meta.json: the decks topping OCG and TCG tournaments now, with what each one relies on, so KodeX can
// rate any deck's matchups against them. Runs every day in GitHub Actions (.github/workflows/build-meta.yml), so
// KodeX never needs an update for a new format: the list follows the tournaments by itself.
//   node scripts/build_meta.mjs                  fetch from YGOPRODeck's tournament deck lists
//   node scripts/build_meta.mjs --input x.json   use saved lists instead ({ ocg: [decks], tcg: [decks] })
// Card text comes from data/cards.min.json; the numbers come from duel/deckstats.js (the same code KodeX runs).
// Created by Castel Noleal, creator of MEIOCG. A project of Meta Insider OCG since 2023.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import DeckStats from "../duel/deckstats.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const FORMATS = { ocg: "Tournament Meta Decks OCG", tcg: "Tournament Meta Decks" };
const API = "https://ygoprodeck.com/api/decks/getDecks.php";
const PAGES = Number(arg("--pages", 12)), MAX_WEEKS = Number(arg("--weeks", 10));

const raw = JSON.parse(fs.readFileSync(path.join(root, "data/cards.min.json"), "utf8"));
const list = Array.isArray(raw) ? raw : raw.data;
const byId = new Map();
for (const c of list) { byId.set(String(c.id), c); for (const im of parseList(c.card_images)) if (im && im.id) byId.set(String(im.id), c); }
function parseList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v !== "string") return [];
  try { return JSON.parse(v); } catch { try { return JSON.parse(v.replace(/'/g, '"')); } catch { return []; } }
}
const card = (id) => byId.get(String(id));
const conv = (c) => DeckStats.fromKodex({ id: c.id, name: c.name, type: c.type, race: c.race, attribute: c.attribute, level: c.level || c.linkval || 0, atk: c.atk, def: c.def, desc: c.desc, archetype: c.archetype });
const isExtra = (c) => /fusion|synchro|xyz|link/i.test(c.type || "");
const weeksAgo = (s) => { const m = /(\d+|an?|one)\s+(minute|hour|day|week|month|year)/i.exec(String(s || "")); if (!m) return 0; const n = /^\d+$/.test(m[1]) ? +m[1] : 1; return n * { minute: 0, hour: 0, day: 1 / 7, week: 1, month: 4.35, year: 52 }[m[2].toLowerCase()]; };
const PLACE_W = (p) => { p = String(p || "").toLowerCase(); return /winner|1st|champion/.test(p) ? 3 : /runner|2nd|finalist/.test(p) ? 2.5 : /top 4|3rd|4th|semi/.test(p) ? 2 : /top 8/.test(p) ? 1.5 : 1; };
const STAPLE = new Set(Object.values(DeckStats.HT).flat().concat(["Pot of Prosperity", "Pot of Extravagance", "Pot of Desires", "Upstart Goblin", "Small World", "Foolish Burial", "Monster Reborn", "Book of Moon", "Cosmic Cyclone", "Mystical Space Typhoon"]));

async function fetchFormat(fmt) {
  const out = [];
  for (let p = 0; p < PAGES; p++) {
    const url = `${API}?format=${encodeURIComponent(fmt)}&offset=${p * 20}&limit=20`;
    let rows = null;
    for (let tries = 0; tries < 3 && !rows; tries++) {
      try {
        const r = await fetch(url, { headers: { "User-Agent": "KodeX meta builder (kodex.meiocg.org)" } });
        if (r.ok) rows = await r.json();
      } catch { /* try again */ }
      if (!rows) await new Promise((res) => setTimeout(res, 1500 * (tries + 1)));
    }
    if (!Array.isArray(rows) || !rows.length) break;
    out.push(...rows);
    if (rows.some((d) => weeksAgo(d.submit_date) > MAX_WEEKS)) break;
    await new Promise((res) => setTimeout(res, 400));
  }
  return out.filter((d) => weeksAgo(d.submit_date) <= MAX_WEEKS);
}

function build(decks) {
  const groups = new Map();
  for (const d of decks) {
    const main = parseList(d.main_deck).map(String), extra = parseList(d.extra_deck).map(String);
    if (main.length < 40) continue;
    const cards = main.map(card).filter(Boolean);
    // the deck's engine: the archetypes it plays most (staples don't count)
    const arch = {};
    for (const c of cards) if (c.archetype && !STAPLE.has(c.name)) arch[c.archetype] = (arch[c.archetype] || 0) + 1;
    const top = Object.entries(arch).sort((a, b) => b[1] - a[1]).filter((x) => x[1] >= 5).slice(0, 2).map((x) => x[0]).sort();
    const key = top.length ? top.join(" + ") : String(d.deck_name || "Other").trim();
    const g = groups.get(key) || { key, names: {}, decks: [], weight: 0 };
    g.names[d.deck_name] = (g.names[d.deck_name] || 0) + 1;
    g.decks.push({ main, extra, w: PLACE_W(d.tournamentPlacement), place: d.tournamentPlacement || "", event: d.tournamentName || "", when: d.submit_date || "", weeks: weeksAgo(d.submit_date), players: d.tournamentPlayerCount || 0 });
    g.weight += PLACE_W(d.tournamentPlacement);
    groups.set(key, g);
  }
  const total = [...groups.values()].reduce((t, g) => t + g.weight, 0) || 1;
  const out = [];
  for (const g of [...groups.values()].sort((a, b) => b.weight - a.weight).slice(0, 16)) {
    // the list to rate: the best-placed recent one
    const rep = g.decks.slice().sort((a, b) => b.w - a.w || a.weeks - b.weeks)[0];
    const main = rep.main.map(card).filter(Boolean), extra = rep.extra.map(card).filter(Boolean);
    let tr = null;
    // cards too new for the card list: shown, but not rated until the list has them
    if (main.length < rep.main.length * 0.9) tr = null;
    else try {
      const A = DeckStats.analyze(main.filter((c) => !isExtra(c)).map(conv), [...main.filter(isExtra), ...extra].map(conv), { trials: 6000 });
      tr = DeckStats.traits(A, main.map((c) => c.name));
    } catch (e) { console.warn("Could not rate", g.key, e.message); }
    // the cards most of these decks play (for recognising a deck as this one)
    const freq = {};
    for (const d of g.decks) for (const id of new Set(d.main)) freq[id] = (freq[id] || 0) + 1;
    const core = Object.entries(freq).filter(([id, n]) => n >= Math.max(1, g.decks.length * 0.6) && card(id) && !STAPLE.has(card(id).name)).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([id]) => Number(card(id).id));
    const name = Object.entries(g.names).sort((a, b) => b[1] - a[1])[0][0];
    out.push({
      name, key: g.key, share: Math.round((g.weight / total) * 1000) / 10, decks: g.decks.length,
      wins: g.decks.filter((d) => d.w >= 3).length, tops: g.decks.filter((d) => d.w >= 2).length,
      best: g.decks.slice().sort((a, b) => b.w - a.w)[0].place, last: g.decks.slice().sort((a, b) => a.weeks - b.weeks)[0].when,
      events: [...new Set(g.decks.map((d) => d.event).filter(Boolean))].slice(0, 4),
      core, cover: core[0] || Number(main[0] && main[0].id) || 0, traits: tr,
    });
  }
  // the same deck name twice (two engines that both go by it): one row, the bigger one rated
  const byName = new Map();
  for (const o of out) {
    const k = o.name.toLowerCase().split(/\s+/).sort().join(" ");
    const a = byName.get(k);
    if (!a) { byName.set(k, o); continue; }
    a.share = Math.round((a.share + o.share) * 10) / 10; a.decks += o.decks; a.wins += o.wins; a.tops += o.tops;
    a.events = [...new Set([...a.events, ...o.events])].slice(0, 4);
    if (!a.traits && o.traits) a.traits = o.traits;
  }
  return [...byName.values()].sort((a, b) => b.share - a.share);
}

const input = arg("--input", "");
const src = input ? JSON.parse(fs.readFileSync(input, "utf8")) : {};
const result = { v: 1, updated: new Date().toISOString(), source: "YGOPRODeck tournament deck lists", weeks: MAX_WEEKS, formats: {} };
for (const [k, fmt] of Object.entries(FORMATS)) {
  const decks = input ? src[k] || [] : await fetchFormat(fmt);
  console.log(`${k}: ${decks.length} tournament decks`);
  result.formats[k] = build(decks);
  console.log(`${k}: ${result.formats[k].length} decks rated: ${result.formats[k].slice(0, 6).map((x) => `${x.name} ${x.share}%`).join(", ")}`);
}
const outFile = path.resolve(root, arg("--out", "live/meta.json"));
const old = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : null;
// Never replace a good list with an empty one (the site was down): keep the last one
for (const k of Object.keys(FORMATS)) if (!result.formats[k].length && old && old.formats && old.formats[k] && old.formats[k].length) { result.formats[k] = old.formats[k]; console.log(`${k}: kept the last list`); }
if (!Object.values(result.formats).some((l) => l.length)) { console.error("No tournament decks: nothing written"); process.exit(old ? 0 : 1); }
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(result) + "\n");
console.log("wrote", path.relative(root, outFile), fs.statSync(outFile).size, "bytes");
