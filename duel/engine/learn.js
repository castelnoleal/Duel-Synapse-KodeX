// Synapse AI learning: turns real plays into a "play book" the AI can follow.
//
// A play is a token: action letter + card code (+ effect index for activations)
//   S = Normal Summon, P = Special Summon (procedure), M = set monster, T = set Spell/Trap,
//   A = activate from the idle menu, C = activate in a chain (triggers, quick effects).
// The book keeps three kinds of counts:
//   seq  : after plays (p2, p1) in the same turn, the player made play `next`  (combo lines)
//   pick : when card `src` asked for a choice with hint `hint` and card `code` was offered, how often it was chosen
//   resp : when the opponent played card `trig` (0 = declared an attack), the player answered with `code`
//   lines: whole turns ("A123.0>P456>C789.1>…"), so the AI can replay a combo from its first play to its last.
//          Turns that left a better board count more (reinforcement), and every repeat adds to the line's score.
// Plays from people count 1, the AI's own practice games count less, so people's lines win.
import { MSG, IDLE, BATTLE_ACT, LOCATION_MZONE, LOCATION_SZONE, LOCATION_HAND, POS_FACEUP, POS_DEFENSE } from "./constants.js";
import { placesFromMask } from "./rules.js";

export const WEIGHT = { human: 1, selfplay: 0.35 };
const MAX_KEYS = 30000;

export function effectIndex(code, desc) {
  if (desc == null) return 0;
  try { const v = BigInt(desc); return Number(v >> 20n) === Number(code) ? Number(v & 0xfffffn) : 0; } catch { return 0; }
}
export const codeOf = (token) => (token ? Number(String(token).slice(1).split(".")[0]) : 0);

/** Token for an answer to SELECT_IDLECMD, or null for phase moves and repositions. */
export function idleToken(msg, ans) {
  const pickFrom = (arr, letter, withDesc) => { const c = arr[ans.index]; return c ? letter + c.code + (withDesc ? "." + effectIndex(c.code, c.description) : "") : null; };
  switch (ans.action) {
    case IDLE.SUMMON: return pickFrom(msg.summons, "S");
    case IDLE.SPSUMMON: return pickFrom(msg.special_summons, "P");
    case IDLE.MSET: return pickFrom(msg.monster_sets, "M");
    case IDLE.SSET: return pickFrom(msg.spell_sets, "T");
    case IDLE.ACTIVATE: return pickFrom(msg.activates, "A", true);
  }
  return null;
}
export function chainToken(sel) { return sel ? "C" + sel.code + "." + effectIndex(sel.code, sel.description) : null; }

// ---------- exact combos (KodeX 10.5.4) ----------
// A remembered turn keeps every answer the player gave in it, not only the plays: which card a search took, what was
// discarded, the option picked, the zone, the position. Each answer is stored by card code and place, so the same
// turn can be replayed exactly on another duel whenever the same cards are there.
const ck = (c) => (c ? `${c.code || 0}@${c.location || 0}` : "");
/** The cards a choice offered (so a choice is only copied when the same cards are offered). */
const offerKey = (list) => (list || []).map((c) => (c && c.code) || 0).sort((a, b) => a - b).join(",");
/** One answer as a step of a remembered turn (null if it can't be kept). */
export function stepOf(msg, ans) {
  const M = MSG, t = msg.type;
  try {
    switch (t) {
      case M.SELECT_IDLECMD: { const tok = idleToken(msg, ans); if (tok) return { t, k: tok }; if (ans.action === IDLE.REPOS) { const p = msg.pos_changes[ans.index]; return p ? { t, k: "R" + p.code } : null; } return { t, a: ans.action }; }
      case M.SELECT_BATTLECMD: {
        if (ans.action === BATTLE_ACT.ACTIVATE) return msg.chains[ans.index] ? { t, k: chainToken(msg.chains[ans.index]) } : null;
        if (ans.action === BATTLE_ACT.ATTACK) { const a = msg.attacks[ans.index]; return a ? { t, at: a.code } : null; }
        return { t, a: ans.action };
      }
      case M.SELECT_CHAIN: return { t, k: ans.index == null || !msg.selects[ans.index] ? "-" : chainToken(msg.selects[ans.index]) };
      case M.SELECT_EFFECTYN: case M.SELECT_YESNO: return { t, y: ans.yes ? 1 : 0 };
      case M.SELECT_OPTION: return msg.options[ans.index] != null ? { t, o: String(msg.options[ans.index]) } : null;
      case M.SELECT_CARD: case M.SELECT_TRIBUTE: case M.SELECT_SUM: {
        if (!ans.indices) return { t, c: null };
        const list = msg.selects || [];
        return { t, c: ans.indices.map((i) => ck(list[i])).sort(), of: offerKey(list) };
      }
      case M.SELECT_UNSELECT_CARD: {
        if (ans.index == null || ans.index < 0) return { t, c: "-" };
        const all = [...(msg.select_cards || []), ...(msg.unselect_cards || [])];
        return all[ans.index] ? { t, c: ck(all[ans.index]), u: ans.index >= (msg.select_cards || []).length ? 1 : 0, of: offerKey(all) } : null;
      }
      case M.SELECT_PLACE: case M.SELECT_DISFIELD: return { t, p: (ans.places || []).map((p) => `${p.player}:${p.location}:${p.sequence}`) };
      case M.SELECT_POSITION: return { t, v: ans.position };
      case M.SORT_CARD: case M.SORT_CHAIN: return { t, v: ans.order || null };
      case M.ANNOUNCE_RACE: case M.ANNOUNCE_ATTRIB: case M.ROCK_PAPER_SCISSORS: return { t, v: String(ans.value) };
      case M.ANNOUNCE_CARD: return { t, v: ans.code };
      case M.ANNOUNCE_NUMBER: return msg.options[ans.index] != null ? { t, o: String(msg.options[ans.index]) } : null;
      case M.SELECT_COUNTER: return { t, v: ans.counters || [] };
    }
  } catch { /* not kept */ }
  return null;
}
/** The answer a step gives to this prompt, or null when the prompt can't take it (other cards, other options). */
export function answerFromStep(msg, st) {
  const M = MSG, t = msg.type;
  if (!st || st.t !== t) return null;
  const pickBy = (list, key) => { const used = new Set(), out = []; for (const k of key) { let i = list.findIndex((c, j) => !used.has(j) && ck(c) === k); if (i < 0) { const code = k.split("@")[0]; i = list.findIndex((c, j) => !used.has(j) && String(c.code) === code); } if (i < 0) return null; used.add(i); out.push(i); } return out; };
  switch (t) {
    case M.SELECT_IDLECMD: {
      if (st.a != null) return st.a === IDLE.TO_BP ? (msg.to_bp ? { action: IDLE.TO_BP } : null) : st.a === IDLE.TO_EP ? (msg.to_ep ? { action: IDLE.TO_EP } : null) : st.a === IDLE.SHUFFLE ? (msg.shuffle ? { action: IDLE.SHUFFLE } : null) : null;
      if (st.k[0] === "R") { const i = msg.pos_changes.findIndex((p) => "R" + p.code === st.k); return i >= 0 ? { action: IDLE.REPOS, index: i } : null; }
      for (const [action, arr] of [[IDLE.ACTIVATE, msg.activates], [IDLE.SPSUMMON, msg.special_summons], [IDLE.SUMMON, msg.summons], [IDLE.MSET, msg.monster_sets], [IDLE.SSET, msg.spell_sets]])
        for (let index = 0; index < arr.length; index++) if (idleToken(msg, { action, index }) === st.k) return { action, index };
      return null;
    }
    case M.SELECT_BATTLECMD: {
      if (st.k) { const i = msg.chains.findIndex((c) => chainToken(c) === st.k); return i >= 0 ? { action: BATTLE_ACT.ACTIVATE, index: i } : null; }
      if (st.at != null) { const i = msg.attacks.findIndex((a) => a.code === st.at); return i >= 0 ? { action: BATTLE_ACT.ATTACK, index: i } : null; }
      return st.a === BATTLE_ACT.TO_M2 ? (msg.to_m2 ? { action: st.a } : null) : st.a === BATTLE_ACT.TO_EP ? (msg.to_ep ? { action: st.a } : null) : null;
    }
    case M.SELECT_CHAIN: { if (st.k === "-") return msg.forced ? null : { index: null }; const i = msg.selects.findIndex((c) => chainToken(c) === st.k); return i >= 0 ? { index: i } : null; }
    case M.SELECT_EFFECTYN: case M.SELECT_YESNO: return { yes: !!st.y };
    case M.SELECT_OPTION: { const i = msg.options.findIndex((o) => String(o) === st.o); return i >= 0 ? { index: i } : null; }
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: case M.SELECT_SUM: {
      // other cards on offer than when the turn was played: the AI chooses for itself, and the turn goes on
      if (st.of != null && st.of !== offerKey(msg.selects)) return { skip: true };
      if (st.c == null) return msg.can_cancel ? { indices: null } : null;
      const idx = pickBy(msg.selects || [], st.c);
      if (!idx) return null;
      if (t === M.SELECT_CARD && (idx.length < msg.min || idx.length > msg.max)) return null;
      return { indices: idx };
    }
    case M.SELECT_UNSELECT_CARD: {
      if (st.of != null && st.of !== offerKey([...(msg.select_cards || []), ...(msg.unselect_cards || [])])) return { skip: true };
      if (st.c === "-") return msg.can_finish || msg.can_cancel ? { index: -1 } : null;
      const all = [...(msg.select_cards || []), ...(msg.unselect_cards || [])];
      const idx = pickBy(all, [st.c]);
      return idx ? { index: idx[0] } : null;
    }
    case M.SELECT_PLACE: case M.SELECT_DISFIELD: {
      const free = new Set(placesFromMask(msg.field_mask, msg.player).map((p) => `${p.player}:${p.location}:${p.sequence}`));
      if (!st.p || st.p.length !== msg.count || !st.p.every((k) => free.has(k))) return null;
      return { places: st.p.map((k) => { const [player, location, sequence] = k.split(":").map(Number); return { player, location, sequence }; }) };
    }
    case M.SELECT_POSITION: return msg.positions & st.v ? { position: st.v } : null;
    case M.SORT_CARD: case M.SORT_CHAIN: return st.v && st.v.length !== msg.cards.length ? null : { order: st.v };
    case M.ANNOUNCE_RACE: return (BigInt(msg.available) & BigInt(st.v)) === BigInt(st.v) ? { value: st.v } : null;
    case M.ANNOUNCE_ATTRIB: return (msg.available & Number(st.v)) === Number(st.v) ? { value: Number(st.v) } : null;
    case M.ROCK_PAPER_SCISSORS: return { value: Number(st.v) };
    case M.ANNOUNCE_CARD: return { code: st.v };
    case M.ANNOUNCE_NUMBER: { const i = msg.options.findIndex((o) => String(o) === st.o); return i >= 0 ? { index: i } : null; }
    case M.SELECT_COUNTER: return st.v && st.v.length === msg.cards.length ? { counters: st.v } : null;
  }
  return null;
}
/** A recorded answer (the bytes a replay keeps) back to the answer object, for the prompt it answered. */
export function decodeResponse(msg, bytes) {
  const M = MSG, t = msg.type, dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const i32 = (o) => (o + 4 <= bytes.length ? dv.getInt32(o, true) : 0);
  try {
    switch (t) {
      case M.SELECT_IDLECMD: case M.SELECT_BATTLECMD: { const v = dv.getUint32(0, true); return { t, action: v & 0xffff, index: v >>> 16 }; }
      case M.SELECT_EFFECTYN: case M.SELECT_YESNO: return { t, yes: i32(0) !== 0 };
      case M.SELECT_OPTION: return { t, index: i32(0) };
      case M.SELECT_CHAIN: { const v = i32(0); return { t, index: v < 0 ? null : v }; }
      case M.SELECT_CARD: case M.SELECT_TRIBUTE: case M.SELECT_SUM: {
        const kind = i32(0);
        if (kind === -1) return { t, indices: null };
        if (kind === 0) { const n = i32(4); return { t, indices: Array.from({ length: n }, (_, k) => i32(8 + k * 4)) }; }
        if (kind === 1) { const n = i32(4); return { t, indices: Array.from({ length: n }, (_, k) => dv.getUint16(8 + k * 2, true)) }; }
        if (kind === 2) { const n = i32(4); return { t, indices: Array.from({ length: n }, (_, k) => bytes[8 + k]) }; }
        return null;
      }
      case M.SELECT_UNSELECT_CARD: { const v = i32(0); return { t, index: v < 0 ? -1 : i32(4) }; }
      case M.SELECT_PLACE: case M.SELECT_DISFIELD: { const places = []; for (let o = 0; o + 3 <= bytes.length; o += 3) places.push({ player: bytes[o], location: bytes[o + 1], sequence: bytes[o + 2] }); return { t, places }; }
      case M.SELECT_POSITION: return { t, position: i32(0) };
      case M.ANNOUNCE_CARD: return { t, code: i32(0) };
      case M.ANNOUNCE_NUMBER: return { t, index: i32(0) };
      case M.ANNOUNCE_ATTRIB: return { t, value: dv.getUint32(0, true) };
      case M.SORT_CARD: case M.SORT_CHAIN: return bytes[0] === 0xff ? { t, order: null } : { t, order: Array.from(bytes) };
    }
  } catch { /* unknown shape */ }
  return null;
}

export class Book {
  constructor(data) {
    this.seq = (data && data.seq) || {};   // key "p2|p1" -> { next: n }
    this.pick = (data && data.pick) || {}; // key "src:hint" -> { code: [chosen, offered] }
    this.resp = (data && data.resp) || {}; // key trig -> { code: n }
    this.lines = (data && data.lines) || {}; // "tok>tok>tok" -> score
    this.scripts = (data && data.scripts) || {}; // "tok>tok>tok" -> { n, s: [steps] } (every answer of that turn)
  }
  addScript(key, steps, w, hand) {
    if (!key || !steps || !steps.length || !w) return;
    const o = this.scripts[key];
    // the turn played most recently with the most weight keeps its steps (a person's turn over a practice game)
    if (!o) this.scripts[key] = { n: w, s: steps, w, h: hand || null };
    else { o.n += w; if (w >= (o.w || 0) * 0.9) { o.s = steps; o.w = w; if (hand) o.h = hand; } }
  }
  /**
   * The best remembered whole turn for a hand: its first play must be possible from what the player holds, and
   * people's turns and turns that were played more win. Returns { key, s } or null.
   */
  bestScript(have, inHand) {
    let best = null;
    for (const [key, o] of Object.entries(this.scripts)) {
      if (!o || !(o.n >= 0.7) || !o.s || !o.s.length) continue;
      const toks = key.split(">"), first = codeOf(toks[0]);
      if (!have(first)) continue;
      // the same combo pieces: every card of the remembered hand that the turn played must be in this hand too
      if (o.h && inHand) {
        // the same opening hand (the same cards, whatever their order): the same combo, so the same answers
        const left = new Map(); let same = 0;
        for (const c of o.h) { const k = (left.get(c) ?? inHand(c)); if (k > 0) { same++; left.set(c, k - 1); } else left.set(c, 0); }
        if (same < o.h.length || (inHand.size != null && inHand.size !== o.h.length)) continue;
      }
      if (o.h && inHand) { const need = new Map(); for (const t of toks) { const c = codeOf(t); if (o.h.includes(c)) need.set(c, Math.min((need.get(c) || 0) + 1, o.h.filter((x) => x === c).length)); } let okH = true; for (const [c, k] of need) if (inHand(c) < k) { okH = false; break; } if (!okH) continue; }
      const cover = toks.reduce((a, t) => a + (have(codeOf(t)) ? 1 : 0), 0) / toks.length;
      const score = o.n * (1 + 0.08 * toks.length) * (0.5 + cover);
      if (!best || score > best.score) best = { key, s: o.s, score };
    }
    return best;
  }
  addLine(tokens, w) { if (tokens && tokens.length >= 3 && w) { const k = tokens.join(">"); this.lines[k] = (this.lines[k] || 0) + w; this._parsed = null; } }
  /**
   * Combo memory: the next play of the best remembered turn that starts exactly like this one.
   * `isLegal(token)` says whether a play can be made now. Longer and more practised lines win.
   */
  lineNext(seq, isLegal) {
    if (!this._parsed) this._parsed = Object.entries(this.lines).filter(([, n]) => n > 0).map(([k, n]) => [k.split(">"), n]);
    let best = null;
    for (const [toks, n] of this._parsed) {
      if (n < 0.7) continue; // one turn played by a person is enough
      // Line up the plays made so far with the line (in order); a couple of extra plays don't break it.
      let at = 0;
      for (const t of seq) if (at < toks.length && toks[at] === t) at++;
      if (at >= toks.length || seq.length - at > 2 || (seq.length && !at)) continue;
      if (!isLegal(toks[at])) continue;
      const score = n * (1 + 0.1 * toks.length) * (1 + at);
      if (!best || score > best.score) best = { tok: toks[at], score, line: toks };
    }
    return best;
  }
  static key2(p2, p1) { return (p2 || "") + "|" + (p1 || ""); }
  addSeq(p2, p1, next, w) {
    bump(this.seq, Book.key2(p2, p1), next, w);
    if (p2) bump(this.seq, Book.key2("", p1), next, w * 0.6);   // shorter context, so lines still match when the turn starts differently
  }
  addPick(src, hint, code, chosen, offered) { bump2(this.pick, `${src}:${hint || 0}`, String(code), chosen, offered); }
  addResp(trig, code, w) { bump(this.resp, String(trig || 0), String(code), w); }
  /** How strongly the book suggests `token` after (p2, p1). 0 = never seen. */
  seqScore(p2, p1, token) {
    const tri = p2 ? get(this.seq, Book.key2(p2, p1), token) : 0;
    const bi = get(this.seq, Book.key2("", p1), token);
    return tri * 2 + bi;
  }
  /** Does the book know how players choose for this card's effect? */
  knowsPick(src, hint) {
    // Enough evidence to override the AI's own judgement: about one choice by a person, or several practice results.
    const m = this.pick[`${src}:${hint || 0}`];
    if (!m) return false;
    let offered = 0; for (const v of Object.values(m)) offered = Math.max(offered, v[1]);
    return offered >= 0.9;
  }
  /** How often players chose `code` when it was offered (0..1), or null if it was never offered. */
  pickRate(src, hint, code) {
    const r = (this.pick[`${src}:${hint || 0}`] || {})[String(code)];
    return r && r[1] > 0 ? (r[0] + 0.05) / (r[1] + 0.3) : null;
  }
  respScore(trig, code) { return get(this.resp, String(trig || 0), String(code)); }
  /** Merge rows in the shared format: { seq:[[p2,p1,next,n]], pick:[[src,hint,code,n]], resp:[[trig,code,n]] }. */
  mergeRows(rows, scale = 1) {
    if (!rows) return this;
    for (const [p2, p1, nx, n] of rows.seq || []) bump(this.seq, Book.key2(p2, p1), nx, n * scale);
    for (const [src, hint, code, c, o] of rows.pick || []) bump2(this.pick, `${src}:${hint}`, String(code), c * scale, (o == null ? 1 : o) * scale);
    for (const [trig, code, n] of rows.resp || []) bump(this.resp, String(trig), String(code), n * scale);
    for (const [k, n] of rows.lines || []) { if (typeof k === "string" && Number.isFinite(n)) { this.lines[k] = (this.lines[k] || 0) + n * scale; } }
    for (const r of rows.scripts || []) if (Array.isArray(r) && typeof r[0] === "string" && Array.isArray(r[1])) this.addScript(r[0], r[1], (Number(r[2]) || 1) * scale, Array.isArray(r[3]) ? r[3] : null);
    this._parsed = null;
    return this;
  }
  rows() {
    const seq = [], pick = [], resp = [];
    for (const [k, m] of Object.entries(this.seq)) { const [p2, p1] = k.split("|"); for (const [nx, n] of Object.entries(m)) seq.push([p2, p1, nx, round(n)]); }
    for (const [k, m] of Object.entries(this.pick)) { const [src, hint] = k.split(":").map(Number); for (const [c, [ch, of]] of Object.entries(m)) pick.push([src, hint, Number(c), round(ch), round(of)]); }
    for (const [k, m] of Object.entries(this.resp)) for (const [c, n] of Object.entries(m)) resp.push([Number(k), Number(c), round(n)]);
    const lines = Object.entries(this.lines).map(([k, n]) => [k, round(n)]);
    const scripts = Object.entries(this.scripts).map(([k, o]) => [k, o.s, round(o.n), o.h || null]);
    return { seq, pick, resp, lines, scripts };
  }
  /** Only the lines that involve these cards (what a duel with these decks can use). */
  subset(codes) {
    const has = new Set([...codes].map(Number));
    const okTok = (t) => !t || has.has(codeOf(t));
    const out = new Book();
    for (const [k, m] of Object.entries(this.seq)) { const [p2, p1] = k.split("|"); if (!okTok(p2) || !okTok(p1)) continue; for (const [nx, n] of Object.entries(m)) if (okTok(nx)) bump(out.seq, k, nx, n); }
    for (const [k, m] of Object.entries(this.pick)) if (has.has(Number(k.split(":")[0]))) out.pick[k] = Object.fromEntries(Object.entries(m).map(([c, v]) => [c, [...v]]));
    for (const [k, m] of Object.entries(this.resp)) for (const [c, n] of Object.entries(m)) if (has.has(Number(c))) bump(out.resp, k, c, n);
    for (const [k, n] of Object.entries(this.lines)) if (k.split(">").every(okTok)) out.lines[k] = n;
    for (const [k, o] of Object.entries(this.scripts)) if (k.split(">").every(okTok)) out.scripts[k] = { ...o };
    return out;
  }
  size() { let n = Object.keys(this.lines).length; for (const t of [this.seq, this.pick, this.resp]) for (const m of Object.values(t)) n += Object.keys(m).length; return n; }
  /** Lines the book knows for these cards (shown to the player). */
  linesFor(codes) { return this.subset(codes).size(); }
  prune(max = MAX_KEYS) {
    // Keep the best 2000 remembered turns.
    const ls = Object.entries(this.lines);
    if (ls.length > 2000) { ls.sort((a, b) => b[1] - a[1]); this.lines = Object.fromEntries(ls.slice(0, 2000)); this._parsed = null; }
    const sc = Object.entries(this.scripts);
    if (sc.length > 300) { sc.sort((a, b) => b[1].n - a[1].n); this.scripts = Object.fromEntries(sc.slice(0, 300)); }
    if (this.size() <= max) return this;
    const all = [];
    for (const [name, t] of [["seq", this.seq], ["pick", this.pick], ["resp", this.resp]]) for (const [k, m] of Object.entries(t)) for (const [c, n] of Object.entries(m)) all.push([Array.isArray(n) ? n[1] : n, name, k, c]);
    all.sort((a, b) => a[0] - b[0]);
    for (const [, name, k, c] of all.slice(0, all.length - max)) { delete this[name][k][c]; if (!Object.keys(this[name][k]).length) delete this[name][k]; }
    return this;
  }
  toJSON() { return { v: 1, seq: this.seq, pick: this.pick, resp: this.resp, lines: this.lines, scripts: this.scripts }; }
}
function bump(t, k, c, w) { if (!w || !Number.isFinite(w)) return; const m = t[k] || (t[k] = {}); m[c] = (m[c] || 0) + w; if (Math.abs(m[c]) < 1e-6) delete m[c]; }
function bump2(t, k, c, a, b) { if (!(b > 0) || !Number.isFinite(a)) return; const m = t[k] || (t[k] = {}); const v = m[c] || (m[c] = [0, 0]); v[0] += a; v[1] += b; }
function get(t, k, c) { const m = t[k]; return m && m[c] ? m[c] : 0; }
const round = (n) => Math.round(n * 1000) / 1000;

/**
 * Watches one duel and turns each seat's plays into book rows.
 * Plays are held until the seat's turn ends, so self-play can keep only turns that improved the board.
 */
export class Recorder {
  constructor() { this.seats = [this.fresh(), this.fresh()]; this.out = { seq: [], pick: [], resp: [], lines: [], scripts: [] }; }
  fresh() { return { turn: -1, seq: [], steps: [], last: 0, pending: { seq: [], pick: [], resp: [] }, start: null }; }
  /** Call with every packet a seat receives (keeps turn boundaries and attack state). */
  observe(seat, packet, weightForTurn) {
    if (!packet) return;
    const s = this.seats[seat];
    if (packet.turn !== s.turn) { this.commit(seat, weightForTurn ? weightForTurn(seat, s, packet) : 1); s.turn = packet.turn; s.seq = []; s.steps = []; s.start = boardValue(packet, seat); }
    for (const e of packet.events || []) {
      if (e.type === MSG.ATTACK) s.attackBy = e.card ? e.card.controller : -1;
      else if (e.type === MSG.ATTACK_DISABLED || e.type === MSG.DAMAGE_STEP_END || e.type === MSG.NEW_PHASE) s.attackBy = null;
    }
    s.view = packet;
  }
  /** Record a seat's answer to a prompt. */
  answer(seat, msg, ans, hint) {
    const s = this.seats[seat], v = s.view, P = s.pending;
    const myTurn = v ? v.turnPlayer === seat : false;
    const push = (tok) => { if (!tok) return; const n = s.seq.length; P.seq.push([n > 1 ? s.seq[n - 2] : "", n ? s.seq[n - 1] : "", tok]); s.seq.push(tok); s.last = codeOf(tok); };
    if (myTurn) {
      if (!s.steps.length) { const me = v && v.state && v.state.teams ? v.state.teams[seat] : null; s.hand = me ? (me.hand || []).map((c) => Number(c && c.code) || 0).filter(Boolean) : null; if (s.hand && !s.hand.length) s.hand = null; }
      const st = stepOf(msg, ans); if (st && s.steps.length < 400) s.steps.push(st);
    }
    switch (msg.type) {
      case MSG.SELECT_IDLECMD: push(idleToken(msg, ans)); break;
      case MSG.SELECT_BATTLECMD: if (ans.action === BATTLE_ACT.ACTIVATE && msg.chains[ans.index]) push(chainToken(msg.chains[ans.index])); break;
      case MSG.SELECT_CHAIN: {
        if (ans.index == null || !msg.selects[ans.index]) break;
        const sel = msg.selects[ans.index], ch = v && v.state ? v.state.chain || [] : [], top = ch.length ? ch[ch.length - 1] : null;
        if (top && top.controller !== seat) P.resp.push([top.code, sel.code]);
        else if (!top && s.attackBy != null && s.attackBy !== seat) P.resp.push([0, sel.code]);
        if (myTurn) push(chainToken(sel)); else s.last = sel.code;
        break;
      }
      case MSG.SELECT_EFFECTYN: if (ans.yes && msg.code) { if (myTurn) push("C" + msg.code + "." + effectIndex(msg.code, msg.description)); else s.last = msg.code; } break;
      case MSG.SELECT_CARD: case MSG.SELECT_TRIBUTE: case MSG.SELECT_SUM: {
        const chosen = new Set(ans.indices || []);
        this.prefer(seat, Number(hint || 0), msg.selects, (_, i) => chosen.has(i));
        break;
      }
      case MSG.SELECT_UNSELECT_CARD: {
        if (ans.index >= 0) this.prefer(seat, Number(hint || 0), msg.select_cards, (_, i) => i === ans.index);
        break;
      }
    }
  }
  /** "Chose these over those": chosen cards gain, the cards passed over lose a little (so it learns preferences, not popularity). */
  prefer(seat, hint, cards, isChosen) {
    const src = this.source(seat), P = this.seats[seat].pending;
    if (!src || !cards || !cards.length) return;
    const pick = new Set(), offered = new Set();
    cards.forEach((c, i) => { if (c && c.code) { offered.add(c.code); if (isChosen(c, i)) pick.add(c.code); } });
    if (!pick.size) return;
    for (const c of offered) P.pick.push([src, hint, c, pick.has(c) ? 1 : 0]);
  }
  source(seat) {
    const s = this.seats[seat], v = s.view, ch = v && v.state ? v.state.chain || [] : [];
    const top = ch.length ? ch[ch.length - 1] : null;
    return top && top.controller === seat && top.code ? top.code : s.last;
  }
  commit(seat, w) {
    const s = this.seats[seat], P = s.pending;
    if (w > 0) {
      // A whole turn of 3+ plays is remembered as a combo; a turn that improved the board counts more.
      if (s.seq.length >= 3) {
        const gain = s.view && s.start != null ? boardValue(s.view, seat) - s.start : 0;
        this.out.lines.push([s.seq.join(">"), round(w * (gain > 0 ? 1.5 : 0.75))]);
      }
      // the whole turn, every answer, so it can be played again exactly
      if (s.seq.length >= 2 && s.steps.length) {
        const gain = s.view && s.start != null ? boardValue(s.view, seat) - s.start : 0;
        this.out.scripts.push([s.seq.join(">"), s.steps, round(w * (gain > 0 ? 1.5 : 0.75)), s.hand || null]);
      }
      for (const [p2, p1, nx] of P.seq) this.out.seq.push([p2, p1, nx, w]);
      for (const [src, hint, code, chosen] of P.pick) this.out.pick.push([src, hint, code, round(w * chosen), round(w)]);
      for (const [trig, code] of P.resp) this.out.resp.push([trig, code, w]);
    }
    s.pending = { seq: [], pick: [], resp: [] }; s.steps = [];
  }
  /** Finish the duel and return everything learned (rows in the shared format). */
  flush(weightForTurn) {
    for (let seat = 0; seat < 2; seat++) this.commit(seat, weightForTurn ? weightForTurn(seat, this.seats[seat], this.seats[seat].view) : 1);
    const out = this.out; this.out = { seq: [], pick: [], resp: [], lines: [], scripts: [] };
    return out;
  }
  take() { const out = this.out; this.out = { seq: [], pick: [], resp: [], lines: [], scripts: [] }; return out; }
}

/** Rough board strength for a seat (used to reward practice turns that improved the position). */
export function boardValue(packet, seat) {
  if (!packet || !packet.state) return 0;
  const side = (t) => {
    let v = (t.lp || 0) / 4;
    for (const c of t.mzone || []) if (c) v += c.hidden ? 1400 : 600 + Math.max(c.attack || 0, (c.position & POS_DEFENSE ? c.defense || 0 : 0));
    v += (t.szone || []).filter(Boolean).length * 450 + (t.hand || []).filter(Boolean).length * 350;
    return v;
  };
  const t = packet.state.teams;
  return side(t[seat]) - side(t[1 - seat]);
}

/**
 * Card-text combo hints: which cards in the deck each card's text names, in quotes
 * ("add 1 \"Dark Magician\" from your Deck", "Special Summon 1 \"Blue-Eyes\" monster").
 * Returns Map(srcCode -> Set(codes it fetches or works with)).
 */
export function comboHints(db, codes) {
  const uniq = [...new Set(codes.map(Number))].filter((c) => db.get(c));
  const cards = uniq.map((c) => db.get(c));
  const out = new Map();
  for (const c of cards) {
    const names = [...String(c.desc || "").matchAll(/"([^"]{2,60})"/g)].map((m) => m[1].toLowerCase());
    if (!names.length) continue;
    const set = new Set();
    for (const d of cards) {
      if (d.code === c.code) continue;
      const n = String(d.name || "").toLowerCase();
      if (names.some((x) => n === x || n.includes(x))) set.add(d.code);
    }
    if (set.size) out.set(c.code, set);
  }
  return out;
}
