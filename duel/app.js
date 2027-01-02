// Duel Synapse Arena — browser client.
// Modes: solo playtest (engine in a Web Worker), online host (engine in the host's worker,
// relayed through the Worker's Durable Object), online guest and spectator.
import { SITE, BUNDLED } from "./site.js";
import { CardDB, attributeName, raceName } from "./engine/data.js";
import * as C from "./engine/constants.js";
import { isDeclarable, placesFromMask, sumValid } from "./engine/rules.js";
import { parseAny, resolveDeck, deckProblems, decodeKodex, encodeKodex, toYdk, BAN_NAMES } from "./deck.js";
import { Room, newRoomCode } from "./net.js";
import { Learning } from "./learning.js";
import * as Sound from "./audio.js";
import { rulingsFor } from "./rulings.js";
import { runFinisher, zoneStrike, STYLES } from "./finisher.js";
import { entrance, attack, ENTRANCES, ATTACKS } from "./moves.js";
import { summonFx } from "./summonfx.js";
import { staple, isStaple, stapleMs, setStaplePace, finale, ace, SHOWS, pickShow, normShow, SHOW_MIN, SHOW_MAX } from "./cardfx.js";
import { cleanProfile, avatarHTML, cardHTML } from "./profile.js";
import { breakProfile, comeback } from "./ending.js";
import { Clip, canRecord } from "./video.js";
import { playFx, playOpening, OPENING_MS } from "./cbfx.js";
import { cleanCombo, comboPackets, lineText, replayTurns, comboFromReplay } from "./combo.js";
import DeckStats from "./deckstats.js";
import { LocalRoom, qrSvg, canScan, scanCode } from "./local.js";
import { Coach, BEGINNER, OPENING } from "./tutorial.js";

const M = C.MSG;
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const BASE = new URL("./", import.meta.url).href;
const OWN_HOST = location.hostname === "kodex.meiocg.org" || BUNDLED;
const FILLER = 15025844; // Mystical Elf: vanilla filler for the dummy opponent

const S = {
  db: null, deck: null, decks: [], testHand: new Set(),
  worker: null, workerReady: null, mode: null, team: 0, packet: null, packets: {}, control: "one",
  room: null, guest: null, specs: 0, hostTeam: 0, lastResult: null,
  sel: null, menuFor: null, chainSkip: false, log: [], chat: [], prevLP: [null, null], fullLog: [],
};

// ---------------------------------------------------------------------------
// Utilities
function fxLeftSafe() { try { return fxLeft(); } catch { return 0; } }
function toast(text, ms = 2600) {
  // a notice waits until the screen is free (an Ace showdown, a chain link, a staple moment…), then shows
  if (document.body.classList.contains("ace-on") || fxLeftSafe() > 80) { const w = fxLeftSafe(); clearTimeout(toast.later); toast.later = setTimeout(() => toast(text, ms), Math.max(300, Math.min(w + 60, 15000))); return; }
  const t = $("#toast");
  t.textContent = text; t.classList.add("on");
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("on"), ms);
}
function imgUrl(code) { return OWN_HOST ? `${SITE}/img/${code}.jpg` : `https://images.ygoprodeck.com/images/cards_small/${code}.jpg`; }
/** A designed stand-in for a card whose art couldn't be loaded: the card's frame colour, its name and type. */
function cardStandIn(code) {
  const c = S.db && S.db.get(code), t = c ? c.type : 0;
  const kind = !c ? "x" : t & C.TYPE.SPELL ? "spell" : t & C.TYPE.TRAP ? "trap" : t & C.TYPE.LINK ? "link" : t & C.TYPE.XYZ ? "xyz" : t & C.TYPE.SYNCHRO ? "synchro" : t & C.TYPE.FUSION ? "fusion" : t & C.TYPE.RITUAL ? "ritual" : t & C.TYPE.EFFECT ? "effect" : "normal";
  const sp = el("span", "nm stand " + kind);
  sp.append(el("b", null, S.db ? S.db.name(code) : String(code)));
  if (c) sp.append(el("i", null, t & C.TYPE.MONSTER ? `${c.atk < 0 ? "?" : c.atk} / ${t & C.TYPE.LINK ? "L" + (c.level & 0xff) : c.def < 0 ? "?" : c.def}` : t & C.TYPE.SPELL ? "Spell" : "Trap"));
  return sp;
}
// Card art: each card's picture is looked up once and remembered (a redraw never reloads or flickers), at most a few
// at a time (bursts made the art host refuse pictures), trying the other sizes and the card's main art before
// settling on a designed stand-in, which is tried again later.
const ART = new Map();          // code -> { url } | { fail: time } | { wait: [callbacks] }
const artQueue = []; let artBusy = 0;
// Pictures saved on the phone by the KodeX app (its offline card database): used first, no internet needed.
const LOCAL_PICS = { base: "", ids: new Set() };
function localPic(code) { return LOCAL_PICS.base && LOCAL_PICS.ids.has(Number(code)) ? LOCAL_PICS.base + Number(code) + ".jpg" : ""; }
function artSources(code) {
  const c = S.db && S.db.get(code);
  const local = [localPic(code), c && c.alias && Math.abs(c.alias - code) < 20 ? localPic(c.alias) : ""].filter(Boolean);
  const t = [...local, imgUrl(code), `https://images.ygoprodeck.com/images/cards_small/${code}.jpg`, `https://images.ygoprodeck.com/images/cards/${code}.jpg`];
  if (c && c.alias && Math.abs(c.alias - code) < 20) t.push(imgUrl(c.alias), `https://images.ygoprodeck.com/images/cards/${c.alias}.jpg`);
  return [...new Set(t)];
}
function artPump() {
  while (artBusy < 4 && artQueue.length) {
    const code = artQueue.shift(), rec = ART.get(code);
    artBusy++;
    const src = artSources(code);
    let n = 0;
    const probe = new Image(); probe.referrerPolicy = "no-referrer"; probe.decoding = "async";
    const done = (url) => { artBusy--; const w = rec.wait; ART.set(code, url ? { url } : { fail: Date.now() }); for (const f of w) f(url); artPump(); };
    probe.onload = () => done(probe.src);
    probe.onerror = () => { n++; if (n < src.length) setTimeout(() => { probe.src = src[n]; }, n === 1 ? 600 : 120); else done(null); };
    probe.src = src[0];
  }
}
/** The art already found for a card, or the first place to look for it. */
function artUrl(code) { const r = ART.get(Number(code)); return r && r.url ? r.url : imgUrl(code); }
function artFor(code, cb) {
  const r = ART.get(code);
  if (r && r.url) { cb(r.url); return; }
  if (r && r.fail && Date.now() - r.fail < 20000) { cb(null); return; }
  if (r && r.wait) { r.wait.push(cb); return; }
  ART.set(code, { wait: [cb] }); artQueue.push(code); artPump();
}
function cardImg(code, alt = "") {
  code = Number(code);
  const known = ART.get(code);
  if (known && known.fail && Date.now() - known.fail < 20000) { const ph = cardStandIn(code); setTimeout(() => artFor(code, (u) => { if (u && ph.isConnected) { const i = new Image(); i.alt = alt; i.decoding = "async"; i.referrerPolicy = "no-referrer"; i.src = u; if (ph.className) i.className = ph.className.replace(/\b(nm|stand|spell|trap|effect|normal|fusion|synchro|xyz|link|ritual|x)\b/g, "").trim(); ph.replaceWith(i); } }), 20500); return ph; }
  const i = new Image();
  i.alt = alt; i.decoding = "async"; i.referrerPolicy = "no-referrer";
  if (known && known.url) { i.decoding = "sync"; i.src = known.url; return i; }
  i.classList.add("art-wait");
  i.src = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";   // blank while the art loads (no broken-picture icon)
  artFor(code, (url) => {
    i.classList.remove("art-wait");
    if (url) { i.decoding = "sync"; i.src = url; return; }
    const ph = cardStandIn(code);
    if (i.className) ph.classList.add(...i.classList);
    if (i.isConnected) i.replaceWith(ph); else i.dataset.stand = "1";
  });
  return i;
}
const name = (code) => (code ? S.db.name(code) : "a face-down card");
const playerName = (t) => (S.packet && S.packet.names ? S.packet.names[t] : `Player ${t + 1}`);
const LOCNAME = { [C.LOCATION_DECK]: "Deck", [C.LOCATION_HAND]: "hand", [C.LOCATION_MZONE]: "Monster Zone", [C.LOCATION_SZONE]: "Spell & Trap Zone",
  [C.LOCATION_GRAVE]: "GY", [C.LOCATION_REMOVED]: "banishment", [C.LOCATION_EXTRA]: "Extra Deck", [C.LOCATION_OVERLAY]: "Xyz materials" };
const whose = (t) => (t === S.team ? "Your" : `${playerName(t)}'s`);
const where = (c) => `${whose(c.controller)} ${LOCNAME[c.location] || "field"}`;
const key = (con, loc, seq) => `${con}:${loc}:${seq}`;
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
function load(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

// ---------------------------------------------------------------------------
// Boot
async function boot() {
  $("#nameInput").value = load("duel:name", "") || "";
  $("#nameInput").addEventListener("change", () => save("duel:name", $("#nameInput").value.trim()));
  $("#aiShare").checked = Learning.share;
  $("#aiShare").addEventListener("change", (e) => { Learning.share = e.target.checked; if (e.target.checked) Learning.flush(); });
  const opts = load("duel:opts", null);
  if (opts) { $("#optRule").value = opts.rule; $("#optLP").value = opts.lp; $("#optHand").value = opts.start; $("#optDraw").value = opts.draw; }
  $("#optBan").value = BAN_NAMES[load("duel:ban", "deck")] || load("duel:ban", "deck") === "deck" ? load("duel:ban", "deck") : "deck";
  $("#optBan").addEventListener("change", () => { save("duel:ban", $("#optBan").value); renderDeck(); if (S.mode === "host") { sendLobby(); showGuest(); } });
  // the three lists, by card code (rebuilt with KodeX's card index)
  fetch("data/banlists.json").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.ocg) { S.banlists = j; try { renderDeck(); } catch (e) { /* no deck yet */ } } }).catch(() => {});
  for (const id of ["#optRule", "#optLP", "#optHand", "#optDraw"]) $(id).addEventListener("change", () => { save("duel:opts", options()); rulesSummary(); });
  rulesSummary();
  // chain prompts: always ask, only when it matters (a card or effect that needs a decision, not every open window), or never
  S.chainMode = load("duel:chainmode", load("duel:chainskip", false) ? "off" : "all");
  if (!CHAIN_MODES[S.chainMode]) S.chainMode = "all";
  setChainMode(S.chainMode, true);
  $("#chainMode").addEventListener("change", (e) => setChainMode(e.target.value));
  $("#chainBtn").addEventListener("click", (e) => { e.stopPropagation(); const k = Object.keys(CHAIN_MODES); setChainMode(k[(k.indexOf(S.chainMode) + 1) % k.length]); toast(CHAIN_MODES[S.chainMode][2]); });
  const sp = Sound.getPrefs();
  $("#musicOn").checked = sp.music; $("#sfxOn").checked = sp.sfx;
  $("#musicOn").addEventListener("change", (e) => Sound.setPref("music", e.target.checked));
  $("#sfxOn").addEventListener("change", (e) => Sound.setPref("sfx", e.target.checked));
  bindLobby();
  bindTable();

  const status = $("#engineStatus");
  try {
    const [cards, strings] = await Promise.all([fetch(BASE + "data/cards.json").then((r) => r.json()), fetch(BASE + "data/strings.json").then((r) => r.json())]);
    S.db = new CardDB(cards, strings);
  } catch (e) {
    status.textContent = "Card data unavailable";
    $("#engineDot").className = "dot fail";
    return;
  }
  S.decks = load("duel:decks", []);
  const hash = new URLSearchParams(location.hash.slice(1));
  let fromLink = null;
  try {
    if (hash.get("deck")) fromLink = decodeKodex(hash.get("deck"));
    else if (location.hash.length > 30 && !hash.get("join") && !hash.get("watch") && !hash.get("combo")) fromLink = decodeKodex(location.hash.slice(1));
  } catch (e) { toast("That deck link could not be read."); }
  if (hash.get("combo")) comboFromLink(hash.get("combo"));
  if (S.pendingCombo) { const pc = S.pendingCombo; S.pendingCombo = null; watchCombo(pc.raw, { keep: pc.keep }); }
  if (fromLink) useDeck(fromLink, true);
  else if (S.decks.length) selectDeck(load("duel:current", 0));
  renderSaved();

  startWorker().then((v) => { status.textContent = "Duel Synapse Server Ready"; $("#engineDot").className = "dot ready"; refreshButtons(); if (hash.has("tutorial") || S.tutPending) startTutorial(); })
    .catch((e) => { console.error(e); status.textContent = "Duel Synapse Server unavailable"; $("#engineDot").className = "dot fail"; });

  applyRoomHash(hash);
  window.addEventListener("hashchange", () => {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get("deck")) { try { useDeck(decodeKodex(h.get("deck")), true); } catch (e) { toast("That deck link could not be read."); } }
    if (h.get("combo")) comboFromLink(h.get("combo"));
    if (h.has("tutorial")) startTutorial();
    applyRoomHash(h);
  });
  refreshButtons();
}
function applyRoomHash(hash) {
  if (!$("#table").hidden) return;
  if (hash.get("join")) { setMode("join"); $("#joinCode").value = hash.get("join").toUpperCase(); }
  if (hash.get("watch")) watch(hash.get("watch").toUpperCase());
}

function startWorker() {
  if (S.workerReady) return S.workerReady;
  S.worker = new Worker(new URL("./host-worker.js", import.meta.url), { type: "module" });
  S.workerReady = new Promise((resolve, reject) => {
    S.worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.t === "ready") resolve(m.version);
      else if (m.t === "fatal") { reject(new Error(m.error)); toast("Engine error: " + m.error.split("\n")[0], 6000); console.error(m.error); }
      else onWorker(m);
    };
    S.worker.onerror = (e) => reject(new Error(e.message || "worker failed"));
  });
  S.worker.postMessage({ cmd: "init", base: BASE });
  return S.workerReady;
}

/**
 * The banlist duels are checked against: the one chosen in Duel settings, the deck's own list (the one it was built
 * for in KodeX; OCG otherwise), or No limits. A guest follows the host's room. Decks are never changed by it: what
 * breaks the list is only told, before the duel.
 */
function banKey() {
  if (S.mode === "guest" && S.roomBan) return S.roomBan;
  const v = $("#optBan") ? $("#optBan").value : "deck";
  return v === "deck" ? (S.deck && S.deck.ban) || "ocg" : v;
}
const banFor = (key) => ({ key, map: key === "none" ? null : (S.banlists && S.banlists[key]) || null });
function options() {
  return { rule: Number($("#optRule").value), lp: Math.max(100, Number($("#optLP").value) || 8000), ban: banKey(),
    // practising a combo: the opening hand is exactly the combo's hand (a 2-card combo starts with 2 cards)
    start: S.practiceHand && S.testHand.size === S.practiceHand ? S.practiceHand : Math.max(0, Number($("#optHand").value) || 0), draw: Math.max(0, Number($("#optDraw").value) || 0) };
}
function rulesSummary() { const o = options(); $("#rulesSummary").textContent = `MR${o.rule} · ${o.lp} LP · ${BAN_NAMES[o.ban] || "OCG"}`; }

// ---------------------------------------------------------------------------
// Decks
function useDeck(raw, remember) {
  const d = resolveDeck(raw, S.db);
  if (!d.main.length && !d.extra.length) { toast("That deck has no cards the engine knows."); return; }
  S.deck = d;
  if (remember) {
    const i = S.decks.findIndex((x) => x.name === d.name);
    const entry = { name: d.name, main: d.main, extra: d.extra, side: d.side, ban: d.ban };
    if (i >= 0) S.decks[i] = entry; else S.decks.unshift(entry);
    S.decks = S.decks.slice(0, 30);
    save("duel:decks", S.decks);
    save("duel:current", S.decks.findIndex((x) => x.name === d.name));
    renderSaved();
  }
  S.testHand.clear();
  renderDeck();
  refreshButtons();
  deckLearning();
}
function selectDeck(i) {
  const d = S.decks[i] || S.decks[0];
  if (!d) return;
  // a deck saved before the Extra Deck check, or synced while the card data was loading: Extra Deck monsters go back to the Extra Deck
  if (S.db) { const all = [...d.main, ...(d.extra || [])]; d.main = all.filter((n) => !S.db.isExtra(n)); d.extra = all.filter((n) => S.db.isExtra(n)).slice(0, 15); }
  S.deck = { ...d, missing: [] };
  save("duel:current", S.decks.indexOf(d));
  S.testHand.clear();
  renderDeck();
  refreshButtons();
  deckLearning();
}
// Synapse AI learning for the current deck: shared lines from other players, practice games, and a status line.
function deckCodes(d) { return d ? [...d.main, ...d.extra] : []; }
function aiNote() {
  const n = S.deck ? Learning.linesFor(deckCodes(S.deck)) : 0;
  $("#aiNote").textContent = !S.deck ? "" : Learning.trainer ? `Synapse AI is practicing with this deck… it already knows ${n} line${n === 1 ? "" : "s"} for it.`
    : n ? `Synapse AI knows ${n} line${n === 1 ? "" : "s"} for this deck from your games, other players and practice.` : "Synapse AI learns this deck as you play it.";
}
async function deckLearning() {
  if (!S.deck) return;
  const d = S.deck;
  aiNote();
  await Learning.fetchShared(deckCodes(d));
  if (S.deck !== d) return;
  aiNote();
  // Practice once the engine is up (it may still be loading when a deck arrives from a link).
  (S.workerReady || startWorker()).then(() => setTimeout(() => { if (S.deck === d && $("#table").hidden) { Learning.practice(d, BASE, () => aiNote()); aiNote(); } }, 3000)).catch(() => {});
}
function renderSaved() {
  const s = $("#savedDecks");
  s.replaceChildren();
  s.hidden = !S.decks.length;
  S.decks.forEach((d, i) => { const o = el("option", null, d.name); o.value = i; if (S.deck && d.name === S.deck.name) o.selected = true; s.append(o); });
  // The AI can play any saved deck, not only a mirror.
  const od = $("#soloOppDeck"), was = od.value;
  od.querySelectorAll("option[data-deck]").forEach((o) => o.remove());
  S.decks.forEach((d, i) => { if (!d.main || d.main.length < 20) return; const o = el("option", null, `Deck: ${d.name}`); o.value = "deck:" + i; o.dataset.deck = "1"; od.append(o); });
  if ([...od.options].some((o) => o.value === was)) od.value = was;
}
/** Exact odds for the deck in the lobby (the same numbers KodeX shows): ratings, then the key chances. */
let atkPool = null;
function deckSummary(d) {
  const box = el("div", "deck-sum");
  try {
    if (!atkPool) { atkPool = []; for (const k of Object.keys(S.db.raw)) { const c = S.db.get(k); if (c && c.type & C.TYPE.MONSTER && !(c.type & C.TYPE.TOKEN) && c.atk >= 0) atkPool.push(c.atk); } atkPool.sort((a, b) => a - b); }
    const conv = (code) => DeckStats.fromEngine(S.db.get(code) || { code }, C);
    const A = DeckStats.analyze(d.main.map(conv), d.extra.map(conv), { atkPool });
    const rows = el("div", "ds-mini");
    for (const r of A.rating) {
      const row = el("div", "ds-mr"); row.title = r.why;
      const bar = el("i"); const fill = el("b"); fill.style.width = r.v + "%"; bar.append(fill);
      row.append(el("span", null, r.label), bar, el("em", null, r.v + "%"), el("small", null, r.word));
      rows.append(row);
    }
    const keys = el("div", "ds-mk");
    for (const [l, v] of [["Opens a line going first", A.first.starter], ["Still opens after Ash Blossom", A.first.throughAsh], ["Hand trap going second", A.second.interact], ["Brick going first", A.first.brick]]) {
      const k = el("div"); k.append(el("b", null, (v * 100).toFixed(1) + "%"), el("small", null, l)); keys.append(k);
    }
    const roles = el("p", "ds-mroles", A.ROLE_ORDER.filter((r) => A.roles[r]).map((r) => `${A.ROLE_NAME[r]} ${A.roles[r]}`).join(" · "));
    box.append(el("h4", null, "Deck stats"), rows, keys, roles);
    if (A.lineCards && A.lineCards.length) box.append(el("p", "ds-mroles", "Starters: " + A.lineCards.slice(0, 6).map((x) => `${x.name} (${x.cls})`).join(" · ")));
    if (A.weak.length) box.append(el("p", "ds-mweak", "Weak to: " + A.weak.map((w) => w.t).join("; ")));
  } catch (e) { box.append(el("p", "ds-mroles", "Stats are not available for this deck.")); }
  return box;
}
function renderDeck() {
  const b = $("#deckBody");
  b.replaceChildren();
  const d = S.deck;
  if (!d) return;
  const head = el("div", "deck-title");
  head.append(el("h3", null, d.name));
  const stats = el("div", "deck-stats");
  for (const [k, v] of [["Main", d.main.length], ["Extra", d.extra.length], ["Side", (d.side || []).length]]) {
    if (k === "Side" && !v) continue;
    const sp = el("span"); sp.append(el("b", null, String(v)), " " + k); stats.append(sp);
  }
  head.append(stats);
  b.append(head);
  const bk = banKey();
  const probs = deckProblems(d, S.db, banFor(bk));
  if (d.missing && d.missing.length) probs.unshift(`Not found in the engine's card list (left out): ${d.missing.slice(0, 6).join(", ")}${d.missing.length > 6 ? "…" : ""}`);
  const bl = el("p", "ban-line"); bl.append(el("span", null, "Banlist: "), el("b", null, BAN_NAMES[bk] || "OCG"), el("small", null, S.mode === "guest" && S.roomBan ? " (the host's room)" : bk === "none" ? " · play any card" : $("#optBan").value === "deck" ? " · the deck's own list" : "")); b.append(bl);
  rulesSummary();
  if (probs.length) {
    const w = el("div", "warn", bk === "none" ? "Not tournament-legal — fine for playtesting." : `Not legal in the ${BAN_NAMES[bk]} list — you can still duel with it; nothing is taken out.`);
    const ul = el("ul"); probs.slice(0, 6).forEach((p) => ul.append(el("li", null, p))); w.append(ul); b.append(w);
  }
  // the deck's numbers first; the card list stays folded until asked for
  b.append(deckSummary(d));
  const showBtn = el("button", "btn ghost deck-show", S.showDeckCards ? "Hide the cards" : "Show the cards");
  showBtn.type = "button"; showBtn.setAttribute("aria-expanded", String(!!S.showDeckCards));
  const cardsBox = el("div", "deck-cards"); cardsBox.hidden = !S.showDeckCards;
  showBtn.onclick = () => { S.showDeckCards = !S.showDeckCards; cardsBox.hidden = !S.showDeckCards; showBtn.textContent = S.showDeckCards ? "Hide the cards" : "Show the cards"; showBtn.setAttribute("aria-expanded", String(S.showDeckCards)); };
  b.append(showBtn, cardsBox);
  for (const [label, list] of [["Main Deck", d.main], ["Extra Deck", d.extra], ["Side Deck", d.side || []]]) {
    if (!list.length) continue;
    const sec = el("div", "deck-section"); sec.append(el("span", null, label), el("span", null, String(list.length))); cardsBox.append(sec);
    const g = el("div", "deck-grid");
    list.forEach((code, i) => {
      const x = el("button", "deck-card"); x.type = "button"; x.setAttribute("aria-label", S.db.name(code));
      x.style.setProperty("--i", String(Math.min(i, 40)));
      x.append(cardImg(code, S.db.name(code)));
      peekable(x, code);
      g.append(x);
    });
    cardsBox.append(g);
  }
  const th = $("#testHand");
  th.replaceChildren();
  $("#testHandCount").textContent = "";
  [...new Set(d.main)].forEach((code) => {
    const btn = el("button"); btn.type = "button"; btn.setAttribute("aria-label", S.db.name(code));
    btn.setAttribute("aria-pressed", "false"); btn.append(cardImg(code, S.db.name(code)));
    peekable(btn, code, { click: false });
    btn.onclick = () => {
      const count = [...S.testHand].length;
      if (S.testHand.has(code)) S.testHand.delete(code);
      else if (count < 10) S.testHand.add(code);
      btn.setAttribute("aria-pressed", String(S.testHand.has(code)));
      $("#testHandCount").textContent = S.testHand.size ? `${S.testHand.size} chosen` : "";
      ptSummary();
    };
    th.append(btn);
  });
}

// ---------------------------------------------------------------------------
// Lobby
function myName() { return ($("#nameInput").value.trim() || "Duelist").slice(0, 24); }
function refreshButtons() {
  const ready = !!(S.deck && S.db && S.worker);
  $("#soloStart").disabled = !ready;
  $("#hostOpen").disabled = !ready;
  $("#joinBtn").disabled = !(S.deck && S.db);
  $("#nearbyHost").disabled = !ready;
  $("#nearbyJoin").disabled = !(S.deck && S.db);
}

function setMode(m) {
  document.querySelectorAll(".seg [data-mode]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === m)));
  document.querySelectorAll(".pane[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== m; });
}
function bindLobby() {
  document.querySelectorAll(".seg [data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll("#firstChips button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#firstChips button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    $("#soloFirst").value = b.dataset.v;
  }));
  $("#savedDecks").addEventListener("change", (e) => selectDeck(Number(e.target.value)));
  $("#peekClose").addEventListener("click", () => $("#peek").close());
  $("#peek").addEventListener("click", (e) => { if (e.target === $("#peek")) $("#peek").close(); });
  addEventListener("scroll", hideHoverPeek, { passive: true });
  $("#importBtn").addEventListener("click", () => { $("#importError").textContent = ""; $("#importDlg").showModal(); });
  $("#importFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $("#importError").textContent = "";
    try { $("#importText").value = await f.text(); } catch (err) { $("#importError").textContent = "That file couldn't be read"; return; }
    if (!$("#importName").value) $("#importName").value = f.name.replace(/\.(ydk|txt)$/i, "");
  });
  $("#importForm").addEventListener("submit", (e) => {
    if (e.submitter && e.submitter.value === "cancel") return;
    try {
      const d = parseAny($("#importText").value, $("#importName").value.trim() || "Imported deck");
      if ($("#importName").value.trim()) d.name = $("#importName").value.trim();
      useDeck(d, true);
      $("#importText").value = ""; $("#importName").value = "";
    } catch (err) {
      e.preventDefault();
      $("#importError").textContent = $("#importText").value.trim() ? "Not a valid deck" : "Choose a .ydk file or paste a deck first";
    }
  });
  $("#soloStart").addEventListener("click", startSolo);
  const learn = $("#learnBtn"); if (learn) learn.addEventListener("click", startTutorial);
  $("#hostOpen").addEventListener("click", openRoom);
  $("#hostClose").addEventListener("click", closeRoom);
  $("#nearbyHost").addEventListener("click", nearbyHost);
  $("#nearbyJoin").addEventListener("click", nearbyJoin);
  $("#hostStart").addEventListener("click", hostStartDuel);
  $("#copyInvite").addEventListener("click", () => copy(`${BUNDLED ? SITE + "/duel/" : location.origin + location.pathname}#join=${S.room.code}`, "Invite link copied."));
  $("#copyWatch").addEventListener("click", () => copy(`${BUNDLED ? SITE + "/duel/" : location.origin + location.pathname}#watch=${S.room.code}`, "Spectator link copied."));
  $("#joinBtn").addEventListener("click", () => join($("#joinCode").value.trim().toUpperCase()));
  $("#watchBtn").addEventListener("click", () => watch($("#joinCode").value.trim().toUpperCase()));
}
function copy(text, msg) {
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(msg), () => prompt("Copy this link:", text));
}

function soloDecks() {
  const me = { main: [...S.deck.main], extra: [...S.deck.extra] };
  const order = ($("#soloOrder") && $("#soloOrder").value) || "shuffle";
  if (order === "custom" && S.order && S.order.length === me.main.length) me.main = [...S.order];
  const noShuffle = S.testHand.size > 0 || order !== "shuffle";
  if (noShuffle) {
    // Chosen cards on top (draw order), the rest shuffled underneath.
    const rest = [...me.main];
    const top = [];
    for (const c of S.testHand) { const i = rest.indexOf(c); if (i >= 0) { top.push(c); rest.splice(i, 1); } }
    if (order === "shuffle") for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    me.main = [...top, ...rest];
  }
  const oppKind = $("#soloOppDeck").value;
  const pick = /^deck:(\d+)$/.exec(oppKind), chosen = pick && S.decks[Number(pick[1])];
  const opp = chosen ? { main: [...chosen.main].map(Number), extra: [...(chosen.extra || [])].map(Number) }
    : oppKind === "same" ? { main: [...S.deck.main], extra: [...S.deck.extra] } : { main: Array(40).fill(FILLER), extra: [] };
  return { me, opp, noShuffle };
}

async function startSolo() {
  await startWorker();
  const { me, opp, noShuffle } = soloDecks();
  const first = $("#soloFirst").value === "random" ? (Math.random() < 0.5 ? "me" : "opp") : $("#soloFirst").value;
  const oppMode = $("#soloOpp").value;
  S.mode = "solo";
  S.control = oppMode === "both" ? "both" : "one";
  S.team = first === "me" ? 0 : 1;
  const oppTeam = 1 - S.team;
  const decks = []; decks[S.team] = me; decks[oppTeam] = opp;
  const names = []; names[S.team] = myName(); names[oppTeam] = oppMode === "both" ? "Player 2" : oppMode === "passive" ? "Dummy" : oppMode === "smart" ? "Synapse AI" : "Bot";
  const bots = oppMode === "both" ? {} : { [oppTeam]: oppMode };
  S.lastSolo = { decks, names, bots };
  S.match = $("#soloMatch") && $("#soloMatch").checked ? { w: [0, 0], game: 0 } : null;
  S.timerLimit = Number(($("#soloTimer") || {}).value) || 0;
  timerReset();
  const opt = { ...options(), noShuffle };
  // Shuffled test hands only apply to my deck: the opponent's deck is shuffled here.
  if (noShuffle) shuffleInPlace(decks[oppTeam].main);
  enterTable();
  Learning.stopPractice();
  S.duelId = Date.now().toString(36); S.moves = []; S.tbBusy = false; S.tbNext = false; S.leaveCombo = null;
  S.worker.postMessage({ cmd: "start", decks, names, options: opt, bots, ...learningFor(decks) });
  
}
// ----- playtest settings: deck order, turn timer, match -----
function ptSummary() {
  const o = $("#soloOrder"), t = $("#soloTimer"), m = $("#soloMatch"), parts = [];
  if (!o) return;
  if (o.value !== "shuffle") parts.push(o.value === "built" ? "No shuffle" : "My order");
  if (Number(t.value)) parts.push(t.options[t.selectedIndex].text + " timer");
  if (m.checked) parts.push("Best of 3");
  if (S.testHand.size) parts.push(`${S.testHand.size} in hand`);
  $("#ptSummary").textContent = parts.join(" · ");
  $("#orderBtn").hidden = o.value !== "custom";
  save("duel:pt", { order: o.value, timer: t.value, match: m.checked });
}
function orderOpen() {
  if (!S.deck) return;
  if (!S.order || S.order.length !== S.deck.main.length || S.orderKey !== deckKey(S.deck)) { S.order = [...S.deck.main]; S.orderKey = deckKey(S.deck); }
  const list = $("#orderList");
  const draw = () => {
    list.replaceChildren();
    S.order.forEach((code, i) => {
      const li = el("li", i < options().start ? "hand" : "");
      const th = el("span", "th"); th.append(cardImg(code, name(code)));
      const nm = el("span", "nm"); nm.append(el("b", null, `${i + 1}`), el("span", null, name(code)));
      const ac = el("span", "ac");
      for (const [lbl, aria, f] of [["⤒", "Move to top", () => { S.order.unshift(S.order.splice(i, 1)[0]); }], ["▲", "Move up", () => { if (i) [S.order[i - 1], S.order[i]] = [S.order[i], S.order[i - 1]]; }], ["▼", "Move down", () => { if (i < S.order.length - 1) [S.order[i + 1], S.order[i]] = [S.order[i], S.order[i + 1]]; }]]) {
        const b = el("button", "icon", lbl); b.type = "button"; b.setAttribute("aria-label", aria + ": " + name(code)); b.onclick = () => { f(); draw(); list.children[Math.max(0, Math.min(S.order.length - 1, aria === "Move down" ? i + 1 : aria === "Move up" ? i - 1 : 0))].querySelector("button")?.focus(); };
        ac.append(b);
      }
      li.append(th, nm, ac); list.append(li);
    });
  };
  draw();
  $("#orderReset").onclick = () => { S.order = [...S.deck.main]; draw(); };
  $("#orderDlg").showModal();
}
function bindPlaytest() {
  const o = $("#soloOrder"); if (!o) return;
  const v = load("duel:pt", {});
  if (v.order) o.value = v.order; if (v.timer) $("#soloTimer").value = v.timer; $("#soloMatch").checked = !!v.match;
  for (const id of ["#soloOrder", "#soloTimer", "#soloMatch"]) $(id).addEventListener("change", ptSummary);
  $("#orderBtn").addEventListener("click", orderOpen);
  o.addEventListener("change", () => { if (o.value === "custom") orderOpen(); });
  $("#orderOk").addEventListener("click", () => $("#orderDlg").close());
  $("#orderClose").addEventListener("click", () => $("#orderDlg").close());
  $("#testHand").addEventListener("click", () => setTimeout(ptSummary, 0));
  ptSummary();
}
bindPlaytest();
// the turn timer (playtests): counts down on turns the player controls, red under 1:30, the duel is lost at 0
S.timerLimit = 0; S.timerLeft = 0;
function timerReset() {
  S.timerLeft = S.timerLimit;
  const t = $("#turnTimer");
  if (t) { t.hidden = !S.timerLimit; timerDraw(); }
  document.body.classList.remove("timer-alert");
}
function timerDraw() {
  const t = $("#turnTimer"); if (!t || !S.timerLimit) return;
  const s = Math.max(0, Math.ceil(S.timerLeft));
  t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const alert = s <= 90;
  t.classList.toggle("alert", alert);
  document.body.classList.toggle("timer-alert", alert && !!S.packet && !S.packet.ended);
}
setInterval(() => {
  if (!S.timerLimit || S.mode !== "solo" || !S.packet || S.packet.ended || $("#table").hidden) return;
  const p = S.packet, mine = S.control === "both" || p.turnPlayer === S.team;
  if (!mine || Date.now() < S.holdUntil) return;
  S.timerLeft -= 1; timerDraw();
  if (S.timerLeft <= 0) { S.timerLeft = 0; document.body.classList.remove("timer-alert"); S.worker.postMessage({ cmd: "timeout", team: p.turnPlayer }); }
}, 1000);

// ----- replay files (.yrp from this Arena or desktop clients, .yrpX from desktop clients) -----
// Saved replays live on this device (IndexedDB) to watch anytime; a replay plays with full controls: back and
// forward a move or a turn, a position slider, speed, either player's side, and (KodeX Premium) video clips.
const RPDB = (() => { let p = null; const open = () => p || (p = new Promise((ok, no) => { const r = indexedDB.open("arena-replays", 1); r.onupgradeneeded = () => r.result.createObjectStore("r", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
  const tx = async (mode, f) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction("r", mode), st = t.objectStore("r"); const q = f(st); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error); }); };
  return { all: () => tx("readonly", (st) => st.getAll()).then((x) => (x || []).sort((a, b) => b.saved - a.saved)).catch(() => []), put: (v) => tx("readwrite", (st) => st.put(v)).catch(() => null), del: (id) => tx("readwrite", (st) => st.delete(id)).catch(() => null), get: (id) => tx("readonly", (st) => st.get(id)).catch(() => null) }; })();
function rpTitle(names) { return (names || []).filter(Boolean).join(" vs ") || "Replay"; }
async function rpKeep(bytes, names, how) {
  if (!bytes || !bytes.length) return null;
  const all = await RPDB.all(), sig = bytes.length + ":" + Array.from(bytes.subarray(Math.max(0, bytes.length - 24))).join(",");
  const same = all.find((r) => r.sig === sig); if (same) return same;
  const v = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sig, title: rpTitle(names), names: names || [], saved: Date.now(), how: how || "", size: bytes.length, bytes: new Uint8Array(bytes) };
  await RPDB.put(v);
  // keep the newest 60
  for (const old of all.slice(59)) await RPDB.del(old.id);
  rpBadge();
  return v;
}
async function rpBadge() { const n = (await RPDB.all()).length; const c = $("#rpCount"); if (c) c.textContent = n ? String(n) : ""; }
async function rpOpenLib() {
  const list = $("#rpList"), all = await RPDB.all();
  list.replaceChildren();
  if (!all.length) list.append(el("li", "empty", "No saved replays yet. Save one after a duel, or open a .yrp file."));
  for (const r of all) {
    const li = el("li"), d = new Date(r.saved);
    const t = el("div", "rp-t"); t.append(el("b", null, r.title), el("small", null, `${d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${r.how ? " · " + r.how : ""}`));
    if (r.combo) t.querySelector("b").prepend(el("i", "rp-tag", "Combo"));
    const play = el("button", "btn primary", "Watch"); play.type = "button"; play.onclick = () => { $("#rpLib").close(); if (r.combo) watchCombo(r.combo); else watchReplay(r.bytes.slice().buffer); };
    const file = el("button", "btn ghost", "File"); file.type = "button"; file.setAttribute("aria-label", "Save as a .yrp file"); file.onclick = () => saveFile(`${r.title.replace(/[^\w-]+/g, "_").slice(0, 40)}.${r.bytes && r.bytes[3] === 0x58 ? "yrpX" : "yrp"}`, "data:application/octet-stream;base64," + b64(r.bytes));
    const del = el("button", "icon", "🗑"); del.type = "button"; del.setAttribute("aria-label", "Delete " + r.title); del.onclick = async () => { await RPDB.del(r.id); rpOpenLib(); rpBadge(); };
    const cb = el("button", "btn ghost", "Combo"); cb.type = "button"; cb.setAttribute("aria-label", "Turn " + r.title + " into a combo"); cb.onclick = () => rpToCombo(r, cb);
    const ac = el("div", "rp-ac"); if (r.combo) ac.append(play, del); else ac.append(play, cb, file, del);
    li.append(t, ac); list.append(li);
  }
  if (!$("#rpLib").open) $("#rpLib").showModal();
}
// ----- a replay mapped out as a combo: the engine re-runs it out of sight, one turn's plays become the combo -----
function scanReplay(bytes) {
  return new Promise((done) => {
    const id = Math.random().toString(36).slice(2);
    const on = (ev) => { if (ev.data && ev.data.t === "replayscan" && ev.data.id === id) { S.worker.removeEventListener("message", on); clearTimeout(tm); done(ev.data); } };
    const tm = setTimeout(() => { S.worker.removeEventListener("message", on); done({ error: "Reading the replay took too long." }); }, 60000);
    S.worker.addEventListener("message", on);
    S.worker.postMessage({ cmd: "replayScan", id, bytes }, [bytes]);
  });
}
async function rpToCombo(r, btn) {
  if (!hostApp) { comboAd(); return; }
  if (S.active && S.packet && !S.packet.ended) { toast("Finish the duel first."); return; }
  if (btn) { btn.disabled = true; btn.textContent = "Reading…"; }
  let scan;
  try { await startWorker(); scan = await scanReplay(r.bytes.slice().buffer); } catch (e) { scan = { error: String(e.message || e) }; }
  if (btn) { btn.disabled = false; btn.textContent = "Combo"; }
  if (!scan || scan.error || !scan.steps) { toast((scan && scan.error) || "That replay could not be read.", 5000); return; }
  const turns = replayTurns(scan).filter((t) => t.plays > 0);
  if (!turns.length) { toast("No plays were found in that replay."); return; }
  const list = $("#rpTurnList"); list.replaceChildren();
  const all = replayTurns(scan);
  for (const t of turns.slice(0, 40)) {
    const li = el("li"), d = el("div", "rp-t"); d.append(el("b", null, `Turn ${t.turn} · ${scan.names[t.tp] || "Duelist"}`), el("small", null, `${t.plays} ${t.plays === 1 ? "play" : "plays"}`));
    const make = async (two) => {
      const c = comboFromReplay(scan, t.turn, S.db, two);
      if (!c) { toast("That turn has nothing to map out."); return; }
      c.id = `rp-${r.id}-t${t.turn}${two ? "-2" : ""}`;
      await comboKeep(c);
      $("#rpTurn").close();
      const steps = c.lines.reduce((n, l) => n + l.length, 0);
      if (window.parent !== window) { try { window.parent.postMessage({ kx: "comboNew", combo: c }, "*"); } catch { /* not embedded */ } toast(`Combo made: ${steps} steps. It is in Combos, ready to edit or save as an image.`, 5000); }
      else toast(`Combo made: ${steps} steps. Watch it from this list.`, 5000);
      rpOpenLib();
    };
    const go = el("button", "btn primary", "Make combo"); go.type = "button"; go.onclick = () => make(false);
    const ac = el("div", "rp-ac"); ac.append(go);
    // with the next turn (the opponent's): their plays, and the answers to them
    const nx = all[t.turn];
    if (nx) { const g2 = el("button", "btn", "+ next turn"); g2.type = "button"; g2.title = `Turn ${t.turn} and turn ${t.turn + 1} (${scan.names[nx.tp] || "the opponent"}'s)`; g2.onclick = () => make(true); ac.append(g2); }
    li.append(d, ac); list.append(li);
  }
  if (!$("#rpTurn").open) $("#rpTurn").showModal();
}
$("#rpTurnClose").addEventListener("click", () => $("#rpTurn").close());
// ----- the installed app: the page never zooms there (it is an app screen, not a web page), and Combos live there.
// A browser plays the Arena as usual. KodeX says when it is the app ({kx:"host"}); an Android WebView says so itself. -----
let hostApp = /; wv\)/.test(navigator.userAgent) || location.hostname === "appassets.androidplatform.net" || navigator.webdriver === true;
function lockZoom() {
  if (lockZoom.on) return; lockZoom.on = true;
  document.documentElement.classList.add("no-zoom");
  const vp = $("#vp"); if (vp) vp.content = "width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover";
  addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  for (const g of ["gesturestart", "gesturechange"]) addEventListener(g, (e) => e.preventDefault(), { passive: false });
  addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
}
if (hostApp) lockZoom();
// KodeX floats its own buttons (help, minimise, close) over the top-right corner of the Arena. It says where they are;
// until it does, the usual place is assumed. Anything of ours that lands under them is moved clear.
let kxBox = document.documentElement.classList.contains("embed") ? { w: 150, h: 50 } : null;
addEventListener("message", (e) => { const d = e.data; if (d && d.kx === "chrome" && e.source === window.parent) { kxBox = d.w > 0 && d.h > 0 ? { w: Math.min(260, d.w), h: Math.min(90, d.h) } : null; kxClear(); } });
/** The lobby's size on a screen turned sideways: drawn just small enough that the Play panel's controls fit the
 *  height there is (less in the free app, where the ad takes the top), and never smaller than 0.56 (1 = as designed). */
function lobbyZoom() {
  const root = document.documentElement;
  const land = innerWidth > innerHeight && innerWidth >= 640 && innerWidth < 1500 && innerHeight <= 1100;
  if (!land) { root.style.setProperty("--lz", "1"); return; }
  let z = Math.min(1, innerHeight / 720, innerWidth / 1180);
  const lobby = $("#lobby"), play = document.querySelector(".play-panel"), body = play && play.querySelector(".pane-body");
  if (lobby && !lobby.hidden && body) {
    // what the lobby needs at full size: its own height, plus whatever the Play panel would have to scroll
    root.style.setProperty("--lz", "1");
    const extra = Math.max(0, body.scrollHeight - body.clientHeight);
    const need = lobby.getBoundingClientRect().height + extra;
    if (need > 0) z = Math.min(z, innerHeight / need);
  }
  root.style.setProperty("--lz", Math.max(0.56, Math.min(1, z)).toFixed(3));
}
lobbyZoom();
addEventListener("resize", lobbyZoom);
// the Play panel changes (Solo, Host, Join, settings opened) and the lobby coming back after a duel: fit again
{ let q = 0; const again = () => { if (!q) q = requestAnimationFrame(() => { q = 0; lobbyZoom(); }); };
  const mo = new MutationObserver(again), pp = document.querySelector(".play-panel"), lb = $("#lobby");
  if (pp) mo.observe(pp, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open", "class"] });
  if (lb) mo.observe(lb, { attributes: true, attributeFilter: ["hidden"] }); }
addEventListener("orientationchange", () => setTimeout(lobbyZoom, 120));
function kxClear() {
  // (the lobby's banner and its Combo Generator keep clear of KodeX's buttons by their own layout, in meiocg.css)
  const items = [".duelist.op", ".rb-cap", "#status"];
  for (const sel of items) { const e = document.querySelector(sel); if (e) { e.style.removeProperty("margin-top"); e.style.removeProperty("max-width"); } }
  if (!kxBox) return;
  // the lobby's title banner starts below KodeX's buttons (and leaves room beside them on a phone turned sideways)
  document.documentElement.style.setProperty("--kx-top", kxBox.h + 4 + "px");
  document.documentElement.style.setProperty("--kx-right", kxBox.w + "px");
  const W = innerWidth, box = { l: W - kxBox.w, b: kxBox.h + 4 };
  for (const sel of items) {
    const e = document.querySelector(sel); if (!e || !e.offsetParent) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || r.top >= box.b || r.right <= box.l) continue;
    // a wide element (a plate across the screen) gives way at its right end; a narrow one moves down
    const cs = getComputedStyle(e);
    if (r.width > W * 0.6) e.style.maxWidth = Math.floor(r.width - (r.right - box.l) - 6) + "px";
    else e.style.marginTop = Math.ceil(parseFloat(cs.marginTop) + box.b - r.top + 6) + "px";
  }
}
// replays and combos in landscape: the controls sit in the right-hand column; when the tilted field reaches into
// that column they narrow, and if that is not enough they move to the top of the column
function fitReplayBar() {
  const bar = $("#replayBar");
  if (!bar || bar.hidden) return;
  bar.style.removeProperty("max-width"); bar.style.removeProperty("top"); bar.style.removeProperty("bottom");
  if (!matchMedia("(orientation: landscape) and (min-width: 640px)").matches) return;
  const b = bar.getBoundingClientRect();
  const zones = [...document.querySelectorAll(".mat .zone")].map((z) => z.getBoundingClientRect()).filter((r) => r.bottom > b.top && r.top < b.bottom);
  const reach = zones.length ? Math.max(...zones.map((r) => r.right)) : 0;
  if (reach <= b.left - 4) return;
  const room = innerWidth - 8 - reach - 10;
  if (room >= 150) { bar.style.maxWidth = room + "px"; return; }
  bar.style.top = "calc(8px + env(safe-area-inset-top, 0px))"; bar.style.bottom = "auto";
}
let kxClearT = 0;
const kxClearSoon = () => { clearTimeout(kxClearT); kxClearT = setTimeout(() => { kxClear(); fitReplayBar(); }, 120); };
addEventListener("resize", kxClearSoon);
addEventListener("orientationchange", kxClearSoon);
addEventListener("message", (e) => { const d = e.data; if (d && d.kx === "host" && e.source === window.parent && window.parent !== window) { hostApp = d.app === true; if (hostApp) lockZoom(); } });
/** Combos are part of the app: in a browser, what the feature does is shown instead. */
function comboAd() {
  if (window.parent !== window) { try { window.parent.postMessage({ kx: "comboAd" }, "*"); return; } catch { /* shown here instead */ } }
  const d = $("#comboAd"); if (!d.open) d.showModal();
}
$("#comboAdClose").addEventListener("click", () => $("#comboAd").close());
// the Combo Generator, one tap from the lobby: in the app it opens Combos in KodeX; in a browser it shows what Combos do
$("#comboGen").addEventListener("click", () => {
  if (hostApp && window.parent !== window) { try { window.parent.postMessage({ kx: "combos" }, "*"); return; } catch { /* shown below instead */ } }
  comboAd();
});
$("#replayOpen").addEventListener("click", rpOpenLib);
$("#rpLibClose").addEventListener("click", () => $("#rpLib").close());
$("#replayFile2").addEventListener("change", async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return; if (f.size > 8e6) { toast("That file is too large to be a replay."); return; } const b = new Uint8Array(await f.arrayBuffer()); await rpKeep(b, [f.name.replace(/\.yrpx?$/i, "").replace(/_/g, " ")], "file"); $("#rpLib").close(); watchReplay(b.slice().buffer); });
rpBadge();
async function watchReplay(src) {
  if (!src) return;
  const bytes = src instanceof ArrayBuffer ? src : await src.arrayBuffer();
  if (bytes.byteLength > 8e6) { toast("That file is too large to be a replay."); return; }
  await startWorker();
  S.mode = "replay"; S.replayTeam = 0; S.team = 0; S.control = "one";
  enterTable();
  $("#loadingText").textContent = "Reading the replay…";
  $("#replayBar").hidden = false; $("#rbPos").textContent = ""; document.body.classList.add("replaying");
  S.replay = { paused: false, speed: rpSpeed(), i: 0, n: 0, turns: [] };
  replayBarState(); rbWake();
  $("#rbRec").hidden = !S.premium; $("#rbView").hidden = false; document.body.classList.remove("combo-play", "combo-opp"); cbStep(null);
  S.worker.postMessage({ cmd: "playReplay", bytes, speed: S.replay.speed }, [bytes]);
}
// ----- combos made in KodeX: played on the table like a replay (watch, step, go back, record) -----
async function comboKeep(c) {
  const id = "combo-" + (c.id || c.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")), all = await RPDB.all();
  await RPDB.put({ id, sig: "combo:" + id, title: c.title, names: [c.deck || "Combo"], saved: Date.now(), how: "combo", size: 0, combo: c });
  for (const old of all.filter((r) => r.id !== id).slice(59)) await RPDB.del(old.id);
  rpBadge();
}
/** A plain cover over the Arena while a combo is being set up, so the lobby or a half-built table never flashes by. */
function comboCover(on) {
  let c = $("#comboCover");
  if (!on) { if (c) c.remove(); return; }
  if (!c) { c = el("div", "combo-cover"); c.id = "comboCover"; c.append(el("i"), el("span", null, "Loading the combo…")); document.body.append(c); }
}
/** A combo shared from KodeX as a link (#combo=…): "z" + deflated JSON, or "j" + JSON, in URL-safe base64. It plays here,
 *  in any browser, like a replay. */
async function comboFromLink(s) {
  try {
    s = String(s || "");
    if (s.length < 8 || s.length > 60000) throw new Error("size");
    const b = Uint8Array.from(atob(s.slice(1).replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
    const txt = s[0] === "z" ? await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text()
      : s[0] === "j" ? new TextDecoder().decode(b) : "";
    const raw = JSON.parse(txt);
    if (!raw || typeof raw !== "object") throw new Error("not a combo");
    delete raw.fx; delete raw.opening; delete raw.credits;                  // a link only carries the combo itself
    await watchCombo(raw, { keep: false });
  } catch (e) { toast("That combo link could not be read.", 5000); }
}
async function watchCombo(raw, { keep = false } = {}) {
  const c = cleanCombo(raw);
  if (!c) { toast("That combo could not be read."); return; }
  comboCover(true);
  if (!S.db) { S.pendingCombo = { raw, keep }; return; }
  if (keep) comboKeep(c);
  // the title card is made ready first (its picture loaded), then everything else is set up underneath it
  const intro = await comboIntroPrep(c);
  // the table it replaces is closed first (closing it would also take the new title card away)
  if (!$("#table").hidden) leaveTable();
  const done = intro.start();
  comboCover(false);
  try { if (window.parent !== window) window.parent.postMessage({ kx: "comboShown" }, "*"); } catch { /* not embedded */ }
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  S.mode = "replay"; S.replayTeam = 0; S.team = 0; S.control = "one";
  enterTable();
  const packets = comboPackets(c, S.db, [(S.myProfile && S.myProfile.name) || c.by || myName(), "Combo"]);
  learnCombo(c);
  $("#replayBar").hidden = false; document.body.classList.add("replaying", "combo-play");
  // a combo where the opponent has cards (their turn, a hand trap, hand-ripping): their hand shows
  document.body.classList.toggle("combo-opp", c.t2 >= 0 || c.lines.some((l) => l.some((n) => n.cards.some((x) => x.o))));
  S.replay = { combo: c, packets, paused: true, speed: rpSpeed(c.speed), i: 0, n: packets.length - 1, turns: [0] };
  $("#rbRec").hidden = !S.premium; $("#rbView").hidden = true;
  comboShow(0, true);
  rbWake();
  await done;
  if (S.replay && S.replay.combo === c && !S.rec) comboCtl({ paused: false });
}
/** Synapse AI learns a combo it is shown: each line's plays, in order, as a remembered turn (once per combo). */
const LEARNED_COMBOS = new Set();
function learnCombo(c) {
  try {
    const sig = JSON.stringify(c.lines).length + ":" + (c.title || "") + ":" + (c.hand || []).join(",");
    if (LEARNED_COMBOS.has(sig)) return;
    LEARNED_COMBOS.add(sig);
    const lines = [], seq = [];
    // the lines before the opponent's turn are one turn of plays, in order
    const mine = (c.lines || []).slice(0, c.t2 >= 0 ? c.t2 : undefined);
    {
      const toks = [];
      for (const line of mine) for (const step of line) for (const x of step.cards || []) {
        if (!x.c || x.o || x.b) continue;
        const d = S.db.get(x.c); if (!d) continue;
        const a = x.a === "auto" || !x.a ? (d.type & C.TYPE.MONSTER && !(d.type & (C.TYPE.FUSION | C.TYPE.SYNCHRO | C.TYPE.XYZ | C.TYPE.LINK)) ? "ns" : "act") : x.a;
        const tok = a === "ns" ? "S" + x.c : a === "ss" ? "P" + x.c : a === "set" ? (d.type & C.TYPE.MONSTER ? "M" : "T") + x.c : a === "act" || a === "eff" || a === "scale" ? "A" + x.c + ".0" : null;
        if (tok && toks[toks.length - 1] !== tok) { const n = toks.length; seq.push([n > 1 ? toks[n - 2] : "", n ? toks[n - 1] : "", tok, 1]); toks.push(tok); }
      }
      if (toks.length >= 3) lines.push([toks.join(">"), 1.5]);
    }
    if (lines.length || seq.length) Learning.add({ seq, pick: [], resp: [], lines }, "combo");
  } catch { /* a combo it can't read is just shown */ }
}
function comboShow(i, quiet) {
  const r = S.replay; if (!r || !r.combo) return;
  r.i = Math.max(0, Math.min(r.n, i));
  if (r.i < r.n) r.endOf = null;
  const p = structuredClone(r.packets[r.i]);
  if (quiet) applyQuiet(p); else { onPacket(p); replayBarState(); }
}
/** KodeX Premium: a light effect on each summon and activation of a combo, queued with the step's other animations
 *  (it plays once the card has landed, or after its chain link has shown, and the next animation waits for it). */
function comboFx(p, flew) {
  const c = S.mode === "replay" && S.replay && S.replay.combo;
  if (!c || !c.fx || !p.combo || p.seek || !S.premium || reduceMotion() || document.hidden) return;
  const sp = Math.max(.5, S.replay.speed || 1), evs = p.events || [];
  let n = 0;
  evs.forEach((e, i) => {
    const sum = e.type === M.SPSUMMONING || e.type === M.SUMMONING || e.type === M.FLIPSUMMONING;
    if (n >= 2 || !(sum && e.location === C.LOCATION_MZONE) && e.type !== M.CHAINING) return;
    n++; fxEv = i;
    const land = sum && flew ? Math.round(480 / sp) : 0, w = { controller: e.controller, location: e.location, sequence: e.sequence };
    beat(land + Math.round(650 / sp), () => setTimeout(() => {
      const r = visRect(placeEl(w));
      playFx(c.fx, r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null, { size: r ? Math.max(r.width, r.height) : 0 });
    }, land));
  });
}
/** The end of a combo: once every animation and showdown of its last step is over, the finished board stays on screen
 *  for a few seconds, then (Premium) "COMBO COMPLETE" plays. Resolves when it is all over (a recording stops then). */
const COMBO_BOARD_MS = 2800;
function comboBusy() {
  return fxLeft() > 0 || Date.now() < S.holdUntil || S.pq.length > 0 || document.body.classList.contains("ace-on") || !!document.querySelector(".big-fx .splash, .cbfx-layer, #flyFx > *, .rise-src");
}
function comboEnd(c) {
  const r0 = S.replay;
  return new Promise((done) => {
    let calm = 0;
    const tick = () => {
      if (S.replay !== r0 || S.mode !== "replay" || r0.i < r0.n) { if (S.replay === r0) r0.endOf = null; return done(false); }
      calm = comboBusy() ? 0 : calm + 100;
      if (calm < COMBO_BOARD_MS) { setTimeout(tick, 100); return; }
      const fx = c.fx && S.premium && !reduceMotion() && !document.hidden;
      if (!fx) return done(true);
      playFx(c.fx, null, { finale: true, title: c.title });
      if (S.rec && S.rec.clip && S.rec.clip.finale) S.rec.clip.finale();
      setTimeout(() => done(true), 2000);
    };
    setTimeout(tick, 100);
  });
}
/** The step of a combo, on screen the whole time it plays (above the field, where the opponent's plate would be). */
function cbStep(c) {
  const b = $("#cbStep"); if (!b) return;
  if (!c) { b.hidden = true; document.body.style.removeProperty("--cbs-bottom"); return; }
  const tag = c.turnStart ? "TURN 2" : c.step ? `${c.turn === 2 ? "T2 · " : ""}STEP ${c.step}/${c.steps}` : "START", line = c.caption || "", sub = [c.what && c.what !== line ? c.what : "", c.note || ""].filter(Boolean).join(" · ");
  const changed = b.dataset.k !== tag + line;
  b.querySelector("b").textContent = tag; b.querySelector("span").textContent = line;
  const sm = b.querySelector("small"); sm.textContent = sub; sm.hidden = !sub;
  b.hidden = false; placeCbStep();
  if (changed) { b.dataset.k = tag + line; b.classList.remove("in"); void b.offsetWidth; b.classList.add("in"); }
}
function placeCbStep() {
  const b = $("#cbStep"); if (!b || b.hidden) return;
  const land = innerWidth > innerHeight, op = document.querySelector(".duelist.op"), f = $("#field"), fr = f && f.getBoundingClientRect();
  const orr = op && op.getBoundingClientRect();
  let top = 8, w = Math.min(innerWidth * .94, 620), left = innerWidth / 2;
  if (!land && orr && orr.height) {
    // where the opponent's plate is (it already keeps clear of KodeX's buttons)
    top = orr.top + Math.max(0, (orr.height - 48) / 2); w = Math.min(orr.width, 620); left = orr.left + orr.width / 2;
    if (kxBox && left + w / 2 > innerWidth - kxBox.w - 4 && top < kxBox.h + 4) { w = Math.max(200, innerWidth - kxBox.w - 16); left = 8 + w / 2; }
  }
  else if (fr && fr.width) {
    top = Math.max(6, fr.top + 4); w = Math.min(fr.width * .9, 600); left = fr.left + fr.width / 2;
    if (kxBox && left + w / 2 > innerWidth - kxBox.w - 4 && top < kxBox.h + 4) w = Math.max(200, 2 * (innerWidth - kxBox.w - 8 - left));
  }
  b.style.setProperty("--cbs-top", top + "px"); b.style.setProperty("--cbs-w", w + "px"); b.style.left = left + "px";
  requestAnimationFrame(() => { const r = b.getBoundingClientRect(); document.body.style.setProperty("--cbs-bottom", Math.round(r.bottom + 8) + "px"); });
}
addEventListener("resize", () => placeCbStep());

function comboTick() {
  const r = S.replay; if (!r || !r.combo) return;
  clearTimeout(r.timer);
  if (r.paused) return;
  if (r.i >= r.n) { r.paused = true; replayBarState(); rbWake(); return; }
  r.timer = setTimeout(() => { if (S.replay !== r || r.paused) return; comboShow(r.i + 1); comboTick(); }, ((r.packets[r.i].combo.wait || 1700) + (S.holdUntil > Date.now() ? S.holdUntil - Date.now() : 0)) / r.speed);
}
function comboCtl(m) {
  const r = S.replay; if (!r || !r.combo) return;
  if (m.speed) r.speed = m.speed;
  if (m.step) { clearTimeout(r.timer); r.paused = true; if (r.i < r.n) comboShow(r.i + 1); replayBarState(); return; }
  if (m.paused === true) { r.paused = true; clearTimeout(r.timer); }
  if (m.paused === false) { r.paused = false; if (r.i >= r.n) comboShow(0, true); comboTick(); }
  replayBarState();
}
function comboSeek(m) {
  const r = S.replay; if (!r || !r.combo) return;
  clearTimeout(r.timer);
  comboShow(m.to != null ? m.to : m.turn <= 1 ? 0 : r.n, true);
  if (m.paused === false) { r.paused = false; comboTick(); }
}
/** The part of a picture that fills the screen. A card picture is cropped to its artwork (no frame, no card text). */
const CARD_ART = { x: .14, y: .2, w: .72, h: .42 };
function coverBox(nw, nh, W, H, isCard) {
  const a = isCard ? CARD_ART : { x: 0, y: 0, w: 1, h: 1 }, k = Math.max(W / (nw * a.w), H / (nh * a.h));
  return { k, w: nw * k, h: nh * k, left: (W - nw * a.w * k) / 2 - nw * a.x * k, top: (H - nh * a.h * k) / 2 - nh * a.y * k };
}
/** The title card before a combo: its picture clears from a soft blur, the title lands, the key card slides in.
 *  The picture is loaded before anything shows. Only opacity and position are animated (an animated blur filter
 *  made phones draw the picture in pieces). A tap skips it. */
/** How long a combo's opening lasts: a Premium dramatic opening needs a little longer than the classic title card. */
function introMs(c) { return c && c.intro && c.intro.ms ? (c.opening && S.premium ? Math.max(c.intro.ms, OPENING_MS) : c.intro.ms) : 0; }
/** Loads a picture for the canvas (resolves to null when it can't be drawn). */
function loadPic(src, wait = 1600) {
  if (!src) return Promise.resolve(null);
  return new Promise((ok) => { const im = new Image(); im.crossOrigin = /^data:|^blob:/.test(src) ? null : "anonymous"; const t = setTimeout(() => ok(null), wait); im.onload = () => { clearTimeout(t); ok(im); }; im.onerror = () => { clearTimeout(t); ok(null); }; im.src = src; });
}
async function comboIntroPrep(c) {
  const old = $("#comboIntro"); if (old) old.remove();
  const ms = introMs(c);
  if (!ms) return { start: () => Promise.resolve() };
  // KodeX Premium: a dramatic opening (Combos › Settings › Opening), drawn on a layer over the Arena
  if (c.opening && S.premium && !reduceMotion()) {
    const artCode = c.intro.art || c.intro.key;
    const [bg, card, logo] = await Promise.all([loadPic(c.intro.bg || (artCode ? artUrl(artCode) : "")), loadPic(c.intro.key ? artUrl(c.intro.key) : ""), loadPic(LOGO)]);
    const sub = [c.sub || c.deck, S.myProfile && S.myProfile.name ? "by " + S.myProfile.name : c.by ? "by " + c.by : ""].filter(Boolean).join(" · ");
    return { start: () => { Sound.play("cutin"); setTimeout(() => Sound.play("reveal"), ms * .55); return playOpening(c.opening, { title: c.title, sub, bg, bgCard: !c.intro.bg, card, logo }, ms); } };
  }
  const custom = !!c.intro.bg, artCode = c.intro.art || c.intro.key;
  let src = c.intro.bg || "";
  if (!src && artCode) src = (await new Promise((ok) => { let fin = false; const t = setTimeout(() => { if (!fin) { fin = true; ok(""); } }, 900); artFor(artCode, (u) => { if (!fin) { fin = true; clearTimeout(t); ok(u || ""); } }); })) || artUrl(artCode);
  const im = new Image(); im.decoding = "async"; im.alt = "";
  const loaded = src ? await new Promise((ok) => { const t = setTimeout(() => ok(false), 1600); im.onload = () => { clearTimeout(t); ok(true); }; im.onerror = () => { clearTimeout(t); ok(false); }; im.src = src; }) : false;
  if (loaded && im.decode) await im.decode().catch(() => {});
  const w = el("div", "combo-intro"); w.id = "comboIntro"; w.style.setProperty("--ms", ms + "ms");
  if (loaded && im.naturalWidth) {
    const W = innerWidth, H = innerHeight, b = coverBox(im.naturalWidth, im.naturalHeight, W, H, !custom);
    const bw = el("div", "ci-bgw"); im.className = "ci-img"; Object.assign(im.style, { left: b.left + "px", top: b.top + "px", width: b.w + "px", height: b.h + "px" }); bw.append(im);
    // the soft version: the same view on a tiny canvas, stretched over the screen
    const cv = el("canvas", "ci-blur"); cv.width = 40; cv.height = Math.max(8, Math.round(40 * H / W));
    try { const g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(im, -b.left / b.k, -b.top / b.k, W / b.k, H / b.k, 0, 0, cv.width, cv.height); } catch { /* picture not drawable */ }
    w.append(bw, cv);
  } else w.classList.add("plain");
  const brand = el("div", "ci-brand"); const lg = new Image(); lg.src = LOGO; lg.alt = ""; brand.append(lg, el("span", null, "MEIOCG · Duel Synapse: KodeX"));
  const txt = el("div", "ci-txt"), h = el("h1", null, c.title); h.dataset.t = c.title;
  txt.append(el("small", null, "Combo"), h);
  const sub = [c.sub || c.deck, S.myProfile && S.myProfile.name ? "by " + S.myProfile.name : c.by ? "by " + c.by : ""].filter(Boolean).join(" · ");
  if (sub) txt.append(el("p", null, sub));
  w.append(el("div", "ci-shade"), brand, txt);
  if (c.intro.key) { const k = el("div", "ci-card"); k.append(cardImg(c.intro.key, name(c.intro.key))); w.append(k); }
  return { start: () => new Promise((done) => {
    document.body.append(w);
    Sound.play("cutin");
    let over = false;
    const end = () => { if (over) return; over = true; w.classList.add("out"); setTimeout(() => w.remove(), 420); done(); };
    w.addEventListener("click", end);
    setTimeout(end, ms);
  }) };
}
/** Shows the title card now (used when a recording starts). */
function comboIntro(c) { return comboIntroPrep(c).then((i) => i.start()); }

function replayBarState() {
  const r = S.replay || {};
  $("#rbPlay").textContent = r.paused ? "▶" : "❚❚"; $("#rbPlay").setAttribute("aria-label", r.paused ? "Play" : "Pause");
  $("#rbSpeed").textContent = speedLabel(r.speed || 1);
  const sk = $("#rbSeek"); sk.max = String(Math.max(1, r.n || 1)); if (!S.rbDragging) sk.value = String(r.i || 0);
  const t = S.packet ? S.packet.turn : 0;
  $("#rbPos").textContent = r.combo ? `Step ${S.packet && S.packet.combo ? S.packet.combo.step : 0}/${S.packet && S.packet.combo ? S.packet.combo.steps : 0}` : r.n ? `Turn ${t} · ${r.i}/${r.n}` : "";
  document.body.classList.toggle("rb-paused", !!r.paused);
}
function rpCtl(m) {
  const r = S.replay; if (!r) return;
  if (r.combo) { comboCtl(m); return; }
  S.worker.postMessage({ cmd: "replayCtl", ...m });
}
function rbSeek(msg) {
  if (!S.replay || !S.worker) return;
  S.pq = []; S.holdUntil = 0; clearTimeout(pqTimer);
  S.replay.paused = msg.paused !== false; replayBarState();
  if (S.replay.combo) { comboSeek(msg); return; }
  S.worker.postMessage({ cmd: "replaySeek", paused: S.replay.paused, ...msg });
}
function rbTurnStart(turn) { return (S.replay.turns || [])[turn - 1]; }
$("#rbPlay").addEventListener("click", () => { S.replay.paused = !S.replay.paused; replayBarState(); rpCtl({ paused: S.replay.paused }); });
$("#rbStep").addEventListener("click", () => { S.replay.paused = true; replayBarState(); rpCtl({ step: true }); });
$("#rbBack").addEventListener("click", () => { if (S.replay.i > 0) rbSeek({ to: S.replay.i - 1 }); });
$("#rbPrevTurn").addEventListener("click", () => { const t = S.packet ? S.packet.turn : 1, st = rbTurnStart(t); rbSeek({ turn: st != null && S.replay.i > st ? t : Math.max(1, t - 1) }); });
$("#rbNextTurn").addEventListener("click", () => { const t = S.packet ? S.packet.turn : 0; rbSeek({ turn: t + 1 }); });
// replay speed: a short list over the button (kept on this device for the next replay or combo)
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
function speedLabel(v) { return ({ 0.25: "¼", 0.5: "½", 0.75: "¾" }[v] || String(v)) + "×"; }
/** The speed a replay starts at: a combo's own (set in KodeX) or the last one chosen here. */
function rpSpeed(own) { const v = Number(own) || Number(PREF.rpSpeed) || 1; return SPEEDS.includes(v) ? v : 1; }
function setSpeed(v) {
  const r = S.replay; if (!r) return;
  r.speed = v; PREF.rpSpeed = v; save("duel:pref", PREF);
  replayBarState(); rpCtl({ speed: v });
}
function speedMenu(open) {
  let m = $("#rbSpeedMenu");
  if (!open) { if (m) m.hidden = true; $("#rbSpeed").setAttribute("aria-expanded", "false"); return; }
  if (!m) {
    m = el("div", "rb-speed-menu"); m.id = "rbSpeedMenu"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", "Replay speed");
    m.addEventListener("click", (e) => { const b = e.target.closest("[data-sp]"); if (!b) return; setSpeed(Number(b.dataset.sp)); speedMenu(false); });
    document.body.append(m);
  }
  const cur = (S.replay && S.replay.speed) || 1;
  m.replaceChildren(el("div", "rbs-h", "Speed"), ...SPEEDS.map((v) => { const b = el("button", null, v === 1 ? "1× normal" : speedLabel(v)); b.type = "button"; b.dataset.sp = String(v); b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(v === cur)); return b; }));
  m.hidden = false; $("#rbSpeed").setAttribute("aria-expanded", "true");
  const r = $("#rbSpeed").getBoundingClientRect(), mr = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(innerWidth - mr.width - 8, r.left + r.width / 2 - mr.width / 2)) + "px";
  m.style.top = (r.top - mr.height - 8 >= 8 ? r.top - mr.height - 8 : Math.min(innerHeight - mr.height - 8, r.bottom + 8)) + "px";
  rbWake();
}
$("#rbSpeed").addEventListener("click", (e) => { e.stopPropagation(); speedMenu($("#rbSpeedMenu")?.hidden !== false); });
addEventListener("pointerdown", (e) => { const m = $("#rbSpeedMenu"); if (m && !m.hidden && !m.contains(e.target) && !e.target.closest("#rbSpeed")) speedMenu(false); });
$("#rbSeek").addEventListener("input", () => { S.rbDragging = true; $("#rbPos").textContent = `${$("#rbSeek").value}/${S.replay.n}`; });
$("#rbSeek").addEventListener("change", () => { S.rbDragging = false; rbSeek({ to: Number($("#rbSeek").value) }); });
$("#rbView").addEventListener("click", () => {
  // watch from the other player's side
  S.replayTeam = 1 - (S.replayTeam || 0); S.team = S.replayTeam; CARD_CACHE.clear(); S.pfDrawn = false;
  if (S.packet) { const p = S.packet; S.prevLP = [p.state ? p.state.teams[0].lp : null, p.state ? p.state.teams[1].lp : null]; render(p); renderProfiles(); }
  toast(`Watching from ${S.packet ? S.packet.names[S.team] : "the other side"}'s side`);
});
$("#rbExit").addEventListener("click", () => { recStop(false); leaveTable(); });
// ----- KodeX Premium: video clips of replays -----
function cardKind(code) { const c = S.db && S.db.get(Number(code)), t = c ? c.type : 0; return !c ? "x" : t & C.TYPE.SPELL ? "spell" : t & C.TYPE.TRAP ? "trap" : t & C.TYPE.LINK ? "link" : t & C.TYPE.XYZ ? "xyz" : t & C.TYPE.SYNCHRO ? "synchro" : t & C.TYPE.FUSION ? "fusion" : t & C.TYPE.RITUAL ? "ritual" : t & C.TYPE.EFFECT ? "effect" : "normal"; }
/** What the video says about a card: its name, what kind it is, its numbers and its text. */
function recCardInfo(code) {
  const d = S.db && S.db.get(Number(code)); if (!d) return null;
  let line, stats = "";
  if (d.type & C.TYPE.MONSTER) {
    const kinds = S.db.typeLine(d).replace(/^\[|\]$/g, "").split(" / ").slice(1), link = d.type & C.TYPE.LINK, n = (v) => (v < 0 ? "?" : String(v));
    line = [attributeName(d.attribute), raceName(d.race), ...kinds].join(" · ");
    stats = `${link ? "LINK " + countBits(d.link_marker) : (d.type & C.TYPE.XYZ ? "RANK " : "LV ") + (d.level & 0xff)}   ATK ${n(d.atk)}${link ? "" : "   DEF " + n(d.def)}`;
  } else line = S.db.typeLine(d).replace(/^\[|\]$/g, "");
  return { name: d.name, line, stats, text: String(d.desc || "").replace(/\r/g, "") };
}
$("#rbRec").addEventListener("click", () => {
  if (!S.premium) { toast("Video clips come with KodeX Premium"); return; }
  if (S.rec) { recStop(true); return; }
  if (!canRecord()) { toast("This device can't record video here. Try the newest Chrome or Android System WebView."); return; }
  S.replay.paused = true; replayBarState(); rpCtl({ paused: true });
  const v = load("duel:rec", {});
  if (v.fmt) { const r = document.querySelector(`input[name=recFmt][value="${v.fmt}"]`); if (r) r.checked = true; }
  for (const [id, k] of [["#recSize", "size"], ["#recFps", "fps"], ["#recUntil", "until"], ["#recSpeed", "speed"]]) if (v[k]) $(id).value = v[k];
  $("#recMark").checked = v.mark !== false; $("#recFeed").checked = v.feed !== false; $("#recInfo").checked = v.info !== false; $("#recSound").checked = v.sound !== false;
  $("#recTitle").value = v.title || "";
  $("#recNote").textContent = `Recording starts at turn ${S.packet ? S.packet.turn : 1}. Go back first to start earlier.`;
  $("#recDlg").showModal();
});
for (const id of ["#recClose", "#recCancel"]) $(id).addEventListener("click", () => $("#recDlg").close());
$("#recGo").addEventListener("click", () => {
  const fmt = (document.querySelector("input[name=recFmt]:checked") || {}).value || "landscape";
  const cfg = { fmt, size: $("#recSize").value, fps: $("#recFps").value, until: $("#recUntil").value, speed: $("#recSpeed").value, mark: $("#recMark").checked,
    feed: $("#recFeed").checked, info: $("#recInfo").checked, sound: $("#recSound").checked, title: $("#recTitle").value.trim().slice(0, 60) };
  save("duel:rec", cfg);
  $("#recDlg").close();
  const cb = S.replay.combo || null;
  const intro = cb && cb.intro.ms ? { ms: introMs(cb), style: cb.opening && S.premium ? cb.opening : "", title: cb.title, sub: cb.sub || cb.deck, by: (S.packet && S.packet.names[0]) || cb.by, bg: cb.intro.bg || (cb.intro.art || cb.intro.key ? artUrl(cb.intro.art || cb.intro.key) : ""), bgCard: !cb.intro.bg, card: cb.intro.key ? artUrl(cb.intro.key) : "" } : null;
  const tap = cfg.sound ? Sound.tap() : null, ft = fieldTheme();
  S.recStamp = "";
  // a combo's video ends with its credits (MEIOCG always; Premium sets the rest in KodeX › Combos › Settings), and
  // Premium combos carry their dramatic effects into the video too
  const credits = cb ? Object.assign({}, cb.credits || {}, { by: (cb.credits && cb.credits.by) || (S.packet && S.packet.names[0]) || cb.by || "", deck: (cb.credits && cb.credits.deck) || cb.deck || "", title: cb.title }) : null;
  const clip = new Clip({ format: fmt, size: Number(cfg.size), fps: Number(cfg.fps), watermark: cfg.mark, intro, credits, comboFx: cb && S.premium ? cb.fx || "" : "",
    feed: cfg.feed, details: cfg.info, title: cfg.title, info: recCardInfo, audio: tap && tap.track, theme: { me: ft.me, op: ft.op, acc: ft.acc, a: ft.a, b: ft.b, e: ft.e },
    packet: () => S.packet, team: () => S.team, art: (code) => artUrl(code), name: (code) => name(Number(code)), kind: cardKind,
    profile: (team) => profileOf(team === S.team ? "me" : "op"), logo: LOGO, aces: (team) => fxOf(sideOfTeam(team)).aces,
    // in the app a file is handed to the phone in one piece, which has a size limit: a long clip comes as several files
    maxBytes: S.recMax || (window.parent !== window ? 26e6 : 0), onPart: (r) => recSave(r, r.part, true) });
  let done;
  try { done = clip.start(); } catch (e) { if (tap) tap.close(); toast(e.message || "Could not start recording"); return; }
  S.rec = { clip, cfg, tap, turn: S.packet ? S.packet.turn : 0, t0: Date.now() };
  if (cfg.sound && !clip.sound) toast("This device can't put sound in the clip, so it is recorded without it.");
  const box = $("#recBox"); box.hidden = false;
  clip.cv.className = "rec-prev " + fmt; box.append(clip.cv);
  document.body.classList.add("recording");
  S.recTimer = setInterval(() => { const s = Math.floor(clip.elapsed()); $("#recTime").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 500);
  S.replay.speed = Number(cfg.speed);
  if (cb) {
    // a combo is always recorded from its start: the title card first, then the moves
    comboSeek({ to: 0 }); S.replay.paused = true; replayBarState();
    if (intro) comboIntro(cb);
    setTimeout(() => { if (S.rec && S.rec.clip === clip) rpCtl({ speed: S.replay.speed, paused: false }); }, intro ? intro.ms : 300);
  } else { S.replay.paused = false; replayBarState(); rpCtl({ speed: S.replay.speed, paused: false }); }
  done.then((r) => recSave(r));
});
$("#recStop").addEventListener("click", () => recStop(true));
function recFeed(p) {
  if (!S.rec) return;
  S.rec.clip.feed(p);
  const until = S.rec.cfg.until;
  if (p.ended && until !== "stop" && !S.rec.ending) { S.rec.ending = true; setTimeout(() => recStop(true), 4500); }
  // the end of a combo: the recording stops once the board has been shown and COMBO COMPLETE has played (comboEnd)
  if (p.combo && p.combo.last && until !== "stop" && !S.rec.ending) { S.rec.ending = true; S.rec.waitCombo = true; }
  if (until === "turn" && !p.combo && p.turn > S.rec.turn && !S.rec.ending) { S.rec.ending = true; setTimeout(() => recStop(true), 600); }
}
function recStop(keep, now) {
  if (!S.rec) return;
  // a combo video ends with its credits: they play first, then the recording stops
  if (keep && !now && S.rec.clip.o.credits && !S.rec.outro) {
    const r0 = S.rec; r0.outro = true; rpCtl({ paused: true }); if (S.replay) S.replay.paused = true;
    $("#recStop").disabled = true; toast("Adding the end credits…");
    setTimeout(() => { $("#recStop").disabled = false; if (S.rec === r0) recStop(true, true); }, r0.clip.outro());
    return;
  }
  const r = S.rec; S.rec = null; r.keep = keep;
  if (r.tap) setTimeout(() => r.tap.close(), 400);
  clearInterval(S.recTimer); document.body.classList.remove("recording");
  S.recKeep = keep;
  r.clip.stop();
  $("#recBox").hidden = true; r.clip.cv.remove();
  if (keep) toast("Saving the video…");
}
async function recSave(r, part, more) {
  // stopping right after a long clip moved on to a new part can leave that last part empty: the parts before it are the clip
  if (!r || !r.blob || !r.blob.size) {
    if (!more && r && r.part > 1) { if (window.parent !== window) window.parent.postMessage({ kx: "saveVideo", name: "", mime: r.mime.split(";")[0], buf: new ArrayBuffer(0), part: r.part, last: true }, "*"); return; }
    if (!more && S.recKeep) toast("The video came out empty: nothing was recorded. Try a smaller size or 30 fps."); return;
  }
  if (!more && !S.recKeep) return;
  if (!more) part = r.part > 1 ? r.part : 0;          // a clip split into parts: the last part keeps its number
  const n = S.packet ? S.packet.names : ["Duelist", "Opponent"], safe = (x) => String(x || "").replace(/[^\w-]+/g, "_").slice(0, 20);
  const d = new Date(), z = (x) => String(x).padStart(2, "0"), cbo = S.replay && S.replay.combo;
  if (!S.recStamp) S.recStamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
  const fileName = `KodeX_${cbo ? "Combo_" + String(cbo.title).replace(/[^\w-]+/g, "_").slice(0, 40) : safe(n[0]) + "_vs_" + safe(n[1])}_${S.recStamp}${part ? "_part" + part : ""}.${r.ext}`;
  const buf = await r.blob.arrayBuffer();
  if (window.parent !== window) { window.parent.postMessage({ kx: "saveVideo", name: fileName, mime: r.mime.split(";")[0], buf, part: part || 0, last: !more }, "*", [buf]); toast(`Video${part ? " part " + part : ""} ready (${(r.blob.size / 1048576).toFixed(1)} MB)`); return; }
  const url = URL.createObjectURL(r.blob), a = el("a"); a.href = url; a.download = fileName; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(`Video saved (${(r.blob.size / 1048576).toFixed(1)} MB, ${r.ext.toUpperCase()})`);
  offerShare(new File([r.blob], fileName, { type: r.mime.split(";")[0] }));
}
/** In a browser that can share files (phones): a Share button for a few seconds after a clip is saved, to send it to
 *  other apps and social media. (Inside KodeX, KodeX offers it after saving.) */
function offerShare(file) {
  try { if (!navigator.canShare || !navigator.canShare({ files: [file] })) return; } catch { return; }
  let b = $("#shareFx");
  if (!b) { b = el("div", "share-fx"); b.id = "shareFx"; b.setAttribute("role", "status"); document.body.append(b); }
  b.replaceChildren();
  const go = el("button", "btn", "Share the clip"); go.type = "button";
  const x = el("button", "share-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Close");
  b.append(el("span", null, file.name), go, x);
  const hide = () => b.classList.remove("on");
  go.onclick = () => { hide(); navigator.share({ files: [file], title: file.name, text: "Made with Duel Synapse: KodeX" }).catch(() => {}); };
  x.onclick = hide;
  b.classList.add("on"); clearTimeout(offerShare.t); offerShare.t = setTimeout(hide, 9000);
}
// the controls fade while the replay plays (clean video) and come back on any touch
let rbIdle = 0;
function rbWake() { const b = $("#replayBar"); b.classList.remove("dim"); clearTimeout(rbIdle); rbIdle = setTimeout(() => { const m = $("#rbSpeedMenu"); if (S.mode === "replay" && S.replay && !S.replay.paused && !b.matches(":hover,:focus-within") && !S.rec && !(m && !m.hidden)) b.classList.add("dim"); }, 3200); }
for (const t of ["pointerdown", "pointermove", "keydown"]) addEventListener(t, () => { if (S.mode === "replay") rbWake(); }, { passive: true });
function learningFor(decks) {
  const codes = decks.flatMap((d) => deckCodes(d));
  return { book: Learning.rowsFor(codes), learn: true };
}
function shuffleInPlace(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }

// ----- online: host -----
function openRoom() {
  const code = newRoomCode();
  S.mode = "host";
  S.guest = null; S.specs = 0;
  S.room = new Room({ code, role: "host", name: myName(), onMessage: onHostMessage, onStatus: netStatus });
  S.room.connect();
  $("#roomCode").textContent = code;
  $("#hostIdle").hidden = true; $("#hostRoom").hidden = false;
  $("#hostWaiting").hidden = false; $("#guestInfo").hidden = true; $("#hostStart").disabled = true;
}
function closeRoom() {
  if (S.room) S.room.close();
  $("#copyInvite").hidden = $("#copyWatch").hidden = false;
  S.room = null; S.guest = null; S.mode = null;
  $("#hostIdle").hidden = false; $("#hostRoom").hidden = true; netStatus(null);
}
function onHostMessage(m) {
  if (m.sys === "welcome") { for (const p of m.peers) if (p.role === "spec") S.specs++; return; }
  if (m.sys === "join") {
    if (m.role === "spec") {
      S.specs++; if (S.packets[2]) S.room.send({ to: "spec", m: { t: "packet", packet: S.packets[2] } });
      S.room.send({ to: "spec", m: { t: "seat", hostTeam: S.hostTeam || 0 } });
      sendSkin("spec"); sendSkin("spec", S.peerSkins.guest, "guest");
    }
    if (m.role === "guest") { toast(`${m.name} joined the room.`); sendSkin("guest"); }
    return;
  }
  if (m.sys === "leave") {
    if (m.role === "spec") S.specs = Math.max(0, S.specs - 1);
    if (m.role === "guest") { toast(`${m.name} left the room.`); addLog(`${m.name} disconnected. They can rejoin with the same code.`, "sys"); if (!S.packet) { S.guest = null; showGuest(); } }
    return;
  }
  const msg = m.m || {};
  if (msg.t === "skin") {
    onSkin(m, msg);
    // Guests can only talk to the host: pass their skins on to the spectators.
    if (m.from === "guest" && S.specs > 0) S.room.send({ to: "spec", m: { ...msg, of: "guest" } });
    return;
  }
  if (m.from === "guest") {
    if (msg.t === "hello") {
      const d = msg.deck || {};
      const clean = (a, n) => (Array.isArray(a) ? a.map(Number).filter((x) => S.db.has(x)).slice(0, n) : []);
      const rejoin = S.guest && S.packet && !S.packet.ended;
      S.guest = { name: String(m.name || msg.name || "Guest").slice(0, 24), deck: { main: clean(d.main, 60), extra: clean(d.extra, 15), side: clean(d.side, 15) } };
      showGuest();
      sendLobby();
      if (rejoin && S.packets[1 - S.hostTeam]) S.room.send({ to: "guest", m: { t: "packet", packet: S.packets[1 - S.hostTeam] } });
    } else if (msg.t === "resp") {
      S.worker.postMessage({ cmd: "respond", team: 1 - S.hostTeam, resp: msg.resp });
    } else if (msg.t === "surrender") {
      S.worker.postMessage({ cmd: "surrender", team: 1 - S.hostTeam });
    } else if (msg.t === "rematch") {
      toast(`${S.guest ? S.guest.name : "Your opponent"} wants a rematch.`);
    }
  }
  if (msg.t === "chat") addChat(m.name, msg.text, true, sideOfRole(m.from));
  if (msg.t === "emote") { showEmote(sideOfRole(m.from), msg.id, m.from); if (m.from === "guest" && S.specs > 0) S.room.send({ to: "spec", m: { ...msg, of: "guest" } }); }
  if (msg.t === "replayreq" && m.from === "guest") sendReplay("guest");
}
function showGuest() {
  const g = S.guest;
  $("#hostWaiting").hidden = !!g;
  $("#guestInfo").hidden = !g;
  $("#hostStart").disabled = !g;
  if (g) {
    const bad = deckProblems(g.deck, S.db, banFor(banKey())).length;
    $("#guestInfo").textContent = `${g.name} is ready with a ${g.deck.main.length}-card deck (Extra ${g.deck.extra.length}).` + (banKey() === "none" ? " Banlist: No limits." : bad ? ` Not legal in the ${BAN_NAMES[banKey()]} list (${bad} problem${bad === 1 ? "" : "s"}).` : ` ${BAN_NAMES[banKey()]} legal.`);
  }
}
function sendLobby() { if (S.room) S.room.send({ to: "others", m: { t: "lobby", host: myName(), options: options() } }); }
async function hostStartDuel(loserFirst) {
  if (!S.guest) return;
  await startWorker();
  let hostFirst;
  if (typeof loserFirst === "number") hostFirst = loserFirst === 0; // 0: host lost, goes first
  else hostFirst = Math.random() < 0.5;
  S.hostTeam = hostFirst ? 0 : 1;
  S.team = S.hostTeam;
  const g = 1 - S.hostTeam;
  const decks = []; decks[S.hostTeam] = { main: S.deck.main, extra: S.deck.extra }; decks[g] = S.guest.deck;
  const names = []; names[S.hostTeam] = myName(); names[g] = S.guest.name;
  S.packets = {};
  enterTable();
  addLog(`${names[0]} goes first.`, "sys");
  S.room.send({ to: "others", m: { t: "start", first: names[0], hostTeam: S.hostTeam } });
  Learning.stopPractice();
  S.worker.postMessage({ cmd: "start", decks, names, options: options(), bots: {}, ...learningFor(decks) });
}

// ----- nearby (no internet): two phones on the same Wi-Fi or hotspot, connected directly -----
// The host shows an invite code, the guest scans it and shows an answer code, the host scans that: then the duel
// goes on exactly like an online room (LocalRoom has the same shape as Room).
const NB = { scan: null };
function nbStep(steps, at) { $("#nbSteps").replaceChildren(...steps.map((t, i) => el("li", i < at ? "done" : i === at ? "on" : "", t))); }
function nbShow(code) {
  $("#nbShow").hidden = !code; if (!code) return;
  $("#nbQr").innerHTML = qrSvg(code, Math.min(280, innerWidth - 80)); $("#nbQr").dataset.code = code;
  $("#nbCopy").onclick = () => copy(code, "Code copied. Send it to the other phone.");
}
function nbRead(on, use) {
  $("#nbRead").hidden = !on; if (!on) { if (NB.scan) NB.scan.stop(); NB.scan = null; return; }
  $("#nbCode").value = ""; $("#nbCam").replaceChildren();
  $("#nbScan").hidden = !canScan();
  $("#nbScan").onclick = () => {
    if (NB.scan) NB.scan.stop();
    $("#nbStatus").textContent = "Point the camera at the code on the other phone.";
    NB.scan = scanCode($("#nbCam"));
    NB.scan.done.then((code) => { NB.scan = null; use(code); }, (e) => { NB.scan = null; if (e.message !== "stopped") $("#nbStatus").textContent = "The camera isn't available. Paste the code instead."; });
  };
  $("#nbUse").onclick = () => use($("#nbCode").value.trim());
  if (!canScan()) $(".nb-paste").open = true;
}
function nbClose() { nbRead(false); const d = $("#nearbyDlg"); if (d.open) d.close(); }
function nbOpen(title) { $("#nbTitle").textContent = title; $("#nbStatus").textContent = ""; nbShow(""); nbRead(false); const d = $("#nearbyDlg"); if (!d.open) d.showModal(); }
async function nearbyHost() {
  if (S.room) closeRoom();
  S.mode = "host"; S.guest = null; S.specs = 0;
  const steps = ["Your opponent scans this code", "You scan the code on their phone", "Duel!"];
  nbOpen("Nearby duel"); nbStep(steps, 0);
  $("#nbStatus").textContent = "Making your code…";
  const room = new LocalRoom({ role: "host", name: myName(), onMessage: onHostMessage, onStatus: (s) => {
    netStatus(s === "open" ? "open" : s === "reconnecting" ? "reconnecting" : null);
    if (s === "open") { nbStep(steps, 3); $("#nbStatus").textContent = "Connected."; setTimeout(nbClose, 700); }
  } });
  S.room = room;
  $("#roomCode").textContent = "NEARBY"; $("#hostIdle").hidden = true; $("#hostRoom").hidden = false;
  $("#hostWaiting").hidden = false; $("#guestInfo").hidden = true; $("#hostStart").disabled = true;
  $("#copyInvite").hidden = $("#copyWatch").hidden = true;
  try {
    nbShow(await room.invite());
    $("#nbStatus").textContent = "When their phone shows a code, scan it here.";
    nbRead(true, async (code) => {
      try { await room.accept(code); nbRead(false); nbShow(""); nbStep(steps, 2); $("#nbStatus").textContent = "Connecting…"; }
      catch (e) { $("#nbStatus").textContent = e.message || "That code didn't work."; }
    });
  } catch (e) { $("#nbStatus").textContent = e.message || "Nearby duels need Wi-Fi or a hotspot."; }
}
function nearbyJoin() {
  if (S.room) { S.room.close(); S.room = null; }
  const steps = ["Scan the code on the host's phone", "The host scans the code on your phone", "Duel!"];
  nbOpen("Join a nearby duel"); nbStep(steps, 0);
  nbRead(true, async function useInvite(invite) {
    S.mode = "guest";
    const room = new LocalRoom({ role: "guest", name: myName(), onMessage: onGuestMessage, onStatus: (s) => {
      netStatus(s === "open" ? "open" : s === "reconnecting" ? "reconnecting" : null);
      if (s === "open") {
        room.send({ to: "host", m: { t: "hello", name: myName(), deck: { main: S.deck.main, extra: S.deck.extra, side: S.deck.side || [] } } }); sendSkin("others");
        nbStep(steps, 3); $("#nbStatus").textContent = "Connected. Waiting for the host to start…"; $("#joinStatus").textContent = "Joined a nearby duel. Waiting for the host…"; setTimeout(nbClose, 900);
      }
    } });
    S.room = room;
    try { $("#nbStatus").textContent = "Making your answer…"; nbRead(false); nbShow(await room.answer(invite)); nbStep(steps, 1); $("#nbStatus").textContent = "Let the host scan this code."; }
    catch (e) { $("#nbStatus").textContent = e.message || "That code didn't work."; if (S.room) S.room.close(); S.room = null; nbRead(true, useInvite); }
  });
}
$("#nbClose").addEventListener("click", () => { nbClose(); if (S.room instanceof LocalRoom && !S.room.open) { if (S.mode === "host") closeRoom(); else { S.room.close(); S.room = null; S.mode = null; } } });

// ----- online: guest / spectator -----
function join(code) {
  if (!/^[A-Z0-9]{4,12}$/.test(code)) { $("#joinStatus").textContent = "Invalid room code"; return; }
  S.mode = "guest";
  $("#joinStatus").textContent = "Connecting…";
  S.room = new Room({ code, role: "guest", name: myName(), onMessage: onGuestMessage, onStatus: (s, err) => {
    netStatus(s, err);
    if (s === "error") { $("#joinStatus").textContent = err; S.mode = null; }
    if (s === "open") { S.room.send({ to: "host", m: { t: "hello", name: myName(), deck: { main: S.deck.main, extra: S.deck.extra, side: S.deck.side || [] } } }); sendSkin("others"); }
  } });
  S.room.connect();
}
function watch(code) {
  if (!/^[A-Z0-9]{4,12}$/.test(code)) { $("#joinStatus").textContent = "Enter the room code to watch."; return; }
  S.mode = "spec"; S.team = 0;
  S.room = new Room({ code, role: "spec", name: myName(), onMessage: onGuestMessage, onStatus: (s, err) => { netStatus(s, err); if (s === "error") { toast(err, 5000); S.mode = null; } } });
  S.room.connect();
  enterTable();
  $("#loadingText").textContent = "Waiting for the duel to start…";
}
function onGuestMessage(m) {
  if (m.sys === "welcome") { if (S.mode === "guest") $("#joinStatus").textContent = "Joined. Waiting for host…"; return; }
  if (m.sys === "leave" && m.role === "host") { toast("The host left. The duel can't continue.", 6000); addLog("The host disconnected.", "sys"); return; }
  if (m.sys) return;
  const msg = m.m || {};
  if (msg.t === "skin") { onSkin(m, msg); return; }
  if (msg.t === "seat") { S.specHostTeam = msg.hostTeam === 1 ? 1 : 0; applySkins(); return; }
  if (msg.t === "start") { if (msg.hostTeam === 0 || msg.hostTeam === 1) S.specHostTeam = msg.hostTeam; if ($("#table").hidden) enterTable(); S.log = []; $("#log").replaceChildren(); $("#feed").replaceChildren(); addLog(`${msg.first} goes first.`, "sys"); $("#result").hidden = true; }
  else if (msg.t === "packet") { if ($("#table").hidden) enterTable(); const t = msg.packet.viewer === 2 ? 0 : msg.packet.viewer; if (t !== S.team) { S.team = t; applySkins(); } onPacket(msg.packet); }
  else if (msg.t === "error") toast(msg.error);
  else if (msg.t === "chat") addChat(m.name, msg.text, true, sideOfRole(m.from));
  else if (msg.t === "emote") { const role = msg.of && m.from === "host" ? msg.of : m.from; showEmote(sideOfRole(role), msg.id, role); }
  else if (msg.t === "replay" && typeof msg.b64 === "string" && msg.b64.length < 400000) rpKeep(Uint8Array.from(atob(msg.b64), (c) => c.charCodeAt(0)), S.packet ? S.packet.names : null, "saved"), saveFile(msg.name || "duel.yrp", "data:application/octet-stream;base64," + msg.b64);
  else if (msg.t === "lobby" && S.mode === "guest") {
    const nb = msg.options && BAN_NAMES[msg.options.ban] ? msg.options.ban : null;
    if (nb !== S.roomBan) { S.roomBan = nb; try { renderDeck(); } catch (e) { /* no deck */ } }
    $("#joinStatus").textContent = `Joined ${msg.host}'s room${nb ? ` (banlist: ${BAN_NAMES[nb]})` : ""}. Waiting for them to start…`;
  }
}
function netStatus(s, err) {
  const n = $("#netStatus");
  n.hidden = !s;
  n.className = "net " + (s === "open" ? "ok" : s === "error" || s === "reconnecting" ? "bad" : "");
  n.textContent = s === "open" ? `Online · room ${S.room ? S.room.code : ""}` : s === "reconnecting" ? "Reconnecting…" : s === "error" ? "Not connected" : "Connecting…";
  if (s === "error" && err) toast(err, 5000);
}

// ---------------------------------------------------------------------------
// Worker events
/** A solo packet: right after moves were taken back, the board is shown as it was then (no animations) and asks again. */
function soloShow(p) {
  if (S.tbNext) { S.tbNext = false; applyQuiet(p); if (p.prompt) handlePrompt(p); }
  else onPacket(p);
  undoState();
}
function onWorker(m) {
  if (m.t === "learn") { Learning.add(m.rows, m.source); return; }
  if (m.t === "progress") { if (m.done === m.total || m.done % 10 === 0) $("#loadingText").textContent = `Loading card scripts · ${m.done}/${m.total}`; return; }
  if (m.t === "error") {
    if (S.mode === "host" && m.team !== S.hostTeam) { S.room.send({ to: "guest", m: { t: "error", error: m.error } }); return; }
    toast(m.error); return;
  }
  if (m.t === "replayinfo") { S.replayInfo = m; addLog(`Replay: ${m.names.join(" vs ")} · ${m.mode === "recorded" ? "played as recorded" : `${m.answers} answers`}${m.turns ? ` · ${m.turns} turns` : ""}${m.unknown ? ` · ${m.unknown} cards this Arena doesn't know yet` : ""}`, "sys"); return; }
  if (m.t === "replaypos") { if (S.replay) { S.replay.i = m.i; S.replay.n = m.n; if (m.turns) S.replay.turns = m.turns; replayBarState(); } return; }
  if (m.t === "replayerr") { toast(m.error, 6000); leaveTable(); return; }
  if (m.t === "takeback") { takeBackDone(m); return; }
  if (m.t !== "packet") return;
  const p = m.packet, v = m.viewer;
  if (S.mode === "replay") { if (v === 3) { S.team = S.replayTeam || 0; if (p.seek) applyQuiet(p); else onPacket(p); } return; }
  S.packets[v] = p;
  if (S.mode === "host") {
    if (v === 1 - S.hostTeam) S.room.send({ to: "guest", m: { t: "packet", packet: p } });
    else if (v === 2) { if (S.specs > 0) S.room.send({ to: "spec", m: { t: "packet", packet: p } }); }
    else onPacket(p);
    return;
  }
  if (S.mode === "solo") {
    if (S.control === "both") {
      // Show the side that has to act; otherwise stay on the last viewed side.
      const acting = p.waitingFor;
      if (v === 2) return;
      if (acting >= 0 && acting !== v) return;
      if (acting < 0 && v !== S.team) return;
      S.team = v;
      soloShow(p);
    } else if (v === S.team) soloShow(p);
  }
}

// ---------------------------------------------------------------------------
// Table
function duelState(active) {
  S.active = active;
  Sound.music(active);
  if (window.parent !== window) window.parent.postMessage({ kx: "duel", active }, "*");
}
function enterTable() {
  S.opened = false; const op0 = $("#opening"); if (op0) op0.remove();
  CARD_CACHE.clear(); CNT_CACHE.clear(); BACK_CACHE.clear(); const ch0 = $("#chain"); if (ch0) delete ch0.dataset.sig; S.fitted = false; S.pfDrawn = false;
  $("#lobby").hidden = true; $("#table").hidden = false; $("#result").hidden = true;
  duelState(true); S.unread = 0; badge(); toggleSide(false);
  trackReset();
  S.packet = null; S.log = []; S.fullLog = []; $("#feed").replaceChildren(); S.prevLP = [null, null]; S.fxEnded = false; S.turnStartLP = null; S.lastBlow = 0; S.lastBlowBy = [0, 0]; S.finPromise = null; S.behind = [false, false]; S.comeback = false;
  $("#log").replaceChildren(); $("#feed").replaceChildren();
  buildField();
  closeSheet();
  $("#loading").hidden = false; $("#loadingText").textContent = "Preparing duel…";
  window.scrollTo(0, 0);
}
// ----- How to play: a guided duel with the beginner deck against Synapse AI, coached step by step (tutorial.js) -----
async function startTutorial() {
  S.tutPending = false;
  if (!S.db || !S.workerReady) { S.tutPending = true; return; }
  if (S.packet && !S.packet.ended && !$("#table").hidden) { toast("Finish this duel first, then start How to play."); return; }
  if (!$("#table").hidden) leaveTable();
  if (S.coach) S.coach.stop();
  try { await S.workerReady; } catch { toast("The Duel Arena isn't ready yet."); return; }
  useDeck({ name: BEGINNER.name, main: BEGINNER.main.map((id) => ({ id })), extra: [], side: [], ban: "none" }, true);
  // the duel: me first against Synapse AI with the same deck, no timer, no limits; the first hand set for the lesson
  const keep = {}, set = { "#soloOpp": "smart", "#soloOppDeck": "same", "#soloFirst": "me", "#soloOrder": "shuffle", "#soloTimer": "0", "#optBan": "none" };
  for (const [q, v] of Object.entries(set)) { const e = $(q); if (e) { keep[q] = e.value; e.value = v; } }
  const match = $("#soloMatch"), wasMatch = match && match.checked; if (match) match.checked = false;
  const chain = S.chainMode; setChainMode("all", true);
  S.testHand = new Set(OPENING.filter((c) => S.deck.main.includes(c)));
  await startSolo();
  for (const [q, v] of Object.entries(keep)) $(q).value = v;
  if (match) match.checked = wasMatch;
  S.testHand.clear();
  S.coach = new Coach(S);
  S.coach.onAgain = () => { S.coach = null; startTutorial(); };
  S.coach.onStop = () => { S.coach = null; setChainMode(chain, true); };
}
function leaveTable() {
  if (S.coach) S.coach.stop();
  duelState(false);
  $("#replayBar").hidden = true; document.body.classList.remove("replaying", "combo-play", "combo-opp"); cbStep(null); speedMenu(false);
  if (S.replay && S.replay.combo) { clearTimeout(S.replay.timer); S.replay = null; const ci = $("#comboIntro"); if (ci) ci.remove(); }
  if ((S.mode === "solo" || S.mode === "replay") && S.worker) S.worker.postMessage({ cmd: "stop" });
  if (S.mode === "guest" || S.mode === "spec") { if (S.room) S.room.close(); S.room = null; netStatus(null); }
  if (S.mode === "host") { S.worker.postMessage({ cmd: "stop" }); S.packet = null; }
  $("#table").hidden = true; $("#lobby").hidden = false; $("#result").hidden = true;
  closeSheet(); hideMenu();
  if (S.mode !== "host") S.mode = null;
  history.replaceState(null, "", location.pathname);
}

function bindTable() {
  document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.addEventListener("click", () => selectTab(b)));
  $("#chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("#chatInput").value.trim();
    if (!text) return;
    $("#chatInput").value = "";
    sendChatText(text);
  });
  $("#surrenderBtn").addEventListener("click", surrender);
  $("#exportBtn").addEventListener("click", () => {
    const blob = new Blob([S.fullLog.join("\n") + "\n"], { type: "text/plain" });
    const a = el("a"); a.href = URL.createObjectURL(blob); a.download = "duel-log.txt"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $("#rematchBtn").addEventListener("click", rematch);
  $("#sideFab").addEventListener("click", () => toggleSide());
  // landscape: the duel log and the options are in the left panel, behind this button
  $("#panelBtn").addEventListener("click", (e) => { e.stopPropagation(); const i = $("#info"); if (i.classList.contains("open")) { closeInfo(); return; } openInfo(); selectTab(document.querySelector('.dock-tabs [data-tab="log"]')); });
  $("#sheetChat").addEventListener("click", () => toggleSide());
  $("#sideClose").addEventListener("click", () => toggleSide(false));
  $("#replayBtn").addEventListener("click", () => saveReplay());
  $("#resultReplay").addEventListener("click", () => saveReplay());
  $("#resultCombo").addEventListener("click", async () => { const r = await saveReplay({ quiet: true }); if (r) rpToCombo(r); else toast("No replay for this duel"); });
  $("#revealOk").addEventListener("click", () => $("#reveal").close());
  $("#revealClose").addEventListener("click", () => $("#reveal").close());
  try { new ResizeObserver(() => fabAboveSheet()).observe($("#sheet")); } catch (e) { /* older browsers */ }
  $("#leaveBtn").addEventListener("click", leaveTable);
  $("#pileClose").addEventListener("click", () => $("#pile").close());
  // every card offered in a prompt gets an info button, so its text can be read before choosing
  new MutationObserver(() => {
    for (const d of document.querySelectorAll("#sheetBody .opt .card[data-code]:not([data-vw])")) {
      d.dataset.vw = 1;
      const b = el("button", "vw", "i"); b.type = "button"; b.setAttribute("aria-label", "Card details");
      b.addEventListener("click", (e) => { e.stopPropagation(); showInfo({ code: Number(d.dataset.code), position: Number(d.dataset.pos) }, Number(d.dataset.team), Number(d.dataset.loc)); });
      d.append(b);
    }
  }).observe($("#sheetBody"), { childList: true, subtree: true });
  $("#closeInfo").addEventListener("click", closeInfo);
  document.addEventListener("click", (e) => { const i = $("#info"); if (PREF.tapOut !== false && i.classList.contains("open") && !i.contains(e.target) && !e.target.closest(".c, .card, .chain-stack li, .menu, .chain-card, dialog, #panelBtn")) closeInfo(); });
  bindQuick(); bindTapOut();
  // asleep while off screen: KodeX keeps the Arena loaded behind its own pages
  let onScreen = true; const sleepSync = () => document.body.classList.toggle("asleep", document.hidden || !onScreen);
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sleepSync(); }).observe(document.documentElement);
  document.addEventListener("visibilitychange", sleepSync);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeInfo(); });
  // the prompt folds into a small glowing button (the field under it stays visible); a tap opens it again
  $("#sheetMin").addEventListener("click", (e) => { e.stopPropagation(); const s = $("#sheet"); const tiny = !s.classList.contains("tiny"); s.classList.toggle("tiny", tiny); s.classList.toggle("min", tiny); $("#sheetMin").setAttribute("aria-label", tiny ? "Open the prompt" : "Fold the prompt"); placeTiny(); });
  $("#sheet").addEventListener("click", (e) => { const s = $("#sheet"); if (!s.classList.contains("tiny")) return; e.stopPropagation(); s.classList.remove("tiny", "min"); $("#sheetMin").setAttribute("aria-label", "Fold the prompt"); placeTiny(); });
  addEventListener("resize", () => placeTiny());
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu") && !e.target.closest(".card")) hideMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideMenu(); });
}

/** Leave the duel (the flag's menu): keep it as a replay, or turn it into a combo, then surrender. */
async function surrender() {
  if (!S.packet || S.packet.ended || S.mode === "spec" || S.mode === "replay") return;
  if (S.mode === "guest") {
    if (!(await ask("Surrender this duel?", "You lose this duel.", "Surrender"))) return;
    S.room.send({ to: "host", m: { t: "surrender" } });
    return;
  }
  const d = $("#leaveDlg");
  $("#leaveCombo").hidden = !hostApp;
  $("#leaveText").textContent = S.mode === "solo" ? "Keep this playtest as a replay first, or turn it into a combo." : "Keep this duel as a replay first, or turn it into a combo. Leaving counts as a surrender.";
  const pick = await new Promise((done) => {
    const end = (v) => { d.close(); done(v); };
    $("#leaveSave").onclick = () => end("save"); $("#leaveCombo").onclick = () => end("combo");
    $("#leaveQuit").onclick = () => end("quit"); $("#leaveNo").onclick = () => end(null);
    d.oncancel = (e) => { e.preventDefault(); end(null); };
    d.showModal();
  });
  if (!pick) return;
  let kept = null;
  if (pick !== "quit") kept = await saveReplay({ quiet: true });
  S.leaveCombo = pick === "combo" && kept ? kept : null;
  S.worker.postMessage({ cmd: "surrender", team: S.team });
  if (pick === "save") toast(kept ? "Replay saved. Find it under Replays." : "No replay for this duel", 4000);
}
/** After a duel left with "Save as a combo": once it has ended, the turn picker opens for that replay. */
function leaveComboNext(p) {
  if (!p || !p.ended || !S.leaveCombo) return;
  const r = S.leaveCombo; S.leaveCombo = null;
  setTimeout(() => rpToCombo(r), 900);
}

// ----- take back moves (solo playtests) -----
// Premium: as often as you like. Free: in 3 duels a day (taking a move back in a duel spends that day's credit for it;
// after that, that duel can take moves back as often as you like). The replay keeps only the moves that stood.
const UNDO_FREE = 3;
const undoDay = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function undoCredits() { const u = load("duel:undo", null); return u && u.day === undoDay() && Array.isArray(u.ids) ? u : { day: undoDay(), ids: [] }; }
function undoLeft() { const u = undoCredits(); return Math.max(0, UNDO_FREE - u.ids.length); }
async function undoAllowed() {
  if (S.premium) return true;
  const u = undoCredits();
  if (u.ids.includes(S.duelId)) return true;
  if (u.ids.length >= UNDO_FREE) {
    toast(`No take-backs left today: the free edition takes moves back in ${UNDO_FREE} duels a day. KodeX Premium has no limit.`, 6000);
    return false;
  }
  const left = UNDO_FREE - u.ids.length;
  if (!(await ask("Take back moves in this duel?", `This uses 1 of your ${left} take-back ${left === 1 ? "duel" : "duels"} left today. In this duel you can then take back as many moves as you like.`, "Use 1"))) return false;
  u.ids.push(S.duelId); save("duel:undo", u);
  return true;
}
const MOVE_TYPES = new Set([10, 11]);      // a battle or main phase choice: what a move is (the picks inside it follow it)
function undoMoves() { const at = S.packet && S.packet.at != null ? S.packet.at : Infinity; return (S.moves || []).filter((m) => m.at < at); }
function undoState() {
  const on = S.mode === "solo" && !!S.worker && undoMoves().length > 0 && !S.tbBusy;
  const b = $("#undoBtn"); if (b) { b.hidden = !on || !!(S.packet && S.packet.ended); b.title = S.premium ? "Take back a move" : `Take back a move (${undoCredits().ids.includes(S.duelId) ? "free in this duel" : undoLeft() + " left today"})`; }
  const r = $("#resultUndo"); if (r) r.hidden = !on;
  if (b && b.dataset.was !== String(b.hidden)) { b.dataset.was = String(b.hidden); placeQuick(); }
}
/** Remembers a move the player makes (solo), so it can be taken back. */
function noteMove(resp) {
  if (S.mode !== "solo" || !S.packet || S.packet.at == null || !S.packet.prompt) return;
  const t = S.packet.prompt.msg && S.packet.prompt.msg.type;
  if (!MOVE_TYPES.has(t)) return;
  S.moves = (S.moves || []).filter((m) => m.at < S.packet.at);
  S.moves.push({ at: S.packet.at, turn: S.packet.turn, phase: S.packet.phase, label: "", team: S.team });
}
async function takeBack(move) {
  if (!move || S.tbBusy || S.mode !== "solo") return;
  if (!(await undoAllowed())) return;
  S.tbBusy = true; undoState();
  S.worker.postMessage({ cmd: "takeBack", keep: move.at, ended: !!(S.packet && S.packet.ended) });
}
function takeBackDone(m) {
  S.tbBusy = false;
  if (m.error) { toast(m.error); undoState(); return; }
  S.moves = (S.moves || []).filter((x) => x.at < m.keep);
  // the log forgets what was taken back
  for (const sel of ["#log [data-at]", "#feed [data-at]"]) document.querySelectorAll(sel).forEach((e) => { if (Number(e.dataset.at) > m.keep) e.remove(); });
  fxQueue.length = 0; fxEndAt = 0; S.pq = []; S.holdUntil = 0; clearTimeout(pqTimer);
  S.tbNext = true; S.leaveCombo = null;
  $("#result").hidden = true;
  addLog(`Took back to turn ${m.turn}`, "sys");
  toast(`Took back to turn ${m.turn}`);
}
function phaseShort(ph) { return ({ 1: "Draw", 2: "Standby", 4: "Main 1", 8: "Battle", 16: "Battle", 32: "Battle", 64: "Battle", 128: "Battle", 256: "Main 2", 512: "End" })[ph] || ""; }
function movesOpen() {
  const list = $("#movesList"), moves = undoMoves().slice().reverse();
  list.replaceChildren();
  $("#movesNote").textContent = S.premium ? "Go back to before one of your moves. The duel carries on from there, and its replay keeps only the moves that stood."
    : undoCredits().ids.includes(S.duelId) ? "Take back as many moves as you like in this duel." : `Free: take moves back in ${UNDO_FREE} duels a day (${undoLeft()} left today). Premium has no limit.`;
  if (!moves.length) list.append(el("li", "empty", "No moves to take back yet."));
  moves.forEach((m, i) => {
    const li = el("li"), b = el("button", "mv"); b.type = "button";
    b.append(el("b", null, `Turn ${m.turn}${phaseShort(m.phase) ? " · " + phaseShort(m.phase) : ""}`), el("span", null, m.label || "A move"));
    if (i === 0) b.append(el("i", "mv-tag", "Last move"));
    b.onclick = () => { $("#movesDlg").close(); takeBack(m); };
    li.append(b); list.append(li);
  });
  $("#movesDlg").showModal();
}
$("#movesClose").addEventListener("click", () => $("#movesDlg").close());
$("#undoBtn").addEventListener("click", () => { const ms = undoMoves(); if (ms.length) takeBack(ms[ms.length - 1]); });
$("#resultUndo").addEventListener("click", movesOpen);
/** Solo: start the same playtest again at once (same decks and settings). It doesn't count in a match score. */
async function restartDuel() {
  if (S.mode !== "solo" || !S.lastSolo) return;
  if (S.packet && !S.packet.ended && S.packet.turn > 1 && !(await ask("Restart this duel?", "The duel starts again from the opening hand.", "Restart"))) return;
  S.worker.postMessage({ cmd: "stop" });
  S.pq = []; S.holdUntil = 0;
  for (const id of ["#chainFx", "#bigFx", "#revealFx", "#finFx", "#endFx", "#cardFx"]) { const x = document.querySelector(id); if (x) x.replaceChildren(); }
  document.body.classList.remove("ace-on", "ef-comeback", "cf-hold", "cf-frozen", "cf-inv", "cf-sepia", "cf-quake", "cf-redshift");
  CARD_CACHE.clear(); closeSheet(); hideMenu(); trackReset();
  $("#loading").hidden = false; $("#loadingText").textContent = "Restarting…";
  if (S.match) S.match.loserFirst = null;
  rematch();
  toast("Duel restarted");
}
/** The small flag by the turn counter: restart (solo) or surrender, two taps, out of the way of the field. */
function bindQuick() {
  const b = $("#quickBtn"), m = $("#quickMenu");
  const close = () => { m.hidden = true; b.setAttribute("aria-expanded", "false"); };
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!m.hidden) { close(); return; }
    $("#qmRestart").hidden = S.mode !== "solo";
    $("#qmUndo").hidden = S.mode !== "solo" || !undoMoves().length;
    $("#qmSave").hidden = S.mode === "spec" || S.mode === "guest";
    m.hidden = false; b.setAttribute("aria-expanded", "true");
    const r = b.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.round(Math.max(8, Math.min(r.right - w, innerWidth - w - 8))) + "px";
    m.style.top = Math.round(r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8) + "px";
  });
  $("#qmRestart").addEventListener("click", () => { close(); restartDuel(); });
  $("#qmUndo").addEventListener("click", () => { close(); movesOpen(); });
  $("#qmSave").addEventListener("click", () => { close(); saveReplay(); });
  $("#qmSurrender").addEventListener("click", () => { close(); surrender(); });
  document.addEventListener("click", (e) => { if (!m.hidden && !e.target.closest("#quickMenu, #quickBtn")) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
}
/** Tapping outside a panel or pop-up closes it, and the tap still lands on the card or zone under it (Settings can
 *  switch this off). Prompts that need an answer are never closed this way. */
function bindTapOut() {
  document.addEventListener("pointerdown", (e) => {
    if (PREF.tapOut === false) return;
    const s = $("#side");
    if (s.classList.contains("open") && !s.contains(e.target) && !e.target.closest("#sideFab, #sheetChat, dialog")) toggleSide(false);
    const v = $("#pfView"); if (v && !v.hidden && !e.target.closest(".pf-box")) v.hidden = true;
  }, true);
  document.addEventListener("click", (e) => {
    if (PREF.tapOut === false) return;
    const d = e.target;
    if (!(d instanceof HTMLDialogElement) || !d.open || d.id === "infoTop") return;
    const r = d.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;   // inside the box (its padding)
    if (d.id === "ask") { $("#askNo").click(); return; }
    if (d.id === "recDlg" && S.rec) return;
    d.close("cancel");
    // quick navigation: the tap goes on to the pile, card or zone that was under the pop-up
    const u = document.elementFromPoint(e.clientX, e.clientY), go = u && u.closest("#field .zone, #myHand .card, .chain-stack li, .duelist .avatar");
    if (go) setTimeout(() => (u.closest(".card") || go).click(), 30);
  });
}

function rematch() {
  $("#result").hidden = true;
  const ended = S.packet && S.packet.ended;
  if (S.mode === "solo" && S.lastSolo) {
    S.packet = null; S.log = []; $("#log").replaceChildren(); $("#feed").replaceChildren(); S.prevLP = [null, null]; S.fxEnded = false; S.turnStartLP = null; S.lastBlow = 0; S.lastBlowBy = [0, 0]; S.finPromise = null; S.behind = [false, false]; S.comeback = false;
    if (S.match && S.match.over) S.match = { w: [0, 0], game: 0 };
    // in a match the loser of the last duel goes first
    if (S.match && S.match.loserFirst && S.control !== "both") {
      const t = S.match.loserFirst === "me" ? 0 : 1;
      if (t !== S.team) { S.team = t; const n = S.lastSolo.names, b = S.lastSolo.bots; S.lastSolo.names = [n[1], n[0]]; S.lastSolo.bots = Object.fromEntries(Object.entries(b).map(([k, v]) => [String(1 - Number(k)), v])); }
    }
    const { me, opp, noShuffle } = soloDecks();
    const decks = []; decks[S.team] = me; decks[1 - S.team] = opp;
    if (noShuffle) shuffleInPlace(decks[1 - S.team].main);
    timerReset();
    if (S.control === "both") { /* keep seats */ }
    S.duelId = Date.now().toString(36); S.moves = []; S.tbBusy = false; S.tbNext = false; S.leaveCombo = null;
    S.worker.postMessage({ cmd: "start", decks, names: S.lastSolo.names, options: { ...options(), noShuffle }, bots: S.lastSolo.bots, ...learningFor(decks) });
  } else if (S.mode === "host") {
    // The loser of the previous duel goes first.
    const loserHost = ended && ended.winner >= 0 ? (ended.winner === S.hostTeam ? 1 : 0) : undefined;
    S.log = []; $("#log").replaceChildren(); $("#feed").replaceChildren(); S.prevLP = [null, null]; S.fxEnded = false; S.turnStartLP = null; S.lastBlow = 0; S.lastBlowBy = [0, 0]; S.finPromise = null;
    hostStartDuel(loserHost);
  } else if (S.mode === "guest") {
    S.room.send({ to: "host", m: { t: "rematch" } });
    toast("Asked the host for a rematch.");
  }
}

// ----- field construction -----
// Grid (7×5), my side at the bottom. Opponent rows are mirrored.
function buildField() {
  const f = $("#field");
  f.replaceChildren();
  const add = (row, col, id, cls, lbl) => {
    const z = el("div", "zone " + cls);
    z.style.gridRow = row + 1; z.style.gridColumn = col + 1; z.id = id;
    if (lbl) z.append(el("span", "lbl", lbl));
    f.append(z);
    return z;
  };
  add(0, 0, "op-deck", "op pile", "DECK");
  for (let i = 0; i < 5; i++) add(0, 5 - i, "op-s" + i, "op sz" + (i === 0 || i === 4 ? " pz" : ""), "");
  add(0, 6, "op-extra", "op pile", "EXTRA");
  add(1, 0, "op-grave", "op pile", "GY");
  for (let i = 0; i < 5; i++) add(1, 5 - i, "op-m" + i, "op mz", "");
  add(1, 6, "op-field", "op sz", "FIELD");
  add(2, 0, "op-banished", "op pile", "BANISHED");
  add(2, 2, "emz-l", "emz", "EMZ");
  add(2, 4, "emz-r", "emz", "EMZ");
  add(2, 6, "me-banished", "me pile", "BANISHED");
  add(3, 0, "me-field", "me sz", "FIELD");
  for (let i = 0; i < 5; i++) add(3, 1 + i, "me-m" + i, "me mz", "");
  add(3, 6, "me-grave", "me pile", "GY");
  add(4, 0, "me-extra", "me pile", "EXTRA");
  for (let i = 0; i < 5; i++) add(4, 1 + i, "me-s" + i, "me sz" + (i === 0 || i === 4 ? " pz" : ""), "");
  add(4, 6, "me-deck", "me pile", "DECK");
  for (const z of f.querySelectorAll(".zone")) z.addEventListener("click", (e) => onZoneClick(z, e));
  for (const side of ["op", "me"]) { const k = el("div", "mat-skin " + side); k.hidden = true; k.setAttribute("aria-hidden", "true"); f.prepend(k); }
  applySkins();
  const ph = $("#phases");
  ph.replaceChildren();
  for (const [lbl, bit, title] of [["DP", C.PHASE.DRAW, "Draw Phase"], ["SP", C.PHASE.STANDBY, "Standby Phase"], ["M1", C.PHASE.MAIN1, "Main Phase 1"],
    ["BP", C.PHASE.BATTLE_START | C.PHASE.BATTLE_STEP | C.PHASE.DAMAGE | C.PHASE.DAMAGE_CAL | C.PHASE.BATTLE, "Battle Phase"], ["M2", C.PHASE.MAIN2, "Main Phase 2"], ["EP", C.PHASE.END, "End Phase"]]) {
    const b = el("button", null, lbl); b.type = "button"; b.title = title; b.dataset.bits = bit; b.dataset.k = lbl;
    b.dataset.long = { DP: "Draw", SP: "Standby", M1: "Main 1", BP: "Battle", M2: "Main 2", EP: "End Turn" }[lbl];
    b.addEventListener("click", () => phaseClick(lbl));
    ph.append(b);
  }
}

/** Zone element for a field location, from my point of view. */
function zoneId(team, location, seq) {
  const rel = team === S.team ? "me" : "op";
  if (location === C.LOCATION_MZONE) {
    if (seq < 5) return `${rel}-m${seq}`;
    const left = rel === "me" ? seq === 5 : seq === 6;
    return left ? "emz-l" : "emz-r";
  }
  if (location === C.LOCATION_SZONE) return seq < 5 ? `${rel}-s${seq}` : seq === 5 ? `${rel}-field` : null;
  const piles = { [C.LOCATION_GRAVE]: "grave", [C.LOCATION_REMOVED]: "banished", [C.LOCATION_EXTRA]: "extra", [C.LOCATION_DECK]: "deck" };
  return piles[location] ? `${rel}-${piles[location]}` : null;
}

// Card elements are reused while a card looks the same: a redraw keeps the picture already on screen (no reload,
// no flicker) and the page doesn't pile up thousands of thrown-away elements over a long duel.
const CARD_CACHE = new Map();
// body.at-table while the duel table shows (cheaper for the browser than a :has() rule re-checked on every change)
new MutationObserver(() => document.body.classList.toggle("at-table", !$("#table").hidden)).observe($("#table"), { attributes: true, attributeFilter: ["hidden"] });
const CNT_CACHE = new Map(), BACK_CACHE = new Map();
/** Makes `parent` hold exactly `nodes` in order (besides its label and effects marked to stay), moving as little as
 *  possible: nodes already in the right place are not touched. */
function setKids(parent, nodes) {
  const keep = (c) => c.classList.contains("lbl") || c.classList.contains("mat-skin") || c.classList.contains("keep-fx");
  const have = [...parent.children].filter((c) => !keep(c));
  if (have.length === nodes.length && have.every((c, i) => c === nodes[i])) return;
  const set = new Set(nodes);
  for (const c of have) if (!set.has(c)) c.remove();
  let i = 0;
  for (const n of nodes) {
    let cur = parent.firstElementChild, k = 0;
    while (cur && (keep(cur) || k < i)) { if (!keep(cur)) k++; cur = cur.nextElementSibling; }
    if (cur !== n) parent.insertBefore(n, cur);
    i++;
  }
}
function cardSig(c, team, location, seq, opts) {
  return JSON.stringify([c ? [c.code, c.hidden, c.position, c.attack, c.defense, c.link, c.overlays && c.overlays.length, c.counters, c.status & C.STATUS_DISABLED, c.type] : 0, team, location, seq, !!opts.static, S.team]);
}
function cardEl(c, team, location, seq, opts = {}) {
  const ck = key(team, location, seq) + (opts.static ? "s" : ""), sig = cardSig(c, team, location, seq, opts);
  const hit = opts.reuse && CARD_CACHE.get(ck);
  if (hit && hit.sig === sig && !hit.el.querySelector("img[data-stand]")) {
    if (hit.el.style.visibility && !document.querySelector("#flyFx .fly-card")) hit.el.style.visibility = ""; hit.el.classList.remove("act", "selectable", "selected", "picked", "atk-src", "atk-tgt"); return hit.el; }
  const d = el("div", "card");
  if (opts.reuse) CARD_CACHE.set(ck, { sig, el: d });
  d.dataset.key = key(team, location, seq);
  d.dataset.side = team === (S.team === 2 ? 0 : S.team) ? "me" : "op";
  if (c && !c.hidden && c.code) { d.dataset.code = c.code; d.dataset.pos = c.position || 0; d.dataset.loc = location; d.dataset.team = team; }
  if (team !== S.team && S.team !== 2) d.classList.add("op-back");
  const pos = c && c.position;
  const faceDown = !c || c.hidden || (pos && pos & C.POS_FACEDOWN);
  const onField = location === C.LOCATION_MZONE || location === C.LOCATION_SZONE;
  if (location === C.LOCATION_MZONE && pos & C.POS_DEFENSE) d.classList.add("def");
  if (c && !c.hidden && c.code && faceDown && team === S.team && onField) {
    d.classList.add("peek"); d.append(cardImg(c.code, name(c.code)));
  } else if (faceDown && !(c && !c.hidden && location === C.LOCATION_HAND)) {
    if (c && !c.hidden && c.code && (location === C.LOCATION_EXTRA || location === C.LOCATION_REMOVED)) {
      d.append(cardImg(c.code, name(c.code)));
      // a face-down banished card its owner can see: dimmed, with a back-pattern edge and a "Face-down" ribbon,
      // so it never reads as a face-up banished card
      if (location === C.LOCATION_REMOVED) { d.classList.add("fd-ban"); d.title = "Face-down banished"; const r = el("span", "fd-tag", "FACE-DOWN"); r.setAttribute("aria-label", "Face-down"); d.append(r); }
    }
    else d.classList.add("back");
  } else if (c && c.code) d.append(cardImg(c.code, name(c.code)));
  else d.classList.add("back");
  if (c && !c.hidden && c.status & C.STATUS_DISABLED && onField) d.classList.add("negated");
  if (c && !c.hidden && location === C.LOCATION_MZONE && !(pos & C.POS_FACEDOWN) && c.type & C.TYPE.MONSTER) {
    const s = c.type & C.TYPE.LINK ? `${c.attack} / L${c.link}` : `${c.attack} / ${c.defense}`;
    d.append(el("span", "stat", s));
  }
  if (c && !opts.static && onField) cardMarks(d, c, team, location, seq, faceDown);
  else {
    if (c && c.overlays && c.overlays.length) d.append(el("span", "badge", String(c.overlays.length)));
    if (c && c.counters && c.counters.length) d.append(el("span", "badge ctr", String(c.counters.reduce((t, x) => t + x[1], 0))));
  }
  if (!opts.static) {
    d.addEventListener("click", (e) => { e.stopPropagation(); onCardClick(c, team, location, seq, d); });
    d.addEventListener("mouseenter", () => { const f = lookup(team, location, seq), v = f && c && f.code === c.code ? f : c; if (v && !v.hidden && v.code) showInfo(v, team, location, false); });
  }
  return d;
}

// ----- what sits on a card: Xyz Materials under it, counters on it, a Token's mark, a Pendulum Scale -----
// Materials peek out from under the Xyz Monster (their own art) with their Overlay Units circling it; a detached
// material flies off and bursts, an attached one is drawn in. Each kind of counter gets its own marker on top of the
// card (Spell Counters, A-Counters, Venom…) with how many; tap the card for the full names in Card details.
const MARKS = new Map();      // zone key → { ovl, ctr } as last drawn, to animate what changed
const CTR_LOOK = [
  [/spell|magic/i, "✦", "#b98bff"], [/^a-counter|alien/i, "A", "#7fffb0"], [/venom|poison/i, "☠", "#9bff5a"], [/clock|time|turn/i, "◷", "#9fe2ff"],
  [/wedge|fog/i, "☁", "#cfd8ff"], [/kaiju/i, "K", "#ff9a5a"], [/gem|crystal|jewel/i, "◆", "#7fe0ff"], [/flame|fire|burn/i, "🔥", "#ff7a3a"],
  [/ice|freez/i, "❄", "#bfe9ff"], [/guard|shield/i, "⛨", "#ffe08a"], [/bushido|samurai|sword/i, "⚔", "#ffcf5a"], [/thunder|lightning|charge|energy/i, "⚡", "#ffe46b"],
  [/predator|plant/i, "✿", "#ff8fc0"], [/destiny|d counter/i, "D", "#ff6a7a"], [/double|morph/i, "◐", "#ffb347"], [/chronicle|page|book/i, "❧", "#e8d49a"],
];
function ctrLook(name) {
  for (const [re, g, col] of CTR_LOOK) if (re.test(name)) return { g, col };
  const w = String(name || "?").replace(/\s*counter$/i, "").trim();
  return { g: (w[0] || "?").toUpperCase(), col: "#f0b429" };
}
function cardMarks(d, c, team, location, seq, faceDown) {
  const k = key(team, location, seq), prev = MARKS.get(k) || { ovl: 0, ctr: {} }, ov = (c.overlays || []).filter(Boolean);
  const now = { ovl: ov.length, ctr: {}, code: c.code };
  if (prev.code && c.code && prev.code !== c.code) { prev.ovl = 0; prev.ctr = {}; }
  // Xyz Materials: up to three peek out (each with its art), the Overlay Units circle the card
  if (ov.length && location === C.LOCATION_MZONE) {
    d.classList.add("has-ovl");
    const stack = el("span", "ovl-stack"); stack.setAttribute("aria-hidden", "true");
    ov.slice(0, 3).forEach((code, i) => { const m = el("i", "ovl-mat"); m.style.setProperty("--i", i); m.style.backgroundImage = `url("${artUrl(code)}")`; stack.append(m); });
    d.append(stack);
    if (!faceDown) {
      const orbit = el("span", "ovl-orbit"); orbit.setAttribute("aria-hidden", "true"); orbit.style.setProperty("--n", Math.min(ov.length, 8));
      for (let i = 0; i < Math.min(ov.length, 8); i++) { const u = el("i", "ovl-u"); u.style.setProperty("--i", i); orbit.append(u); }
      d.append(orbit);
    }
    const b = el("span", "xyz-b"); b.append(el("i", null, "◈"), el("b", null, String(ov.length))); b.title = `${ov.length} Xyz Material${ov.length === 1 ? "" : "s"}: ` + ov.map((x) => name(x)).join(", ");
    b.setAttribute("aria-label", b.title); d.append(b);
  } else if (ov.length) d.append(el("span", "badge", String(ov.length)));
  // counters: one marker per kind
  if (c.counters && c.counters.length && !faceDown) {
    const row = el("span", "ctr-row");
    for (const [type, n] of c.counters) {
      if (!n) continue;
      const nm = S.db ? S.db.counter(type) : "Counter", lk = ctrLook(nm), m = el("span", "ctr-m");
      m.style.setProperty("--c", lk.col); m.title = `${nm} ×${n}`; m.setAttribute("aria-label", m.title);
      m.append(el("i", null, lk.g), el("b", null, String(n)));
      if ((prev.ctr[type] || 0) !== n && MARKS.has(k)) m.classList.add((prev.ctr[type] || 0) < n ? "up" : "down");
      now.ctr[type] = n; row.append(m);
    }
    if (row.children.length) d.append(row);
  } else if (c.counters && c.counters.length) d.append(el("span", "badge ctr", String(c.counters.reduce((t, x) => t + x[1], 0))));
  // Tokens: a ribbon and a hologram sheen
  if (!faceDown && c.code && location === C.LOCATION_MZONE) {
    const data = S.db && S.db.get(c.code);
    if (data && data.type & C.TYPE.TOKEN) { d.classList.add("is-token"); d.append(el("span", "tok-r", "TOKEN")); }
    // Pendulum Scales on the Pendulum Zones
  } else if (!faceDown && c.code && location === C.LOCATION_SZONE && (seq === 0 || seq === 4)) {
    const data = S.db && S.db.get(c.code);
    if (data && data.type & C.TYPE.PENDULUM && (c.position || 0) & C.POS_FACEUP) {
      const left = (seq === 0) === (team === (S.team === 2 ? 0 : S.team)), sc = seq === 0 ? data.lscale : data.rscale;
      const b = el("span", "pscale " + (left ? "l" : "r"), String(sc)); b.title = `Pendulum Scale ${sc}`; b.setAttribute("aria-label", b.title); d.append(b);
      d.classList.add("in-pz");
    }
  }
  // what changed since it was last drawn: materials attached or detached
  if (!reduceMotion() && !document.hidden && location === C.LOCATION_MZONE && !faceDown) {
    const n = now.ovl, was = prev.code === c.code ? prev.ovl : 0;
    // an Xyz Monster arrives with its materials, gets more, or detaches some: say so on the card
    if (n > was && (!prev.code || prev.code !== c.code)) setTimeout(() => { ovlFx(d, n, true); matFloat(d, `XYZ · ${n} MATERIAL${n === 1 ? "" : "S"}`, "in"); }, 260);
    else if (MARKS.has(k) && n < was) setTimeout(() => { ovlFx(d, was - n, false); matFloat(d, `−${was - n} MATERIAL${was - n === 1 ? "" : "S"}`, "out"); }, 30);
    else if (MARKS.has(k) && n > was) setTimeout(() => { ovlFx(d, n - was, true); matFloat(d, `+${n - was} MATERIAL${n - was === 1 ? "" : "S"}`, "in"); }, 30);
  }
  MARKS.set(k, now);
}
/** A short label that rises from a card ("XYZ · 2 MATERIALS", "−1 MATERIAL"). */
function matFloat(card, text, kind) {
  const r = visRect(card); if (!r) return;
  const t = el("div", "mat-float " + kind, text); t.style.left = r.left + r.width / 2 + "px"; t.style.top = r.top + "px";
  (document.getElementById("bigFx") || document.body).append(t);
  t.animate([{ transform: "translate(-50%,-30%) scale(.6)", opacity: 0 }, { transform: "translate(-50%,-110%) scale(1.08)", opacity: 1, offset: .18 }, { transform: "translate(-50%,-150%) scale(1)", opacity: 1, offset: .75 }, { transform: "translate(-50%,-190%) scale(.96)", opacity: 0 }], { duration: 1700, easing: "cubic-bezier(.2,.8,.3,1)", fill: "both" });
  setTimeout(() => t.remove(), 1800);
}
/** Overlay Units leaving (detached: they fly up and burst) or arriving (drawn into the card). */
function ovlFx(card, n, attach) {
  const r = visRect(card); if (!r) return;
  const box = document.getElementById("bigFx") || document.body, cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < Math.min(n, 5); i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + .6, d0 = Math.max(r.width, r.height) * (attach ? 1.6 : .55);
    const o = el("i", "ovl-fly" + (attach ? " in" : "")); o.style.left = cx + "px"; o.style.top = cy + "px"; box.append(o);
    const from = attach ? `translate(${Math.cos(a) * d0}px, ${Math.sin(a) * d0}px) scale(1.4)` : `translate(${Math.cos(a) * d0}px, ${Math.sin(a) * d0}px) scale(1)`;
    const to = attach ? "translate(0,0) scale(.3)" : `translate(${Math.cos(a) * d0 * 2.4}px, ${Math.sin(a) * d0 * 2.4 - 60}px) scale(.2)`;
    o.animate([{ transform: "translate(-50%,-50%) " + from, opacity: 0 }, { opacity: 1, offset: .2 }, { transform: "translate(-50%,-50%) " + to, opacity: attach ? .9 : 0 }], { duration: 620, delay: i * 70, easing: attach ? "cubic-bezier(.5,0,.8,.5)" : "cubic-bezier(.2,.8,.3,1)", fill: "both" });
    setTimeout(() => o.remove(), 760 + i * 70);
  }
  if (!attach) { const ring = el("i", "ovl-burst"); ring.style.left = cx + "px"; ring.style.top = cy + "px"; box.append(ring); setTimeout(() => ring.remove(), 700); soundOnce("detach", 200); }
  card.classList.remove("ovl-pulse"); void card.offsetWidth; card.classList.add("ovl-pulse"); setTimeout(() => card.classList.remove("ovl-pulse"), 700);
}

// ----- the field shows the damage taken: cracks and embers grow as Life Points fall -----
function matDamage(side, lvl) {
  const f = $("#field");
  let d = f.querySelector(".mat-dmg." + side);
  if (!d) { d = el("div", "mat-dmg " + side); d.setAttribute("aria-hidden", "true"); f.append(d); }
  if (d.dataset.l !== String(lvl)) {
    d.dataset.l = String(lvl);
    if (lvl) { d.classList.remove("hit"); void d.offsetWidth; d.classList.add("hit"); }
  }
  document.querySelector(`.duelist.${side}`).classList.toggle("danger", lvl >= 3);
}

// ----- render -----
// Big moments (the finale before a winning attack, Ace cards) hold the next packets until they've played, so the
// duel never runs ahead of what's on screen.
S.pq = []; S.holdUntil = 0; let pqTimer = 0;
function hold(ms) { S.holdUntil = Math.max(S.holdUntil, Date.now() + ms); }
function onPacket(p) {
  if (openingDue(p)) { S.pq.push(p); S.holdUntil = Date.now() + openingShow(p); pumpPackets(); return; }
  if (S.pq.length || Date.now() < S.holdUntil) { S.pq.push(p); pumpPackets(); return; }
  if (summonFirst(p) || aceFirst(p) || effectFinale(p)) { S.pq.push(p); pumpPackets(); return; }
  applyPacket(p);
}
function pumpPackets() {
  clearTimeout(pqTimer);
  const wait = S.holdUntil - Date.now();
  if (wait > 0) { pqTimer = setTimeout(pumpPackets, wait + 20); return; }
  while (S.pq.length) {
    if (summonFirst(S.pq[0]) || aceFirst(S.pq[0]) || effectFinale(S.pq[0])) { pqTimer = setTimeout(pumpPackets, S.holdUntil - Date.now() + 20); return; }
    applyPacket(S.pq.shift());
    if (Date.now() < S.holdUntil) { pqTimer = setTimeout(pumpPackets, S.holdUntil - Date.now() + 20); return; }
  }
}
// ----- summoning methods: a Fusion, Synchro, Xyz, Link, Ritual, Pendulum or Tribute Summon has its own moment over
// the zone, drawn from where its materials are, before the monster lands. Order in a step: the summoning method, then
// the card's Ace showdown (KodeX Premium), then the entrance its player chose. Settings › Summon animations.
const RSN = { MATERIAL: 0x8, RELEASE: 0x2, SUMMON: 0x10, FUSION: 0x40000, SYNCHRO: 0x80000, RITUAL: 0x100000, XYZ: 0x200000, LINK: 0x10000000 };
function summonPlan(p) {
  const evs = p.events, T = C.TYPE;
  const moves = evs.filter((e) => e.type === M.MOVE && e.from && e.to);
  const chained = evs.some((e) => e.type === M.CHAINING || e.type === M.CHAIN_SOLVING);
  for (const e of evs) {
    if (!(e.type === M.SUMMONING || e.type === M.SPSUMMONING) || e.location !== C.LOCATION_MZONE || !e.code) continue;
    const d = S.db && S.db.get(e.code); if (!d) continue;
    const t = d.type, lv = d.level & 0xff;
    const self = moves.find((m) => m.to.location === C.LOCATION_MZONE && m.to.controller === e.controller && m.to.sequence === e.sequence && Number(m.code) === Number(e.code));
    const fromLoc = self ? self.from.location & ~C.LOCATION_OVERLAY : 0;
    // materials: sent for this summoning method (or for no method in particular, as a combo's steps do)
    const ANY = RSN.FUSION | RSN.SYNCHRO | RSN.XYZ | RSN.LINK | RSN.RITUAL;
    const mats = (bit) => moves.filter((m) => m !== self && m.reason & RSN.MATERIAL && (m.reason & bit || !(m.reason & ANY))).map((m) => ({ ...m.from, code: m.code, mat: true }));
    const plan = (method, from, extra = {}) => ({ method, e, from, level: lv, links: t & T.LINK ? d.link_marker || 0 : 0, ...extra });
    if (e.type === M.SPSUMMONING) {
      for (const [bit, ty, m] of [[RSN.FUSION, T.FUSION, "fusion"], [RSN.SYNCHRO, T.SYNCHRO, "synchro"], [RSN.XYZ, T.XYZ, "xyz"], [RSN.LINK, T.LINK, "link"], [RSN.RITUAL, T.RITUAL, "ritual"]]) {
        if (!(t & ty)) continue;
        const f = mats(bit);
        if (f.length || (fromLoc === C.LOCATION_EXTRA && ty !== T.RITUAL)) return plan(m, f);
      }
      // a Pendulum Summon: Pendulum Monsters from the hand or face-up from the Extra Deck, not by an effect
      const pz = S.packet && S.packet.state && S.packet.state.teams[e.controller] && S.packet.state.teams[e.controller].szone, scale = (c) => c && c.code && !c.hidden && S.db.get(c.code) && S.db.get(c.code).type & T.PENDULUM;
      if (t & T.PENDULUM && !chained && (fromLoc === C.LOCATION_HAND || fromLoc === C.LOCATION_EXTRA) && pz && scale(pz[0]) && scale(pz[4])) {
        const others = evs.filter((x) => x !== e && x.type === M.SPSUMMONING && x.location === C.LOCATION_MZONE && x.controller === e.controller).map((x) => ({ controller: x.controller, location: C.LOCATION_MZONE, sequence: x.sequence, landing: true, code: x.code }));
        return plan("pendulum", others);
      }
    } else {
      const trib = moves.filter((m) => m.reason & RSN.RELEASE && m.reason & RSN.SUMMON).map((m) => m.from);
      if (trib.length) return plan("tribute", trib);
    }
  }
  return null;
}
function summonFirst(p) {
  if (!p || p.smChecked || !p.events) return false;
  p.smChecked = true;
  if (PREF.smFx === "off" || p.seek || document.hidden || reduceMotion() || $("#table").hidden) return false;
  const pl = summonPlan(p); if (!pl) return false;
  const zone = document.getElementById(zoneId(pl.e.controller, C.LOCATION_MZONE, pl.e.sequence)), r = visRect(zone);
  if (!r) return false;
  const extra = {}, ctrl = pl.e.controller, turn = S.packet && S.packet.turn;
  let title = name(pl.e.code);
  if (pl.method === "pendulum") {
    // one Pendulum Summon, one animation: not again for the monsters that are still arriving from it
    if (S.pendFx && S.pendFx.ctrl === ctrl && S.pendFx.turn === turn && Date.now() < S.pendFx.until) return false;
    for (const q of S.pq) {
      if (q === p || !q.events || q.smChecked) continue;
      if (q.events.some((x) => x.type === M.CHAINING || x.type === M.CHAIN_SOLVING)) break;
      const more = q.events.filter((x) => x.type === M.SPSUMMONING && x.location === C.LOCATION_MZONE && x.controller === ctrl);
      if (!more.length) break;
      q.smChecked = true;
      for (const x of more) pl.from.push({ controller: ctrl, location: C.LOCATION_MZONE, sequence: x.sequence, landing: true, code: x.code });
    }
    const pz = S.packet && S.packet.state && S.packet.state.teams[ctrl] && S.packet.state.teams[ctrl].szone;
    extra.scales = [0, 4].map((i) => { const c = pz && pz[i], d = c && c.code && S.db.get(c.code); return d ? { art: artUrl(c.code), n: i ? d.rscale : d.lscale } : { art: "", n: "?" }; });
    const n = 1 + pl.from.filter((w) => w.landing).length;
    if (n > 1) title = `${n} monsters`;
  }
  // where each material was, its picture, Level and whether it is a Tuner (Synchro: the Tuner turns into the rings)
  const from = pl.from.map((w) => {
    const rr = visRect(placeEl(w)) || (w.mat ? visRect(placeEl({ ...w, sequence: 0 })) : null); if (!rr) return null;
    const d = w.code && S.db && S.db.get(w.code);
    return { x: rr.left + rr.width / 2, y: rr.top + rr.height / 2, w: rr.width, h: rr.height, landing: !!w.landing, art: w.code ? artUrl(w.code) : "", lv: d ? d.level & 0xff : 0, tuner: !!(d && d.type & C.TYPE.TUNER) };
  }).filter(Boolean);
  extra.art = artUrl(pl.e.code);
  const at = { x: r.left, y: r.top, w: r.width, h: r.height };
  // the monsters of a Pendulum Summon, in the order they come out (left to right on the field)
  if (pl.method === "pendulum") extra.landing = [{ x: at.x + at.w / 2, y: at.y + at.h / 2, w: at.w, h: at.h, art: artUrl(pl.e.code) }, ...from.filter((f) => f.landing)].sort((a, b) => a.x - b.x);
  const ms = summonFx(pl.method, { at, from, level: pl.level, links: pl.links, title, quick: PREF.smFx === "quick" || (S.mode === "replay" && S.replay && S.replay.speed > 1.5), ...extra });
  if (!ms) return false;
  if (pl.method === "pendulum") S.pendFx = { ctrl, turn, until: Date.now() + ms + 2500 };
  hold(ms + 60);
  return true;
}
/** An Ace card in this packet (summoned, activated, or added to the hand): its showdown plays first, and the packet
 *  (its prompt, chain, reveals and messages) waits until it has finished. */
function aceFirst(p) {
  if (!p || p.aceChecked || !p.events || S.mode === "replay") return false;
  p.aceChecked = true;
  for (const e of p.events) {
    let code = 0, ctl = -1, how = "";
    if ((e.type === M.SUMMONING || e.type === M.SPSUMMONING || e.type === M.FLIPSUMMONING) && e.location === C.LOCATION_MZONE) { code = e.code; ctl = e.controller; how = "summoned"; }
    else if (e.type === M.CHAINING) { code = e.code; ctl = e.controller; how = "activated"; }
    else if (e.type === M.MOVE && e.to && e.to.location === C.LOCATION_HAND && e.from && e.code && (C.LOCATION_DECK | C.LOCATION_GRAVE | C.LOCATION_REMOVED | C.LOCATION_EXTRA) & e.from.location) { code = e.code; ctl = e.to.controller; how = "added to the hand"; }
    if (!code || ctl < 0) continue;
    const fx = fxOf(sideOfTeam(ctl));
    if (!fx.aces.has(cc(code))) continue;
    const before = S.aceLast && S.aceLast[cc(code)];
    showAce(code, ctl, fx, how === "added to the hand" ? how : "");
    if (S.aceLast && S.aceLast[cc(code)] !== before) return true;
  }
  return false;
}
/** A winning blow that isn't an attack (a burn Spell or Trap, a monster effect): the finale plays before the damage
 *  shows, for the card that dealt it. Battle damage already had its finale when the attack was declared. */
function effectFinale(p) {
  if (!p || p.efChecked || !S.packet || !S.packet.state || !p.events) return false;
  p.efChecked = true;
  if (S.lastFinaleAt && Date.now() - S.lastFinaleAt < 9000) return false;
  const lp = S.packet.state.teams.map((t) => t.lp), dmg = [0, 0];
  const DMG = C.PHASE.DAMAGE | C.PHASE.DAMAGE_CAL;
  let src = 0, battle = !!((S.packet.phase & DMG) || (p.phase & DMG));
  for (const e of p.events) {
    if (e.type === M.CHAINING || e.type === M.CHAIN_SOLVING && e.code) src = Number(e.code) || src;
    if (e.type === M.BATTLE || e.type === M.ATTACK || e.type === M.DAMAGE_STEP_START) battle = true;
    if (e.type === M.DAMAGE && (e.player === 0 || e.player === 1)) dmg[e.player] += e.amount || 0;
  }
  const loser = dmg[0] && dmg[0] >= lp[0] ? 0 : dmg[1] && dmg[1] >= lp[1] ? 1 : -1;
  if (loser < 0 || battle) return false;
  const by = 1 - loser, code = src || S.lastBlowBy[by] || S.lastBlow;
  if (!code) return false;
  const sh = finaleOf(by, code), em = finishEmote(by);
  hold(em + sh.ms + 200); S.lastFinaleAt = Date.now() + em + sh.ms;
  setTimeout(() => finale(sh.style, { ms: sh.ms, src: artUrl(code), title: name(code), line: `${name(code)} deals the final blow` }), em);
  return true;
}
/** A replay jumped (back, or ahead): show where it is now, without replaying the effects on the way. */
function applyQuiet(p) {
  S.pq = []; S.holdUntil = 0; clearTimeout(pqTimer);
  for (const id of ["#chainFx", "#bigFx", "#revealFx", "#finFx", "#endFx"]) { const x = document.querySelector(id); if (x) x.replaceChildren(); }
  document.querySelectorAll(".card-fx, .move-fx").forEach((x) => x.replaceChildren());
  document.body.classList.remove("ace-on", "ef-comeback");
  S.fxEnded = !!p.ended; S.finPromise = null;
  if (p.state) S.prevLP = p.state.teams.map((t) => t.lp);
  S.packet = p;
  render(p);
  if (S.rec) S.rec.clip.lp = [null, null];
  if (p.ended) showResult(p); else $("#result").hidden = true;
  replayBarState();
}
function applyPacket(p) {
  const prev = S.packet;
  S.packet = p;
  // a packet held back (a summoning method, an Ace showdown) lands now: the replay bar follows it
  if (S.replay && S.mode === "replay" && $("#rbPos")) replayBarState();
  if (S.rec) recFeed(p);
  if (p.log && p.log.length) for (const l of p.log) addLog("Script: " + l, "sys");
  trackEvents(p);
  for (const e of p.events) logEvent(e, p);
  kxClearSoon();
  const fly = flyCapture(p);
  render(p, prev);
  if (fly) flyRun(fly);
  if (p.seek) { fxQueue.length = 0; fxEndAt = 0; }
  fxEvents(p);
  bigFx(p);
  comboFx(p, !!fly);
  if (S.mode === "replay" && S.replay && S.replay.combo && p.combo && p.combo.last && !p.seek && S.replay.endOf !== p) {
    S.replay.endOf = p;
    comboEnd(S.replay.combo).then((ok) => { const r = S.rec; if (ok && r && r.waitCombo && !r.outro) setTimeout(() => { if (S.rec === r) recStop(true); }, 700); });
  }
  const wait = p.seek ? 0 : fxStart();
  // a chain link plays out before anything else can be activated: the next step and the next question wait for it
  if (wait > 60) { hold(wait); S.actions = null; closeSheet(); setTimeout(() => { if (S.packet === p) handlePrompt(p); }, wait); }
  else handlePrompt(p);
  if (p.ended) showResult(p);
}

let TINY_RAF = 0;
function render(p) {
  if ($("#sheet")?.classList.contains("tiny") && !TINY_RAF) TINY_RAF = requestAnimationFrame(() => { TINY_RAF = 0; placeTiny(); });
  if (!p.state) return;
  const st = p.state;
  const me = S.team === 2 ? 0 : S.team, op = 1 - me;
  $("#meName").textContent = p.names[me];
  $("#opName").textContent = p.names[op];
  if (!profileOf("me")) $("#meAvatar").textContent = (p.names[me] || "?").trim().charAt(0).toUpperCase();
  if (!profileOf("op")) $("#opAvatar").textContent = (p.names[op] || "?").trim().charAt(0).toUpperCase();
  if (!S.pfDrawn) { S.pfDrawn = true; renderProfiles(); }
  $("#turnNo").textContent = `Turn ${p.turn}`;
  document.querySelector(".duelist.me").classList.toggle("active", !p.ended && p.turnPlayer === me);
  document.querySelector(".duelist.op").classList.toggle("active", !p.ended && p.turnPlayer === op);
  document.body.classList.toggle("op-turn", !p.ended && p.turnPlayer === op);
  $("#loading").hidden = true;
  const lpMax = Math.max(options().lp, 1);
  for (const [t, id] of [[me, "me"], [op, "op"]]) {
    const z = st.teams[t];
    const prev = S.prevLP[t];
    $(`#${id}LP`).textContent = z.lp;
    $(`#${id}LPBar`).style.width = Math.min(100, (z.lp / lpMax) * 100) + "%";
    if (prev != null && prev !== z.lp) {
      const pop = el("span", "lp-pop " + (z.lp < prev ? "minus" : "plus"), (z.lp < prev ? "−" : "+") + Math.abs(z.lp - prev));
      $(`#${id}LP`).append(pop); setTimeout(() => pop.remove(), 1400);
    }
    S.prevLP[t] = z.lp;
    const ratio = z.lp / lpMax, lvl = z.lp <= 0 ? 4 : ratio <= .1 ? 4 : ratio <= .25 ? 3 : ratio <= .5 ? 2 : ratio <= .75 ? 1 : 0;
    matDamage(id, lvl);
    $(`#${id}Meta`).textContent = `Hand ${z.hand.length} · Deck ${z.deck}`;
  }
  // The field is updated in place: a card that hasn't changed keeps its element where it is (taking every card off
  // the page and putting it back on each update made pictures blink on phones). Only what changed is touched.
  const want = new Map();
  const put = (zone, node) => { if (!zone) return; let l = want.get(zone); if (!l) want.set(zone, l = []); l.push(node); };
  // a pile is drawn as a stack of cards: the more cards, the thicker (on the tilted field it reads as 3D)
  const stk = (zone, n) => { let c = CNT_CACHE.get(zone.id + ":stk"); if (!c) { c = el("span", "stk"); c.setAttribute("aria-hidden", "true"); CNT_CACHE.set(zone.id + ":stk", c); } const t = n > 1 ? Math.max(2, Math.round(Math.min(n, 60) * 0.16)) : 0; c.style.setProperty("--t", t + "px"); c.hidden = !t; return c; };
  const cnt = (zone, n) => { let c = CNT_CACHE.get(zone.id); if (!c) { c = el("span", "cnt"); CNT_CACHE.set(zone.id, c); } if (c.textContent !== String(n)) c.textContent = String(n); return c; };
  for (const t of [0, 1]) {
    const z = st.teams[t];
    z.mzone.forEach((c, i) => { if (c) put(document.getElementById(zoneId(t, C.LOCATION_MZONE, i)), cardEl(c, t, C.LOCATION_MZONE, i, { reuse: true })); });
    z.szone.forEach((c, i) => { const id = zoneId(t, C.LOCATION_SZONE, i); if (c && id) put(document.getElementById(id), cardEl(c, t, C.LOCATION_SZONE, i, { reuse: true })); });
    const rel = t === me ? "me" : "op";
    for (const [k, loc] of [["grave", C.LOCATION_GRAVE], ["banished", C.LOCATION_REMOVED], ["extra", C.LOCATION_EXTRA]]) {
      const list = z[k];
      const zone = document.getElementById(`${rel}-${k}`);
      if (list.length) {
        const top = k === "extra" ? (list.slice().reverse().find((c) => c && !c.hidden && c.position & C.POS_FACEUP) || list[list.length - 1]) : list[list.length - 1];
        const idx = list.indexOf(top);
        const back = k === "extra" && t === me && !(top.position & C.POS_FACEUP);
        let d;
        if (back || (k === "extra" && (!top || top.hidden))) { d = BACK_CACHE.get(zone.id); if (!d) { d = el("div", "card back"); d.dataset.side = rel; if (rel === "op") d.classList.add("op-back"); BACK_CACHE.set(zone.id, d); } }
        else d = cardEl(top, t, loc, idx, { static: true, reuse: true });
        put(zone, stk(zone, list.length)); put(zone, d); put(zone, cnt(zone, list.length));
      }
    }
    const deckZone = document.getElementById(`${rel}-deck`);
    if (z.deck) {
      const dk = "deck:" + rel + ":" + (z.deckTop || 0);
      let d = BACK_CACHE.get(dk);
      if (!d) { d = el("div", "card back"); d.dataset.side = rel; if (rel === "op") d.classList.add("op-back"); if (z.deckTop) { d.className = "card"; d.append(cardImg(z.deckTop, name(z.deckTop))); } BACK_CACHE.set(dk, d); }
      put(deckZone, stk(deckZone, z.deck)); put(deckZone, d); put(deckZone, cnt(deckZone, z.deck));
    }
  }
  for (const z of document.querySelectorAll("#field .zone")) {
    setKids(z, want.get(z) || []);
    z.classList.remove("free", "picked");
    z.classList.toggle("filled", !!(want.get(z) || []).some((n) => n.classList.contains("card")));
  }
  // hands
  const mh = $("#myHand"), oh = $("#opHand");
  setKids(mh, st.teams[me].hand.map((c, i) => cardEl(c, me, C.LOCATION_HAND, i, { reuse: true })));
  setKids(oh, st.teams[op].hand.map((c, i) => cardEl(c, op, C.LOCATION_HAND, i, { reuse: true })));
  if (!S.fitted) { S.fitted = true; fitTable(); }
  fitHands();
  // chain (redrawn only when it changes)
  const ch = $("#chain"), chSig = st.chain.map((l) => l.code + ":" + l.controller).join(",");
  if (ch.dataset.sig !== chSig) {
    ch.dataset.sig = chSig;
    ch.replaceChildren();
    st.chain.forEach((link, i) => {
      const li = el("li"); li.append(el("b", null, String(i + 1)));
      const im = cardImg(link.code, name(link.code)); im.title = `Chain ${i + 1}: ${name(link.code)}`; li.append(im);
      li.addEventListener("click", () => showInfo({ code: link.code }, link.controller, link.location));
      ch.append(li);
    });
  }
  // phases
  const phaseBits = p.phase;
  document.querySelectorAll("#phases button").forEach((b) => { b.classList.toggle("now", !!(phaseBits & Number(b.dataset.bits))); b.classList.remove("go"); });
  $("#phases").title = `Turn ${p.turn}`;
  const mine = p.waitingFor === me && S.mode !== "spec" && S.mode !== "replay";
  $("#quickBtn").hidden = S.mode === "replay" || S.mode === "spec" || !!p.ended;
  placeQuick();
  if (p.ended || !S.chainLinks.length && !(p.events || []).some((e) => e.type === M.BECOME_TARGET)) { if (S.targets.size && !fxQueue.length && !fxBusy) S.targets.clear(); }
  applyTargets();
  const st2 = $("#status");
  st2.classList.toggle("mine", mine);
  cbStep(S.mode === "replay" && p.combo ? p.combo : null);
  { const cap = $("#rbCap"); if (cap) { const on = S.mode === "replay" && !!p.combo; cap.hidden = !on; if (on) cap.textContent = `${p.combo.what || p.combo.caption || ""}${p.combo.note ? " · " + p.combo.note : ""}`; } }
  if (S.mode === "replay" && p.combo) setStatus(`${p.combo.step ? `Step ${p.combo.step}/${p.combo.steps} · ` : ""}${p.combo.caption}${p.combo.note ? " · " + p.combo.note : ""}`);
  else if (S.mode === "replay" && !p.ended) setStatus(`Replay · ${p.names.join(" vs ")}${p.waitingFor >= 0 ? ` · ${p.names[p.waitingFor]} is deciding` : ""}`);
  else if (p.ended) setStatus("Duel over.");
  else if (mine) setStatus("Your move");
  else if (p.waitingFor >= 0) setStatus(`Waiting for ${p.names[p.waitingFor]}…`);
  else setStatus("");
}
function setStatus(t) { const st = $("#status"); if (st.textContent === t) return; st.textContent = t; clearTimeout(setStatus.q); setStatus.q = setTimeout(() => { const q = $("#quickBar"); if (q && !q.hidden) placeQuick(); }, 150); }

// ----- card info -----
// Card details always sit on top. An open pop-up (a modal <dialog>, e.g. the Extra Deck or GY list) is drawn in the
// browser's top layer, above any z-index, so while one is open the details move into their own modal on top of it.
function otherModalOpen() {
  try { return [...document.querySelectorAll("dialog:modal")].some((d) => d.id !== "infoTop"); }
  catch (e) { return [...document.querySelectorAll("dialog[open]")].some((d) => d.id !== "infoTop"); }
}
function infoTop() {
  let d = $("#infoTop");
  if (d) return d;
  d = document.createElement("dialog"); d.id = "infoTop"; d.className = "info-top"; d.setAttribute("aria-label", "Card details");
  const i = $("#info"), home = i.parentNode, next = i.nextSibling;
  // "close" arrives a moment after close(): if the details were opened again for another card meanwhile (a tap on
  // the next card of the Extra Deck list), they stay open with that card
  d.addEventListener("close", () => { if (d.open) return; i.classList.remove("open"); home.insertBefore(i, next); document.body.classList.remove("info-over"); });
  // a tap beside the details closes them and goes on to the card or button under it (quick navigation)
  d.addEventListener("click", (e) => {
    if (e.target !== d) return;
    d.close();
    if (PREF.tapOut === false) return;
    const u = document.elementFromPoint(e.clientX, e.clientY), go = u && u.closest(".card, .opt, .zone, button, li");
    if (go && !go.closest("#info")) go.click();
  });
  document.body.append(d);
  return d;
}
// In landscape the details go inside the open pop-up itself (drawn at the left of the screen, beside it): a second
// modal on top would freeze the pop-up, so its list (a long Extra Deck, a Graveyard) could no longer be scrolled.
let INFO_HOME = null;
function infoHome() {
  const i = $("#info");
  if (!i.classList.contains("in-dlg") || !INFO_HOME) return;
  i.classList.remove("in-dlg", "open"); INFO_HOME[0].insertBefore(i, INFO_HOME[1]); INFO_HOME = null;
  if (!document.querySelector("#infoTop[open]")) document.body.classList.remove("info-over");
}
function openInfo() {
  const i = $("#info");
  if (otherModalOpen()) {
    const host = LANDSCAPE.matches && [...document.querySelectorAll("dialog[open]")].filter((d) => d.id !== "infoTop" && d.contains(i) === false).pop();
    if (host || i.classList.contains("in-dlg")) {
      if (host && i.parentNode !== host) {
        if (!INFO_HOME) INFO_HOME = [i.parentNode, i.nextSibling];
        host.append(i); i.classList.add("in-dlg");
        if (!host.dataset.infoHome) { host.dataset.infoHome = "1"; host.addEventListener("close", () => { if ($("#info").parentNode === host) infoHome(); }); }
      }
      document.body.classList.add("info-over");
    } else { const d = infoTop(); if (i.parentNode !== d) d.append(i); if (!d.open) d.showModal(); document.body.classList.add("info-over"); }
  }
  i.classList.add("open");
}
function closeInfo() {
  $("#info").classList.remove("open");
  infoHome();
  const d = $("#infoTop"); if (d && d.open) d.close();
}
const LANDSCAPE = matchMedia("(orientation: landscape) and (min-width: 640px)");
function showInfo(c, team, location, open = true) {
  if (!c || !c.code) return;
  const panel = $("#info");
  // landscape: the card goes to the left of the table (Settings › Left of the table), not over the field
  if (lpRoute()) {
    if (open === true && panel.classList.contains("open")) closeInfo();
    lpShow(c, team, location);
    return;
  }
  if (open === false && !panel.classList.contains("open") && !LANDSCAPE.matches) return;
  if (open === true) openInfo();
  // in landscape a tapped card always shows on the Card tab (not left behind Log or Settings); hovering never switches
  if (open !== false && LANDSCAPE.matches) selectTab(document.querySelector('.dock-tabs [data-tab="card"]'));
  const b = $("#infoBody");
  b.replaceChildren();
  fillInfo(b, c, team, location);
  rulingsBlock(b, c.code, false);
}
// ----- the left of the table in landscape: the card you looked at (default), the duel log, or the chat -----
// While a chain is built and resolves, the card makes way for the log; a moment after it resolves, the card is back.
const LARGE = matchMedia("(orientation: landscape) and (min-width: 1500px) and (min-height: 800px)");
const lpOn = () => LANDSCAPE.matches && !LARGE.matches;
/** Does a card someone looks at go to the left of the table (rather than the card details panel)? */
const lpRoute = () => lpOn() && PREF.leftPane === "card" && !otherModalOpen();
let CHAT_HOME = null;
function lpShow(c, team, location) {
  const b = $("#lpaneBody"); if (!b) return;
  b.replaceChildren(); fillInfo(b, c, team, location); rulingsBlock(b, c.code, false); b.scrollTop = 0;
  S.lpCard = { c, team, location };
  $("#lpane").classList.add("has");
}
function lpHold(on) {
  const B = document.body; clearTimeout(lpHold.t);
  if (on) { if (PREF.leftPane === "card") B.classList.add("lp-hold"); return; }
  if (B.classList.contains("lp-hold")) lpHold.t = setTimeout(() => B.classList.remove("lp-hold"), 1600);
}
function leftPane(mode) {
  mode = ["card", "log", "chat"].includes(mode) ? mode : "card";
  PREF.leftPane = mode;
  const B = document.body;
  B.classList.remove("lp-card", "lp-log", "lp-chat", "lp-hold");
  B.classList.add("lp-" + mode);
  const chat = document.querySelector(".chat[data-pane=chat]"), box = $("#lchat");
  if (!chat || !box) return;
  if (!CHAT_HOME) { CHAT_HOME = document.createComment("chat"); chat.before(CHAT_HOME); }
  if (mode === "chat" && lpOn()) { box.append(chat); chat.hidden = false; for (const t of document.querySelectorAll('.tabs [data-tab="chat"]')) t.classList.remove("unread"); S.unread = 0; badge(); }
  else if (chat.parentNode === box) { CHAT_HOME.after(chat); const t = document.querySelector('#side .tabs [aria-selected="true"]'); chat.hidden = !t || t.dataset.tab !== "chat"; }
}
/** Card details (art, type, stats, text, materials) into `b`. */
function fillInfo(b, c, team, location) {
  const data = S.db.get(c.code);
  const img = cardImg(c.code, name(c.code)); img.classList.add("info-img");
  const def = location === C.LOCATION_MZONE && c.position && (c.position & C.POS_DEFENSE) && !(c.position & C.POS_FACEDOWN);
  if (def) {
    const w = el("div", "info-art def" + (team !== S.team && S.team !== 2 ? " op" : "")); w.append(img); b.append(w);
  } else b.append(img);
  b.append(el("div", "info-name", data ? data.name : `#${c.code}`));
  if (data) {
    const pills = el("div", "pills");
    const pill = (t, hi) => pills.append(el("span", "pill" + (hi ? " hi" : ""), t));
    const bn = S.ban && (S.ban[c.code] ?? S.ban[cc(c.code)]);
    if (bn !== undefined) pills.append(el("span", "pill ban b" + bn, ["Forbidden", "Limited", "Semi-Limited"][bn]));
    if (def) pill("Defense Position", true);
    else if (location === C.LOCATION_MZONE && c.position && (c.position & C.POS_ATTACK) && data.type & C.TYPE.MONSTER) pill("Attack Position", true);
    if (data.type & C.TYPE.MONSTER) {
      pill(attributeName(data.attribute), true);
      pill(raceName(data.race));
      const kinds = S.db.typeLine(data).replace(/^\[|\]$/g, "").split(" / ").slice(1);
      kinds.forEach((k) => pill(k));
    } else pill(S.db.typeLine(data), true);
    b.append(pills);
    if (data.type & C.TYPE.MONSTER) {
      const stats = el("div", "stats");
      const stat = (label, v, base) => {
        const d = el("div", "stat"); d.append(el("b", null, label));
        d.append(el("span", base == null ? "" : v > base ? "up" : v < base ? "down" : "", v < 0 ? "?" : String(v)));
        stats.append(d);
      };
      const isLink = data.type & C.TYPE.LINK, isXyz = data.type & C.TYPE.XYZ;
      stat(isLink ? "Link" : isXyz ? "Rank" : "Level", isLink ? (c.link || countBits(data.link_marker)) : (isXyz ? c.rank : c.level) || data.level);
      stat("ATK", c.attack ?? data.atk, data.atk);
      if (!isLink) stat("DEF", c.defense ?? data.def, data.def);
      if (data.type & C.TYPE.PENDULUM) stat("Scale", c.lscale ?? data.lscale);
      b.append(stats);
    }
    b.append(el("div", "info-text", data.desc));
  }
  // what is on it and around it: its materials, counters, what affects it and the game's rules on it right now
  if (c.overlays && c.overlays.length) b.append(materialsBlock(c.overlays));
  if (c.counters && c.counters.length) {
    const box = el("div", "info-sec"); box.append(el("div", "is-h", "Counters"));
    const row = el("div", "is-chips"); for (const [k, n] of c.counters) row.append(el("span", "is-chip", `${S.db.counter(k)} × ${n}`));
    box.append(row); b.append(box);
  }
  const fx = statusList(c, team, location);
  if (c.status & C.STATUS_DISABLED && !fx.some((x) => x.k === "neg")) fx.unshift({ k: "neg", by: [{ k: "neg", by: 0 }] });
  const rules = fx.filter((x) => STATUS_TEXT[x.k][2]), effects = fx.filter((x) => !STATUS_TEXT[x.k][2]);
  if (effects.length) b.append(statusBlock(effects, "Status effects"));
  if (rules.length) b.append(statusBlock(rules, "Game rules on this card"));
}
/** The Xyz Materials (or other cards) attached to a card: each one's picture and name; tap one to read it. */
function materialsBlock(list) {
  const box = el("div", "info-sec"); box.append(el("div", "is-h", `Materials attached · ${list.length}`));
  const row = el("div", "is-mats");
  for (const code of list) {
    const b = el("button", "is-mat"); b.type = "button"; b.title = code ? name(code) : "Face-down material";
    if (code) { const im = cardImg(code, name(code)); b.append(im); } else b.append(el("span", "is-back"));
    b.append(el("small", null, code ? name(code) : "Face-down"));
    if (code) b.addEventListener("click", (e) => { e.stopPropagation(); showInfo({ code }, 0, C.LOCATION_OVERLAY, true); }); else b.disabled = true;
    row.append(b);
  }
  box.append(row); return box;
}
// ----- status effects: what is affecting a card right now and which card it comes from (asked of the engine after every step) -----
const STATUS_TEXT = {
  d: ["Cannot be destroyed", "good"], db: ["Cannot be destroyed by battle", "good"], de: ["Cannot be destroyed by card effects", "good"], dc: ["Protected from destruction a limited number of times", "good"],
  nr: ["Cannot be banished", "good"], ng: ["Cannot be sent to the Graveyard", "good"], nh: ["Cannot be returned to the hand", "good"], nd: ["Cannot be returned to the Deck", "good"],
  nt: ["Cannot be targeted by card effects", "good"], nb: ["Cannot be chosen as an attack target", "good"], im: ["Unaffected by certain card effects", "good"],
  nrl: ["Cannot be Tributed", "note"], nts: ["Cannot be Tributed for a Tribute Summon", "note"],
  mf: ["Cannot be used as Fusion Material", "note"], ms: ["Cannot be used as Synchro Material", "note"], mx: ["Cannot be used as Xyz Material", "note"], ml: ["Cannot be used as Link Material", "note"],
  na: ["Cannot attack", "bad"], nda: ["Cannot attack directly", "bad"], ma: ["Must attack if able", "bad"],
  dir: ["Can attack directly", "good"], xa: ["Can make extra attacks", "good"], all: ["Can attack every monster once each", "good"], pi: ["Inflicts piercing battle damage", "good"],
  neg: ["Effects are negated", "bad"], ntr: ["Cannot activate its effects", "bad"], np: ["Battle position cannot be changed", "note"], nc: ["Control cannot change", "note"],
  atk: ["ATK is changed", "note"], def: ["DEF is changed", "note"], lv: ["Goes somewhere else when it leaves the field", "note"], nbd: ["No battle damage from its battles", "note"],
  // the game's own rules (third value: shown under "Game rules"; fourth: the cards it names follow without "from")
  sf: ["Fusion Summoned", "info", 1], ss: ["Synchro Summoned", "info", 1], sx: ["Xyz Summoned", "info", 1], sl: ["Link Summoned", "info", 1], sr: ["Ritual Summoned", "info", 1],
  sp: ["Pendulum Summoned", "info", 1], sa: ["Tribute Summoned", "info", 1], sn: ["Normal Summoned", "info", 1], sk: ["Special Summoned", "info", 1],
  st: ["Summoned this turn: its battle position can't be changed this turn", "note", 1], pc: ["Its battle position was already changed this turn", "note", 1],
  atkd: ["Has attacked this turn", "note", 1], set: ["Set this turn: it can be activated from your next turn", "note", 1],
  gem: ["Gemini: Summoned twice, it is an Effect Monster", "good", 1], ctl: ["Controlled by the player who doesn't own it", "note", 1],
  eqt: ["Equipped to", "info", 1, 1], eqd: ["Equipped with", "info", 1, 1], tgt: ["Targets", "info", 1, 1],
};
function statusList(c, team, location) {
  const out = [], add = (x) => { const o = out.find((v) => v.k === x.k); if (o) { if (!o.by.some((b) => b.by === x.by)) o.by.push(x); } else if (STATUS_TEXT[x.k]) out.push({ k: x.k, by: [x] }); };
  for (const x of c.fx || []) add(x);
  // rules on the whole side (e.g. "neither player can banish cards") apply to its cards on the field too
  const onField = location === C.LOCATION_MZONE || location === C.LOCATION_SZONE, z = onField && S.packet && S.packet.state && S.packet.state.teams[team];
  if (z && z.rules && !c.hidden && (c.position == null || c.position & C.POS_FACEUP)) for (const x of z.rules) add({ ...x, side: true });
  return out;
}
function statusBlock(list, title = "Status effects") {
  const box = el("div", "info-status"); box.append(el("div", "is-h", title));
  for (const x of list) {
    const [text, tone, rule, rel] = STATUS_TEXT[x.k], row = el("div", "is-row " + tone), why = el("span", "is-why");
    row.append(el("i"), el("b", null, text));
    if (rule && !rel) { box.append(row); continue; }
    why.append(rel ? "" : x.by.length > 1 ? "from " : x.by[0].self ? "" : x.by[0].side ? "applies to this side, from " : "from ");
    x.by.forEach((v, i) => {
      if (i) why.append(i === x.by.length - 1 ? " and " : ", ");
      if (v.self && x.by.length === 1) { why.append("its own effect"); return; }
      const a = el("button", "is-src", v.self ? "its own effect" : v.by ? name(v.by) : "a card effect"); a.type = "button";
      if (v.by && !v.self) a.addEventListener("click", (e) => { e.stopPropagation(); showInfo({ code: v.by }, 0, 0, true); }); else a.disabled = true;
      why.append(a);
    });
    row.append(why); box.append(row);
  }
  return box;
}
/** Official rulings for a card, read in place (online), plus a way to open the card in KodeX. */
function rulingsBlock(b, code, auto) {
  const data = S.db.get(code);
  const cid = data && data.alias && Math.abs(data.alias - code) < 20 ? data.alias : code;
  const box = el("section", "rulings");
  const head = el("div", "rulings-head");
  const load = el("button", "btn small primary", "Show rulings"); load.type = "button";
  const kx = el("a", "btn small ghost", "Open in KodeX");
  kx.href = `${BUNDLED ? SITE : ""}/#card=${cid}`; kx.target = "_blank"; kx.rel = "noopener";
  // Inside the KodeX app the app itself shows the card (with rulings saved for offline use).
  if (window.parent !== window) kx.addEventListener("click", (e) => { e.preventDefault(); window.parent.postMessage({ kx: "rulings", id: cid }, "*"); });
  head.append(el("h4", null, "Rulings"), load, kx);
  const list = el("div", "rulings-list");
  box.append(head, list);
  b.append(box);
  const go = async () => {
    load.disabled = true; load.textContent = "Loading…";
    list.replaceChildren(el("div", "rulings-skel"), el("div", "rulings-skel"));
    try {
      const items = await rulingsFor(data ? data.name : String(code));
      list.replaceChildren();
      load.remove();
      if (!items.length) { list.append(el("p", "hint", "No official Q&A for this card yet.")); return; }
      head.querySelector("h4").textContent = `Rulings (${items.length})`;
      items.forEach((r, i) => {
        const d = el("details", "ruling"); if (i === 0) d.open = true;
        d.style.setProperty("--i", String(Math.min(i, 12)));
        const sm = el("summary"); sm.append(el("span", "rq", "Q"), el("span", null, r.q));
        d.append(sm);
        const a = el("div", "ra"); a.append(el("span", "rq a", "A"), el("span", null, r.a)); d.append(a);
        if (r.date) d.append(el("small", "rdate", r.date));
        list.append(d);
      });
    } catch {
      load.disabled = false; load.textContent = "Try again";
      list.replaceChildren(el("p", "hint", window.parent !== window ? "Rulings need a connection here. Open the card in KodeX to read your saved rulings." : "Couldn't load rulings. Check your connection."));
    }
  };
  load.addEventListener("click", go);
  if (auto) go();
}

// ----- deck cards in the lobby: hover preview (mouse) and full details with rulings (tap/click) -----
const canHover = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
let hoverTimer = 0;
function peekable(node, code, { click = true } = {}) {
  node.dataset.code = code;
  node.addEventListener("pointerenter", () => {
    if (!canHover()) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => showHoverPeek(node, code), 140);
  });
  node.addEventListener("pointerleave", hideHoverPeek);
  if (click) node.addEventListener("click", () => { hideHoverPeek(); openPeek(code); });
}
function showHoverPeek(node, code) {
  const h = $("#hoverPeek");
  h.replaceChildren();
  fillInfo(h, { code }, S.team, 0);
  const rul = el("div", "peek-rul", "Checking rulings…");
  h.append(rul, el("div", "peek-tip", "Click for full rulings"));
  const data = S.db.get(code);
  rulingsFor(data ? data.name : String(code)).then((items) => {
    if (!rul.isConnected) return;
    rul.replaceChildren();
    if (!items.length) { rul.textContent = "No official Q&A yet"; return; }
    rul.append(el("b", null, `${items.length} ruling${items.length > 1 ? "s" : ""}`), el("span", null, items[0].q.length > 160 ? items[0].q.slice(0, 157) + "…" : items[0].q));
  }).catch(() => { if (rul.isConnected) rul.textContent = "Rulings need a connection"; });
  h.hidden = false;
  const r = node.getBoundingClientRect(), w = h.offsetWidth, ht = h.offsetHeight;
  let x = r.right + 12; if (x + w > innerWidth - 8) x = r.left - w - 12; if (x < 8) x = 8;
  let y = r.top + r.height / 2 - ht / 2; y = Math.max(8, Math.min(y, innerHeight - ht - 8));
  h.style.left = x + "px"; h.style.top = y + "px";
  requestAnimationFrame(() => h.classList.add("in"));
}
function hideHoverPeek() { clearTimeout(hoverTimer); const h = $("#hoverPeek"); h.classList.remove("in"); h.hidden = true; }
function openPeek(code) {
  const d = $("#peek"), b = $("#peekBody");
  b.replaceChildren();
  const info = el("div", "peek-info");
  fillInfo(info, { code }, S.team, 0);
  b.append(info);
  rulingsBlock(b, code, true);
  if (!d.open) d.showModal();
  b.scrollTop = 0;
}
const countBits = (n) => { let k = 0; while (n) { k += n & 1; n >>>= 1; } return k; };

// ----- clicks -----
function lookup(team, location, seq) {
  const t = S.packet && S.packet.state && S.packet.state.teams[team];
  if (!t) return null;
  const m = { [C.LOCATION_HAND]: "hand", [C.LOCATION_MZONE]: "mzone", [C.LOCATION_SZONE]: "szone", [C.LOCATION_GRAVE]: "grave", [C.LOCATION_REMOVED]: "banished", [C.LOCATION_EXTRA]: "extra" }[location];
  return m ? t[m][seq] : null;
}

function onZoneClick(z, e) {
  if (S.sel && S.sel.places && z.classList.contains("free")) { togglePlace(z); return; }
  const id = z.id;
  const m = /^(me|op)-(grave|banished|extra|deck)$/.exec(id);
  if (m) openPile(m[1] === "me" ? S.team : 1 - S.team, m[2]);
}

function onCardClick(c, team, location, seq, d) {
  // a card keeps its element between updates, so read it fresh: what affects it may have changed since it was drawn
  const fresh = lookup(team, location, seq); if (fresh && c && fresh.code === c.code) c = fresh;
  const peek = c && !c.hidden && c.code;
  if (peek) showInfo(c, team, location, "render");
  const k = key(team, location, seq);
  if (S.sel && S.sel.byKey && S.sel.byKey.has(k)) { S.sel.pickKey(k); return; }
  const acts = S.actions && S.actions.get(k);
  if (acts && acts.length) { showMenu(d, c, acts); return; }
  if (peek && !lpRoute()) openInfo();
  const pile = { [C.LOCATION_GRAVE]: "grave", [C.LOCATION_REMOVED]: "banished", [C.LOCATION_EXTRA]: "extra" }[location];
  if (pile) openPile(team, pile);
}

/** A small icon for an action, read from its label (Normal Summon, Set, Activate, Attack…). */
const MENU_ICON = [
  [/^card details/i, '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'],
  [/attack/i, '<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/>'],
  [/special summon|pendulum summon|link summon|synchro|xyz|fusion|ritual/i, '<path d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6 7 18.2l1.9-5.8L4 8.8h6.1z"/>'],
  [/normal summon|tribute summon|summon/i, '<path d="M12 19V5M5 12l7-7 7 7"/>'],
  [/^set|set\b/i, '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8h6M9 12h6"/>'],
  [/activate|use|apply/i, '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'],
  [/position|flip|change/i, '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>'],
];
const menuIcon = (label) => { const m = MENU_ICON.find(([rx]) => rx.test(label)); return m ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${m[1]}</svg>` : '<i aria-hidden="true"></i>'; };
function showMenu(anchor, c, acts) {
  const m = $("#menu");
  m.replaceChildren();
  if (c && c.code) {
    const t = el("div", "menu-title"); const im = cardImg(c.code, ""); im.classList.add("menu-art"); t.append(im, el("span", null, name(c.code))); m.append(t);
  }
  acts.forEach((a, i) => {
    const b = el("button", i === 0 ? "pri" : null); b.type = "button"; b.setAttribute("role", "menuitem");
    b.innerHTML = menuIcon(a.label); b.append(el("span", null, a.label));
    b.addEventListener("click", () => { hideMenu(); try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* no vibration */ } a.run(); });
    m.append(b);
  });
  const cd = c && c.code && S.db.get(c.code);
  if (cd && cd.type & (C.TYPE.SPELL | C.TYPE.TRAP) && acts.every((x) => /^Set\b/.test(x.label)))
    m.append(el("div", "menu-note", cd.type & C.TYPE.TRAP ? "Traps are Set first and activated on a later turn." : "Can't be activated right now: its conditions aren't met, its once-per-turn was used, or another effect is stopping it."));
  if (c && c.code) {
    const info = el("button", "info-b"); info.type = "button"; info.innerHTML = menuIcon("Card details"); info.append(el("span", null, "Card details"));
    info.addEventListener("click", () => { hideMenu(); if (lpRoute()) { const p = $("#lpane"); p.classList.remove("ping"); void p.offsetWidth; p.classList.add("ping"); } else openInfo(); });
    m.append(info);
  }
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  let x = r.left + r.width / 2 - w / 2, y = r.top - h - 8;
  if (y < 60) y = r.bottom + 8;
  x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
  y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
  m.style.left = x + "px"; m.style.top = y + "px";
  m.querySelector("button").focus();
}
function hideMenu() { $("#menu").hidden = true; }
/** A button for an action on a card in a list: "Activate" in bold with the effect in small print under it (3 lines;
 *  the whole text shows when it is pressed and held, and in Card details) so long effects don't make a tall pill. */
function actBtn(label) {
  const b = el("button", "btn small act-b"); b.type = "button"; b.title = label;
  const m = String(label).match(/^([^:]{1,24}):\s+(.+)$/);
  if (m) { b.append(el("b", null, m[1]), el("small", null, m[2])); b.setAttribute("aria-label", label); }
  else b.textContent = label;
  return b;
}

function openPile(team, kind) {
  const st = S.packet && S.packet.state;
  if (!st) return;
  const z = st.teams[team];
  const loc = { grave: C.LOCATION_GRAVE, banished: C.LOCATION_REMOVED, extra: C.LOCATION_EXTRA, deck: C.LOCATION_DECK }[kind];
  const label = { grave: "GY", banished: "banished cards", extra: "Extra Deck", deck: "Deck" }[kind];
  $("#pileTitle").textContent = `${whose(team)} ${label}`;
  const body = $("#pileBody");
  body.replaceChildren();
  if (kind === "deck") body.append(el("p", "empty", `${z.deck} cards. The Deck is hidden.`));
  const list = (Array.isArray(z[kind]) ? z[kind] : []).map((c, i) => [c, i]).reverse();
  if (kind !== "deck" && !list.length) body.append(el("p", "empty", "Empty."));
  for (const [c, i] of list) {
    const o = el("div", "opt");
    const d = cardEl(c, team, loc, i, { static: true });
    if (c && !c.hidden && c.code) d.addEventListener("click", (e) => { e.stopPropagation(); showInfo(c, team, loc, true); });
    o.append(d);
    const acts = S.actions && S.actions.get(key(team, loc, i));
    if (acts) {
      d.classList.add("act");
      for (const a of acts) { const b = actBtn(a.label); b.onclick = () => { $("#pile").close(); a.run(); }; o.append(b); }
    }
    body.append(o);
  }
  $("#pile").classList.toggle("pile-extra", kind === "extra");
  $("#pile").classList.toggle("pile-op", team !== S.team);
  $("#pile").showModal();
}

function phaseClick(k) {
  const p = S.packet && S.packet.prompt;
  if (!p) return;
  const msg = p.msg;
  if (msg.type === M.SELECT_IDLECMD) {
    if (k === "BP" && msg.to_bp) send({ t: msg.type, action: C.IDLE.TO_BP });
    if (k === "EP" && msg.to_ep) send({ t: msg.type, action: C.IDLE.TO_EP });
  } else if (msg.type === M.SELECT_BATTLECMD) {
    if (k === "M2" && msg.to_m2) send({ t: msg.type, action: C.BATTLE_ACT.TO_M2 });
    if (k === "EP" && msg.to_ep) send({ t: msg.type, action: C.BATTLE_ACT.TO_EP });
  }
}

// ---------------------------------------------------------------------------
// Prompts
function send(resp) {
  hideMenu(); closeSheet();
  S.actions = null;
  document.querySelectorAll(".card.act").forEach((c) => c.classList.remove("act"));
  const team = S.team;
  if (S.mode === "guest") S.room.send({ to: "host", m: { t: "resp", resp } });
  else { noteMove(resp); S.worker.postMessage({ cmd: "respond", team, resp }); }
  setStatus("…");
}

function handlePrompt(p) {
  S.actions = null; S.sel = null;
  closeSheet();
  if (!p.prompt || p.ended || S.mode === "spec") return;
  const { msg, hint } = p.prompt;
  // SELECT_PLACE/POSITION hints carry the card being placed; other hints are text ids.
  const hintCard = hint && S.db.has(Number(hint)) && Number(hint) > 9999 ? Number(hint) : 0;
  const title = hintCard ? `Choose a zone for ${name(hintCard)}` : hint && hint !== "0" ? fdesc(S.db.desc(hint), S.lastHintCode, 0) : "";
  switch (msg.type) {
    case M.SELECT_IDLECMD: return idlePrompt(msg);
    case M.SELECT_BATTLECMD: return battlePrompt(msg);
    case M.SELECT_CHAIN: return chainPrompt(msg);
    case M.SELECT_EFFECTYN: return yesNo(msg, `Use the effect of ${name(msg.code)}?`, msg.description !== "0" ? fdesc(S.db.desc(msg.description), msg.code, msg.location) : where(msg));
    case M.SELECT_YESNO: return yesNo(msg, fdesc(S.db.desc(msg.description), S.lastHintCode, 0), "");
    case M.SELECT_OPTION: return optionPrompt(msg, title);
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: return cardPrompt(msg, title || (msg.type === M.SELECT_TRIBUTE ? "Select monsters to Tribute" : "Select cards"));
    case M.SELECT_SUM: return sumPrompt(msg, title || "Select cards");
    case M.SELECT_UNSELECT_CARD: return unselectPrompt(msg, title || "Select cards");
    case M.SELECT_PLACE: case M.SELECT_DISFIELD: return placePrompt(msg, title);
    case M.SELECT_POSITION: return positionPrompt(msg);
    case M.SORT_CARD: case M.SORT_CHAIN: return sortPrompt(msg);
    case M.SELECT_COUNTER: return counterPrompt(msg);
    case M.ANNOUNCE_RACE: return bitsPrompt(msg, "Declare a Type", C.RACES.map((n, i) => [1n << BigInt(i), n]));
    case M.ANNOUNCE_ATTRIB: return bitsPrompt(msg, "Declare an Attribute", C.ATTRIBUTES.map(([b, n]) => [BigInt(b), n]));
    case M.ANNOUNCE_CARD: return announceCard(msg);
    case M.ANNOUNCE_NUMBER: return numberPrompt(msg);
    case M.ROCK_PAPER_SCISSORS: return rps(msg);
  }
  toast("Unhandled decision: " + C.MSG_NAME[msg.type]);
}

function addAction(map, team, loc, seq, label, run) {
  const k = key(team, loc, seq);
  if (!map.has(k)) map.set(k, []);
  map.get(k).push({ label, run });
}
function markActions() {
  document.querySelectorAll(".card.act").forEach((c) => c.classList.remove("act"));
  if (!S.actions) return;
  for (const k of S.actions.keys()) {
    const [t, loc] = k.split(":").map(Number);
    const c = document.querySelector(`.card[data-key="${k}"]`);
    if (c) c.classList.add("act");
    else {
      const z = document.getElementById(zoneId(t, loc, 0) || "");
      const top = z && z.querySelector(".card");
      if (top) top.classList.add("act");
    }
  }
}
/** What an activation does, from its description id: the card's own text for that effect ("Special Summon 1 …"),
 *  or "Effect 2" when the card has no text for it. Empty when there's nothing to say. */
function effectText(code, description, location) {
  if (!description || description === "0") return "";
  const t = fdesc(S.db.desc(description), code, location);
  const m = /\(effect (\d+)\)$/.exec(t);
  if (m) { const d = S.db.get(Number(code)), multi = d && d.strs && d.strs.filter(Boolean).length > 1; return multi || Number(m[1]) > 1 ? `Effect ${m[1]}` : ""; }
  if (/^#\d+$/.test(t)) return "";
  return t;
}
function activateLabel(a) {
  const d = a.description && a.description !== "0" ? fdesc(S.db.desc(a.description), a.code, a.location) : "";
  return d && !/^#/.test(d) && !d.endsWith("(effect 1)") ? `Activate: ${d}` : "Activate";
}

function idlePrompt(msg) {
  const map = new Map();
  const I = C.IDLE;
  msg.summons.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, "Normal Summon", () => send({ t: msg.type, action: I.SUMMON, index: i })));
  msg.special_summons.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, "Special Summon", () => send({ t: msg.type, action: I.SPSUMMON, index: i })));
  msg.pos_changes.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, "Change position", () => send({ t: msg.type, action: I.REPOS, index: i })));
  msg.monster_sets.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, "Set", () => send({ t: msg.type, action: I.MSET, index: i })));
  msg.spell_sets.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, "Set", () => send({ t: msg.type, action: I.SSET, index: i })));
  msg.activates.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, activateLabel(c), () => send({ t: msg.type, action: I.ACTIVATE, index: i })));
  S.actions = map;
  markActions();
  const go = (k, ok) => { const b = document.querySelector(`#phases button[data-k="${k}"]`); if (b && ok) b.classList.add("go"); };
  go("BP", msg.to_bp); go("EP", msg.to_ep);
  setStatus(`Your move · select a highlighted card${msg.to_bp ? ", BP to battle" : ""} or EP to end the turn`);
}

function battlePrompt(msg) {
  const map = new Map();
  msg.attacks.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, c.can_direct ? "Attack (can attack directly)" : "Attack", () => send({ t: msg.type, action: C.BATTLE_ACT.ATTACK, index: i })));
  msg.chains.forEach((c, i) => addAction(map, c.controller, c.location, c.sequence, activateLabel(c), () => send({ t: msg.type, action: C.BATTLE_ACT.ACTIVATE, index: i })));
  S.actions = map;
  markActions();
  const go = (k, ok) => { const b = document.querySelector(`#phases button[data-k="${k}"]`); if (b && ok) b.classList.add("go"); };
  go("M2", msg.to_m2); go("EP", msg.to_ep);
  setStatus(`Battle · select an attacker${msg.to_m2 ? ", M2" : ""} or EP`);
}

// ----- coin toss, dice and the opening of a duel -----
const COIN_SVG = (k) => k ? `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="#7a5200" stroke-width="2" stroke-dasharray="2 5"/><path d="M50.0 16.0L58.2 38.7L82.3 39.5L63.3 54.3L70.0 77.5L50.0 64.0L30.0 77.5L36.7 54.3L17.7 39.5L41.8 38.7z" fill="#7a5200"/></svg>` : `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="#39415f" stroke-width="2" stroke-dasharray="2 5"/><circle cx="50" cy="50" r="24" fill="none" stroke="#39415f" stroke-width="7"/><circle cx="50" cy="50" r="7" fill="#39415f"/></svg>`;
/** A coin that is thrown, spins and lands on `heads` (true) or tails. `faces` may replace the two sides (nodes). */
function coinEl(heads, i = 0, faces) {
  const c = el("div", "coin"), a = el("div", "coin-a"), f = el("div", "coin-f h"), b = el("div", "coin-f t");
  if (faces) { f.append(faces[0]); b.append(faces[1]); } else { f.innerHTML = COIN_SVG(1); b.innerHTML = COIN_SVG(0); }
  a.append(f, b); c.append(a);
  a.style.setProperty("--end", `${(heads ? 5 : 5.5) * 360}deg`); c.style.setProperty("--d", `${i * 90}ms`);
  return c;
}
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function dieEl(n, i = 0) {
  const d = el("div", "die"); d.style.setProperty("--d", `${i * 90}ms`);
  const f = el("div", "die-f");
  if (PIPS[n]) for (let k = 0; k < 9; k++) f.append(el("i", PIPS[n].includes(k) ? "on" : "")); else { f.classList.add("num"); f.textContent = String(n); }
  d.append(f); return d;
}
/** A card effect tossed coins or rolled dice: show the throw and the result (does not block play). */
function tossShow(kind, results, who) {
  if (!results || !results.length || document.hidden) return;
  if (S.mode === "replay" && S.replay && S.replay.speed > 2) return;
  const box = $("#tossFx"), w = el("div", "toss " + kind), row = el("div", "toss-row"), cap = el("div", "toss-cap");
  results.slice(0, 6).forEach((r, i) => row.append(kind === "coin" ? coinEl(!!r, i) : dieEl(r, i)));
  const text = kind === "coin" ? results.map((x) => (x ? "Heads" : "Tails")).join(" · ") : results.join(" · ");
  cap.append(el("span", null, `${who} ${kind === "coin" ? (results.length > 1 ? "tossed coins" : "tossed a coin") : (results.length > 1 ? "rolled dice" : "rolled a die")}`), el("b", null, text));
  w.append(row, cap); box.replaceChildren(w);
  const quick = reduceMotion();
  if (quick) w.classList.add("still");
  Sound.play(kind === "coin" ? "coin" : "dice");
  clearTimeout(tossShow.t1); clearTimeout(tossShow.t2);
  tossShow.t1 = setTimeout(() => { w.classList.add("landed"); if (kind === "coin") Sound.play("coinland"); Sound.vibrate(18); }, quick ? 0 : 1250);
  tossShow.t2 = setTimeout(() => { w.classList.add("out"); setTimeout(() => w.remove(), 300); }, quick ? 1600 : 2700);
}
/** Is this the first thing of a new duel (not a replay, a combo, or a duel joined part-way)? */
function openingDue(p) {
  if (S.packet || S.opened || !p || !p.state || p.ended || p.combo || S.mode === "replay" || (p.turn || 0) > 1) return false;
  if (PREF.opening === false || document.hidden) return false;
  if (navigator.webdriver && !load("duel:opening:test", false)) return false;      // automated runs go straight to the duel
  return true;
}
/** Coin toss, then both players face to face and who goes first. Returns how long it runs (ms). Tap to skip. */
function openingShow(p) {
  S.opened = true;
  const quick = reduceMotion(), first = 0, meFirst = S.mode !== "spec" && S.team === first;
  const o = el("div", "opening" + (quick ? " still" : "")); o.id = "opening"; o.setAttribute("role", "status");
  const who = (team) => {
    const side = team === S.team ? "me" : "op", pf = profileOf(side), d = el("div", `op-pl ${side}` + (team === first ? " first" : ""));
    const av = el("div", "op-av"); av.innerHTML = pf ? avatarHTML(pf, LOGO, 96) : `<span class="pf-av fr-none" style="--pf:96px"><img src="${LOGO}" alt=""></span>`;
    d.append(av, el("b", "op-nm", p.names[team] || "Duelist"), el("span", "op-tt", (pf && pf.title) || (team === S.team && S.mode !== "spec" ? "You" : "Opponent")), el("em", "op-first", "Goes first"));
    return d;
  };
  const face = (team) => { const f = el("div", "coin-pl " + (team === S.team ? "me" : "op")); f.append(el("b", null, (p.names[team] || "?").trim().slice(0, 1).toUpperCase())); return f; };
  const toss = el("div", "op-toss"); toss.append(coinEl(true, 0, [face(first), face(1 - first)]), el("div", "op-call", "Coin toss"));
  const vs = el("div", "op-vs"); vs.append(who(S.team === 1 ? 1 : 0), el("i", "op-x", "VS"), who(S.team === 1 ? 0 : 1));
  const line = el("div", "op-line"); line.append(el("b", null, meFirst ? "You go first" : `${p.names[first] || "Duelist"} goes first`), el("span", null, meFirst ? "No draw and no Battle Phase on your first turn" : "You draw on your first turn"));
  o.append(toss, vs, line, el("div", "op-skip", "Tap to skip"));
  document.body.append(o);
  const T = quick ? { land: 0, vs: 150, line: 300, end: 2200 } : { land: 1500, vs: 2000, line: 2750, end: 4700 };
  const ts = [];
  const end = () => { if (!o.isConnected || o.classList.contains("out")) return; ts.forEach(clearTimeout); o.classList.add("out"); setTimeout(() => o.remove(), 320); if (S.holdUntil > Date.now() + 200) { S.holdUntil = Date.now() + 200; pumpPackets(); } };
  Sound.play("coin");
  ts.push(setTimeout(() => { o.classList.add("landed"); Sound.play("coinland"); Sound.vibrate(20); }, T.land));
  ts.push(setTimeout(() => { o.classList.add("show-vs"); Sound.play("versus"); }, T.vs));
  ts.push(setTimeout(() => { o.classList.add("show-line"); Sound.play("levelup"); Sound.vibrate([14, 40, 24]); }, T.line));
  ts.push(setTimeout(end, T.end));
  o.addEventListener("click", end);
  return T.end + 150;
}
const CHAIN_MODES = { all: ["ALL", "always ask", "Chain prompts: you are asked every time you could respond"], smart: ["LESS", "only when it matters", "Chain prompts: only when a card or effect needs your decision"], off: ["OFF", "never ask", "Chain prompts off: you pass automatically (mandatory effects still ask)"] };
function setChainMode(m, quiet) {
  S.chainMode = m; S.chainSkip = m === "off"; if (!quiet) save("duel:chainmode", m);
  const b = $("#chainBtn"); b.dataset.mode = m; $("#chainBtnT").textContent = CHAIN_MODES[m][0]; b.setAttribute("aria-label", `Chain prompts: ${CHAIN_MODES[m][1]}. Tap to change.`); b.title = CHAIN_MODES[m][2];
  $("#chainMode").value = m;
}
function chainPrompt(msg) {
  if (!msg.selects.length && !msg.forced) { send({ t: msg.type, index: null }); return; }
  if (!msg.forced && (S.chainMode === "off" || (S.chainMode === "smart" && !msg.spe_count))) { send({ t: msg.type, index: null }); return; }
  const chain = S.packet.state.chain;
  const last = chain.length ? chain[chain.length - 1] : null;
  // the chain so far is its own row above the choices (it was squeezed into a narrow column beside them)
  openSheet(msg.forced ? "Activate an effect" : "Chain a card or effect?", chain.length || msg.forced ? "" : "Nothing is chained yet");
  const body = $("#sheetBody");
  if (chain.length) {
    const ol = el("ol", "chain-list"); ol.setAttribute("aria-label", "The chain so far");
    chain.forEach((c, i) => {
      const li = el("li", c.controller === S.team ? "me" : "op"), th = el("span", "th"); th.append(cardImg(c.code, ""));
      const tx = el("span"); tx.append(el("strong", null, name(c.code))); const ef = effectText(c.code, c.description, c.location); if (ef) tx.append(el("em", null, ef));
      li.append(el("b", null, String(i + 1)), th, tx); li.addEventListener("click", () => showInfo({ code: c.code }, c.controller, c.location, true));
      ol.append(li);
    });
    body.before(ol);
    requestAnimationFrame(() => { ol.scrollLeft = ol.scrollWidth; });
  }
  msg.selects.forEach((c, i) => {
    const o = optCard(c, activateLabel(c).replace(/^Activate: /, ""));
    o.querySelector(".card").addEventListener("click", (e) => { e.stopPropagation(); send({ t: msg.type, index: i }); });
    body.append(o);
  });
  if (!msg.forced) sheetButton("Don't chain", () => send({ t: msg.type, index: null }), "primary");
}

/** System strings carry printf-style blanks ("%ls", "%d"): fill them with the card's name, its place and numbers. */
function fdesc(text, code, location, n) {
  let k = 0;
  return String(text || "").replace(/%ls|%d|%s/g, (m) => {
    if (m === "%d") return String(n == null ? "" : n);
    k++;
    return k === 1 ? (code ? name(code) : "this card") : (LOCNAME[location] || "the field");
  });
}
function yesNo(msg, title, text) {
  openSheet(title || "Confirm", text);
  if (msg.code) { const o = optCard({ code: msg.code, controller: msg.controller, location: msg.location, sequence: msg.sequence }, ""); $("#sheetBody").append(o); }
  sheetButton("No", () => send({ t: msg.type, yes: false }));
  sheetButton("Yes", () => send({ t: msg.type, yes: true }), "primary");
}

function optionPrompt(msg, title) {
  openSheet(title || "Choose an effect", "");
  const list = el("div", "choice-list");
  msg.options.forEach((o, i) => { const b = el("button", "btn", fdesc(S.db.desc(o), S.lastHintCode, 0)); b.type = "button"; b.onclick = () => send({ t: msg.type, index: i }); list.append(b); });
  $("#sheetBody").append(list);
}

/** Card tile for a prompt; fills in what this player can see from the field state. */
function optCard(c, label) {
  const o = el("div", "opt");
  const known = lookup(c.controller, c.location, c.sequence);
  const view = c.code ? { ...(known && !known.hidden ? known : {}), code: c.code, position: c.position ?? (known && known.position) } : known || { hidden: true };
  const d = cardEl(view.hidden ? { hidden: true } : { ...view, position: C.POS_FACEUP_ATTACK }, c.controller, -1, c.sequence, { static: true });
  d.addEventListener("mouseenter", () => { if (view.code) showInfo(view, c.controller, c.location, false); });
  o.append(d);
  if (label) o.append(el("span", "where", label));
  o.append(el("span", "where", where(c)));
  return o;
}

function cardPrompt(msg, title) {
  const tribute = msg.type === M.SELECT_TRIBUTE;
  const single = msg.min === 1 && msg.max === 1 && !tribute;
  openSheet(title, single ? "" : `Choose ${msg.min === msg.max ? msg.min : `${msg.min}–${msg.max}`}.`);
  const chosen = new Set();
  const confirm = sheetButton("Confirm", () => send({ t: msg.type, indices: [...chosen] }), "primary");
  if (single) confirm.hidden = true;
  if (msg.can_cancel) sheetButton("Cancel", () => send({ t: msg.type, indices: null }));
  const value = () => tribute ? [...chosen].reduce((t, i) => t + (msg.selects[i].release_param || 1), 0) : chosen.size;
  const need = msg.min === msg.max ? `${msg.min}` : `${msg.min}–${msg.max}`;
  const update = () => {
    const v = value();
    confirm.disabled = !(v >= msg.min && v <= msg.max && chosen.size > 0);
    if (!single) { $("#sheetText").hidden = false; $("#sheetText").textContent = `Choose ${need}${tribute ? " Tributes" : ""}. Selected: ${v}.`; }
  };
  const tiles = [];
  const pick = (i) => {
    if (single) { send({ t: msg.type, indices: [i] }); return; }
    if (chosen.has(i)) chosen.delete(i); else if (chosen.size < msg.max) chosen.add(i);
    tiles.forEach((t, j) => t.querySelector(".card").classList.toggle("selected", chosen.has(j)));
    markFieldSelection(msg.selects, chosen);
    update();
  };
  msg.selects.forEach((c, i) => {
    const o = optCard(c, "");
    o.querySelector(".card").classList.add("selectable");
    o.querySelector(".card").addEventListener("click", (e) => { e.stopPropagation(); pick(i); });
    tiles.push(o); $("#sheetBody").append(o);
  });
  fieldSelection(msg.selects, pick);
  update();
}

function fieldSelection(list, pick) {
  const byKey = new Map();
  list.forEach((c, i) => byKey.set(key(c.controller, c.location, c.sequence), i));
  S.sel = { byKey, pickKey: (k) => pick(byKey.get(k)) };
  for (const k of byKey.keys()) { const c = document.querySelector(`#field .card[data-key="${k}"], .hand .card[data-key="${k}"]`); if (c) c.classList.add("selectable"); }
}
function markFieldSelection(list, chosen) {
  list.forEach((c, i) => { const d = document.querySelector(`#field .card[data-key="${key(c.controller, c.location, c.sequence)}"], .hand .card[data-key="${key(c.controller, c.location, c.sequence)}"]`); if (d) d.classList.toggle("selected", chosen.has(i)); });
}

function sumPrompt(msg, title) {
  openSheet(title, `${msg.select_max ? "Total at least" : "Total exactly"} ${msg.amount}.`);
  const chosen = [];
  const confirm = sheetButton("Confirm", () => send({ t: msg.type, indices: [...chosen] }), "primary");
  const body = $("#sheetBody");
  for (const c of msg.selects_must) { const o = optCard(c, "Must use"); o.querySelector(".card").classList.add("selected"); o.append(el("span", "amt", sumLabel(c.amount))); body.append(o); }
  const tiles = msg.selects.map((c, i) => {
    const o = optCard(c, "");
    o.append(el("span", "amt", sumLabel(c.amount)));
    const d = o.querySelector(".card");
    d.classList.add("selectable");
    d.addEventListener("click", (e) => { e.stopPropagation(); toggle(i); });
    body.append(o);
    return d;
  });
  const toggle = (i) => {
    const j = chosen.indexOf(i);
    if (j >= 0) chosen.splice(j, 1); else chosen.push(i);
    tiles.forEach((d, k) => d.classList.toggle("selected", chosen.includes(k)));
    confirm.disabled = !sumValid(msg, chosen);
  };
  fieldSelection(msg.selects, toggle);
  confirm.disabled = !sumValid(msg, chosen);
}
const sumLabel = (a) => { const lo = a & 0xffff, hi = a >>> 16; return hi && hi !== lo ? `${lo} or ${hi}` : String(lo); };

function unselectPrompt(msg, title) {
  openSheet(title, msg.can_finish ? "" : `Pick ${msg.min === msg.max ? msg.min : `${msg.min}–${msg.max}`}.`);
  const body = $("#sheetBody");
  const all = [...msg.select_cards.map((c, i) => [c, i, false]), ...msg.unselect_cards.map((c, i) => [c, msg.select_cards.length + i, true])];
  for (const [c, idx, picked] of all) {
    const o = optCard(c, picked ? "Selected (tap to undo)" : "");
    const d = o.querySelector(".card");
    d.classList.add(picked ? "selected" : "selectable");
    d.addEventListener("click", (e) => { e.stopPropagation(); send({ t: msg.type, index: idx }); });
    body.append(o);
  }
  fieldSelection(all.map(([c]) => c), (i) => send({ t: msg.type, index: all[i][1] }));
  if (msg.can_finish) sheetButton("Finish", () => send({ t: msg.type, index: -1 }), "primary");
  else if (msg.can_cancel) sheetButton("Cancel", () => send({ t: msg.type, index: -1 }));
}

function placePrompt(msg, title) {
  const free = placesFromMask(msg.field_mask, msg.player);
  openSheet(title || (msg.type === M.SELECT_DISFIELD ? "Choose a zone to make unusable" : "Choose a zone"), "");
  $("#sheet").classList.add("min");
  const picked = [];
  const byZone = new Map();
  for (const p of free) {
    const id = zoneId(p.player, p.location, p.sequence);
    if (!id) continue;
    const z = document.getElementById(id);
    if (!z) continue;
    // Shared Extra Monster Zones map two (player, sequence) pairs to one element: prefer my own.
    if (byZone.has(id) && byZone.get(id).player === msg.player) continue;
    byZone.set(id, p);
    z.classList.add("free");
  }
  S.sel = { places: true, byZone, picked, msg };
  if (!byZone.size) { send({ t: msg.type, places: free.slice(0, msg.count) }); }
}
function togglePlace(z) {
  const s = S.sel;
  const p = s.byZone.get(z.id);
  const i = s.picked.indexOf(p);
  if (i >= 0) { s.picked.splice(i, 1); z.classList.remove("picked"); return; }
  s.picked.push(p); z.classList.add("picked");
  if (s.picked.length >= s.msg.count) {
    document.querySelectorAll(".zone.free").forEach((x) => x.classList.remove("free", "picked"));
    send({ t: s.msg.type, places: s.picked });
  }
}

function positionPrompt(msg) {
  openSheet(`Choose a battle position for ${name(msg.code)}`, "");
  const body = $("#sheetBody");
  for (const [bit, label] of [[C.POS_FACEUP_ATTACK, "Face-up Attack"], [C.POS_FACEDOWN_ATTACK, "Face-down Attack"], [C.POS_FACEUP_DEFENSE, "Face-up Defense"], [C.POS_FACEDOWN_DEFENSE, "Face-down Defense"]]) {
    if (!(msg.positions & bit)) continue;
    const o = el("div", "opt rot");
    if (bit & C.POS_DEFENSE) { o.style.width = "calc(max(var(--ch), 85px) + 10px)"; }
    const d = cardEl({ code: msg.code, position: bit }, S.team, C.LOCATION_MZONE, -1, { static: true });
    if (bit & C.POS_FACEDOWN) { d.replaceChildren(); d.className = "card back" + (bit & C.POS_DEFENSE ? " def" : ""); }
    d.style.margin = bit & C.POS_DEFENSE ? "calc(14px - (max(var(--ch), 85px) - max(var(--cw), 58px)) / 2) 0" : "14px 0"; d.addEventListener("click", () => send({ t: msg.type, position: bit }));
    o.append(d, el("span", "where", label));
    body.append(o);
  }
}

function sortPrompt(msg) {
  openSheet(msg.type === M.SORT_CHAIN ? "Order your Chain Links" : "Choose the order", "");
  const order = [];
  const body = $("#sheetBody");
  const tiles = msg.cards.map((c, i) => {
    const o = optCard(c, "");
    const tag = el("span", "amt", "");
    o.append(tag);
    o.querySelector(".card").addEventListener("click", () => {
      const j = order.indexOf(i);
      if (j >= 0) order.splice(j, 1); else order.push(i);
      tiles.forEach((t, k) => { const n = order.indexOf(k); t.tag.textContent = n >= 0 ? `#${n + 1}` : ""; t.o.querySelector(".card").classList.toggle("selected", n >= 0); });
      confirm.disabled = order.length !== msg.cards.length;
    });
    body.append(o);
    return { o, tag };
  });
  // The core expects, for each card, its position in the new order.
  const confirm = sheetButton("Confirm order", () => { const pos = []; order.forEach((card, n) => { pos[card] = n; }); send({ t: msg.type, order: pos }); }, "primary");
  confirm.disabled = true;
  sheetButton("Keep current order", () => send({ t: msg.type, order: null }));
}

function counterPrompt(msg) {
  openSheet(`Remove ${msg.count} ${S.db.counter(msg.counter_type)}`, "");
  const vals = msg.cards.map(() => 0);
  const body = $("#sheetBody");
  const confirm = sheetButton("Confirm", () => send({ t: msg.type, counters: vals }), "primary");
  const upd = () => { confirm.disabled = vals.reduce((a, b) => a + b, 0) !== msg.count; };
  msg.cards.forEach((c, i) => {
    const o = optCard(c, `has ${c.count}`);
    const row = el("div", "row gap");
    const minus = el("button", null, "−"), plus = el("button", null, "+"), v = el("b", null, "0");
    minus.type = plus.type = "button";
    minus.onclick = () => { if (vals[i] > 0) vals[i]--; v.textContent = vals[i]; upd(); };
    plus.onclick = () => { if (vals[i] < c.count) vals[i]++; v.textContent = vals[i]; upd(); };
    row.append(minus, v, plus);
    const wrap = el("div", "counter-row"); wrap.append(o, row);
    body.append(wrap);
  });
  upd();
}

function bitsPrompt(msg, title, all) {
  const avail = BigInt(msg.available);
  openSheet(title, msg.count > 1 ? `Choose ${msg.count}.` : "");
  const chosen = new Set();
  const chips = el("div", "chips");
  const confirm = sheetButton("Declare", () => {
    let v = 0n; for (const b of chosen) v |= b;
    send({ t: msg.type, value: msg.type === M.ANNOUNCE_ATTRIB ? Number(v) : v.toString() });
  }, "primary");
  for (const [bit, label] of all) {
    if (!(avail & bit)) continue;
    const b = el("button", null, label); b.type = "button"; b.setAttribute("aria-pressed", "false");
    b.onclick = () => {
      if (chosen.has(bit)) chosen.delete(bit); else if (chosen.size < msg.count) chosen.add(bit);
      b.setAttribute("aria-pressed", String(chosen.has(bit)));
      confirm.disabled = chosen.size !== msg.count;
    };
    chips.append(b);
  }
  $("#sheetBody").append(chips);
  confirm.disabled = true;
}

function announceCard(msg) {
  openSheet("Declare a card name", "");
  const box = el("div", "announce");
  const input = el("input"); input.placeholder = "Card name"; input.setAttribute("aria-label", "Card name");
  const list = el("div", "announce-list");
  box.append(input, list);
  $("#sheetBody").append(box);
  const all = Object.keys(S.db.raw).map((c) => S.db.get(c)).filter((c) => isDeclarable(c, msg.opcodes));
  const show = () => {
    const q = input.value.trim().toLowerCase();
    list.replaceChildren();
    const hits = (q ? all.filter((c) => c.name.toLowerCase().includes(q)) : all).slice(0, 60);
    for (const c of hits) {
      const b = el("button"); b.type = "button";
      b.append(cardImg(c.code, ""), el("span", null, c.name));
      b.onclick = () => send({ t: msg.type, code: c.code });
      b.onmouseenter = () => showInfo({ code: c.code }, 0, 0, false);
      list.append(b);
    }
    if (!hits.length) list.append(el("p", "empty", "No card matches."));
  };
  input.addEventListener("input", show);
  show();
  setTimeout(() => input.focus(), 50);
}

function numberPrompt(msg) {
  openSheet("Declare a number", "");
  const chips = el("div", "chips");
  msg.options.forEach((n, i) => { const b = el("button", null, String(n)); b.type = "button"; b.onclick = () => send({ t: msg.type, index: i }); chips.append(b); });
  $("#sheetBody").append(chips);
}

function rps(msg) {
  openSheet("Rock, paper, scissors", "");
  const chips = el("div", "chips");
  [["Scissors", 1], ["Rock", 2], ["Paper", 3]].forEach(([l, v]) => { const b = el("button", null, l); b.type = "button"; b.onclick = () => send({ t: msg.type, value: v }); chips.append(b); });
  $("#sheetBody").append(chips);
}

/** The folded prompt (a small glowing button) goes where it covers nothing that matters: the first free spot among
 * under the phase bar, beside the field, above the hand, or a corner, never over the LP, the phases, the buttons,
 * the hands or the field. */
function placeTiny() {
  const s = $("#sheet"), props = ["left", "top", "right", "bottom", "width", "--tw"];
  if (!s || !s.classList.contains("tiny") || s.hidden) { if (s && s.dataset.placed) { props.forEach((p) => s.style.removeProperty(p)); delete s.dataset.placed; } return; }
  props.forEach((p) => s.style.removeProperty(p));
  const W = innerWidth, H = innerHeight, m = 8, r0 = s.getBoundingClientRect(), h = r0.height;
  const vis = (e) => e && !e.hidden && e.offsetParent !== null && getComputedStyle(e).visibility !== "hidden";
  const box = (e) => e.getBoundingClientRect();
  const obs = [".duelist.op", ".duelist.me", "#phases", "#turnNo", "#turnTimer", ".turnbar button", ".turnbar .draw-btn", "#field", "#chain li", "#lpane", "#feed", "#lchat", "header", "#status:not(:empty)", ".arena > button", ".fab", ".side-fab"]
    .flatMap((q) => [...document.querySelectorAll(q)]).filter(vis).map(box).filter((r) => r.width && r.height);
  for (const hd of ["#myHand", "#opHand"]) { const cs = [...document.querySelectorAll(hd + " .card")].map(box); if (cs.length) obs.push({ left: Math.min(...cs.map((r) => r.left)), right: Math.max(...cs.map((r) => r.right)), top: Math.min(...cs.map((r) => r.top)), bottom: Math.max(...cs.map((r) => r.bottom)) }); }
  // buttons floating over the arena (menu, chat, emotes…) are obstacles too
  document.querySelectorAll("button, a.btn").forEach((e) => { if (s.contains(e) || !vis(e)) return; const r = box(e); if (r.width && r.height && r.width < 140 && getComputedStyle(e).position === "fixed") obs.push(r); });
  const hit = (x, y, w) => x < m || y < m || x + w > W - m || y + h > H - m || obs.some((r) => x < r.right + 4 && x + w > r.left - 4 && y < r.bottom + 4 && y + h > r.top - 4);
  const q = (sel) => { const e = document.querySelector(sel); return vis(e) ? box(e) : null; };
  const tb = q("#phases"), st = q("#status:not(:empty)"), fd = q("#field"), me = q(".duelist.me"), op = q(".duelist.op"), hd = obs.length ? q("#myHand") : null;
  const cands = (w) => {
    const c = [];
    if (st) c.push([(W - w) / 2, st.bottom + m]);
    if (tb) c.push([(W - w) / 2, tb.bottom + m], [W - w - m, tb.bottom + m]);
    if (fd) c.push([fd.right + m, fd.bottom - h], [fd.right + m, fd.top + (fd.height - h) / 2], [fd.left - w - m, fd.bottom - h]);
    if (hd) { const cs = [...document.querySelectorAll("#myHand .card")].map(box); if (cs.length) { const l = Math.min(...cs.map((r) => r.left)), r = Math.max(...cs.map((r) => r.right)); c.push([r + m, H - h - m], [l - w - m, H - h - m]); } }
    if (me) c.push([(W - w) / 2, me.top - h - m]);
    if (op) c.push([(W - w) / 2, op.bottom + m]);
    c.push([W - w - m, H - h - m], [(W - w) / 2, H - h - m], [m, H - h - m]);
    return c;
  };
  for (const w of [r0.width, 180, 140].filter((x, i, a) => x <= r0.width && a.indexOf(x) === i)) {
    const ok = cands(w).find(([x, y]) => !hit(x, y, w));
    if (!ok) continue;
    s.style.setProperty("left", Math.round(ok[0]) + "px", "important"); s.style.setProperty("top", Math.round(ok[1]) + "px", "important");
    s.style.setProperty("right", "auto", "important"); s.style.setProperty("bottom", "auto", "important");
    if (w < r0.width) { s.style.setProperty("width", w + "px", "important"); s.style.setProperty("--tw", Math.max(60, w - 64) + "px"); }
    s.dataset.placed = "1"; return;
  }
  // nowhere free: the stylesheet's place
}
function openSheet(title, text) {
  const s = $("#sheet");
  s.hidden = false; s.classList.remove("min", "tiny"); placeTiny();
  $("#sheetTitle").textContent = title;
  $("#sheetText").textContent = text || "";
  $("#sheetText").hidden = !text;
  $("#sheetBody").replaceChildren();
  $("#sheetActions").replaceChildren();
  s.querySelectorAll(":scope > .chain-list").forEach((x) => x.remove());
}
function closeSheet() {
  $("#sheet").hidden = true; placeTiny();
  document.querySelectorAll(".card.selectable, .card.selected").forEach((c) => c.classList.remove("selectable", "selected"));
  document.querySelectorAll(".zone.free").forEach((x) => x.classList.remove("free", "picked"));
  S.sel = null;
}
function sheetButton(label, fn, kind = "") {
  const b = el("button", "btn " + kind, label); b.type = "button"; b.onclick = fn;
  $("#sheetActions").append(b);
  return b;
}

// ---------------------------------------------------------------------------
// Log, chat, result
function addLog(text, cls = "", codes = []) {
  const li = el("li", cls);
  const parts = String(text).split(/(\[\[\d+\]\])/);
  for (const part of parts) {
    const m = /^\[\[(\d+)\]\]$/.exec(part);
    if (m) { const s = el("span", "c", name(Number(m[1]))); s.onclick = () => showInfo({ code: Number(m[1]) }); li.append(s); }
    else if (part) li.append(part);
  }
  const plain = li.textContent;
  S.fullLog.push(plain);
  const at = S.packet && S.packet.at != null ? S.packet.at : null;
  if (at != null) {
    li.dataset.at = at;
    // the move this line follows from gets it as its name (for taking moves back)
    const mv = S.moves && S.moves[S.moves.length - 1];
    if (mv && !mv.label && at > mv.at && cls !== "phase" && cls !== "turn" && cls !== "sys") mv.label = plain;
  }
  const code = Number((/\[\[(\d+)\]\]/.exec(text) || [])[1] || 0) || (codes && codes[0]) || 0;
  if (code) { const t = el("span", "lth"); t.append(cardImg(code, "")); li.prepend(t); }
  feed(plain, code, cls);
  if (S.rec) S.rec.clip.note(plain, code, cls);
  // newest first: the latest actions are always at the top
  const log = $("#log");
  log.prepend(li);
  while (log.children.length > 250) log.lastChild.remove();
  log.scrollTop = 0;
}
/** Landscape log with card pictures, newest first (Master Duel style). Tap an entry to read the card. */
function feed(text, code, cls) {
  const f = $("#feed");
  if (!f || cls === "phase" || cls === "sys" && !code) return;
  const d = el("div", "fd" + (cls === "turn" ? " turn" : ""));
  if (S.packet && S.packet.at != null) d.dataset.at = S.packet.at;
  if (cls === "turn") d.textContent = text;
  else {
    const th = el("span", "th"); if (code) th.append(cardImg(code, "")); d.append(th, el("span", null, text));
    const ch = /^Chain (\d+)/.exec(text); if (ch) d.append(el("b", "cl", ch[1]));
    const mine = /^You\b/.test(text) || / You /.test(text);
    d.classList.add(mine ? "me" : /^(Synapse AI|Opponent)/.test(text) || (S.packet && S.packet.names && text.startsWith(S.packet.names[1 - (S.team === 2 ? 0 : S.team)])) ? "op" : "x");
    if (code) d.addEventListener("click", () => showInfo({ code }, S.team, 0, true));
  }
  f.prepend(d);
  while (f.children.length > 60) f.lastChild.remove();
}
function sendChatText(text) {
  addChat(myName(), text, false, "me");
  if (S.room) S.room.send({ to: "all", m: { t: "chat", text } });
}
function addChat(who, text, fromOther, side) {
  if (fromOther && (MUTE.chat || (MUTE.opp && side === "op"))) { S.mutedChat = (S.mutedChat || 0) + 1; return; }
  const li = el("li"); li.append(el("b", null, who + ": "), String(text).slice(0, 200));
  $("#chatList").append(li); $("#chatList").scrollTop = 1e9;
  S.fullLog.push(`[chat] ${who}: ${text}`);
  const seen = chatVisible();
  if (!seen) for (const t of document.querySelectorAll('.tabs [data-tab="chat"]')) t.classList.add("unread");
  if (side) floatChat(side, who, text);
  if (fromOther && !seen) { S.unread = (S.unread || 0) + 1; badge(); notifyChat(who, text); }
}
/** Is the chat on screen right now (the side panel's or the landscape panel's Chat tab)? */
function chatVisible() {
  const pane = document.querySelector(".chat[data-pane=chat]");
  if (pane && pane.parentNode && pane.parentNode.id === "lchat" && lpOn()) return true;
  if (!pane || pane.hidden) return false;
  return $("#side").classList.contains("open");
}
function badge() { const b = $("#sideBadge"); b.hidden = !S.unread; b.textContent = S.unread > 9 ? "9+" : String(S.unread || 0); $("#sideFab").classList.toggle("ping", !!S.unread); $("#sheetChat").classList.toggle("unread", !!S.unread); }
/** A new chat message while the player isn't looking: vibrate, and a system notification when the app is in the background. */
function notifyChat(who, text) {
  try { navigator.vibrate && navigator.vibrate([60, 40, 60]); } catch (e) { /* not supported */ }
  if (window.parent !== window) { window.parent.postMessage({ kx: "chat", from: String(who).slice(0, 24), text: String(text).slice(0, 200) }, "*"); return; }
  try { if (document.hidden && "Notification" in window && Notification.permission === "granted") new Notification(`${who} · Duel Synapse`, { body: String(text).slice(0, 200), tag: "duel-chat" }); } catch (e) { /* ignore */ }
}
const cn = (code) => (code ? `[[${code}]]` : "a face-down card");
const PHASES = { 1: "Draw Phase", 2: "Standby Phase", 4: "Main Phase 1", 8: "Battle Phase", 0x10: "Battle Step", 0x20: "Damage Step", 0x40: "Damage Calculation", 0x80: "End of Battle", 0x100: "Main Phase 2", 0x200: "End Phase" };

function logEvent(e, p) {
  const pn = (t) => (t === S.team && S.mode !== "spec" ? "You" : p.names[t]);
  const at = (l) => { const c = l && lookup(l.controller, l.location, l.sequence); return c && c.code ? cn(c.code) : "a monster"; };
  switch (e.type) {
    case M.NEW_TURN: addLog(`Turn ${p.turn}: ${p.names[e.player]}`, "turn"); break;
    case M.NEW_PHASE: addLog(PHASES[e.phase] || "Phase", "phase"); break;
    case M.SUMMONING: addLog(`${pn(e.controller)} Normal Summoned ${cn(e.code)}`); break;
    case M.SPSUMMONING: addLog(`${pn(e.controller)} Special Summoned ${cn(e.code)}`); break;
    case M.FLIPSUMMONING: addLog(`${pn(e.controller)} Flip Summoned ${cn(e.code)}`); break;
    case M.SET: addLog(`${pn(e.controller)} Set a card`); break;
    case M.CHAINING: { S.lastHintCode = e.code; const ef = effectText(e.code, e.description, e.location); addLog(`Chain ${e.chain_size}: ${pn(e.controller)} activated ${cn(e.code)}${ef ? " · " + ef : ""}`, "chain"); break; }
    case M.CHAIN_NEGATED: addLog(`Chain ${e.chain_size} was negated`, "chain"); break;
    case M.CHAIN_DISABLED: addLog(`Chain ${e.chain_size}'s effect was negated`, "chain"); break;
    case M.DRAW: addLog(`${pn(e.player)} drew ${e.drawn.length === 1 ? (e.drawn[0].code ? cn(e.drawn[0].code) : "1 card") : e.drawn.length + " cards"}`); break;
    case M.DAMAGE: addLog(`${pn(e.player)} took ${e.amount} damage`, "dmg"); break;
    case M.RECOVER: addLog(`${pn(e.player)} gained ${e.amount} LP`); break;
    case M.PAY_LPCOST: addLog(`${pn(e.player)} paid ${e.amount} LP`); break;
    case M.ATTACK: addLog(`${at(e.card)} attacks ${e.target ? at(e.target) : "directly"}`); break;
    case M.TOSS_COIN: tossShow("coin", e.results, pn(e.player)); addLog(`${pn(e.player)} tossed a coin: ${e.results.map((x) => (x ? "Heads" : "Tails")).join(", ")}`); break;
    case M.TOSS_DICE: tossShow("dice", e.results, pn(e.player)); addLog(`${pn(e.player)} rolled: ${e.results.join(", ")}`); break;
    case M.CONFIRM_CARDS: if (e.cards.length) addLog(`Revealed: ${e.cards.map((c) => cn(c.code)).join(", ")}`); break;
    case M.SHUFFLE_HAND: if (e.player === S.team) { /* quiet */ } break;
    case M.HINT:
      if (e.hint_type === C.HINT.OPSELECTED) addLog(`${pn(e.player)} chose: ${fdesc(S.db.desc(e.hint), S.lastHintCode, 0)}`, "sys");
      else if (e.hint_type === C.HINT.CODE) addLog(`${pn(e.player)} declared ${cn(Number(e.hint))}`, "sys");
      else if (e.hint_type === C.HINT.NUMBER) addLog(`${pn(e.player)} declared ${e.hint}`, "sys");
      else if (e.hint_type === C.HINT.RACE) addLog(`${pn(e.player)} declared ${raceName(e.hint)}`, "sys");
      else if (e.hint_type === C.HINT.ATTRIB) addLog(`${pn(e.player)} declared ${attributeName(Number(e.hint))}`, "sys");
      else if (e.hint_type === C.HINT.MESSAGE) toast(fdesc(S.db.desc(e.hint), S.lastHintCode, 0));
      break;
    case M.MOVE: {
      const to = e.to, from = e.from;
      if (to.location === C.LOCATION_GRAVE) addLog(`${cn(e.code)} was ${e.reason & C.REASON.DESTROY ? "destroyed" : e.reason & C.REASON.DISCARD ? "discarded" : "sent to the GY"}`);
      else if (to.location === C.LOCATION_REMOVED) addLog(`${cn(e.code)} was banished${to.position & C.POS_FACEDOWN ? " face-down" : ""}`);
      else if (to.location === C.LOCATION_HAND && from.location !== C.LOCATION_DECK) addLog(`${cn(e.code)} returned to ${pn(to.controller) === "You" ? "your" : pn(to.controller) + "'s"} hand`);
      else if (to.location === C.LOCATION_HAND && from.location === C.LOCATION_DECK) addLog(`${pn(to.controller)} added ${cn(e.code)} from the Deck to the hand`);
      else if (to.location === C.LOCATION_DECK && from.location !== C.LOCATION_DECK) addLog(`${cn(e.code)} returned to the Deck`);
      else if (to.location === C.LOCATION_EXTRA && from.location & (C.LOCATION_ONFIELD | C.LOCATION_GRAVE | C.LOCATION_REMOVED)) addLog(`${cn(e.code)} returned to the Extra Deck`);
      break;
    }
    case M.RETRY: toast("That choice isn't allowed. Try again."); break;
    case M.WIN: break;
  }
}

function showResult(p) {
  duelState(false);
  document.body.classList.remove("timer-alert");
  $("#resultReplay").hidden = S.mode === "spec" || (S.mode === "guest" && !S.premium);
  $("#resultCombo").hidden = !hostApp || S.mode === "spec" || S.mode === "guest";
  undoState(); leaveComboNext(p);
  setTimeout(() => Learning.flush(), 1500); // send what this duel taught
  const me = S.team;
  const w = p.ended.winner;
  const title = S.mode === "replay" ? (w === 0 || w === 1 ? `${p.names[w]} wins` : "End of the replay") : w === 2 || w < 0 ? "Draw" : S.mode === "spec" ? `${p.names[w]} wins` : w === me ? "You win" : "You lose";
  $("#resultTitle").textContent = title;
  $("#resultTitle").className = w === me && S.mode !== "spec" ? "win" : "";
  $("#resultText").textContent = p.ended.reason || "";
  // the winner: their profile, their finishing card and how they won
  const wb = $("#resultWinner");
  if (wb) {
    wb.replaceChildren();
    if (w === 0 || w === 1) {
      const side = sideOfTeam(w), pf = profileOf(side), blow = (S.lastBlowBy && S.lastBlowBy[w]) || S.lastBlow;
      const who = el("div", "rw-who");
      const av = el("div", "rw-av"); av.innerHTML = pf ? avatarHTML(pf, LOGO, 76) : `<span class="pf-av fr-none" style="--pf:76px"><img src="${LOGO}" alt=""></span>`;
      const nm = el("div", "rw-nm"); nm.append(el("b", null, p.names[w] || "Duelist"), el("span", null, S.comeback ? "Winner via Comeback" : pf && pf.title ? pf.title : "Winner"));
      who.append(av, nm);
      wb.append(who);
      if (blow && S.db && S.db.get(Number(blow))) {
        const fin = el("div", "rw-fin"); fin.append(cardImg(Number(blow), name(Number(blow))));
        const cap = el("div", "rw-cap"); cap.append(el("small", null, "Finishing card"), el("b", null, name(Number(blow))));
        fin.append(cap); wb.append(fin);
      }
      $("#result").classList.toggle("comeback", !!S.comeback);
    }
    wb.hidden = !wb.children.length;
  }
  // match mode (best of three, solo): the score and the next duel
  const mt = $("#resultMatch");
  if (mt) {
    mt.hidden = true;
    if (S.match && S.mode === "solo" && (w === 0 || w === 1)) {
      if (!p.matchCounted) { p.matchCounted = true; S.match.w[w === S.team ? 0 : 1]++; S.match.game++; S.match.loserFirst = w === S.team ? "opp" : "me"; }
      const [a, b] = S.match.w, done = a >= 2 || b >= 2;
      mt.hidden = false;
      mt.textContent = done ? (a > b ? `You win the match ${a}–${b}` : `You lose the match ${a}–${b}`) : `Match ${a}–${b} · Game ${S.match.game + 1} next`;
      $("#rematchBtn").textContent = done ? "New match" : `Next duel (Game ${S.match.game + 1})`;
      if (done) S.match.over = true;
    }
  }
  $("#rematchBtn").hidden = S.mode === "spec" || S.mode === "replay";
  if (!(S.match && S.mode === "solo")) $("#rematchBtn").textContent = S.mode === "guest" ? "Ask for a rematch" : "Rematch";
  addLog(`${title}${p.ended.reason ? ` — ${p.ended.reason}` : ""}`, "turn");
  trackEnd(p);
  Promise.resolve(S.finPromise).then(() => setTimeout(() => { $("#result").hidden = false; S.finPromise = null; }, 250));
}

// ----- log & chat bubble -----
function toggleSide(open) {
  const s = $("#side"), on = open === undefined ? !s.classList.contains("open") : open;
  s.classList.toggle("open", on);
  $("#sideFab").setAttribute("aria-expanded", String(on));
  if (on) {
    const chatTab = document.querySelector('#side .tabs [data-tab="chat"]');
    if (chatTab && (S.unread || LANDSCAPE.matches)) chatTab.click();
    if (chatTab && chatTab.getAttribute("aria-selected") === "true") { chatTab.classList.remove("unread"); S.unread = 0; badge(); }
    $("#log").scrollTop = 1e9; $("#chatList").scrollTop = 1e9;
  }
}
/** Keeps the bubble above the prompt panel when one is open. */
function fabAboveSheet() {
  const sh = $("#sheet"), f = $("#sideFab");
  f.style.bottom = "";
  if (sh.hidden || LANDSCAPE.matches || matchMedia("(orientation: portrait), (max-width: 639px)").matches) return;
  const r = sh.getBoundingClientRect(), fr = f.getBoundingClientRect();
  if (r.right > fr.left && r.left < fr.right) f.style.bottom = `${Math.round(window.innerHeight - r.top + 10)}px`;
}
new MutationObserver(fabAboveSheet).observe(document.getElementById("sheet"), { attributes: true, attributeFilter: ["hidden", "class"] });

// ----- in-page confirmation -----
function ask(title, text, yes = "OK") {
  return new Promise((done) => {
    const d = $("#ask");
    $("#askTitle").textContent = title; $("#askText").textContent = text || ""; $("#askYes").textContent = yes;
    const end = (v) => { d.close(); done(v); };
    $("#askYes").onclick = () => end(true); $("#askNo").onclick = () => end(false);
    d.oncancel = (e) => { e.preventDefault(); end(false); };
    d.showModal();
  });
}

// ----- reveals and chains, shown as they happen -----
const fxQueue = [];
let fxBusy = false, fxEndAt = 0;
S.chainLinks = [];            // the chain being built: [{ code, controller }]
/** How long a chain link stays on screen (Settings → Chain animation). 0 = the small banner only, nothing waits. */
const chainMs = () => (reduceMotion() || document.hidden ? 0 : Math.max(0, Math.min(3000, PREF.chainMs == null ? 900 : Number(PREF.chainMs) || 0)));
// One queue for everything that takes the screen: chain links, resolutions and cross-outs, boss and signature
// splashes, staple moments, reveals. Each waits for the one before it; the next step and any question wait for all.
// Within a step they play in the order of the events (fxEv is the event being read).
let fxEv = 0, fxStep = 0;
function fxPush(f, ms) { f.ms = ms; f.ev = fxEv; f.step = fxStep; f.qn = fxQueue.length; fxQueue.push(f); fxEndAt = Math.max(Date.now(), fxEndAt) + ms; }
/** Something on screen for `ms`, in turn. */
function beat(ms, run) { fxPush({ kind: "beat", run }, ms); }
/** How long until everything queued has played. */
function fxLeft() { return fxBusy || fxQueue.length ? Math.max(0, fxEndAt - Date.now()) : 0; }
/** Puts what this step queued in the order of its events (chain link 1, its staple moment, chain link 2, …). */
function fxOrder() { const mine = fxQueue.filter((f) => f.step === fxStep); if (mine.length < 2) return; const rest = fxQueue.filter((f) => f.step !== fxStep); mine.sort((a, b) => a.ev - b.ev || a.qn - b.qn); fxQueue.length = 0; fxQueue.push(...rest, ...mine); }
/** Queues what this step shows (reveals, chain links, resolutions). Returns how long the chain animations will take. */
function fxEvents(p) {
  const shown = [], base = chainMs(), solve = Math.round(base * 0.7);
  fxStep++;
  p.events.forEach((e, i) => { fxEv = i;
    if (e.type === M.CONFIRM_CARDS || e.type === M.CONFIRM_DECKTOP || e.type === M.CONFIRM_EXTRATOP) {
      const cards = (e.cards || []).filter((c) => c && c.code);
      if (cards.length) shown.push({ player: e.player, cards });
    } else if (e.type === M.CHAINING) {
      S.chainLinks.length = Math.max(0, e.chain_size - 1); S.chainLinks[e.chain_size - 1] = { code: e.code, controller: e.controller };
      fxPush({ kind: "chain", e, name: p.names[e.controller], links: S.chainLinks.slice() }, base);
      beat(0, () => lpHold(true));
    } else if (e.type === M.CHAIN_SOLVING) {
      // a lone activation resolves without ceremony; in a real chain every link is shown as it resolves
      const many = S.chainLinks.length > 1;
      fxPush({ kind: "solve", n: e.chain_size, link: S.chainLinks[e.chain_size - 1], total: S.chainLinks.length }, many ? solve : 0);
    } else if (e.type === M.CHAIN_NEGATED || e.type === M.CHAIN_DISABLED) {
      const last = fxQueue[fxQueue.length - 1], ms = base ? Math.max(solve, 520) : 0;
      if (last && last.kind === "solve" && last.n === e.chain_size) { fxEndAt += ms - last.ms; last.kind = "negate"; last.ms = ms; }
      else fxPush({ kind: "negate", n: e.chain_size, link: S.chainLinks[e.chain_size - 1], total: S.chainLinks.length }, ms);
      if (!base) soundOnce("negate");
    } else if (e.type === M.CHAIN_END) { S.chainLinks = []; fxPush({ kind: "end" }, 0); beat(0, () => { S.targets.clear(); applyTargets(); lpHold(false); }); }
    // cards targeted by an effect carry a target mark until that effect has fully resolved
    else if (e.type === M.BECOME_TARGET) {
      const link = Math.max(1, S.chainLinks.length), ks = (e.cards || []).map((c) => key(c.controller, c.location, c.sequence));
      beat(0, () => { for (const k of ks) S.targets.set(k, link); applyTargets(ks); if (ks.length) soundOnce("target"); });
    } else if (e.type === M.CHAIN_SOLVED) { const n = e.chain_size; beat(0, () => { for (const [k, l] of S.targets) if (l >= n) S.targets.delete(k); applyTargets(); }); }
    else if (e.type === M.MOVE && e.from && S.targets.size) { const k = key(e.from.controller, e.from.location, e.from.sequence); beat(0, () => { if (S.targets.delete(k)) applyTargets(); }); }
  });
  fxEv = p.events.length;
  if (shown.length) beat(base ? Math.min(1400, PREF.fxMs + 200) : 0, () => { showReveal(shown, p); soundOnce("reveal"); });
  return 0;
}
S.targets = new Map();          // card key → the chain link that targets it
/** Puts the target marks on the cards being targeted (fresh: the ones just targeted, which get a lock-on). */
function applyTargets(fresh = []) {
  for (const d of document.querySelectorAll(".card.tgt-on")) if (!S.targets.has(d.dataset.key)) { d.classList.remove("tgt-on", "tgt-new"); d.querySelector(".tgt-ret")?.remove(); }
  for (const [k, link] of S.targets) {
    const d = document.querySelector(`#field .card[data-key="${k}"], .hand .card[data-key="${k}"]`);
    if (!d) continue;
    d.classList.add("tgt-on");
    let r = d.querySelector(".tgt-ret");
    if (!r) { r = el("i", "tgt-ret"); r.setAttribute("aria-hidden", "true"); r.append(el("b", null, String(link))); d.append(r); }
    else if (r.firstChild && r.firstChild.textContent !== String(link)) r.firstChild.textContent = String(link);
    d.title = `Targeted by Chain Link ${link}`;
    if (fresh.includes(k)) { d.classList.remove("tgt-new"); void d.offsetWidth; d.classList.add("tgt-new"); }
  }
}
/** After fxEvents and bigFx have queued this step: order it, start it, and say how long it takes. */
function fxStart() { fxOrder(); runFx(); return fxLeft(); }
function showReveal(groups, p) {
  // a small glowing strip that shows the revealed cards for the chosen time, then leaves on its own
  const box = $("#revealFx");
  let strip = box.querySelector(".rv-strip:not(.out)");
  if (!strip) { strip = el("div", "rv-strip"); strip.append(el("div", "rv-cap"), el("div", "rv-cards")); box.append(strip); requestAnimationFrame(() => strip.classList.add("in")); }
  const cards = strip.querySelector(".rv-cards");
  for (const g of groups) for (const c of g.cards) {
    const b = el("button", "rv-card"); b.type = "button"; b.setAttribute("aria-label", name(c.code));
    b.append(cardImg(c.code, name(c.code)));
    b.addEventListener("click", (ev) => { ev.stopPropagation(); showInfo({ code: c.code }, c.controller, c.location, true); });
    cards.append(b);
  }
  const c0 = groups[0].cards[0], n = cards.children.length;
  const who = c0.controller === S.team && S.mode !== "spec" ? "You" : (p.names[c0.controller] || "Opponent");
  strip.querySelector(".rv-cap").textContent = n > 1 ? `${who} revealed ${n} cards` : `${who} revealed ${name(c0.code)}`;
  clearTimeout(strip.t);
  strip.t = setTimeout(() => { strip.classList.add("out"); setTimeout(() => strip.remove(), 320); }, Math.max(PREF.fxMs, 600) + Math.min(n - 1, 4) * 250);
}
function runFx() {
  if (fxBusy || !fxQueue.length) return;
  const f = fxQueue.shift();
  if (f.kind === "end") { chainStage(null); runFx(); return; }
  if (f.kind === "beat") {
    try { f.run(); } catch (e) { console.warn(e); }
    if (!f.ms) { runFx(); return; }
    fxBusy = true; setTimeout(() => { fxBusy = false; runFx(); }, f.ms);
    return;
  }
  if (f.kind !== "chain") {
    const li = document.querySelectorAll("#chain li")[f.n - 1];
    if (li) { li.classList.remove("solving", "negated"); void li.offsetWidth; li.classList.add(f.kind === "solve" ? "solving" : "negated"); }
    if (!f.ms || !f.link) { runFx(); return; }
    fxBusy = true; chainSolveShow(f);
    setTimeout(() => { fxBusy = false; runFx(); }, f.ms);
    return;
  }
  fxBusy = true;
  if (f.ms) { chainLinkShow(f); setTimeout(() => { fxBusy = false; runFx(); }, f.ms); return; }
  const e = f.e, box = $("#chainFx");
  const card = el("button", "chain-card"); card.type = "button"; card.setAttribute("aria-label", `Chain ${e.chain_size}: ${name(e.code)}`);
  card.append(cardImg(e.code, name(e.code)), el("b", null, String(e.chain_size)));
  const cap = el("div", "chain-cap");
  cap.append(el("strong", null, `Chain ${e.chain_size}`), el("span", null, `${e.controller === S.team && S.mode !== "spec" ? "You" : f.name} activated ${name(e.code)}`));
  const ef = effectText(e.code, e.description, e.location); if (ef) cap.append(el("span", "eff", ef));
  card.addEventListener("click", () => showInfo({ code: e.code }, e.controller, e.location, true));
  const wrap = el("div", "chain-show compact " + (e.controller === S.team && S.mode !== "spec" ? "me" : "op")); wrap.append(card, cap);
  box.replaceChildren(wrap);
  requestAnimationFrame(() => wrap.classList.add("in"));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  setTimeout(() => {
    wrap.classList.add("out");
    setTimeout(() => { wrap.remove(); fxBusy = false; runFx(); }, reduce ? 0 : 240);
  }, reduce ? 500 : PREF.fxMs);
}
// ----- the Synapse Link: every chain link arrives on a line of light joined to the one before it, and each link is
// shown again as it resolves (or is crossed out when it is negated). The duel waits while it plays. -----
const mineSide = (ctl) => (ctl === (S.team === 2 ? 0 : S.team) ? "me" : "op");
function chainStage(cls) {
  const box = $("#chainFx"), old = box.querySelector(".cl-stage");
  if (old) { old.classList.add("out"); setTimeout(() => old.remove(), 220); }
  if (!cls) return null;
  const st = el("div", "cl-stage " + cls); box.replaceChildren(st);
  return st;
}
function clCard(link, n, cls) {
  const c = el("div", `cl-card ${mineSide(link.controller)} ${cls || ""}`);
  c.append(cardImg(link.code, name(link.code)));
  const b = el("b", "cl-n"); b.append(el("span", null, String(n))); c.append(b);
  return c;
}
function chainLinkShow(f) {
  const e = f.e, n = e.chain_size, st = chainStage("link n" + Math.min(n, 4) + " " + mineSide(e.controller));
  st.style.setProperty("--ms", f.ms + "ms");
  // the links so far, the newest last; older ones stand smaller behind the line
  const row = el("div", "cl-row"), from = Math.max(0, f.links.length - 4);
  f.links.slice(from).forEach((l, i, a) => {
    if (!l) return;
    const last = i === a.length - 1;
    if (i) { const w = el("i", "cl-wire" + (last ? " live" : "")); w.append(el("u")); row.append(w); }
    row.append(clCard(l, from + i + 1, last ? "new" : "old"));
  });
  const word = el("div", "cl-word"); for (const ch of "CHAIN") word.append(el("span", null, ch)); word.append(el("em", null, String(n)));
  const cap = el("div", "cl-cap");
  cap.append(el("strong", null, `${mineSide(e.controller) === "me" && S.mode !== "spec" && S.mode !== "replay" ? "You" : f.name} · ${name(e.code)}`));
  const ef = effectText(e.code, e.description, e.location); if (ef) cap.append(el("span", null, ef));
  st.append(word, row, cap, el("i", "cl-ring"));
  requestAnimationFrame(() => st.classList.add("in"));
  if (!cardVoice(e.controller, e.code)) Sound.play("chain", n);
  if (n > 1) Sound.vibrate(30);
  setTimeout(() => { if (st.isConnected) st.classList.add("out"); }, Math.max(200, f.ms - 200));
}
function chainSolveShow(f) {
  const neg = f.kind === "negate", st = chainStage((neg ? "negate " : "solve ") + mineSide(f.link.controller));
  st.style.setProperty("--ms", f.ms + "ms");
  const row = el("div", "cl-row"), card = clCard(f.link, f.n, "new");
  if (neg) { const x = el("i", "cl-x"); x.append(el("u"), el("u")); card.append(x); }
  row.append(card);
  const word = el("div", "cl-word small"); for (const ch of neg ? "NEGATED" : "RESOLVE") word.append(el("span", null, ch)); if (!neg) word.append(el("em", null, String(f.n)));
  const cap = el("div", "cl-cap"); cap.append(el("strong", null, name(f.link.code)), el("span", null, neg ? `Chain ${f.n} was negated` : `Chain ${f.n} of ${f.total} resolves`));
  st.append(word, row, cap, el("i", "cl-ring"));
  requestAnimationFrame(() => st.classList.add("in"));
  Sound.play(neg ? "negate" : "chainsolve", f.n);
  if (neg) Sound.vibrate([40, 30, 60]);
  setTimeout(() => { if (st.isConnected) st.classList.add("out"); }, Math.max(200, f.ms - 200));
}

// ----- summon glow, boss splash, big damage and OTK (sounds come from audio.js) -----
S.signature = new Set();      // KodeX Premium: cards the player marked for the full show
S.sigFx = {};                 // KodeX Premium: finishing-move style per signature card
S.finisher = "";              // KodeX Premium: the player's finishing move
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function isBoss(code, fx) {
  if (fx && fx.signature.has(cc(code))) return true;
  const c = S.db && S.db.get(code);
  if (!c || !(c.type & C.TYPE.MONSTER)) return false;
  const lv = c.level & 0xff;
  return c.atk >= 3000 || (c.type & C.TYPE.LINK ? lv >= 4 : lv >= 8);
}
function glowZone(t, seq, cls) {
  const z = document.getElementById(zoneId(t, C.LOCATION_MZONE, seq));
  if (!z) return;
  z.classList.remove("summon-glow", "boss-glow"); void z.offsetWidth; z.classList.add(cls);
  setTimeout(() => z.classList.remove(cls), 1600);
}
/** How long a splash stays: a signature card's (KodeX Premium) follows the special animation length setting. */
function splashMs(kind) { return reduceMotion() ? 900 : kind === "otk" ? 2600 : /sig/.test(kind) ? Math.round(1700 * spPace() / 2 * 1.5) : 1700; }
function splash(code, title, sub, kind = "boss") {
  const box = $("#bigFx");
  const w = el("div", "splash " + kind);
  if (code) { const art = el("div", "splash-art"); art.append(cardImg(code, name(code))); w.append(art); }
  const txt = el("div", "splash-txt"); txt.append(el("strong", null, title)); if (sub) txt.append(el("span", null, sub)); w.append(txt);
  box.replaceChildren(w);
  if (!reduceMotion() && kind !== "small") { document.body.classList.remove("shake"); void document.body.offsetWidth; document.body.classList.add("shake"); }
  requestAnimationFrame(() => w.classList.add("in"));
  setTimeout(() => { w.classList.add("out"); setTimeout(() => w.remove(), 400); }, splashMs(kind) - 300);
}
// ----- cards travel: a card that changes place flies from where it was (hand, Deck, Extra Deck, Graveyard, a zone)
// to where it lands, so you can see where it came from. Positions are read before the table is updated and the
// flight is drawn above the table, straight on the screen (the tilt of the field does not matter). -----
function placeEl(w) {
  if (!w || (w.controller !== 0 && w.controller !== 1)) return null;
  const me = S.team === 2 ? 0 : S.team, loc = w.location & ~C.LOCATION_OVERLAY;
  if (loc === C.LOCATION_HAND) { const h = w.controller === me ? $("#myHand") : $("#opHand"); return h.children[Math.min(w.sequence, h.children.length - 1)] || h; }
  const id = zoneId(w.controller, loc, w.sequence);
  return id ? document.getElementById(id) : null;
}
const visRect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 ? r : null; };
function flyCapture(p) {
  if (reduceMotion() || document.hidden || !p.events || !p.events.length || $("#table").hidden) return null;
  const me = S.team === 2 ? 0 : S.team, out = [];
  for (const e of p.events) {
    if (out.length >= 10) break;
    if (e.type === M.MOVE && e.from && e.to && e.from.location && e.to.location) {
      const fl = e.from.location & ~C.LOCATION_OVERLAY, tl = e.to.location & ~C.LOCATION_OVERLAY;
      const pile = C.LOCATION_DECK | C.LOCATION_GRAVE | C.LOCATION_REMOVED | C.LOCATION_EXTRA;
      if (fl === tl && e.from.controller === e.to.controller && (fl & pile || e.from.sequence === e.to.sequence)) continue;
      const r = visRect(placeEl(e.from)); if (!r) continue;
      // face-down on the field, into the Deck, or a card you may not see: it travels face-down
      const hiddenTo = tl === C.LOCATION_DECK || ((tl === C.LOCATION_MZONE || tl === C.LOCATION_SZONE || tl === C.LOCATION_REMOVED) && e.to.position & C.POS_FACEDOWN) || (tl === C.LOCATION_HAND && e.to.controller !== me && !(fl & (C.LOCATION_MZONE | C.LOCATION_SZONE | C.LOCATION_GRAVE)) && S.mode !== "replay");
      // leaving play: a destroyed card shatters where it stood, a banished one is pulled out of the world, a Tributed one dissolves
      const R = C.REASON, onField = fl === C.LOCATION_MZONE || fl === C.LOCATION_SZONE;
      const fx = tl === C.LOCATION_REMOVED ? "banish" : tl === C.LOCATION_GRAVE && e.reason & R.DESTROY ? (e.reason & R.BATTLE ? "battle" : "destroy") : onField && e.reason & R.RELEASE && !(e.reason & R.DESTROY) ? "release" : "";
      if (fx && (onField || fl === C.LOCATION_HAND || fx === "banish")) { out.push({ r, fx, code: e.code && !hiddenTo ? e.code : 0, op: e.from.controller !== me }); continue; }
      // back from the GY (or from banishment): Special Summoned, Set or added to the hand, it rises in a column of light
      const rise = (fl === C.LOCATION_GRAVE || fl === C.LOCATION_REMOVED) && !!(tl & (C.LOCATION_MZONE | C.LOCATION_SZONE | C.LOCATION_HAND)) ? (fl === C.LOCATION_GRAVE ? "gy" : "ban") : "";
      out.push({ r, to: e.to, code: e.code && !hiddenTo ? e.code : 0, op: e.to.controller !== me, rise, summon: rise && tl === C.LOCATION_MZONE });
    } else if (e.type === M.DRAW && e.drawn && e.drawn.length) {
      const r = visRect(placeEl({ controller: e.player, location: C.LOCATION_DECK, sequence: 0 })); if (!r) continue;
      e.drawn.slice(0, 6).forEach((d, i) => out.push({ r, draw: e.player, back: e.drawn.length - 1 - i, code: e.player === me || S.mode === "replay" ? d.code : 0, op: e.player !== me }));
    }
  }
  return out.length ? out : null;
}
function flyRun(list) {
  let L = $("#flyFx"); if (!L) { L = el("div", "fly-fx"); L.id = "flyFx"; L.setAttribute("aria-hidden", "true"); document.body.append(L); }
  const me = S.team === 2 ? 0 : S.team;
  list.forEach((it, i) => {
    if (it.fx) { leaveFx(L, it, i); return; }
    let dest;
    if (it.draw != null) { const h = it.draw === me ? $("#myHand") : $("#opHand"); dest = h.children[h.children.length - 1 - it.back]; }
    else { const z = placeEl(it.to); dest = z && (z.classList.contains("zone") ? z.querySelector(":scope > .card") || z : z); }
    const d = visRect(dest); if (!d) return;
    const dx = d.left - it.r.left, dy = d.top - it.r.top, sx = d.width / it.r.width, sy = d.height / it.r.height;
    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    const g = el("div", "fly-card card" + (it.code ? "" : " back" + (it.op ? " op-back" : "")) + (it.rise ? " rise rise-" + it.rise : ""));
    if (it.op) g.dataset.side = "op";
    if (it.code) g.append(cardImg(it.code, ""));
    Object.assign(g.style, { left: it.r.left + "px", top: it.r.top + "px", width: it.r.width + "px", height: it.r.height + "px" });
    L.append(g);
    // the real card waits out of sight until its picture lands on it
    const real = dest.classList.contains("card") && dest.isConnected ? dest : null;
    if (real) real.style.visibility = "hidden";
    const delay = Math.min(i, 6) * 70, T = Math.max(300, Math.min(520, 260 + Math.hypot(dx, dy) * .35));
    const lift = 1.16, a = g.animate([
      { transform: "translate(0,0) scale(1)", opacity: .95, offset: 0 },
      { transform: `translate(${dx * .5}px, ${dy * .5 - 14}px) scale(${(1 + sx) / 2 * lift}, ${(1 + sy) / 2 * lift})`, opacity: 1, offset: .5 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 1, offset: 1 },
    ], { duration: T, delay, easing: "cubic-bezier(.3,.7,.2,1)", fill: "both" });
    if (it.rise) riseFx(L, it, d, delay, T);
    let done = false;
    const end = () => { if (done) return; done = true; g.remove(); if (real) real.style.visibility = ""; };
    a.onfinish = end; a.oncancel = end; setTimeout(end, T + delay + 120);
  });
}
/** A card coming back from the GY (or from banishment): a column of light and rising motes where it leaves the pile,
 *  and a ring of light where it lands (a wider burst when it is Special Summoned). */
function riseFx(L, it, d, delay, T) {
  soundOnce("revive", 400);
  const at = (r, cls) => { const n = el("div", cls); Object.assign(n.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }); L.append(n); return n; };
  const src = at(it.r, "rise-src rise-" + it.rise);
  for (let k = 0; k < 7; k++) { const m = el("i", "rise-mote"); m.style.left = 12 + ((k * 37) % 76) + "%"; m.style.animationDelay = delay + k * 60 + "ms"; src.append(m); }
  src.animate([{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 0 }], { duration: 900, delay, fill: "both" });
  setTimeout(() => src.remove(), delay + 1000);
  const land = at(d, "rise-land rise-" + it.rise + (it.summon ? " big" : ""));
  land.animate([{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "scale(1)", offset: .35 }, { opacity: 0, transform: `scale(${it.summon ? 1.9 : 1.4})` }], { duration: it.summon ? 720 : 520, delay: delay + T - 60, easing: "ease-out", fill: "both" });
  setTimeout(() => land.remove(), delay + T + 800);
}
/** A card leaving play, shown where it stood. destroy/battle: it cracks and bursts into shards; banish: it is
 *  squeezed into a line of light and drawn upward; release: it fades into rising motes. */
const SHARDS = ["0% 0%, 58% 0%, 40% 44%, 0% 30%", "58% 0%, 100% 0%, 100% 36%, 40% 44%", "0% 30%, 40% 44%, 28% 100%, 0% 100%", "40% 44%, 100% 36%, 100% 70%, 62% 78%", "40% 44%, 62% 78%, 52% 100%, 28% 100%", "62% 78%, 100% 70%, 100% 100%, 52% 100%"];
const SHARD_TO = [[-.9, -.8, -38], [.9, -.9, 44], [-1, .5, -62], [1.1, .15, 30], [-.2, 1.1, 24], [.8, 1, 70]];
function leaveFx(L, it, i) {
  const r = it.r, delay = Math.min(i, 6) * 80;
  const box = el("div", "leave-fx " + it.fx + (it.op ? " op" : ""));
  Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  const face = () => { const c = el("div", "lf-card card" + (it.code ? "" : " back" + (it.op ? " op-back" : ""))); if (it.op) c.dataset.side = "op"; if (it.code) c.append(cardImg(it.code, "")); return c; };
  L.append(box);
  const opt = (d, e = "cubic-bezier(.2,.7,.3,1)") => ({ duration: d, delay, easing: e, fill: "both" });
  let total = 620;
  if (it.fx === "destroy" || it.fx === "battle") {
    const whole = face(); box.append(whole);
    whole.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(1.08)", opacity: 1, offset: .7 }, { transform: "scale(1.08)", opacity: 0 }], opt(170, "ease-out"));
    if (it.fx === "battle") { const sl = el("i", "lf-slash"); box.append(sl); sl.animate([{ transform: "rotate(-34deg) scaleX(0)", opacity: 1 }, { transform: "rotate(-34deg) scaleX(1)", opacity: 1, offset: .5 }, { transform: "rotate(-34deg) scaleX(1)", opacity: 0 }], opt(260, "ease-out")); }
    const crack = el("i", "lf-flash"); box.append(crack);
    crack.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: .95, transform: "scale(1.15)", offset: .35 }, { opacity: 0, transform: "scale(1.9)" }], { ...opt(420, "ease-out"), delay: delay + 110 });
    SHARDS.forEach((poly, k) => {
      const sh = face(); sh.classList.add("lf-shard"); sh.style.clipPath = `polygon(${poly})`; box.append(sh);
      const [dx, dy, rot] = SHARD_TO[k], d = Math.max(r.width, 40);
      sh.animate([{ transform: "translate(0,0) rotate(0)", opacity: 0, offset: 0 }, { transform: "translate(0,0) rotate(0)", opacity: 1, offset: .02 },
        { transform: `translate(${dx * d * .9}px, ${dy * d * .9 + d * .25}px) rotate(${rot}deg) scale(.7)`, opacity: 0, offset: 1 }], { ...opt(520, "cubic-bezier(.15,.6,.4,1)"), delay: delay + 150 });
    });
    total = 700;
  } else if (it.fx === "banish") {
    const c = face(); box.append(c);
    const beam = el("i", "lf-beam"), ring = el("i", "lf-ring"); box.append(ring, beam);
    c.animate([{ transform: "scale(1,1)", opacity: 1 }, { transform: "scale(1.06,1.02)", opacity: 1, offset: .25 }, { transform: "scale(.04,1.25)", opacity: .9, offset: .7 }, { transform: "translateY(-70%) scale(.02,1.6)", opacity: 0 }], opt(560, "cubic-bezier(.5,0,.6,1)"));
    beam.animate([{ transform: "scaleY(.2)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1, offset: .6 }, { transform: "translateY(-60%) scaleY(1.7)", opacity: 0 }], opt(620, "ease-in"));
    ring.animate([{ transform: "scale(.3)", opacity: 0 }, { transform: "scale(1)", opacity: .9, offset: .4 }, { transform: "scale(1.7)", opacity: 0 }], opt(600, "ease-out"));
    total = 680;
  } else {
    const c = face(); box.append(c);
    c.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "translateY(-12%) scale(.86)", opacity: 0 }], opt(480, "ease-in"));
    for (let k = 0; k < 7; k++) {
      const m = el("i", "lf-mote"); m.style.left = 12 + k * 12.5 + "%"; m.style.top = 30 + (k * 37) % 50 + "%"; box.append(m);
      m.animate([{ transform: "translateY(0) scale(.4)", opacity: 0 }, { transform: "translateY(-40%) scale(1)", opacity: 1, offset: .35 }, { transform: `translateY(-${130 + k * 14}%) scale(.3)`, opacity: 0 }], { ...opt(560, "ease-out"), delay: delay + k * 28 });
    }
  }
  setTimeout(() => box.remove(), total + delay + 80);
}
// the same sound isn't stacked when one effect moves many cards at once
const sndAt = {};
function soundOnce(n, gap = 140) { const t = Date.now(); if (t - (sndAt[n] || 0) < gap) return; sndAt[n] = t; Sound.play(n); }
/** The Deck (or Extra Deck) is shuffled: the pile riffles where it sits. */
function shuffleFx(player, pile) {
  soundOnce("shuffle", 500);
  if (reduceMotion() || (player !== 0 && player !== 1)) return;
  const me = S.team === 2 ? 0 : S.team, rel = player === me ? "me" : "op", z = document.getElementById(`${rel}-${pile}`);
  if (!z) return;
  const old = z.querySelector(".shuf"); if (old) old.remove();
  const w = el("div", "shuf keep-fx"); w.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 4; i++) { const c = el("i", "card back" + (rel === "op" ? " op-back" : "")); c.style.setProperty("--i", i); w.append(c); }
  z.append(w); z.classList.add("shuffling");
  setTimeout(() => { w.remove(); z.classList.remove("shuffling"); }, 900);
}
function handShuffleFx(player) {
  soundOnce("shuffle", 500);
  if (reduceMotion()) return;
  const me = S.team === 2 ? 0 : S.team, h = player === me ? $("#myHand") : $("#opHand");
  h.classList.remove("shuffling"); void h.offsetWidth; h.classList.add("shuffling");
  setTimeout(() => h.classList.remove("shuffling"), 620);
}
function bigFx(p) {
  const me = S.team === 2 ? 0 : S.team;
  const sideOf = (t) => (t === me ? "me" : "op");
  const viewerFree = !S.premium;
  S.lastBlowBy = S.lastBlowBy || [0, 0];
  p.events.forEach((e, i) => {
    switch (e.type) {
      case M.NEW_TURN: S.turnStartLP = p.state ? p.state.teams.map((t) => t.lp) : null; Sound.play("turn"); timerReset(); break;
      case M.NEW_PHASE: Sound.play("phase"); break;
      case M.DRAW: Sound.play("draw"); break;
      case M.SET: Sound.play("set"); break;
      case M.SHUFFLE_DECK: case M.SWAP_GRAVE_DECK: case M.REVERSE_DECK: shuffleFx(e.player, "deck"); break;
      case M.SHUFFLE_EXTRA: shuffleFx(e.player, "extra"); break;
      case M.SHUFFLE_HAND: handShuffleFx(e.player); break;
      case M.RECOVER: Sound.play("heal"); break;
      case M.POS_CHANGE: Sound.play("flip"); break;
      case M.ADD_COUNTER: Sound.play("counter"); break;
      case M.SUMMONING: case M.SPSUMMONING: case M.FLIPSUMMONING: {
        const fx = fxOf(sideOf(e.controller)), boss = isBoss(e.code, fx), sig = fx.signature.has(cc(e.code));
        if (e.location === C.LOCATION_MZONE) {
          glowZone(e.controller, e.sequence, boss ? "boss-glow" : "summon-glow");
          const st = (fx.premium && (fx.entFx[cc(e.code)] || fx.entrance)) || "rise";
          entrance(st, document.getElementById(zoneId(e.controller, C.LOCATION_MZONE, e.sequence)), { big: boss });
        }
        if (sig) zoneStrike(fx.sigFx[cc(e.code)] || fx.finisher || "shatter", document.getElementById(zoneId(e.controller, C.LOCATION_MZONE, e.sequence)));
        if (fx.aces.has(cc(e.code))) showAce(e.code, e.controller, fx);
        else if (boss) {
          const sub = sig ? (viewerFree ? "Signature summon · KodeX Premium" : "Signature summon") : e.type === M.SPSUMMONING ? "Special Summon" : "Summon";
          fxEv = i; beat(p.seek ? 0 : splashMs(sig ? "boss sig" : "boss"), () => { Sound.play("boss"); splash(e.code, name(e.code), sub, sig ? "boss sig" : "boss"); });
        } else if (!cardVoice(e.controller, e.code)) Sound.play(e.type === M.SPSUMMONING ? "spsummon" : "summon");
        if (boss) cardVoice(e.controller, e.code);
        break;
      }
      case M.CHAINING:
      {
        S.lastBlow = Number(e.code); S.lastBlowBy[e.controller] = Number(e.code);
        const fx = fxOf(sideOf(e.controller)), sig = fx.signature.has(cc(e.code));
        if (chainMs() && !p.seek) { if (sig) Sound.play("boss"); }      // the chain link animation plays its own sound, in turn
        else if (!cardVoice(e.controller, e.code)) Sound.play(sig ? "boss" : e.chain_size > 1 ? "chain" : "activate", e.chain_size);
        fxEv = i;
        if (fx.aces.has(cc(e.code))) showAce(e.code, e.controller, fx);
        else if (sig) beat(p.seek ? 0 : splashMs("boss sig"), () => splash(e.code, name(e.code), viewerFree ? "Signature card · KodeX Premium" : "Signature card", "boss sig"));
        if (!fx.aces.has(cc(e.code)) && PREF.staples && isStaple(name(e.code)) && !p.seek)
          beat(reduceMotion() ? 0 : stapleMs(), () => staple(name(e.code), e.code, artUrl(e.code), document.getElementById(zoneId(e.controller, e.location, e.sequence)) || document.querySelector(`.duelist.${sideOf(e.controller)}`)));
        break;
      }
      case M.ATTACK: {
        Sound.play("attack");
        const a = e.card && lookup(e.card.controller, e.card.location, e.card.sequence);
        if (a && a.code) { S.lastBlow = Number(a.code); S.lastBlowBy[e.card.controller] = Number(a.code); }
        if (e.card) {
          const fx = fxOf(sideOf(e.card.controller)), st = (fx.premium && ((a && fx.atkFx[cc(a.code)]) || fx.attack)) || "lunge";
          const from = document.querySelector(`#field .card[data-key="${key(e.card.controller, e.card.location, e.card.sequence)}"]`);
          const to = e.target ? document.querySelector(`#field .card[data-key="${key(e.target.controller, e.target.location, e.target.sequence)}"]`) : document.querySelector(`.duelist.${sideOf(1 - e.card.controller)}`);
          const lethal = lethalAttack(p, e, a);
          if (lethal) {
            const sh = finaleOf(e.card.controller, a.code), em = finishEmote(e.card.controller);
            hold(em + sh.ms + 200); S.lastFinaleAt = Date.now() + em + sh.ms;
            setTimeout(() => finale(sh.style, { ms: sh.ms, src: artUrl(a.code), title: name(a.code), line: e.target ? `${name(a.code)} attacks for the win` : `${name(a.code)} attacks directly for the win` })
              .then(() => attack(st, from, to, { direct: !e.target })), em);
          } else attack(st, from, to, { direct: !e.target });
        }
        break;
      }
      case M.DAMAGE: {
        const big = e.amount >= 2000;
        Sound.play("damage", big);
        if (big) Sound.vibrate(e.amount >= 4000 ? [120, 40, 160] : 90);
        if (big && !reduceMotion()) { document.body.classList.remove("shake"); void document.body.offsetWidth; document.body.classList.add("shake"); }
        break;
      }
      case M.MOVE: {
        if (e.to && e.to.location === C.LOCATION_GRAVE && e.reason & C.REASON.DESTROY) { soundOnce(e.reason & C.REASON.BATTLE ? "destroybattle" : "destroy"); if (e.from && e.from.location & (C.LOCATION_MZONE | C.LOCATION_SZONE)) Sound.vibrate(35); }
        else if (e.to && e.to.location !== C.LOCATION_REMOVED && e.reason & C.REASON.RELEASE && e.from && e.from.location & (C.LOCATION_MZONE | C.LOCATION_SZONE)) soundOnce("release");
        else if (e.to && e.to.location === C.LOCATION_GRAVE && !(e.from && e.from.location === C.LOCATION_GRAVE)) soundOnce("tograve");
        else if (e.to && e.to.location === C.LOCATION_REMOVED) soundOnce("banish");
        else if (e.to && e.to.location === C.LOCATION_HAND && e.from && (C.LOCATION_DECK | C.LOCATION_GRAVE | C.LOCATION_REMOVED) & e.from.location) soundOnce("search");
        // an Ace card searched or added to the hand (from the Deck, GY, banishment or Extra Deck) gets its showdown too
        if (e.to && e.to.location === C.LOCATION_HAND && e.from && e.code && (C.LOCATION_DECK | C.LOCATION_GRAVE | C.LOCATION_REMOVED | C.LOCATION_EXTRA) & e.from.location) {
          const fx = fxOf(sideOf(e.to.controller));
          if (fx.aces.has(cc(e.code))) showAce(e.code, e.to.controller, fx, "added to the hand");
        }
        break;
      }
    }
  });
  // comeback watch: a player who fell to a quarter of their Life Points while far behind
  if (p.state && !p.ended) {
    const lp = p.state.teams.map((t) => t.lp), full = options().lp;
    S.behind = S.behind || [false, false];
    for (const t of [0, 1]) if (lp[t] > 0 && lp[t] <= full * 0.25 && lp[1 - t] >= lp[t] * 2 && lp[1 - t] - lp[t] >= 2000) S.behind[t] = true;
  }
  if (p.ended && !S.fxEnded) {
    S.fxEnded = true;
    const w = p.ended.winner, start = S.turnStartLP, full = options().lp;
    const loser = w === 0 || w === 1 ? 1 - w : -1;
    const otk = loser >= 0 && start && start[loser] >= full && p.turnPlayer === w && (p.state ? p.state.teams[loser].lp <= 0 : true);
    if (loser >= 0) {
      // The finishing move: the loser's half of the field breaks and their cards are torn up.
      // The winner's own move: a KodeX Premium player's choice shows on everyone's screen.
      const wfx = fxOf(sideOf(w)), blow = S.lastBlowBy[w] || S.lastBlow;
      const style = (wfx.premium && (wfx.sigFx[cc(blow)] || wfx.finisher)) || "shatter";
      const side = loser === me ? "me" : "op";
      if (wfx.premium && viewerFree) setTimeout(() => toast(`${p.names[w]} finished with a KodeX Premium move: ${style[0].toUpperCase() + style.slice(1)}`), 2400);
      setTimeout(() => Sound.play(otk ? "otk" : w === me && S.mode !== "spec" ? "win" : "lose"), 1600);
      S.comeback = !!(S.behind && S.behind[w]);
      // the field breaks, then the loser's profile icon cracks and shatters, then (a comeback) the comeback moment;
      // only after all of it does the result show
      S.finPromise = runFinisher({ style, side, mat: $("#field"), title: otk ? "ONE TURN KILL" : "FINISH!", art: style === "meteor" ? artUrl(27204311) : "" })
        .then(() => { const av = document.querySelector(`.duelist.${side} .avatar`), pf = profileOf(side); return breakProfile({ avatar: av, side, name: p.names[loser], html: pf ? avatarHTML(pf, LOGO) : `<span class="pf-av fr-none"><img src="${LOGO}" alt=""></span>` }); })
        .then(() => (S.comeback ? (Sound.play("win"), comeback()) : null));
    } else Sound.play("lose");
  }
}
addEventListener("pointerdown", () => Sound.unlock(), { capture: true });

// ----- replay files (KodeX Premium) -----
function replayName() {
  const p = S.packet, n = p ? p.names : ["Duelist", "Opponent"], d = new Date(), z = (x) => String(x).padStart(2, "0");
  const safe = (s) => String(s || "").replace(/[^\w-]+/g, "_").slice(0, 20) || "Duelist";
  return `${safe(n[0])}_vs_${safe(n[1])}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.yrp`;
}
const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
function workerReplay() {
  return new Promise((done) => {
    const on = (ev) => { if (ev.data && ev.data.t === "replay") { S.worker.removeEventListener("message", on); done(ev.data.bytes || null); } };
    S.worker.addEventListener("message", on);
    S.worker.postMessage({ cmd: "replay" });
    setTimeout(() => { S.worker.removeEventListener("message", on); done(null); }, 5000);
  });
}
/** Keeps this duel (finished or not) in Replays, for everyone; Premium also gets it as a .yrp file. opts.quiet: no
 *  file and no message (leaving a duel says it). Resolves to the kept replay. */
async function saveReplay(opts = {}) {
  if (S.mode === "guest") { if (!S.premium) return null; S.room.send({ to: "host", m: { t: "replayreq" } }); toast("Asking the host for the replay…"); return null; }
  if (!S.worker) return null;
  const bytes = await workerReplay();
  if (!bytes || !bytes.length) { if (!opts.quiet) toast("No replay for this duel"); return null; }
  const r = await rpKeep(bytes, S.packet ? S.packet.names : null, S.mode === "solo" ? "playtest" : "saved");
  if (opts.quiet) return r;
  if (S.premium) saveFile(replayName(), "data:application/octet-stream;base64," + b64(bytes));
  else toast("Replay saved. Find it under Replays.", 3500);
  return r;
}
async function sendReplay(to) {
  if (!S.worker) return;
  const bytes = await workerReplay();
  if (bytes && bytes.length) S.room.send({ to, m: { t: "replay", name: replayName(), b64: b64(bytes) } });
}
function saveFile(fileName, dataUrl) {
  if (window.parent !== window) { window.parent.postMessage({ kx: "save", name: fileName, data: dataUrl }, "*"); return; }
  const a = el("a"); a.href = dataUrl; a.download = fileName; document.body.append(a); a.click(); a.remove();
  toast("Replay saved (.yrp).");
}

// Browsers: ask before closing the tab mid-duel. (Inside the KodeX app, the app asks.)
if (window.parent === window) addEventListener("beforeunload", (e) => { if (S.active && S.packet && !S.packet.ended) { e.preventDefault(); e.returnValue = ""; } });

window.__duel = S; // for automated tests and debugging
window.__arena = { startTutorial, render: (p) => render(p), summonPlan, summonFirst, lpHold, leftPane, openSheet, sheetButton, closeSheet, showInfo, openPile, addLog, fly: (p) => { const l = flyCapture(p); if (l) flyRun(l); return l; }, actBtn, applyTargets, finishEmote, options, chainPrompt, toast, kxClear, kxBoxGet: () => kxBox, fxEvents: (p) => { fxEvents(p); try { bigFx(p); } catch (e) { console.warn(e); } return fxStart(); }, showReveal, toggleSide, watchCombo, restartDuel, tossShow };
window.__arenaFx = (p) => bigFx(p);
window.__arenaCombo = (r) => rpToCombo(r || {});
window.__arenaLeave = (fx, id, code) => { const z = document.getElementById(id), r = z && visRect(z.querySelector(".card") || z); if (r) flyRun([{ r, fx, code: code || 0, op: /^op/.test(id) }]); return !!r; };
window.__arenaFin = (side, style) => runFinisher({ side, style, mat: $("#field"), art: style === "meteor" ? artUrl(27204311) : "" });
window.__arenaDmg = (side, lvl) => matDamage(side, lvl);
boot();

// ----- skins (KodeX Premium) -----
// My skins come from the KodeX app. In a room, each player's skins are sent to everyone else, so the opponent and
// spectators see them too (any edition of KodeX, and the website, shows them; only Premium can set them).
// Only data: images are accepted, so a skin can't load anything from the internet.
const SKIN_PARTS = ["sleeve", "xsleeve", "field"];
const imgOk = (u) => typeof u === "string" && u.length < 480000 && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(u);
const clampN = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const SHOW_OK = [...SHOWS, "random"];
function cleanFx(v) {
  if (!v || typeof v !== "object" || v.premium !== true) return null;
  const sigFx = {};
  if (v.sigFx && typeof v.sigFx === "object") for (const [k, x] of Object.entries(v.sigFx).slice(0, 60)) if (/^\d{3,10}$/.test(k) && STYLES.includes(x)) sigFx[k] = x;
  const perCard = (o, list) => { const out = {}; if (o && typeof o === "object") for (const [k, x] of Object.entries(o).slice(0, 80)) if (/^\d{3,10}$/.test(k) && list.includes(x)) out[k] = x; return out; };
  return { premium: true, finisher: STYLES.includes(v.finisher) ? v.finisher : "shatter",
    signature: Array.isArray(v.signature) ? v.signature.map(Number).filter((n) => n > 0 && n < 1e10).slice(0, 60) : [], sigFx,
    entrance: ENTRANCES.includes(v.entrance) ? v.entrance : "rise", attack: ATTACKS.includes(v.attack) ? v.attack : "lunge",
    entFx: perCard(v.entFx, ENTRANCES), atkFx: perCard(v.atkFx, ATTACKS),
    finale: normShow(v.finale) || "menacing", aceStyle: normShow(v.aceStyle) || "solid",
    finaleMs: Math.round(clampN(v.finaleMs, SHOW_MIN, SHOW_MAX, 3300)), showFx: Object.fromEntries(Object.entries(perCard(v.showFx, [...SHOW_OK, "rush", "freeze", "allout", "impact", "finalblow", "powerup", "beam", "spotlight", "radiant"])).map(([k, x]) => [k, normShow(x)])),
    aces: Array.isArray(v.aces) ? v.aces.map(Number).filter((n) => n > 0 && n < 1e10).slice(0, 12) : [],
    finEm: /^c[0-7]$/.test(String(v.finEm || "")) ? v.finEm : "" };
}
// KodeX Premium media: pictures up to ~4.5 MB (HD animated GIFs), sounds up to ~900 KB, only data: URLs.
const MEDIA_IMG = 8.3e6, MEDIA_SND = 9e5;   // pictures up to 6 MB (an HD finishing emote), sounds up to ~650 KB
const imgBig = (u) => typeof u === "string" && u.length < MEDIA_IMG && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(u);
const sndOk = (u) => typeof u === "string" && u.length < MEDIA_SND && /^data:audio\/[a-z0-9.+-]+(;codecs=[a-z0-9.,"-]+)?;base64,[A-Za-z0-9+/=]+$/i.test(u);
/** KodeX Premium emotes: up to 8 pictures, each with an optional sound. */
function cleanEmotes(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => x && imgBig(x.src)).slice(0, 8)
    .map((x, i) => ({ id: "c" + i, name: String(x.name || "Emote " + (i + 1)).slice(0, 24), src: x.src, snd: sndOk(x.snd) ? x.snd : "" }));
}
function cleanSounds(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => x && sndOk(x.snd)).slice(0, 8).map((x, i) => ({ id: "cs" + i, name: String(x.name || "Sound " + (i + 1)).slice(0, 24), src: "", snd: x.snd }));
}
function cleanMedia(v) {
  if (!v || !/^(c|cs)\d$/.test(String(v.id))) return null;
  const src = imgBig(v.src) ? v.src : "", snd = sndOk(v.snd) ? v.snd : "";
  return src || snd ? { id: v.id, name: String(v.name || "Emote").slice(0, 24), src, snd } : null;
}
function cleanVoices(v) {
  const out = {}; let n = 0, total = 0;
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (/^\d{3,10}$/.test(k) && sndOk(x) && n < 16 && (total += x.length) < 6e6) { out[k] = x; n++; }
  return n ? out : null;
}
function cleanPart(k, v) {
  if (k === "fx") return cleanFx(v);
  if (k === "voices") return cleanVoices(v);
  if (k === "profile") return cleanProfile(v, imgOk);
  if (k === "field") return v && imgOk(v.img) ? { img: v.img, zoom: clampN(v.zoom, 100, 300, 100), x: clampN(v.x, 0, 100, 50), y: clampN(v.y, 0, 100, 50), dim: clampN(v.dim, 0, 90, 35) } : null;
  return SKIN_PARTS.includes(k) && imgOk(v) ? v : null;
}
S.mySkin = {}; S.peerSkins = { host: {}, guest: {} }; S.specHostTeam = 0;
function sideSkins() {
  if (S.mode === "host") return { me: S.mySkin, op: S.peerSkins.guest };
  if (S.mode === "guest") return { me: S.mySkin, op: S.peerSkins.host };
  if (S.mode === "spec") return S.specHostTeam === S.team ? { me: S.peerSkins.host, op: S.peerSkins.guest } : { me: S.peerSkins.guest, op: S.peerSkins.host };
  return { me: S.mySkin, op: {} };
}
/** Premium effects of the player on `side` ("me"/"op"): theirs travel with their skins, so everyone sees them. */
/** A card's main code: alternate artworks count as the card itself (choices made for a card follow every artwork). */
const cc = (code) => { const n = Number(code); try { return S.db ? S.db.main(n) : n; } catch (e) { return n; } };
const ccKeys = (o) => { const out = {}; for (const [k, v] of Object.entries(o || {})) { out[k] = v; out[cc(k)] = v; } return out; };
function fxOf(side) {
  const f = (sideSkins()[side] || {}).fx;
  return f ? { premium: true, finisher: f.finisher, signature: new Set(f.signature.map(cc)), sigFx: ccKeys(f.sigFx), entrance: f.entrance || "rise", attack: f.attack || "lunge", entFx: ccKeys(f.entFx), atkFx: ccKeys(f.atkFx),
      finale: f.finale || "menacing", aceStyle: f.aceStyle || "solid", aces: new Set((f.aces || []).map(cc)), finaleMs: f.finaleMs || 3300, showFx: ccKeys(f.showFx), finEm: f.finEm || "" }
    : { premium: false, finisher: "", signature: new Set(), sigFx: {}, entrance: "rise", attack: "lunge", entFx: {}, atkFx: {}, finale: "menacing", aceStyle: "solid", aces: new Set(), finaleMs: 3300, showFx: {} };
}
function applySkins() {
  renderProfiles();
  const r = document.documentElement, sk = sideSkins();
  for (const side of ["me", "op"]) { const d = document.querySelector(`.duelist.${side}`); if (d) d.classList.toggle("is-premium", !!(sk[side] && sk[side].fx)); }
  for (const side of ["me", "op"]) {
    const s = sk[side] || {};
    for (const k of ["sleeve", "xsleeve"]) {
      if (s[k]) { r.style.setProperty(`--${side}-${k}`, `url("${s[k]}")`); r.classList.add(`${side}-${k}`); }
      else { r.style.removeProperty(`--${side}-${k}`); r.classList.remove(`${side}-${k}`); }
    }
    const m = document.querySelector(`#field > .mat-skin.${side}`), f = s.field;
    if (!m) continue;
    m.hidden = !f;
    if (f) {
      const a = (f.dim / 100).toFixed(2);
      m.style.backgroundImage = `linear-gradient(rgba(5,8,15,${a}),rgba(5,8,15,${a})), url("${f.img}")`;
      m.style.backgroundSize = `auto, ${f.zoom}% auto`;
      m.style.backgroundPosition = `center, ${f.x}% ${f.y}%`;
    } else m.style.backgroundImage = "";
  }
}
const PARTS = [...SKIN_PARTS, "fx", "voices", "profile"];
/** One skin part to the room; anything over ~380 KB (HD GIFs, sounds) goes in pieces and is put back together. */
function sendPart(to, part, v, of) {
  if (!S.room) return;
  const json = JSON.stringify(v), CH = 380000;
  if (json.length <= CH) { S.room.send({ to, m: { t: "skin", part, v, of } }); return; }
  const id = Math.random().toString(36).slice(2, 9), n = Math.ceil(json.length / CH);
  for (let i = 0; i < n; i++) S.room.send({ to, m: { t: "skin", part, of, piece: { id, i, n, d: json.slice(i * CH, (i + 1) * CH) } } });
}
function sendSkin(to, skin = S.mySkin, of) {
  if (!S.room) return;
  for (const k of PARTS) if (skin[k]) sendPart(to, k, skin[k], of);
  S.room.send({ to, m: { t: "skin", part: "done", have: PARTS.filter((k) => skin[k]), of } });
  // custom emotes already shown in this duel follow along for whoever joins later
  // the finishing emote goes with the skin, so the opponent has it before the winning blow
  if (skin === S.mySkin && skin.fx && skin.fx.finEm && !sentMedia.has(skin.fx.finEm)) sentMedia.add(skin.fx.finEm);
  if (skin === S.mySkin) for (const id of sentMedia) { const e = [...S.myEmotes, ...S.mySounds].find((x) => x.id === id); if (e) sendPart(to, "em", { id: e.id, name: e.name, src: e.src || "", snd: e.snd || "" }); }
  else if (skin.media) for (const e of Object.values(skin.media)) sendPart(to, "em", e, of);
}
const pieces = new Map();
function onSkin(m, msg) {   // eslint-disable-line no-param-reassign
  let role = m.from;
  if (msg.of && m.from === "host") role = msg.of;   // the host passes the guest's skins on to spectators
  if (role !== "host" && role !== "guest") return;
  const cur = S.peerSkins[role];
  if (msg.piece && typeof msg.piece === "object") {
    const p = msg.piece, k = `${role}|${msg.part}|${p.id}`;
    if (!(p.n > 1 && p.n <= 80 && p.i >= 0 && p.i < p.n) || typeof p.d !== "string") return;
    let buf = pieces.get(k); if (!buf) { buf = { n: p.n, got: 0, parts: [] }; pieces.set(k, buf); if (pieces.size > 30) pieces.delete(pieces.keys().next().value); }
    if (buf.parts[p.i] === undefined) { buf.parts[p.i] = p.d; buf.got++; }
    if (buf.got < buf.n) return;
    pieces.delete(k);
    try { msg = { ...msg, v: JSON.parse(buf.parts.join("")) }; } catch { return; }
  }
  if (msg.part === "done") { const have = Array.isArray(msg.have) ? msg.have : []; for (const k of PARTS) if (!have.includes(k)) delete cur[k]; }
  else if (msg.part === "em") { const e = cleanMedia(msg.v); if (e) { cur.media = cur.media || {}; cur.media[e.id] = e; } return; }
  else if (msg.part === "emotes") { for (const e of cleanEmotes(msg.v)) { cur.media = cur.media || {}; cur.media[e.id] = e; } return; }
  else { const v = cleanPart(msg.part, msg.v); if (v) cur[msg.part] = v; }
  applySkins();
}
window.addEventListener("message", (e) => {
  if (window.parent === window || e.source !== window.parent) return;
  const d = e.data;
  if (!d || d.kx !== "skin") return;
  const next = {};
  for (const [k, v] of [["sleeve", d.sleeve], ["xsleeve", d.xsleeve], ["field", d.field]]) { const c = cleanPart(k, v); if (c) next[k] = c; }
  if (S.myProfile) next.profile = S.myProfile;
  S.mySkin = next;
  S.premium = d.premium === true; applyFieldTheme();
  $("#replayBtn").hidden = false;
  S.signature = new Set(S.premium && Array.isArray(d.signature) ? d.signature.map(Number).filter((n) => n > 0).slice(0, 60) : []);
  S.finisher = S.premium && STYLES.includes(d.finisher) ? d.finisher : "";
  S.sigFx = {};
  if (S.premium && d.sigFx && typeof d.sigFx === "object") for (const [k, v] of Object.entries(d.sigFx)) if (/^\d{3,10}$/.test(k) && STYLES.includes(v)) S.sigFx[Number(k)] = v;
  if (S.premium) S.mySkin.fx = cleanFx({ premium: true, finisher: S.finisher || "shatter", signature: [...S.signature], sigFx: S.sigFx, entrance: d.entrance, attack: d.attack, entFx: d.entFx, atkFx: d.atkFx, finale: d.finale, aces: d.aces, aceStyle: d.aceStyle, finaleMs: d.finaleMs, showFx: d.showFx });
  if (S.mySkin.fx) S.mySkin.fx.finEm = Number.isInteger(d.finEmote) && d.finEmote >= 0 && d.finEmote < 8 ? "c" + d.finEmote : "";
  S.myEmotes = S.premium ? cleanEmotes(d.emotes) : [];
  S.mySounds = S.premium ? cleanSounds(d.sounds) : [];
  const vo = S.premium ? cleanVoices(d.voices) : null;
  if (vo) S.mySkin.voices = vo;
  sentMedia.clear();
  renderEmotes(); applyView(); quickSettings(); placeQuick.k = ""; const qbar = $("#quickBar"); if (qbar) qbar.dataset.k = ""; placeQuick();
  applySkins();
  if (S.room && (S.mode === "host" || S.mode === "guest")) sendSkin("others");
});
// KodeX Premium: the player's own music and sound effects (ArrayBuffers), sent by the app.
window.addEventListener("message", (e) => {
  if (window.parent === window || e.source !== window.parent) return;
  const d = e.data;
  if (d && d.kx === "audio" && d.premium === true) Sound.setCustom(d);
  // a combo made in KodeX: play it (and keep it with the replays)
  if (d && d.kx === "combo" && d.combo) watchCombo(d.combo, { keep: d.keep !== false });
  // KodeX's Duelist Studio edits the quick reactions too
  if (d && d.kx === "quick" && Array.isArray(d.list)) { quickSet(d.list.filter((x) => typeof x === "string" && x.length < 64)); if (typeof d.bar === "boolean") { PREF.quickBar = d.bar; save("duel:pref", PREF); const c = $("#prefQuickBar"); if (c) c.checked = d.bar; placeQuick(); } }
  // a combo KodeX read from a MEIOCG combo image: kept in the Replays list without opening it
  if (d && d.kx === "comboKeep" && d.combo) { const c = cleanCombo(d.combo); if (c) comboKeep(c); }
  // practise a combo for real: its starting hand becomes the opening hand of the playtest
  if (d && d.kx === "practice" && Array.isArray(d.hand) && S.deck) {
    const left = S.deck.main.slice(); S.testHand.clear();
    for (const c of d.hand.map(Number)) { const i = left.indexOf(c); if (i >= 0 && S.testHand.size < 10) { S.testHand.add(c); left.splice(i, 1); } }
    renderDeck(); const po = document.querySelector(".pt-opts"); if (po) po.open = true; ptSummary();
    S.practiceHand = S.testHand.size || 0;
    if (S.testHand.size) toast(`Opening hand: the combo's ${S.testHand.size} card${S.testHand.size === 1 ? "" : "s"}`);
  }
  // the player's KodeX profile (free and Premium): name, icon, frame, banner; the opponent sees it too
  if (d && d.kx === "profile") {
    S.myProfile = cleanProfile(d.p, imgOk);
    document.body.classList.toggle("has-pf", !!S.myProfile);
    if (S.myProfile) { S.mySkin.profile = S.myProfile; const n = $("#nameInput"); if (n && !n.value.trim()) { n.value = S.myProfile.name; n.dispatchEvent(new Event("input")); } }
    applySkins();
    if (S.room && (S.mode === "host" || S.mode === "guest")) sendSkin("others");
  }
  // the player's KodeX decks, so the lobby always has them (they're kept up to date by name)
  if (d && d.kx === "decks" && Array.isArray(d.decks)) {
    let changed = false;
    for (const x of d.decks.slice(0, 200)) {
      if (!x || typeof x.name !== "string" || !Array.isArray(x.main)) continue;
      const both = [...x.main, ...(x.extra || [])].map(Number).filter((n) => n > 0), isX = (n) => S.db && S.db.isExtra(n);
      const clean = { name: x.name.slice(0, 60), main: both.filter((n) => !isX(n)).slice(0, 60), extra: both.filter(isX).slice(0, 15), side: (x.side || []).map(Number).filter((n) => n > 0).slice(0, 15), kodex: true, ban: BAN_NAMES[x.ban] ? x.ban : undefined };
      if (!clean.main.length) continue;
      const i = S.decks.findIndex((y) => y.name === clean.name);
      if (i < 0) { S.decks.push(clean); changed = true; }
      else if (JSON.stringify(S.decks[i].main) !== JSON.stringify(clean.main) || JSON.stringify(S.decks[i].extra) !== JSON.stringify(clean.extra) || S.decks[i].ban !== clean.ban) { S.decks[i] = clean; changed = true; }
    }
    if (changed) { save("duel:decks", S.decks); if (S.db) { renderSaved(); if (!S.deck && S.decks.length) selectDeck(load("duel:current", 0)); } }
  }
  // OCG Forbidden & Limited list from KodeX (card details show it)
  if (d && d.kx === "banlist" && d.map && typeof d.map === "object") { S.ban = {}; for (const [k, v] of Object.entries(d.map)) if (/^\d{3,10}$/.test(k) && [0, 1, 2].includes(v)) S.ban[k] = v; }
  if (d && d.kx === "pics" && typeof d.base === "string" && /^https:\/\/appassets\.androidplatform\.net\/castel-files\/[\w/.-]*\/$/.test(d.base) && Array.isArray(d.ids)) {
    LOCAL_PICS.base = d.base; LOCAL_PICS.ids = new Set(d.ids.map(Number).filter((n) => n > 0 && n < 1e10));
    for (const [k, r] of ART) if (r && (r.fail || r.url) && localPic(k)) ART.delete(k);   // look again: the phone may have it now
  }
});


// ----- testing data for the Synapse Deck Analyzer (KodeX): what each of your duels with a deck looked like -----
// Kept on this device ("duel:stats", by deck) and sent to the KodeX app when the Arena runs inside it.
function deckKey(d) { const a = (d && d.main ? d.main : []).map(Number).sort((x, y) => x - y).join(","); let h = 0; for (let i = 0; i < a.length; i++) h = (h * 31 + a.charCodeAt(i)) | 0; return "d" + (h >>> 0).toString(36); }
function trackReset() { S.track = { myTurns: 0, firstPlays: 0, used: {}, drawn: {}, open: {}, links: {}, last: 0, turnFirst: true, done: false }; }
function trackEvents(p) {
  const T = S.track; if (!T || S.mode === "spec" || S.mode === "replay") return;
  const me = S.team, bump = (o, c) => { c = Number(c); if (c) o[c] = (o[c] || 0) + 1; };
  for (const e of p.events) {
    if (e.type === M.NEW_TURN) { if (p.turn === 1) T.first = p.turnPlayer === me; if (p.turnPlayer === me) T.myTurns++; T.last = 0; T.turnFirst = true; }
    else if ((e.type === M.SUMMONING || e.type === M.SPSUMMONING || e.type === M.FLIPSUMMONING || e.type === M.CHAINING) && e.controller === me) {
      const c = Number(e.code);
      bump(T.used, c); if (T.myTurns <= 1 && p.turnPlayer === me) T.firstPlays++;
      // what started each of my turns, and which play followed which (the deck's real combo links)
      if (p.turnPlayer === me && T.turnFirst) { bump(T.open, c); T.turnFirst = false; }
      if (p.turnPlayer === me && T.last && T.last !== c && Object.keys(T.links).length < 300) { const k = T.last + ">" + c; T.links[k] = (T.links[k] || 0) + 1; }
      if (p.turnPlayer === me) T.last = c;
    }
    else if (e.type === M.DRAW && e.player === me) for (const c of e.drawn || []) bump(T.drawn, c.code);
  }
}
function trackEnd(p) {
  const T = S.track; if (!T || T.done || S.mode === "spec" || S.mode === "replay" || !S.deck) return;
  T.done = true;
  const me = S.team, w = p.ended.winner, start = S.turnStartLP, full = options().lp;
  const res = { at: Date.now(), win: w === me, draw: !(w === 0 || w === 1), turns: p.turn || 0, dead: T.myTurns >= 1 && T.firstPlays === 0,
    otk: w === me && !!start && start[1 - me] >= full && p.turnPlayer === me, first: !!T.first, vs: S.mode === "solo" ? "ai" : "online",
    used: T.used, drawn: T.drawn, open: T.open, links: T.links };
  const key = deckKey(S.deck), all = load("duel:stats", {});
  const st = all[key] || { name: S.deck.name || "Deck", games: [] };
  st.name = S.deck.name || st.name; st.games.push(res); st.games = st.games.slice(-200);
  all[key] = st;
  const keys = Object.keys(all); if (keys.length > 40) delete all[keys[0]];
  save("duel:stats", all);
  if (window.parent !== window) window.parent.postMessage({ kx: "stats", key, deck: { name: S.deck.name || "", main: S.deck.main.map(Number) }, result: res }, "*");
}
trackReset();

// ----- hands: many cards (Maxx "C" turns) overlap instead of pushing the screen wider -----
function fitHands() {
  for (const h of [$("#myHand"), $("#opHand")]) {
    const cards = h.children, n = cards.length;
    h.classList.remove("packed"); h.style.removeProperty("--ov");
    if (n < 2) continue;
    const cs = getComputedStyle(h), avail = h.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const w = cards[0].getBoundingClientRect().width;
    const ml = parseFloat(getComputedStyle(cards[1]).marginLeft) || 0, mr = parseFloat(getComputedStyle(cards[0]).marginRight) || 0;
    if (!w || h.scrollWidth <= h.clientWidth + 1 && n * w + (n - 1) * (ml + mr) <= avail) continue;
    const step = Math.max(w * .18, (avail - w) / (n - 1));
    h.style.setProperty("--ov", (step - w).toFixed(1) + "px");
    h.classList.add("packed");
  }
}
/** Portrait: if the table is taller than the screen (short phones), shrink the zones until it fits, so nothing needs
 *  scrolling. Landscape already sizes itself from the screen height. */
function fitTable() {
  const root = document.documentElement, t = $("#table");
  t.style.removeProperty("--zh"); t.style.removeProperty("--ch");
  if (t.hidden || LANDSCAPE.matches) return;
  for (let i = 0; i < 3; i++) {
    const over = root.scrollHeight - innerHeight, z = document.querySelector("#field .zone");
    if (over <= 1 || !z) break;
    const zh = z.getBoundingClientRect().height, next = Math.max(26, zh - over / 6.4 - 0.5);
    t.style.setProperty("--zh", next.toFixed(1) + "px"); t.style.setProperty("--ch", (next * .92).toFixed(1) + "px");
  }
}
let fitT = 0;
addEventListener("resize", () => { if ($("#table").hidden) return; cancelAnimationFrame(fitT); fitT = requestAnimationFrame(() => { fitTable(); fitHands(); }); });

// ----- panels: in landscape and on computers the left panel has tabs (Card, Log, Chat, Options), like a desktop
// duel client, so everything is one click away and nothing covers the field. In portrait the log and chat live in
// the bubble panel instead. The same elements move between the two, so nothing is duplicated.
function selectTab(b) {
  if (!b) return;
  const box = b.closest(".info, .side") || document;
  box.querySelectorAll(".tabs [data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  box.querySelectorAll("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  if (b.dataset.tab === "chat") {
    b.classList.remove("unread"); S.unread = 0; badge();
    const l = $("#chatList"); l.scrollTop = 1e9;
    if (box.classList.contains("info") && matchMedia("(pointer: fine)").matches) $("#chatInput").focus({ preventScroll: true });
  }
  if (b.dataset.tab === "log") $("#log").scrollTop = 0;
}
function dockLayout() {
  const info = $("#info"), side = $("#side"), log = $("#log"), chat = document.querySelector(".chat[data-pane=chat]"), acts = document.querySelector(".side-actions");
  if (!acts.dataset.pane) { acts.dataset.pane = "opts"; acts.hidden = true; }   // the settings have their own tab
  if (LANDSCAPE.matches) {
    if (log.parentNode === info) return;
    info.append(log, acts);
    acts.dataset.pane = "opts";
    toggleSide(false);
    selectTab(document.querySelector('#side .tabs [data-tab="chat"]'));
    selectTab(info.querySelector('.dock-tabs [aria-selected="true"]') || info.querySelector(".dock-tabs [data-tab]"));
  } else {
    if (log.parentNode === side) return;
    side.insertBefore(log, chat);
    side.append(acts);
    acts.dataset.pane = "opts";   // its own tab next to Chat and Log, so it never covers the chat
    $("#infoBody").hidden = false;
    selectTab(side.querySelector('.tabs [aria-selected="true"]') || side.querySelector(".tabs [data-tab]"));
  }
}
LANDSCAPE.addEventListener("change", () => { dockLayout(); leftPane(PREF.leftPane); });
LARGE.addEventListener("change", () => leftPane(PREF.leftPane));
// Large text set in the phone's settings makes every letter bigger than the layout expects: measured once, and the
// card panel in landscape is scaled back by that much so card text still fits beside the field.
(function textScale() {
  try {
    const p = el("span", null, "M"); p.style.cssText = "position:absolute;visibility:hidden;font:100px/1 sans-serif;left:-999px;top:0";
    document.body.append(p); const h = p.getBoundingClientRect().height; p.remove();
    const tz = Math.min(2, Math.max(1, h / 100));
    if (tz > 1.08) { document.documentElement.style.setProperty("--tz", tz.toFixed(3)); document.documentElement.classList.add("tz-big"); }
  } catch { /* measuring is optional */ }
})();
dockLayout();

// ----- field view options (kept on this device) -----
// ----- field themes: each one is a set of colours for the mat, its zones and the table (meiocg.css paints them).
// Four are free; the starred ones come with KodeX Premium. The same colours paint recorded videos. -----
const FIELD_THEMES = [
  { k: "synapse", n: "Synapse", me: "108,150,255", op: "255,112,134", acc: "240,180,41", a: "#1b2358", b: "#0b0e1f", e: "#4654c4" },
  { k: "felt", n: "Card Table", me: "150,220,170", op: "240,200,150", acc: "233,200,120", a: "#1f6b4a", b: "#0d3324", e: "#b98b4a" },
  { k: "void", n: "Starfield", me: "170,180,255", op: "255,150,210", acc: "200,170,255", a: "#150f33", b: "#05040d", e: "#5a48b8" },
  { k: "frost", n: "Frost", me: "140,225,255", op: "190,200,255", acc: "200,244,255", a: "#1c4a6e", b: "#081826", e: "#8fd8f5" },
  { k: "neon", n: "Neon Grid", me: "0,240,255", op: "255,60,200", acc: "255,238,80", a: "#1a0b36", b: "#07030f", e: "#ff3cc8", premium: true },
  { k: "royal", n: "Royal Gold", me: "255,214,110", op: "200,130,255", acc: "255,214,110", a: "#3a1352", b: "#12061c", e: "#e6b94a", premium: true },
  { k: "dojo", n: "Crimson Dojo", me: "255,170,90", op: "255,96,84", acc: "255,196,120", a: "#4a2414", b: "#170a05", e: "#c0492b", premium: true },
  { k: "emerald", n: "Emerald", me: "110,240,170", op: "255,170,110", acc: "190,255,190", a: "#0f4a3c", b: "#04150f", e: "#3ecf8e", premium: true },
];
const fieldTheme = () => { const k = load("duel:ftheme", "synapse"), t = FIELD_THEMES.find((x) => x.k === k); return t && (!t.premium || S.premium) ? t : FIELD_THEMES[0]; };
function applyFieldTheme() {
  const t = fieldTheme(), g = $("#ftGrid");
  if (t.k === "synapse") delete document.body.dataset.ft; else document.body.dataset.ft = t.k;
  if (!g) return;
  if (!g.children.length) for (const x of FIELD_THEMES) {
    const b = el("button", "ft-sw"); b.type = "button"; b.dataset.ft = x.k;
    for (const [v, val] of [["--m", x.me], ["--o", x.op], ["--a", x.a], ["--b", x.b], ["--e", x.e]]) b.style.setProperty(v, val);
    b.append(el("i"), el("span", null, x.n));
    b.addEventListener("click", () => {
      if (x.premium && !S.premium) {
        // a short look at it, then back: Premium themes can be tried before buying
        document.body.dataset.ft = x.k; toast(`${x.n} is a KodeX Premium theme. Here is a 4-second look.`);
        clearTimeout(applyFieldTheme.t); applyFieldTheme.t = setTimeout(applyFieldTheme, 4000); return;
      }
      clearTimeout(applyFieldTheme.t); save("duel:ftheme", x.k); applyFieldTheme();
    });
    g.append(b);
  }
  for (const b of g.children) { const x = FIELD_THEMES.find((v) => v.k === b.dataset.ft); b.setAttribute("aria-pressed", String(x.k === t.k)); b.classList.toggle("lock", !!x.premium && !S.premium); b.title = x.premium && !S.premium ? x.n + " (KodeX Premium)" : x.n; }
}
const VIEW = Object.assign({ mode: "tilt", compactOp: true, floatChat: true }, load("duel:view", {}));
function applyView() {
  const b = document.body;
  applyFieldTheme();
  b.classList.toggle("view-flat", VIEW.mode === "flat");
  b.classList.toggle("view-wide", VIEW.mode === "wide");
  b.classList.toggle("op-compact", !!VIEW.compactOp);
  document.querySelectorAll("#viewSeg [data-view]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.view === VIEW.mode)));
  $("#viewCompactOp").checked = !!VIEW.compactOp;
  $("#viewFloatChat").checked = !!VIEW.floatChat;
  // everyone can choose whether chat shows on the field (it does by default)
}
document.querySelectorAll("#viewSeg [data-view]").forEach((x) => x.addEventListener("click", () => { VIEW.mode = x.dataset.view; save("duel:view", VIEW); applyView(); }));
$("#viewCompactOp").addEventListener("change", (e) => { VIEW.compactOp = e.target.checked; save("duel:view", VIEW); applyView(); });
$("#viewFloatChat").addEventListener("change", (e) => { VIEW.floatChat = e.target.checked; save("duel:view", VIEW); });
applyView();

// ----- emotes: pictures and sounds. Everyone has a set; KodeX Premium adds more sounds, their own pictures (HD
// animated GIFs too) and their own sounds, and a picture can carry a sound. Custom ones travel to the other players
// the first time they're used (in pieces when large), so a duel doesn't start by uploading every GIF.
const BASE_EMOTES = [["hi", "👋", "Hi"], ["gg", "🤝", "Good game"], ["nice", "👍", "Nice"], ["wow", "😮", "Wow"], ["think", "🤔", "Hmm…"], ["oops", "😅", "Oops"], ["fire", "🔥", "Let's go"], ["gl", "🍀", "Good luck"]];
const SOUND_EMOTES = [["boom", "💥", "Boom", 0], ["airhorn", "📯", "Air horn", 0], ["sadtrom", "🎺", "Sad trombone", 0], ["rimshot", "🥁", "Ba-dum-tss", 0], ["dramatic", "😱", "Dun dun dunnn", 0],
  ["crickets", "🦗", "Crickets", 1], ["bonk", "🔨", "Bonk", 1], ["honk", "🦢", "Honk", 1], ["applause", "👏", "Applause", 1], ["scratch", "💿", "Record scratch", 1], ["riser", "📈", "Tension", 1], ["levelup", "⭐", "Level up", 1], ["buzzer", "❌", "Wrong!", 1], ["tada", "🎉", "Ta-da", 1]];
S.myEmotes = []; S.mySounds = []; S.myVoices = {};
let emoteAt = 0;
const sentMedia = new Set();
// mute: per device
const MUTE = Object.assign({ opp: false, chat: false, emotes: false, voices: false }, load("duel:mute", {}));
// v60: how long a revealed card or an activated effect stays on screen, and the staple card animations
const PREF = Object.assign({ fxMs: 1000, staples: true, tapOut: true, spPace: 2, smFx: "full", leftPane: "card" }, load("duel:pref", {}));
/** Special card animations (staples such as Maxx "C", signature cards): 1 = their original length, 2 = twice (default). */
/** How long a chat message stays on screen (Settings: Chat messages stay; twice the old 4.2 s by default). */
function chatMs() { const v = Number(PREF.chatMs); return v >= 2000 && v <= 30000 ? v : 8400; }
function spPace() { const v = Number(PREF.spPace); return v >= .5 && v <= 4 ? v : 2; }
setStaplePace(spPace());
function bindPrefs() {
  const t = $("#prefFxMs"), st = $("#prefStaples");
  if (t) { t.value = String(PREF.fxMs); t.addEventListener("change", () => { PREF.fxMs = Math.max(300, Math.min(5000, Number(t.value) || 1000)); save("duel:pref", PREF); }); }
  if (st) { st.checked = PREF.staples; st.addEventListener("change", () => { PREF.staples = st.checked; save("duel:pref", PREF); }); }
  const sp = $("#prefSpPace");
  if (sp) { sp.value = String(spPace()); if (!sp.value) sp.value = "2"; sp.addEventListener("change", () => { PREF.spPace = Number(sp.value) || 2; setStaplePace(spPace()); save("duel:pref", PREF); }); }
  const cs = $("#prefChatMs");
  if (cs) { cs.value = String(chatMs()); if (!cs.value) cs.value = "8400"; cs.addEventListener("change", () => { PREF.chatMs = Number(cs.value) || 8400; save("duel:pref", PREF); }); }
  const cm = $("#prefChainMs");
  leftPane(PREF.leftPane);
  const lp = $("#prefLeft");
  if (lp) { lp.value = ["card", "log", "chat"].includes(PREF.leftPane) ? PREF.leftPane : "card"; lp.addEventListener("change", () => { leftPane(lp.value); save("duel:pref", PREF); }); }
  const sm = $("#prefSmFx");
  if (sm) { sm.value = ["full", "quick", "off"].includes(PREF.smFx) ? PREF.smFx : "full"; sm.addEventListener("change", () => { PREF.smFx = sm.value; save("duel:pref", PREF); }); }
  if (cm) { cm.value = String(PREF.chainMs == null ? 900 : PREF.chainMs); if (!cm.value) cm.value = "900"; cm.addEventListener("change", () => { PREF.chainMs = Math.max(0, Math.min(3000, Number(cm.value) || 0)); save("duel:pref", PREF); }); }
  const qb = $("#prefQuickBar");
  if (qb) { qb.checked = PREF.quickBar === true; qb.addEventListener("change", () => { PREF.quickBar = qb.checked; save("duel:pref", PREF); placeQuick(); }); }
  const po = $("#prefOpening"); po.checked = PREF.opening !== false; po.addEventListener("change", () => { PREF.opening = po.checked; save("duel:pref", PREF); });
  const to = $("#prefTapOut"), vb = $("#vibeOn");
  if (to) { to.checked = PREF.tapOut !== false; to.addEventListener("change", () => { PREF.tapOut = to.checked; save("duel:pref", PREF); }); }
  if (vb) { vb.checked = Sound.getPrefs().vibe !== false; vb.addEventListener("change", () => { Sound.setPref("vibe", vb.checked); if (vb.checked) Sound.vibrate(60); }); }
}
bindPrefs();
function sideOfRole(role) {
  if (S.mode === "host") return role === "host" ? "me" : "op";
  if (S.mode === "guest") return role === "guest" ? "me" : "op";
  if (S.mode === "spec") { const hostSide = S.specHostTeam === S.team ? "me" : "op"; return role === "host" ? hostSide : hostSide === "me" ? "op" : "me"; }
  return role === "host" ? "me" : "op";
}
const mine = (role) => role === undefined || S.mode === "solo" || (sideOfRole(role) === "me" && S.mode !== "spec");
function emoteFor(id, role) {
  const b = BASE_EMOTES.find((x) => x[0] === id);
  if (b) return { text: b[1], name: b[2] };
  if (id.startsWith("s:")) { const x = SOUND_EMOTES.find((y) => y[0] === id.slice(2)); return x ? { text: x[1], name: x[2], meme: x[0] } : null; }
  const list = mine(role) ? [...S.myEmotes, ...S.mySounds] : Object.values((S.peerSkins[role] && S.peerSkins[role].media) || {});
  const c = list.find((x) => x.id === id);
  return c ? { src: c.src, snd: c.snd, name: c.name, text: c.src ? "" : "🔊" } : null;
}
function renderEmotes() {
  const box = $("#emotePick");
  if (!box) return;
  box.replaceChildren();
  box.classList.toggle("q-edit", !!S.qEdit);
  const btn = (id, label, kids, cls = "") => { const b = el("button", "em " + cls); b.type = "button"; b.title = label; b.setAttribute("aria-label", label); b.dataset.id = id; b.append(...kids); box.append(b);
    if (S.qEdit && !id.startsWith("t:")) { const on = quickList().includes(id); b.classList.toggle("q-on", on); b.setAttribute("aria-pressed", String(on)); }
    return b; };
  // quick reactions: the player's own short list (emotes, sounds and phrases), also shown as buttons when they want
  const qh = el("div", "em-sep q-head"); qh.append(el("span", null, S.qEdit ? "Quick reactions · tap to pick (up to 6)" : "Quick reactions"));
  const qe = el("button", "q-editbtn", S.qEdit ? "Done" : "Edit"); qe.type = "button"; qe.dataset.qedit = "1"; qh.append(qe); box.append(qh);
  const ql = quickList();
  if (!ql.length && !S.qEdit) box.append(el("div", "em-sep q-none", "None yet: tap Edit to choose your reactions"));
  for (const id of ql) { const q = quickLook(id); if (!q) continue; const b = btn(id, q.name, q.kids, "q " + q.cls); if (S.qEdit) { b.classList.add("q-on", "q-del"); b.title = "Remove " + q.name; } }
  if (S.qEdit) {
    const f = el("form", "q-add"); const i = el("input"); i.maxLength = 40; i.placeholder = "Add a phrase (sent as chat)"; i.setAttribute("aria-label", "Quick phrase");
    const go = el("button", "btn", "Add"); go.type = "submit"; f.append(i, go); box.append(f);
    f.addEventListener("submit", (e) => { e.preventDefault(); const t = i.value.trim().slice(0, 40); if (!t) return; quickToggle("t:" + t); renderEmotes(); });
  }
  box.append(el("div", "em-sep", "Emotes"));
  for (const [id, t, n] of BASE_EMOTES) btn(id, n, [t]);
  box.append(el("div", "em-sep", "Sounds"));
  for (const [id, t, n, prem] of SOUND_EMOTES) {
    const b = btn("s:" + id, n, [el("span", null, t), el("i", null, n)], "snd");
    if (prem && !S.premium) { b.disabled = true; b.classList.add("lock"); b.title = n + " · KodeX Premium"; }
  }
  if (S.myEmotes.length || S.mySounds.length) {
    box.append(el("div", "em-sep", "Yours"));
    for (const e of S.myEmotes) { const i = el("img"); i.src = e.src; i.alt = ""; const b = btn(e.id, e.name, [i], "img"); if (e.snd) b.append(el("i", "snd-dot", "🔊")); }
    for (const e of S.mySounds) btn(e.id, e.name, [el("span", null, "🔊"), el("i", null, e.name)], "snd");
  } else if (!S.premium) box.append(el("div", "em-sep up", "More sounds, your own emotes, HD GIFs and sounds: KodeX Premium"));
}
const QUICK_DEFAULT = ["gg", "nice"];
function quickList() { const a = Array.isArray(PREF.quick) ? PREF.quick : QUICK_DEFAULT; return a.filter((x) => typeof x === "string" && x.length < 64).slice(0, 6); }
function quickSet(a) { PREF.quick = a.slice(0, 6); save("duel:pref", PREF); placeQuick(); quickSettings(); if (!$("#emotePick").hidden) renderEmotes(); }
/** Settings › Quick reactions: what is chosen now (and the button to the chooser, which also fits a landscape screen). */
function quickSettings() {
  const row = $("#quickNow"); if (!row) return;
  row.replaceChildren();
  const a = quickList();
  if (!a.length) row.append(el("span", "qs-none", "None"));
  for (const id of a) { const q = quickLook(id); if (!q) continue; const c = el("span", "qs-chip " + q.cls); c.title = q.name; c.append(...q.kids.map((k) => (typeof k === "string" ? el("span", null, k) : k))); row.append(c); }
  if ($("#quickDlg").open) quickDialog();
}
/** The chooser: everything that can be a quick reaction, in a dialog that scrolls on any screen. */
function quickDialog() {
  const d = $("#quickDlg"), now = $("#quickPicked"), all = $("#quickAll"), a = quickList();
  now.replaceChildren(); all.replaceChildren();
  const tile = (id, picked) => {
    const q = quickLook(id); if (!q) return null;
    const b = el("button", "qd-t " + q.cls + (a.includes(id) ? " on" : "")); b.type = "button"; b.dataset.qid = id; b.title = q.name;
    b.setAttribute("aria-pressed", String(a.includes(id))); b.setAttribute("aria-label", (picked ? "Take out " : a.includes(id) ? "Chosen: " : "Add ") + q.name);
    b.append(...q.kids.map((k) => (typeof k === "string" ? el("span", null, k) : k)));
    return b;
  };
  if (!a.length) now.append(el("span", "qs-none", "Nothing chosen yet"));
  for (const id of a) { const t = tile(id, true); if (t) { t.classList.add("picked"); now.append(t); } }
  const group = (title, ids) => { if (!ids.length) return; all.append(el("div", "qd-h", title)); const g = el("div", "qd-g"); for (const id of ids) { const t = tile(id, false); if (t) g.append(t); } all.append(g); };
  group("Emotes", BASE_EMOTES.map((e) => e[0]));
  group("Sounds", SOUND_EMOTES.filter((x) => !x[3] || S.premium).map((x) => "s:" + x[0]));
  if (S.premium) { group("Your emotes", S.myEmotes.map((e) => e.id)); group("Your sounds", S.mySounds.map((e) => e.id)); }
  else all.append(el("p", "qd-note", "More sounds and your own emotes and sounds come with KodeX Premium."));
  if (!d.open) d.showModal();
}
{
  const d = $("#quickDlg");
  $("#quickEdit").addEventListener("click", quickDialog);
  for (const id of ["#quickClose", "#quickDone"]) $(id).addEventListener("click", () => d.close());
  $("#quickReset").addEventListener("click", () => quickSet(QUICK_DEFAULT));
  d.addEventListener("click", (e) => {
    const b = e.target.closest("[data-qid]"); if (!b) return;
    const id = b.dataset.qid, a = quickList(), i = a.indexOf(id);
    if (i >= 0) a.splice(i, 1); else if (a.length >= 6) { toast("Up to 6 quick reactions"); return; } else a.push(id);
    quickSet(a);
  });
  $("#quickAdd").addEventListener("submit", (e) => {
    e.preventDefault(); const t = $("#quickPhrase").value.trim().slice(0, 40); if (!t) return;
    const a = quickList(); if (a.includes("t:" + t)) return; if (a.length >= 6) { toast("Up to 6 quick reactions"); return; }
    $("#quickPhrase").value = ""; quickSet([...a, "t:" + t]);
  });
}
quickSettings();
function quickToggle(id) {
  const a = quickList(), i = a.indexOf(id);
  if (i >= 0) a.splice(i, 1); else if (a.length >= 6) { toast("Up to 6 quick reactions"); return; } else a.push(id);
  PREF.quick = a; save("duel:pref", PREF); placeQuick(); quickSettings();
}
/** What a quick reaction looks like on its button. */
function quickLook(id) {
  if (id.startsWith("t:")) { const t = id.slice(2); return { name: t, kids: [el("span", "q-txt", t)], cls: "txt" }; }
  const e = emoteFor(id);
  if (!e) return null;
  if (e.src) { const i = el("img"); i.src = e.src; i.alt = ""; return { name: e.name, kids: [i], cls: "img" }; }
  return { name: e.name, kids: id.startsWith("s:") || e.text === "🔊" ? [el("span", null, e.text), el("i", null, e.name)] : [e.text], cls: id.startsWith("s:") || e.text === "🔊" ? "snd" : "" };
}
function sendQuick(id) {
  if (id.startsWith("t:")) { const now = Date.now(); if (now - emoteAt < 1200) return; emoteAt = now; sendChatText(id.slice(2)); return; }
  const lock = SOUND_EMOTES.find((x) => "s:" + x[0] === id && x[3]);
  if (lock && !S.premium) return;
  sendEmote(id);
}
/** The quick-reaction buttons beside the emote button (Settings: Quick reaction buttons). */
function placeQuick() {
  let bar = $("#quickBar");
  const fab = $("#emoteBtn");
  const on = PREF.quickBar === true && fab && !$("#table").hidden && S.mode !== "replay" && S.mode !== "spec" && !(S.packet && S.packet.ended) && quickList().length;
  if (!on) { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = el("div", "quick-bar"); bar.id = "quickBar"; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Quick reactions");
    bar.addEventListener("click", (e) => { const b = e.target.closest("[data-q]"); if (!b) return; Sound.unlock(); sendQuick(b.dataset.q); b.classList.remove("hit"); void b.offsetWidth; b.classList.add("hit"); });
    document.body.append(bar);
  }
  const key = quickList().join("|");
  if (bar.dataset.k !== key) {
    bar.dataset.k = key; bar.replaceChildren();
    for (const id of quickList()) { const q = quickLook(id); if (!q) continue; const b = el("button", "qb " + q.cls); b.type = "button"; b.dataset.q = id; b.title = q.name; b.setAttribute("aria-label", q.name); b.append(...q.kids.map((k) => (typeof k === "string" ? el("span", null, k) : k))); bar.append(b); }
  }
  bar.hidden = false;
  const r = fab.getBoundingClientRect();
  if (!r.width) { bar.hidden = true; return; }
  // the first free place: beside the emote button (after the chain button when it sits there), above it, or (a phone
  // turned sideways) above my plate in the left column. Never over another button, a plate, the phases or the hand.
  const w = bar.offsetWidth || 260, h = bar.offsetHeight || 46, W = innerWidth, H = innerHeight;
  const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && !e.closest("[hidden]")).map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.height);
  const busy = vis("#chainBtn, #quickBtn, #undoBtn, #sideFab, #panelBtn, #emoteBtn, .duelist.me, .duelist.op, .turnbar, #phases, #myHand .card");
  const st = $("#status");                    // the status line: only where its words are
  if (st && st.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(st); busy.push(...[...rg.getClientRects()].filter((b) => b.width)); }
  if (kxBox) busy.push({ left: W - kxBox.w, right: W, top: 0, bottom: kxBox.h + 4 });
  const clear = (x, y) => x >= 6 && y >= 6 && x + w <= W - 6 && y + h <= H - 4 && !busy.some((b) => x < b.right + 4 && x + w > b.left - 4 && y < b.bottom + 4 && y + h > b.top - 4);
  const cy = Math.round(r.top + r.height / 2 - h / 2), ch = $("#chainBtn"), cr = ch && ch.getClientRects().length ? ch.getBoundingClientRect() : null;
  const me = document.querySelector(".duelist.me"), mr = me && me.getBoundingClientRect();
  const low = H - h - 6, spots = [[r.right + 8, cy]];
  if (cr && Math.abs(cr.top + cr.height / 2 - (r.top + r.height / 2)) < 24) spots.push([cr.right + 8, cy], [cr.right + 8, low]);
  spots.push([r.right + 8, low]);
  spots.push([r.left, r.top - h - 8], [r.right - w, r.top - h - 8]);
  if (mr && mr.width) spots.push([mr.left, mr.top - h - 8]);
  const at = spots.map(([x, y]) => [Math.round(x), Math.round(y)]).find(([x, y]) => clear(x, y)) || [Math.round(Math.max(8, Math.min(r.left, W - w - 8))), Math.round(r.top - h - 8)];
  Object.assign(bar.style, { left: at[0] + "px", top: at[1] + "px" });
}
addEventListener("resize", () => { clearTimeout(placeQuick.t); placeQuick.t = setTimeout(placeQuick, 120); });
/** Sends one of my custom emotes / sounds to the room before its first use. */
function shareMedia(id) {
  if (!S.room || S.mode === "spec" || sentMedia.has(id)) return;
  const e = [...S.myEmotes, ...S.mySounds].find((x) => x.id === id);
  if (!e) return;
  sentMedia.add(id);
  sendPart("all", "em", { id: e.id, name: e.name, src: e.src || "", snd: e.snd || "" });
}
function sendEmote(id) {
  const now = Date.now();
  if (now - emoteAt < 1500) return;
  emoteAt = now;
  if (/^(c|cs)\d+$/.test(id)) shareMedia(id);
  showEmote("me", id, S.mode === "guest" ? "guest" : "host");
  if (S.room && S.mode !== "spec") S.room.send({ to: "all", m: { t: "emote", id } });
}
/** An emote or a chat line floating by the player's box for a few seconds. */
function floatAt(side, node, ms) {
  const box = document.querySelector(`.duelist.${side}`);
  if (!box || $("#table").hidden) return;
  let lay = $("#sayFx"); if (!lay) { lay = el("div", "say-fx"); lay.id = "sayFx"; lay.setAttribute("aria-live", "polite"); document.body.append(lay); }
  for (const old of lay.querySelectorAll(`.say.${side}`)) old.remove();
  const r = box.getBoundingClientRect(), w = el("div", "say " + side);
  w.append(node);
  const top = side === "op" ? r.bottom + 8 : r.top - 8;
  Object.assign(w.style, { left: Math.round(Math.min(Math.max(8, r.left + 10), innerWidth - 230)) + "px", top: Math.round(top) + "px" });
  lay.append(w);
  setTimeout(() => { w.classList.add("out"); setTimeout(() => w.remove(), 400); }, ms);
}
function showEmote(side, id, role) {
  if (side === "op" && (MUTE.opp || MUTE.emotes)) return;
  const e = emoteFor(String(id || ""), role);
  if (!e) return;
  const n = el("div", "say-emote");
  if (e.src) { const i = el("img"); i.src = e.src; i.alt = e.name; n.append(i); } else n.append(el("span", "em-big", e.text));
  n.append(el("small", null, e.name));
  floatAt(side, n, e.src ? 3200 : 2600);
  if (!(side === "op" && MUTE.voices)) { if (e.meme) Sound.meme(e.meme); else if (e.snd) Sound.clip(e.snd); }
}
function floatChat(side, who, text) {
  // every chat line shows on screen by the sender's plate, for free and Premium players alike (Settings can turn the
  // bubbles off; muting the opponent's chat hides theirs)
  if (VIEW.floatChat === false) return;
  if (side === "op" && (MUTE.opp || MUTE.chat)) return;
  const n = el("div", "say-chat"); n.append(el("b", null, who), el("span", null, String(text).slice(0, 120)));
  floatAt(side, n, chatMs());
}
/** Will this attack win the duel if nothing answers it? (direct, or into an Attack Position monster) */
function lethalAttack(p, e, a) {
  if (!a || !p.state || !(a.attack > 0)) return false;
  const def = 1 - e.card.controller, lp = p.state.teams[def] && p.state.teams[def].lp;
  if (!(lp > 0)) return false;
  if (!e.target) return a.attack >= lp;
  const t = lookup(e.target.controller, e.target.location, e.target.sequence);
  if (!t || !t.position || !(t.position & C.POS_ATTACK)) return false;
  return a.attack - (t.attack || 0) >= lp;
}
/** KodeX Premium Ace card: shown big before its effect resolves; everyone sees it. */
/** The showdown a player gets before their winning blow: the card's own choice, else their default (which may be
 *  "random"; every screen picks the same one). KodeX free: Menacing, 3.3 s. */
/** KodeX Premium finishing emote: the winner's chosen emote fills the field for a moment before the winning
 *  showdown. Returns how long it shows (0 when there is none). */
const FIN_EMOTE_MS = 1800;
function finishEmote(controller) {
  const side = sideOfTeam(controller), f = fxOf(side);
  if (!f.premium || !f.finEm || reduceMotion()) return 0;
  const role = side === "me" ? (S.mode === "guest" ? "guest" : "host") : (S.mode === "guest" ? "host" : "guest");
  const e = side === "me" ? [...(S.myEmotes || [])].find((x) => x.id === f.finEm) : emoteFor(f.finEm, role);
  if (!e || !e.src) return 0;
  const field = $("#field"); if (!field) return 0;
  const r = field.getBoundingClientRect(), n = el("div", "fin-emote");
  Object.assign(n.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  const img = el("img"); img.src = e.src; img.alt = e.name || ""; n.append(img);
  document.body.append(n);
  if (e.snd && !(side === "op" && MUTE.voices)) Sound.clip(e.snd);
  setTimeout(() => { n.classList.add("out"); setTimeout(() => n.remove(), 320); }, FIN_EMOTE_MS - 300);
  return FIN_EMOTE_MS;
}
function finaleOf(controller, code) {
  const f = fxOf(sideOfTeam(controller)), seed = Number(code) ^ ((S.packet && S.packet.turn) || 0) * 7919;
  if (!f.premium) return { style: "menacing", ms: 3300 };
  return { style: pickShow(f.showFx[cc(code)] || f.finale, seed), ms: f.finaleMs || 3300 };
}
function showAce(code, controller, fx, how = "") {
  const side = sideOfTeam(controller), who = (S.packet && S.packet.names && S.packet.names[controller]) || "";
  // once per moment: a card summoned and then activating its effect right away shows once
  S.aceLast = S.aceLast || {};
  if (Date.now() - (S.aceLast[cc(code)] || 0) < 4500) return;
  S.aceLast[cc(code)] = Date.now();
  const style = pickShow(fx.showFx[cc(code)] || fx.aceStyle, Number(code) ^ ((S.packet && S.packet.turn) || 0) * 104729 ^ (S.aceN = (S.aceN || 0) + 1));
  hold(3000);
  Sound.play("boss");
  document.body.classList.add("ace-on"); clearTimeout(S.aceOff); S.aceOff = setTimeout(() => document.body.classList.remove("ace-on"), 2950);
  ace(style, { src: artUrl(code), title: name(code), owner: who, line: how ? `${name(code)} is ${how}` : "", premiumNote: viewerFreeNow() && side === "op" ? "Ace cards · KodeX Premium" : "" });
}
const viewerFreeNow = () => !S.premium;
// ----- profiles on the Life Point plates; tap one to see the player's profile card -----
const LOGO = "./assets/meiocg-192.webp";
const AI_PROFILE = { name: "Synapse AI", title: "Learns from every duel", bio: "MEIOCG's duel AI. It plays your decks' real lines and learns from players.", icon: "bolt", img: "", frame: "diamond", theme: "synapse", premium: false, tier: "diamond", stats: {} };
function profileOf(side) {
  if (S.mode === "replay") {
    // a replay: the player's own profile on whichever side has their name
    const team = side === "me" ? S.team : 1 - S.team, nm = S.packet && S.packet.names[team];
    return S.myProfile && nm && S.myProfile.name === nm ? S.myProfile : null;
  }
  const p = (sideSkins()[side] || {}).profile;
  if (p) return p;
  if (side === "op" && S.mode === "solo") return AI_PROFILE;
  return null;
}
function renderProfiles() {
  for (const side of ["me", "op"]) {
    const a = document.querySelector(`.duelist.${side} .avatar`), p = profileOf(side);
    if (!a) continue;
    a.classList.toggle("has-pf", !!p);
    if (p) { a.innerHTML = avatarHTML(p, LOGO); a.setAttribute("role", "button"); a.tabIndex = 0; a.setAttribute("aria-label", `${p.name}'s profile`); }
    else { a.textContent = ((S.packet && S.packet.names && S.packet.names[side === "me" ? S.team : 1 - S.team]) || (side === "me" ? "Y" : "O")).slice(0, 1).toUpperCase(); a.removeAttribute("role"); a.tabIndex = -1; }
  }
}
function openProfile(side) {
  const p = profileOf(side), v = $("#pfView");
  if (!p || !v) return;
  v.querySelector(".pf-body").innerHTML = cardHTML(p, LOGO, { ai: p === AI_PROFILE });
  v.hidden = false;
}
for (const side of ["me", "op"]) {
  const a = document.querySelector(`.duelist.${side} .avatar`);
  if (a) { a.addEventListener("click", (e) => { e.stopPropagation(); openProfile(side); }); a.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openProfile(side); } }); }
}
{ const v = document.getElementById("pfView"); if (v) v.addEventListener("click", (e) => { if (e.target === v || e.target.closest("[data-pfclose]")) v.hidden = true; }); }
/** KodeX Premium card voices: the player's own sound when their chosen card is activated or summoned. */
function cardVoice(controller, code) {
  const side = sideOfTeam(controller), sk = sideSkins()[side] || {};
  if (side === "op" && (MUTE.opp || MUTE.voices)) return false;
  const v = sk.voices && (sk.voices[Number(code)] || sk.voices[cc(code)] || Object.entries(sk.voices).find(([k]) => cc(k) === cc(code))?.[1]);
  if (!v) return false;
  Sound.clip(v); return true;
}
function sideOfTeam(t) { return t === (S.team === 2 ? 0 : S.team) ? "me" : "op"; }
// mute panel
function applyMute() {
  for (const k of Object.keys(MUTE)) { const x = document.getElementById("mute-" + k); if (x) x.checked = !!MUTE[k]; }
  const all = MUTE.opp && MUTE.chat && MUTE.emotes && MUTE.voices && !Sound.getPrefs().music && !Sound.getPrefs().sfx;
  const b = $("#muteAll"); if (b) b.textContent = all ? "Unmute all" : "Mute all";
}
for (const k of Object.keys(MUTE)) { const x = document.getElementById("mute-" + k); if (x) x.addEventListener("change", () => { MUTE[k] = x.checked; save("duel:mute", MUTE); applyMute(); }); }
$("#muteAll").addEventListener("click", () => {
  const on = $("#muteAll").textContent === "Mute all";
  for (const k of Object.keys(MUTE)) MUTE[k] = on;
  save("duel:mute", MUTE);
  Sound.setPref("music", !on); Sound.setPref("sfx", !on); $("#musicOn").checked = !on; $("#sfxOn").checked = !on;
  applyMute();
});
applyMute();
$("#emoteBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  const p = $("#emotePick"), on = p.hidden;
  if (on) renderEmotes();
  p.hidden = !on; $("#emoteBtn").setAttribute("aria-expanded", String(on));
  if (on) {
    // above the button, and below KodeX's buttons when it reaches under them
    const r = $("#emoteBtn").getBoundingClientRect(), left = Math.max(8, Math.min(r.left, innerWidth - 300)), w = p.offsetWidth || 300;
    const topMin = kxBox && left + w > innerWidth - kxBox.w - 4 ? kxBox.h + 10 : 8;
    p.style.left = left + "px"; p.style.bottom = Math.round(innerHeight - r.top + 8) + "px"; p.style.maxHeight = Math.max(120, Math.round(r.top - 8 - topMin)) + "px";
  }
});
$("#emotePick").addEventListener("click", (e) => {
  if (e.target.closest("[data-qedit]")) { S.qEdit = !S.qEdit; renderEmotes(); return; }
  const b = e.target.closest("[data-id]"); if (!b || b.disabled) return;
  if (S.qEdit) { quickToggle(b.dataset.id); renderEmotes(); return; }
  Sound.unlock(); sendQuick(b.dataset.id); $("#emotePick").hidden = true; $("#emoteBtn").setAttribute("aria-expanded", "false");
});
document.addEventListener("click", (e) => { if (!e.target.closest("#emotePick, #emoteBtn") && e.target.isConnected) { if (S.qEdit && !$("#emotePick").hidden) { S.qEdit = false; renderEmotes(); } $("#emotePick").hidden = true; $("#emoteBtn").setAttribute("aria-expanded", "false"); } });
renderEmotes();
if (window.parent !== window) window.parent.postMessage({ kx: "ready" }, "*");
