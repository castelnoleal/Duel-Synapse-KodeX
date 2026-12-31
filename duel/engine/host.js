// Duel host: drives ocgcore and produces a filtered view for each viewer
// (team 0, team 1, spectators = 2). Environment-agnostic: runs in a Web Worker
// in the host's browser today, and can run inside a Durable Object unchanged.
import * as C from "./constants.js";
import { encodeResponse } from "./core.js";

const M = C.MSG;
const Q_FLAGS = C.QUERY_CODE | C.QUERY_POSITION | C.QUERY_ALIAS | C.QUERY_TYPE | C.QUERY_LEVEL | C.QUERY_RANK |
  C.QUERY_ATTRIBUTE | C.QUERY_RACE | C.QUERY_ATTACK | C.QUERY_DEFENSE | C.QUERY_BASE_ATTACK | C.QUERY_BASE_DEFENSE |
  C.QUERY_EQUIP_CARD | C.QUERY_TARGET_CARD | C.QUERY_OVERLAY_CARD | C.QUERY_COUNTERS | C.QUERY_OWNER | C.QUERY_STATUS |
  C.QUERY_IS_PUBLIC | C.QUERY_LSCALE | C.QUERY_RSCALE | C.QUERY_LINK | C.QUERY_IS_HIDDEN;
const LOCS = [["hand", C.LOCATION_HAND], ["mzone", C.LOCATION_MZONE], ["szone", C.LOCATION_SZONE],
  ["grave", C.LOCATION_GRAVE], ["banished", C.LOCATION_REMOVED], ["extra", C.LOCATION_EXTRA]];

// What is currently affecting each face-up card on the field, asked of the engine itself after every step: the kind of
// effect and the card it comes from. Read-only (no state or random numbers are touched), so replays stay exact.
const STATUS_PROBE = `
local T={
{EFFECT_INDESTRUCTABLE,"d"},{EFFECT_INDESTRUCTABLE_BATTLE,"db"},{EFFECT_INDESTRUCTABLE_EFFECT,"de"},{EFFECT_INDESTRUCTABLE_COUNT,"dc"},
{EFFECT_CANNOT_REMOVE,"nr"},{EFFECT_CANNOT_TO_GRAVE,"ng"},{EFFECT_CANNOT_TO_HAND,"nh"},{EFFECT_CANNOT_TO_DECK,"nd"},
{EFFECT_CANNOT_BE_EFFECT_TARGET,"nt"},{EFFECT_CANNOT_BE_BATTLE_TARGET,"nb"},{EFFECT_IMMUNE_EFFECT,"im"},
{EFFECT_CANNOT_RELEASE,"nrl"},{EFFECT_UNRELEASABLE_SUM,"nts"},{EFFECT_UNRELEASABLE_NONSUM,"nrl"},
{EFFECT_CANNOT_BE_FUSION_MATERIAL,"mf"},{EFFECT_CANNOT_BE_SYNCHRO_MATERIAL,"ms"},{EFFECT_CANNOT_BE_XYZ_MATERIAL,"mx"},{EFFECT_CANNOT_BE_LINK_MATERIAL,"ml"},
{EFFECT_CANNOT_ATTACK,"na"},{EFFECT_CANNOT_ATTACK_ANNOUNCE,"na"},{EFFECT_CANNOT_DIRECT_ATTACK,"nda"},{EFFECT_MUST_ATTACK,"ma"},
{EFFECT_DIRECT_ATTACK,"dir"},{EFFECT_EXTRA_ATTACK,"xa"},{EFFECT_EXTRA_ATTACK_MONSTER,"xa"},{EFFECT_ATTACK_ALL,"all"},{EFFECT_PIERCE,"pi"},
{EFFECT_DISABLE,"neg"},{EFFECT_DISABLE_EFFECT,"neg"},{EFFECT_CANNOT_TRIGGER,"ntr"},
{EFFECT_CANNOT_CHANGE_POSITION,"np"},{EFFECT_CANNOT_CHANGE_CONTROL,"nc"},
{EFFECT_UPDATE_ATTACK,"atk"},{EFFECT_SET_ATTACK,"atk"},{EFFECT_SET_ATTACK_FINAL,"atk"},{EFFECT_UPDATE_DEFENSE,"def"},{EFFECT_SET_DEFENSE,"def"},{EFFECT_SET_DEFENSE_FINAL,"def"},
{EFFECT_LEAVE_FIELD_REDIRECT,"lv"},{EFFECT_TO_GRAVE_REDIRECT,"lv"},{EFFECT_AVOID_BATTLE_DAMAGE,"nbd"},{EFFECT_NO_BATTLE_DAMAGE,"nbd"}}
local P={{EFFECT_CANNOT_REMOVE,"nr"},{EFFECT_CANNOT_TO_HAND,"nh"},{EFFECT_CANNOT_TO_DECK,"nd"},{EFFECT_CANNOT_TO_GRAVE,"ng"},{EFFECT_CANNOT_RELEASE,"nrl"}}
local o={}
local function own(e,c) local h=e:GetOwner() local code=0 if h then code=h:GetOriginalCode() end return code..","..((h==c) and 1 or 0) end
local function scan(p,loc,n)
 for q=0,n do local c=Duel.GetFieldCard(p,loc,q)
  if c and c:IsFaceup() then
   for _,v in ipairs(T) do if v[1] then local es={c:IsHasEffect(v[1])} for _,e in ipairs(es) do if e and e~=true then o[#o+1]=p..","..loc..","..q..","..v[2]..","..own(e,c) end end end end
  end
 end
end
-- the game's own rules on a card: summoned / set / attacked this turn, how it was summoned, equips and targets, control
local function put(p,loc,q,k,code) o[#o+1]=p..","..loc..","..q..","..k..","..(code or 0)..",2" end
local ST={{SUMMON_TYPE_FUSION,"sf"},{SUMMON_TYPE_SYNCHRO,"ss"},{SUMMON_TYPE_XYZ,"sx"},{SUMMON_TYPE_LINK,"sl"},{SUMMON_TYPE_RITUAL,"sr"},{SUMMON_TYPE_PENDULUM,"sp"},{SUMMON_TYPE_TRIBUTE,"sa"},{SUMMON_TYPE_NORMAL,"sn"}}
local function mech(p,loc,n)
 for q=0,n do local c=Duel.GetFieldCard(p,loc,q)
  if c then
   if loc==LOCATION_MZONE then
    if c:IsFaceup() then
     local got=false
     for _,v in ipairs(ST) do if v[1] and not got and c:IsSummonType(v[1]) then put(p,loc,q,v[2]) got=true end end
     if not got and c:IsSummonType(SUMMON_TYPE_SPECIAL) then put(p,loc,q,"sk") end
    end
    if STATUS_SUMMON_TURN and c:IsStatus(STATUS_SUMMON_TURN) then put(p,loc,q,"st") end
    if STATUS_FORM_CHANGED and c:IsStatus(STATUS_FORM_CHANGED) and not (STATUS_SUMMON_TURN and c:IsStatus(STATUS_SUMMON_TURN)) then put(p,loc,q,"pc") end
    if c.GetAttackAnnouncedCount and c:GetAttackAnnouncedCount()>0 and Duel.GetTurnPlayer()==p then put(p,loc,q,"atkd") end
    if c:IsFaceup() and c.IsGeminiStatus and c:IsGeminiStatus() then put(p,loc,q,"gem") end
    local g=c:GetEquipGroup() if g then local e=g:GetFirst() while e do put(p,loc,q,"eqd",e:GetCode()) e=g:GetNext() end end
   else
    if c:IsFacedown() and STATUS_SET_TURN and c:IsStatus(STATUS_SET_TURN) and c:IsType(TYPE_TRAP+TYPE_QUICKPLAY) then put(p,loc,q,"set") end
    local t=c:GetEquipTarget() if t then put(p,loc,q,"eqt",t:GetCode()) end
   end
   if c:IsFaceup() then local tg=c:GetCardTarget() if tg then local x=tg:GetFirst() while x do if x~=c:GetEquipTarget() then put(p,loc,q,"tgt",x:GetCode()) end x=tg:GetNext() end end end
   if c:GetOwner()~=c:GetControler() then put(p,loc,q,"ctl") end
  end
 end
end
local ok,err=pcall(function()
 for p=0,1 do scan(p,LOCATION_MZONE,6) scan(p,LOCATION_SZONE,7) pcall(mech,p,LOCATION_MZONE,6) pcall(mech,p,LOCATION_SZONE,7)
  for _,v in ipairs(P) do if v[1] then local es={Duel.IsPlayerAffectedByEffect(p,v[1])} for _,e in ipairs(es) do if e and e~=true then o[#o+1]=p..",0,0,"..v[2]..","..own(e,nil) end end end end
 end
end)
if not ok then Debug.Message("KXE:"..tostring(err)) end
Debug.Message("KXS:"..table.concat(o,";"))
`;

function randomSeed() {
  const a = new BigUint64Array(4);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
  else for (let i = 0; i < 4; i++) a[i] = BigInt(Math.floor(Math.random() * 2 ** 32)) << 32n | BigInt(Math.floor(Math.random() * 2 ** 32));
  return [...a];
}

function shuffle(a) {
  const r = new Uint32Array(a.length);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(r); else for (let i = 0; i < r.length; i++) r[i] = Math.random() * 2 ** 32;
  for (let i = a.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const DEFAULT_OPTIONS = { rule: 5, lp: 8000, start: 5, draw: 1, noShuffle: false, noHandLimit: false };

export class DuelHost {
  /**
   * core: OcgCore; db: CardDB; scripts: ScriptStore (already preloaded);
   * decks: [{main:[codes], extra:[codes]}, ...] indexed by team (team 0 goes first);
   * names: [name0, name1]; emit(viewer, packet) receives updates.
   */
  constructor({ core, db, scripts, decks, names, options, emit, seed }) {
    this.core = core; this.db = db; this.scripts = scripts; this.decks = decks;
    this.names = names || ["Player 1", "Player 2"];
    this.opt = { ...DEFAULT_OPTIONS, ...(options || {}) };
    this.emit = emit;
    this.seed = seed || randomSeed();
    this.duel = 0;
    this.pending = null;      // { player, msg }
    this.selectHint = [null, null];
    this.revealed = [new Set(), new Set()];
    this.turn = 0; this.turnPlayer = 0; this.phase = 0;
    this.ended = null;
    this.log = [];
    this.seq = 0;
  }

  flags() {
    let f = this.opt.rule === 4 ? C.DUEL.MODE_MR4 : this.opt.rule === 3 ? C.DUEL.MODE_MR3 : C.DUEL.MODE_MR5;
    if (this.opt.noHandLimit) f |= C.DUEL.NO_HAND_LIMIT;
    return f;
  }

  start() {
    const core = this.core;
    core.cards = (code) => this.db.engine(code);
    core.scripts = (name) => this.scripts.get(name);
    core.onLog = (text, type) => { if (type === 0 || type === 1) this.log.push(text); };
    const R = this.opt.replay;   // a replay file being re-run: its own seed, options, deck order and answers
    if (R) { this.seed = R.seed; this.flags = () => R.params.flags; }
    const p = R ? { lp: R.params.lp, start: R.params.start, draw: R.params.draw } : { lp: this.opt.lp, start: this.opt.start, draw: this.opt.draw };
    this.duel = core.createDuel({ seed: this.seed, flags: this.flags(), players: [p, p] });
    // Everything a replay needs to re-run this duel (see replayFile()).
    this.rec = { seed: this.seed, flags: this.flags(), p, decks: [], responses: [], time: Math.floor(Date.now() / 1000) };
    core.loadScript(this.duel, "constant.lua");
    core.loadScript(this.duel, "utility.lua");
    if (R) {
      for (const code of R.rules || []) core.newCard(this.duel, { team: 0, code, location: 0, position: C.POS_FACEDOWN_DEFENSE });
      R.decks.forEach((d, team) => {
        for (const code of d.main) core.newCard(this.duel, { team, code, location: C.LOCATION_DECK, position: C.POS_FACEDOWN_DEFENSE });
        for (const code of d.extra) core.newCard(this.duel, { team, code, location: C.LOCATION_EXTRA, position: C.POS_FACEDOWN_DEFENSE });
      });
      core.startDuel(this.duel);
      this.run();
      return;
    }
    this.decks.forEach((d, team) => {
      // Shuffle before handing the deck to the core (the core does not).
      // With "noShuffle" (test hands) the list order is the draw order.
      const main = this.opt.noShuffle ? [...(d.main || [])] : shuffle([...(d.main || [])]);
      main.reverse(); // cards are added bottom-to-top
      this.rec.decks[team] = { main: [...main], extra: [...(d.extra || [])] };
      for (const code of main) core.newCard(this.duel, { team, code, location: C.LOCATION_DECK, position: C.POS_FACEDOWN_DEFENSE });
      for (const code of d.extra || []) core.newCard(this.duel, { team, code, location: C.LOCATION_EXTRA, position: C.POS_FACEDOWN_DEFENSE });
    });
    core.startDuel(this.duel);
    this.run();
  }

  /**
   * The duel as a replay file (.yrp, "YRP1" with the extended header): seed, players, duel options, both decks in
   * the order they were given to the engine, then every answer. A compatible simulator re-runs it with its own engine and scripts,
   * exactly like the _LastReplay.yrp its server writes (gframe/replay.cpp, generic_duel.cpp).
   */
  replayFile() {
    const r = this.rec;
    if (!r) return null;
    const out = [];
    const u8 = (v) => out.push(v & 0xff);
    const u32 = (v) => { for (let i = 0; i < 4; i++) out.push((v >>> (8 * i)) & 0xff); };
    const u64 = (v) => { v = BigInt.asUintN(64, BigInt(v)); for (let i = 0n; i < 8n; i++) out.push(Number((v >> (8n * i)) & 0xffn)); };
    const name = (s) => { const t = String(s || "Duelist").slice(0, 19); for (let i = 0; i < 20; i++) { const c = i < t.length ? t.charCodeAt(i) : 0; out.push(c & 0xff, c >> 8); } };
    // body
    u32(1); name(this.names[0]); u32(1); name(this.names[1]);
    u32(r.p.lp); u32(r.p.start); u32(r.p.draw); u64(r.flags);
    for (let t = 0; t < 2; t++) { const d = r.decks[t] || { main: [], extra: [] }; u32(d.main.length); d.main.forEach(u32); u32(d.extra.length); d.extra.forEach(u32); }
    u32(0); // no extra rule cards
    for (const b of r.responses) { u8(b.length); for (const x of b) u8(x); }
    const body = out.splice(0);
    // header (72 bytes): YRP1, client 41.0 / core 11.0, LUA64 | NEWREPLAY | 64BIT_DUELFLAG | EXTENDED_HEADER, uncompressed
    u32(0x31707279); u32(41 | (0 << 8) | (11 << 16) | (0 << 24)); u32(0x10 | 0x20 | 0x100 | 0x200); u32(r.time);
    u32(body.length); u32(0); for (let i = 0; i < 8; i++) u8(0);
    u64(1); for (let i = 0; i < 4; i++) u64(r.seed[i]);
    return Uint8Array.from([...out, ...body]);
  }

  destroy() { if (this.duel) { this.core.destroyDuel(this.duel); this.duel = 0; } }

  /** Answer the pending prompt. Returns an error string or null. */
  respond(player, resp) {
    if (this.ended) return "Duel is over";
    if (!this.pending || this.pending.player !== player) return "Not your decision";
    if (!resp || resp.t !== this.pending.msg.type) return "Answer does not match the prompt";
    let bytes;
    try { bytes = encodeResponse(resp); } catch (e) { return String(e.message || e); }
    this.pending = null;
    if (this.rec && bytes.length <= 255) this.rec.responses.push(Uint8Array.from(bytes));
    this.core.setResponse(this.duel, bytes);
    this.run();
    return null;
  }

  /** Replays: the recorded answer bytes, as they are. */
  respondRaw(bytes) {
    if (this.ended || !this.pending) return "No question to answer";
    this.pending = null;
    this.core.setResponse(this.duel, bytes);
    this.run();
    return null;
  }

  surrender(player) {
    if (this.ended) return;
    this.finish(1 - player, `${this.names[player]} surrendered`, []);
  }

  /** A playtest turn timer ran out: that player loses. */
  timeout(player) {
    if (this.ended) return;
    this.finish(1 - player, `${this.names[player]} ran out of time`, []);
  }

  run() {
    const events = [];
    let guard = 0;
    for (;;) {
      if (++guard > 100000) { this.finish(-1, "engine loop", events); return; }
      const status = this.core.process(this.duel);
      const msgs = this.core.getMessages(this.duel);
      let stop = false;
      for (const msg of msgs) {
        if (msg.type === M.RETRY) {
          // Invalid answer: ask the same player again. The rejected answer is left out of the replay, so a replay
          // only holds answers the engine took (a replay with a rejected answer in it plays out of step).
          if (this.rec && !this.opt.replay && this.rec.responses.length) this.rec.responses.pop();
          if (this.lastPrompt) { this.pending = this.lastPrompt; events.push({ type: M.RETRY, player: this.lastPrompt.player }); stop = true; }
          continue;
        }
        this.track(msg);
        if (msg.type === M.WIN) { events.push(msg); this.finish(msg.player, this.db.victory(msg.reason) || "", events); return; }
        if (C.PROMPTS.has(msg.type)) {
          this.pending = { player: msg.player, msg, hint: this.selectHint[msg.player] };
          this.lastPrompt = this.pending;
          this.selectHint[msg.player] = null;
          stop = true;
          continue;
        }
        events.push(msg);
      }
      if (stop) break;
      if (status === 0) { this.finish(-1, "Duel ended", events); return; } // OCG_DUEL_STATUS_END
      if (status === 1 && !this.pending) {
        // Awaiting with no prompt read (should not happen); avoid a hard loop.
        break;
      }
    }
    this.broadcast(events);
  }

  track(msg) {
    switch (msg.type) {
      case M.NEW_TURN: this.turn++; this.turnPlayer = msg.player; this.revealed = [new Set(), new Set()]; break;
      case M.NEW_PHASE: this.phase = msg.phase; break;
      case M.HINT: if (msg.hint_type === C.HINT.SELECTMSG) this.selectHint[msg.player] = msg.hint; break;
      case M.CONFIRM_CARDS: for (const c of msg.cards) this.revealed[msg.player].add(`${c.controller}:${c.location}:${c.sequence}`); break;
      case M.SHUFFLE_HAND: this.revealed[1 - msg.player] = new Set([...this.revealed[1 - msg.player]].filter((k) => !k.startsWith(`${msg.player}:${C.LOCATION_HAND}:`))); break;
    }
  }

  finish(winner, reason, events) {
    this.ended = { winner, reason };
    this.pending = null;
    this.broadcast(events);
  }

  // ---------------------------------------------------------------------------
  // Views
  visible(card, viewer, team, location) {
    if (!card) return false;
    if (viewer === 3) return true;                 // replays: every card face up
    const faceup = !!(card.position & C.POS_FACEUP);
    switch (location) {
      case C.LOCATION_MZONE: case C.LOCATION_SZONE: return faceup || viewer === team;
      case C.LOCATION_HAND: return viewer === team || !!card.public;
      case C.LOCATION_EXTRA: return viewer === team || faceup;
      case C.LOCATION_GRAVE: return true;
      case C.LOCATION_REMOVED: return faceup || viewer === team;
      default: return false;
    }
  }

  snapshotRaw() {
    const s = { teams: [] };
    let field = null;
    try { field = this.readField(); } catch (e) { field = null; }
    for (let t = 0; t < 2; t++) {
      const z = { lp: field ? field.lp[t] : 0, deck: this.core.queryCount(this.duel, t, C.LOCATION_DECK) };
      for (const [k, l] of LOCS) z[k] = this.core.queryLocation(this.duel, Q_FLAGS, t, l);
      // Top card of the deck is public when the deck is reversed or revealed.
      if (z.deck) {
        const top = this.core.query(this.duel, C.QUERY_CODE | C.QUERY_POSITION, t, C.LOCATION_DECK, z.deck - 1);
        z.deckTop = top && top.position & C.POS_FACEUP ? top.code : 0;
      }
      s.teams.push(z);
    }
    s.chain = field ? field.chain : [];
    this.readStatus(s);
    return s;
  }

  /** Attach `fx: [{k, by, self}]` to every face-up field card something is affecting, and `rules` (per player) to the state. */
  readStatus(s) {
    if (this.opt.noStatus) return;
    const keep = this.core.onLog; let line = null;
    this.core.onLog = (text, t) => { if (typeof text === "string" && text.startsWith("KXS:")) line = text.slice(4); };
    try { this.core.loadScriptText(this.duel, "kx-status.lua", STATUS_PROBE); } catch (e) { line = null; }
    this.core.onLog = keep;
    if (!line) return;
    for (const part of line.split(";")) {
      const [p, loc, seq, k, by, self] = part.split(",");
      if (k == null) continue;
      const z = s.teams[Number(p)]; if (!z) continue;
      const e = { k, by: Number(by) || 0, self: self === "1", rule: self === "2" };
      if (loc === "0") { (z.rules = z.rules || []).push(e); continue; }
      const c = (Number(loc) === C.LOCATION_MZONE ? z.mzone : z.szone)[Number(seq)];
      if (c && !(c.fx || (c.fx = [])).some((x) => x.k === e.k && x.by === e.by)) c.fx.push(e);
    }
  }

  readField() {
    const u = this.core._buf((lp) => this.core.x.kx_query_field(this.duel, lp));
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    let o = 0;
    const u8 = () => dv.getUint8(o++), u32 = () => { const x = dv.getUint32(o, true); o += 4; return x; }, i32 = () => { const x = dv.getInt32(o, true); o += 4; return x; };
    const u64 = () => { const x = dv.getBigUint64(o, true); o += 8; return x; };
    o += 4; // flags
    const lp = [];
    for (let p = 0; p < 2; p++) {
      lp.push(Math.max(0, i32()));
      for (let i = 0; i < 7; i++) if (u8()) { u8(); u32(); }
      for (let i = 0; i < 8; i++) if (u8()) { u8(); u32(); }
      for (let i = 0; i < 6; i++) u32();
    }
    const chain = [];
    const n = u32();
    for (let i = 0; i < n; i++) {
      const code = u32(), controller = u8(), location = u8(), sequence = u32(), position = u32();
      const tc = u8(), tl = u8(), ts = u32(), desc = u64();
      chain.push({ code, controller, location, sequence, position, triggering_controller: tc, triggering_location: tl, triggering_sequence: ts, description: desc.toString() });
    }
    return { lp, chain };
  }

  viewFor(raw, viewer) {
    const teams = raw.teams.map((z, t) => {
      const out = { lp: z.lp, deck: z.deck, deckTop: z.deckTop || 0 };
      if (z.rules) out.rules = z.rules;
      for (const [k, l] of LOCS) {
        out[k] = z[k].map((c, i) => {
          if (!c) return null;
          if (this.visible(c, viewer, t, l) || (viewer < 2 && this.revealed[viewer].has(`${t}:${l}:${i}`))) return c;
          return { hidden: true, position: c.position, overlays: c.overlays && c.overlays.length ? c.overlays : undefined };
        });
      }
      return out;
    });
    return { teams, chain: raw.chain };
  }

  maskCode(viewer, code, controller, location, position) {
    if (viewer === controller || viewer === 3) return code;
    if (location & (C.LOCATION_GRAVE | C.LOCATION_OVERLAY)) return code;
    if (location & (C.LOCATION_DECK | C.LOCATION_HAND)) return 0;
    if (position & C.POS_FACEDOWN) return 0;
    return code;
  }

  filterEvent(e, viewer) {
    if (viewer === 3) return e.type === M.HINT && e.hint_type === C.HINT.SELECTMSG ? null : e;
    switch (e.type) {
      case M.HINT: {
        const own = [C.HINT.EVENT, C.HINT.MESSAGE, C.HINT.SELECTMSG, C.HINT.EFFECT].includes(e.hint_type);
        const others = [C.HINT.OPSELECTED, C.HINT.RACE, C.HINT.ATTRIB, C.HINT.CODE, C.HINT.NUMBER, C.HINT.ZONE].includes(e.hint_type);
        if (own && viewer !== e.player) return null;
        if (others && viewer === e.player) return null;
        return e;
      }
      case M.MOVE: return { ...e, code: this.maskCode(viewer, e.code, e.to.controller, e.to.location, e.to.position) };
      case M.SET: return { ...e, code: 0 };
      case M.DRAW: return viewer === e.player ? e : { ...e, drawn: e.drawn.map((d) => ({ ...d, code: d.position & C.POS_FACEUP ? d.code : 0 })) };
      case M.SHUFFLE_HAND: case M.SHUFFLE_EXTRA: return viewer === e.player ? e : { ...e, cards: e.cards.map(() => 0) };
      case M.CONFIRM_CARDS:
        if (e.cards.length && e.cards[0].location === C.LOCATION_DECK && viewer !== e.player) return null;
        return e;
      case M.DECK_TOP: return e.position & C.POS_FACEUP ? e : { ...e, code: 0 };
      case M.MISSED_EFFECT: return viewer === e.controller ? e : null;
      case M.CHAINING: case M.SUMMONING: case M.SPSUMMONING: case M.FLIPSUMMONING: return e;
      default: return e;
    }
  }

  promptFor(viewer) {
    if (!this.pending || this.pending.player !== viewer) return null;
    const msg = structuredClone(this.pending.msg);
    // Hide identities of cards the chooser cannot see, unless they were just revealed to them.
    const mask = (c) => {
      if (c == null || c.code === undefined || c.controller === viewer) return c;
      if (this.revealed[viewer].has(`${c.controller}:${c.location}:${c.sequence}`)) return c;
      if (c.location & (C.LOCATION_DECK | C.LOCATION_HAND) || (c.position !== undefined && c.position & C.POS_FACEDOWN && !(c.location & C.LOCATION_GRAVE))) c.code = 0;
      return c;
    };
    for (const k of ["selects", "select_cards", "unselect_cards", "selects_must", "cards", "summons", "special_summons", "activates", "chains"])
      if (Array.isArray(msg[k])) msg[k].forEach(mask);
    return { msg, hint: this.pending.hint };
  }

  broadcast(events) {
    const raw = this.duel ? this.snapshotRaw() : null;
    this.seq++;
    const log = this.log.splice(0);
    for (const v of this.opt.replay ? [3] : [0, 1, 2]) {
      const ev = events.map((e) => this.filterEvent(e, v)).filter(Boolean);
      const packet = {
        kind: "update", seq: this.seq, viewer: v, turn: this.turn, turnPlayer: this.turnPlayer, phase: this.phase,
        names: this.names, state: raw ? this.viewFor(raw, v) : null, events: ev,
        prompt: v < 2 ? this.promptFor(v) : null,
        waitingFor: this.pending ? this.pending.player : -1,
        ended: this.ended, log,
      };
      this.emit(v, packet);
    }
  }
}
