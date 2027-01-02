// How to play: a guided first duel. The player duels Synapse AI with the MEIOCG beginner deck (Harpie Ladies, by
// Castel Noleal) while a coach shows the field, then follows the duel and points at what to tap next: the card to
// play, the menu entry, the zone, the phase button, the chain prompt, and says why. The coach reads the duel state
// (it never plays for the player) and can be hidden, brought back or ended at any time.
// KodeX and the Duel Arena are a project of Meta Insider OCG since 2023.
import * as C from "./engine/constants.js";

const M = C.MSG;
// the MEIOCG beginner deck: Harpie Ladies (40 cards, no Extra Deck)
const LIST = { 12206212: 1, 91932350: 2, 73001017: 3, 12800777: 2, 78636495: 3, 31553716: 2, 82005435: 1, 84834865: 3, 43586926: 1, 71413901: 1,
  45778932: 3, 90219263: 3, 14087893: 2, 71044499: 2, 70828912: 1, 45986603: 1, 44763025: 1, 79571449: 1, 55144522: 1, 19613556: 1, 5318639: 1,
  97077563: 1, 44095762: 1, 83555666: 1, 53582587: 1 };
export const BEGINNER = { name: "Beginner: Harpie Ladies", main: Object.entries(LIST).flatMap(([c, n]) => Array(n).fill(Number(c))), extra: [], side: [], ban: "none" };
/** The first hand: a monster to Normal Summon, a card to draw with, the Field Spell, the card that calls Harpie Lady
 *  Sisters, and a Trap to Set, so the first turn shows a bit of everything. */
export const OPENING = [91932350, 55144522, 45778932, 90219263, 44095762];

// a line for the cards of the deck, in plain words
const WHY = {
  55144522: "Pot of Greed draws 2 cards. Cards that draw are best played first: you see more options.",
  79571449: "Graceful Charity: draw 3 cards, then discard 2.",
  45778932: "Rising Air Current is a Field Spell: your WIND monsters (all the Harpies) gain 500 ATK and lose 400 DEF.",
  90219263: "Elegant Egotist: with a Harpie Lady on the field, it Special Summons Harpie Lady Sisters (or a Harpie Lady) from your hand or Deck.",
  71044499: "Nobleman of Crossout destroys a face-down monster and banishes it.",
  14087893: "Book of Moon turns a monster face-down. Great to stop an attacker or an effect.",
  45986603: "Snatch Steal takes control of your opponent's monster.",
  44763025: "Delinquent Duo: pay 1000 LP, your opponent discards 2 cards.",
  19613556: "Heavy Storm destroys every Spell and Trap on the field.",
  5318639: "Mystical Space Typhoon destroys 1 Spell or Trap card.",
  70828912: "Premature Burial: pay 800 LP to bring back a monster from your Graveyard.",
  97077563: "Call of the Haunted brings back a monster from your Graveyard.",
  44095762: "Mirror Force: when your opponent attacks, it destroys all their monsters in Attack Position.",
  83555666: "Ring of Destruction destroys a monster and both players take damage equal to its ATK.",
  53582587: "Torrential Tribute: when a monster is Summoned, destroy every monster on the field.",
  91932350: "Harpie Lady 1: a WIND monster that makes every WIND monster 300 ATK stronger.",
  12206212: "Harpie Lady Sisters: 1950 ATK. It is Summoned with Elegant Egotist, not Normal Summoned.",
  73001017: "Silpheed is Special Summoned by banishing a WIND monster from your Graveyard.",
  12800777: "Garuda the Wind Spirit is Special Summoned by banishing a WIND monster from your Graveyard.",
  78636495: "Slate Warrior is a Flip monster: it is strong in Attack Position too (1900 ATK).",
  31553716: "Spear Dragon: when it attacks a Defense Position monster, the extra damage goes through.",
  84834865: "Flying Kamakiri #1: when it is destroyed in battle, it brings a WIND monster from your Deck.",
  43586926: "Twin-Headed Behemoth comes back once after it is destroyed.",
  71413901: "Breaker the Magical Warrior can destroy a Spell or Trap card.",
  82005435: "Lady Ninja Yae can return your opponent's Spells and Traps to the hand.",
};
const GOOD_FIRST = [55144522, 79571449, 45778932];
const TRAPS_TO_SET = [44095762, 83555666, 53582587, 97077563, 14087893, 5318639];

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** The tour of the table, before the first move (Next / Back). */
const INTRO = [
  { t: "Welcome to your first duel", x: "You're playing the beginner deck, Harpie Ladies, against Synapse AI. I'll show you the table, then tell you what to tap at every step. You can hide me any time." },
  { t: "Life Points", x: "Both players start with 8000 LP. Bring your opponent's LP to 0 to win. Theirs are at the top, yours at the bottom.", at: () => ["#opLP", "#meLP"] },
  { t: "Your hand", x: "These are your cards. You start with 5 and draw 1 at the start of every turn (the player who goes first doesn't draw on turn 1).", at: () => ["#myHand"] },
  { t: "Monster Zones", x: "Monsters are played here: face-up in Attack Position (upright) to attack, or in Defense Position (sideways) to protect your LP.", at: () => ["#me-m0", "#me-m1", "#me-m2", "#me-m3", "#me-m4"] },
  { t: "Spell & Trap Zones", x: "Spells and Traps go here. Spells can be used on your turn; Traps are Set face-down first and used later, even on your opponent's turn.", at: () => ["#me-s0", "#me-s1", "#me-s2", "#me-s3", "#me-s4"] },
  { t: "Deck, Graveyard and more", x: "Your Deck is where you draw from. Destroyed and used cards go to the Graveyard (GY). The Field Spell has its own zone.", at: () => ["#me-deck", "#me-grave", "#me-field"] },
  { t: "The turn, phase by phase", x: "Draw Phase → Main Phase 1 (play cards) → Battle Phase (attack) → Main Phase 2 → End Phase. The glowing buttons here take you to the next phase.", at: () => ["#phases"] },
  { t: "How to play a card", x: "Cards you can use glow. Tap one to see what you can do with it. Tap any card, even your opponent's, to read it. Let's start!" },
];

export class Coach {
  constructor(S) {
    this.S = S; this.step = 0; this.key = ""; this.hidden = false; this.done = false; this.seen = new Set();
    this.lay = document.createElement("div"); this.lay.id = "tut"; this.lay.setAttribute("aria-live", "polite");
    this.lay.innerHTML = `<div class="tut-dim" hidden></div><div class="tut-ring" hidden></div><div class="tut-ring t2" hidden></div><div class="tut-ring t3" hidden></div><div class="tut-hand" hidden>👆</div>
      <div class="tut-card" role="dialog" aria-label="How to play"><div class="tut-top"><span class="tut-badge">How to play</span><span class="tut-n"></span><button type="button" class="tut-x" data-t="hide" aria-label="Hide the coach">–</button></div>
      <h4></h4><p></p><div class="tut-acts"></div></div>
      <button type="button" class="tut-chip" data-t="show" hidden>🎓 Coach</button>`;
    document.body.append(this.lay);
    this.card = this.lay.querySelector(".tut-card"); this.rings = [...this.lay.querySelectorAll(".tut-ring")]; this.dim = this.lay.querySelector(".tut-dim"); this.hand = this.lay.querySelector(".tut-hand");
    this.lay.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) this.act(b.dataset.t); });
    this.tick = this.tick.bind(this);
    this.iv = setInterval(this.tick, 300);
    addEventListener("resize", this.tick);
  }
  act(t) {
    if (t === "next") { this.step++; this.key = ""; }
    else if (t === "back") { this.step = Math.max(0, this.step - 1); this.key = ""; }
    else if (t === "skip") { this.step = INTRO.length; this.key = ""; }
    else if (t === "hide") { this.hidden = true; this.key = ""; }
    else if (t === "show") { this.hidden = false; this.key = ""; }
    else if (t === "exit") this.stop();
    else if (t === "again" && this.onAgain) { this.stop(); this.onAgain(); }
    this.tick();
  }
  stop() {
    this.done = true; clearInterval(this.iv); removeEventListener("resize", this.tick); this.lay.remove();
    if (this.onStop) this.onStop();
  }
  /** What to say now: { k: key, t: title, x: text, at: [selectors], acts: [[label, action]], dim } */
  decide() {
    const S = this.S, p = S.packet;
    if (!p || document.querySelector("#table").hidden) return { k: "load", t: "Getting the duel ready", x: "Shuffling the decks…" };
    if (p.ended) {
      const won = p.ended.winner === S.team;
      return { k: "end" + won, t: won ? "You won your first duel! 🎉" : "Good duel!", x: won ? "You brought your opponent's LP to 0. You know the basics now: summon, set, attack and respond. Build your own deck in Decks, or duel Synapse AI and friends in the Arena." : "Synapse AI won this time. Every duelist loses while they learn. Try again: play your strongest monsters, Set your Traps, and attack when your monster's ATK is higher.", acts: [["Play the guided duel again", "again"], ["Finish", "exit"]], top: true };
    }
    const mine = p.prompt && p.waitingFor === S.team;
    if (this.step < INTRO.length) {
      if (!mine && this.step === 0) return { k: "wait0", t: "Getting the duel ready", x: "The duel is starting…" };
      const s = INTRO[this.step];
      const acts = [];
      if (this.step > 0) acts.push(["Back", "back"]);
      acts.push([this.step === INTRO.length - 1 ? "Let's play" : "Next", "next"]);
      if (this.step < INTRO.length - 1) acts.push(["Skip the tour", "skip"]);
      return { k: "intro" + this.step, t: s.t, x: s.x, at: s.at ? s.at() : [], acts, dim: true, n: `${this.step + 1} / ${INTRO.length}` };
    }
    if (!mine) {
      const their = p.turnPlayer !== S.team;
      return their ? { k: "opp", t: "Your opponent's turn", x: "Synapse AI is playing. Watch what it does: tap any of its cards to read them. If you can respond (for example with a Trap), you'll be asked." }
        : { k: "busy", t: "The cards are resolving", x: "Effects happen one after another. Your next choice comes up in a moment." };
    }
    const msg = p.prompt.msg, menuOpen = !document.querySelector("#menu").hidden;
    const card = (c) => `.card[data-key="${c.controller}:${c.location}:${c.sequence}"]`;
    const nm = (code) => (S.db && S.db.name(code)) || "this card";
    const inHand = (c) => c.location === C.LOCATION_HAND;
    switch (msg.type) {
      case M.SELECT_IDLECMD: {
        if (menuOpen) return { k: "menu" + document.querySelector("#menu").textContent, t: "Choose what to do", x: menuText(), at: ["#menu"] };
        const act = msg.activates.filter((c) => inHand(c) || c.location === C.LOCATION_SZONE);
        const first = act.find((c) => GOOD_FIRST.includes(Number(c.code)) && !(Number(c.code) === 45778932 && fieldSpellUp(S)));
        if (first) return { k: "a" + first.code, t: `Play ${nm(first.code)}`, x: `${WHY[first.code] || ""} Tap it, then choose Activate.`, at: [card(first)] };
        const sum = msg.summons.filter(inHand).sort((a, b) => atk(S, b.code) - atk(S, a.code))[0];
        if (sum) return { k: "s" + sum.code, t: "Normal Summon a monster", x: `Once per turn you can Normal Summon. ${nm(sum.code)} is your strongest choice now. Tap it, then Normal Summon. (Level 5–6 monsters need 1 Tribute, Level 7+ need 2.)`, at: [card(sum)] };
        const sp = msg.special_summons.find(inHand);
        if (sp) return { k: "sp" + sp.code, t: `Special Summon ${nm(sp.code)}`, x: `${WHY[sp.code] || "This monster can be Special Summoned now."} Special Summons don't use up your Normal Summon. Tap it, then Special Summon.`, at: [card(sp)] };
        const other = act.find((c) => inHand(c) && !TRAPS_TO_SET.includes(Number(c.code)));
        if (other && !this.seen.has("a" + other.code)) return { k: "a" + other.code, t: `You can play ${nm(other.code)}`, x: `${WHY[other.code] || "This card can be activated now."} Tap it, then Activate — or keep it for later.`, at: [card(other)], acts: [["Not now", "seen:a" + other.code]] };
        const trap = msg.spell_sets.find((c) => inHand(c) && TRAPS_TO_SET.includes(Number(c.code)));
        if (trap && !this.seen.has("t" + trap.code)) return { k: "t" + trap.code, t: `Set ${nm(trap.code)}`, x: `${WHY[trap.code] || ""} Traps must be Set face-down first: tap it, then Set. It can be activated from your opponent's turn.`, at: [card(trap)], acts: [["Not now", "seen:t" + trap.code]] };
        const mons = (p.state.teams[S.team].mzone || []).filter((c) => c && !c.hidden && c.position & C.POS_ATTACK).length;
        if (msg.to_bp && mons) return { k: "bp", t: "Time to attack", x: "Go to the Battle Phase: tap BP. Your monsters in Attack Position can attack once each.", at: ['#phases button[data-k="BP"]'] };
        if (msg.to_ep) return { k: "ep", t: "End your turn", x: p.turn === 1 ? "The player who goes first can't attack on turn 1. Tap End Turn to end your turn: then it's your opponent's move." : "You've done what you can this turn. Tap End Turn to end it.", at: ['#phases button[data-k="EP"]'] };
        return { k: "idle", t: "Your move", x: "Tap a glowing card to use it." };
      }
      case M.SELECT_BATTLECMD: {
        if (menuOpen) return { k: "bmenu", t: "Attack!", x: "Choose Attack. If your opponent has no monsters, you attack their Life Points directly.", at: ["#menu"] };
        const a = msg.attacks[0], opMons = (p.state.teams[1 - S.team].mzone || []).some(Boolean);
        if (a) return { k: "atk" + a.code + a.sequence, t: "Attack with a monster", x: opMons ? `Tap ${nm(a.code)}, then Attack, then pick the monster to attack. Attack monsters with lower ATK (or lower DEF if in Defense Position): the loser is destroyed and its owner takes the difference as damage.` : `Your opponent has no monsters: tap ${nm(a.code)}, then Attack to hit their Life Points directly!`, at: [card(a)] };
        return { k: "bend", t: "The battle is over", x: "Every monster that could attack has attacked. Tap M2 to play more cards, or End Turn to finish your turn.", at: ['#phases button[data-k="EP"]', '#phases button[data-k="M2"]'] };
      }
      case M.SELECT_CHAIN: {
        const mf = msg.selects.find((c) => Number(c.code) === 44095762);
        return { k: "chain" + msg.selects.length, t: mf ? "Spring your Trap!" : "Respond or let it go", x: mf ? "Your opponent is attacking: activate Mirror Force to destroy all their Attack Position monsters. Tap it here." : "Something just happened, and you may respond with a card (this is called chaining). Tap a card to activate it, or tap Don't chain.", at: ["#sheet"] };
      }
      case M.SELECT_CARD: case M.SELECT_TRIBUTE: case M.SELECT_SUM: case M.SELECT_UNSELECT_CARD:
        return { k: "pick" + msg.type + (msg.min || ""), t: msg.type === M.SELECT_TRIBUTE ? "Choose Tributes" : "Choose card(s)", x: msg.type === M.SELECT_TRIBUTE ? "Tribute Summons send monsters you control to the Graveyard to Summon a stronger one. Tap the monster(s), then confirm." : "The effect asks you to pick. Tap the card(s), then confirm.", at: ["#sheet"] };
      case M.SELECT_PLACE: case M.SELECT_DISFIELD:
        return { k: "place", t: "Pick a zone", x: "Tap one of the glowing zones to put the card there.", at: [".zone.free"] };
      case M.SELECT_POSITION:
        return { k: "pos", t: "Attack or Defense?", x: "Attack Position (upright) can attack; Defense Position (sideways) protects your LP: if it is attacked, you take no damage.", at: ["#sheet"] };
      case M.SELECT_EFFECTYN: case M.SELECT_YESNO: case M.SELECT_OPTION:
        return { k: "yn" + msg.type, t: "Your choice", x: "A card asks you to decide. Read it, then pick.", at: ["#sheet"] };
      case M.ROCK_PAPER_SCISSORS:
        return { k: "rps", t: "Rock, paper, scissors", x: "The winner decides who goes first.", at: ["#sheet"] };
      default:
        return { k: "other" + msg.type, t: "Your choice", x: "Follow the prompt on screen.", at: ["#sheet"] };
    }
  }
  tick() {
    if (this.done) return;
    let d = this.decide();
    if (!d) return;
    if (d.acts) d.acts = d.acts.map(([l, a]) => [l, a]);
    const chip = this.lay.querySelector(".tut-chip");
    if (this.hidden && !d.k.startsWith("end")) { this.card.hidden = true; chip.hidden = false; this.place([], false); this.key = ""; return; }
    chip.hidden = true; this.card.hidden = false;
    if (d.k !== this.key) {
      this.key = d.k;
      this.card.querySelector("h4").textContent = d.t;
      this.card.querySelector("p").textContent = d.x;
      this.card.querySelector(".tut-n").textContent = d.n || "";
      const acts = [...(d.acts || [])];
      if (!d.k.startsWith("end") && !d.k.startsWith("intro")) acts.push(["Exit the tutorial", "exit"]);
      const box = this.card.querySelector(".tut-acts");
      box.innerHTML = acts.map(([l, a], i) => `<button type="button" class="btn ${i === 0 && (d.k.startsWith("intro") ? l !== "Back" : d.k.startsWith("end")) ? "primary" : "ghost"}" data-t="${esc(a)}">${esc(l)}</button>`).join("");
      box.querySelectorAll("[data-t^='seen:']").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); this.seen.add(b.dataset.t.slice(5)); this.key = ""; this.tick(); }, true));
      this.card.classList.remove("pop"); void this.card.offsetWidth; this.card.classList.add("pop");
    }
    this.place(d.at || [], !!d.dim, d.top);
  }
  /** The rings around what to tap (up to three), the dim around them in the tour, and where the coach's card sits. */
  place(sel, dim, top) {
    const rects = [];
    for (const q of sel) for (const e of document.querySelectorAll(q)) { const r = e.getBoundingClientRect(); if (r.width && r.height && getComputedStyle(e).visibility !== "hidden") rects.push(r); }
    // the tour shows a group (the five zones) as one ring; a live tip points at the first thing to tap
    let rs = rects;
    if (dim && rects.length > 1) { const l = Math.min(...rects.map((r) => r.left)), t = Math.min(...rects.map((r) => r.top)), R = Math.max(...rects.map((r) => r.right)), B = Math.max(...rects.map((r) => r.bottom)); rs = rects.length > 3 ? [{ left: l, top: t, width: R - l, height: B - t, right: R, bottom: B }] : rects; }
    this.rings.forEach((g, i) => {
      const r = rs[i];
      if (!r) { g.hidden = true; return; }
      g.hidden = false; const pad = 6;
      Object.assign(g.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
      g.classList.toggle("dim", !!dim && i === 0);
    });
    this.dim.hidden = !(dim && !rs.length);
    const r0 = rs[0];
    this.hand.hidden = !r0 || dim;
    if (r0 && !dim) Object.assign(this.hand.style, { left: r0.left + r0.width / 2 - 14 + "px", top: Math.min(innerHeight - 40, r0.bottom - 6) + "px" });
    // the card goes where it doesn't cover the target: above it when the target is low, below when it is high
    const H = innerHeight, cy = r0 ? r0.top + r0.height / 2 : H / 2;
    this.card.classList.toggle("up", top || (r0 ? cy > H * .5 : false));
    this.card.classList.toggle("down", !top && !!r0 && cy <= H * .5);
  }
}
function menuText() {
  const t = document.querySelector("#menu").textContent;
  const parts = [];
  if (/Normal Summon/.test(t)) parts.push("Normal Summon: play it face-up in Attack Position (once per turn).");
  if (/Special Summon/.test(t)) parts.push("Special Summon: an extra way to play it, that doesn't use up your Normal Summon.");
  if (/\bSet\b/.test(t)) parts.push("Set: play it face-down (monsters in Defense Position; Traps ready for later).");
  if (/Activate/.test(t)) parts.push("Activate: use its effect now.");
  if (/Attack/.test(t)) parts.push("Attack: battle with this monster.");
  return parts.join(" ") || "Pick what you want to do with this card.";
}
const atk = (S, code) => { const d = S.db && S.db.get(Number(code)); return d ? d.attack || 0 : 0; };
const fieldSpellUp = (S) => { const sz = S.packet.state.teams[S.team].szone || []; return sz.some((c) => c && Number(c.code) === 45778932); };
