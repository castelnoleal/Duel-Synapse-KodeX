// Deck statistics for KodeX and the Duel Arena: exact probabilities, not points.
// Every number here is a real probability or count worked out from the deck list (hypergeometric and multivariate
// hypergeometric draws, no sampling), so a deck is only called consistent when it really opens its plays that often.
// Works offline: it needs only the cards' text and stats.
// This one file is used by the Arena (as a module) and built into KodeX (app/src manifest entry "from").
// Created by Castel Noleal, creator of MEIOCG. A project of Meta Insider OCG since 2023.
const DeckStats = (() => {
  // ---------- exact counting ----------
  const LC = [0];
  const lnFact = (n) => { for (let i = LC.length; i <= n; i++) LC[i] = LC[i - 1] + Math.log(i); return LC[n]; };
  /** C(n, k) */
  const C = (n, k) => (k < 0 || k > n || n < 0 ? 0 : Math.exp(lnFact(n) - lnFact(k) - lnFact(n - k)));
  /** P(exactly k of the K copies in an n-card hand from N cards) */
  const pmf = (N, K, n, k) => (N <= 0 || n > N ? 0 : (C(K, k) * C(N - K, n - k)) / C(N, n));
  /** P(at least k) */
  const atLeast = (N, K, n, k = 1) => { let p = 0; for (let i = k; i <= Math.min(n, K); i++) p += pmf(N, K, n, i); return Math.min(1, Math.max(0, p)); };
  /** The whole distribution 0..n */
  const dist = (N, K, n) => Array.from({ length: n + 1 }, (_, k) => pmf(N, K, n, k));
  /** Multivariate hypergeometric: P(test(counts) is true) for a hand of n from groups of sizes `sizes` (exact). */
  function multi(sizes, n, test) {
    const N = sizes.reduce((a, b) => a + b, 0), tot = C(N, n), k = Array(sizes.length).fill(0);
    if (!tot) return 0;
    let p = 0;
    const go = (i, left, ways) => {
      if (i === sizes.length - 1) { if (left > sizes[i]) return; k[i] = left; if (test(k)) p += ways * C(sizes[i], left); return; }
      for (let x = 0; x <= Math.min(left, sizes[i]); x++) { k[i] = x; go(i + 1, left - x, ways * C(sizes[i], x)); }
    };
    go(0, n, 1);
    return Math.min(1, Math.max(0, p / tot));
  }
  /** The smallest number of copies of a role that reaches the target chance (null if more than `max`). */
  function needFor(N, n, target, have, max = 30) { for (let K = have; K <= Math.min(max, N); K++) if (atLeast(N, K, n) >= target) return K; return null; }

  // ---------- what each card does, from its text ----------
  const RX = {
    search: /add (?:up to \w+ |\w+ )?[^.;]{0,90}? from your (?:main )?deck[^.;]{0,40}? to your hand|add [^.;]{0,90}? from your (?:main )?deck/i,
    deckSS: /special summon [^.;]{0,90}? from your (?:main )?deck/i,
    selfSS: /special summon this card(?: from your (?:hand|gy|graveyard))?|you can special summon this card/i,
    handSS: /special summon [^.;]{0,60}? from your hand/i,
    handtrap: /(?:\(quick effect\)[^.]{0,120}?(?:discard this card|from your hand)|discard this card[^.]{0,60};|(?:during (?:either player's|your opponent's) (?:turn|main phase)|\(quick effect\))[^.]{0,80}?(?:discard this card|(?:send|banish|special summon) this card from your hand))/i,
    negate: /\bnegat/i,
    breakOne: /(?:destroy|banish|return|shuffle|send|take control of|negate the effects of)[^.;]{0,80}?(?:your opponent controls|your opponent's field|on the field|your opponent's [^.;]{0,30}?(?:monsters?|cards?|spells?|traps?))|(?:monsters?|cards?) your opponent controls[^.;]{0,80}?(?:effects are negated|destroy|banish)/i,
    breakAll: /(?:destroy|banish|return|send|shuffle) all (?:cards|monsters|spells|traps|face-up)[^.]{0,40}?(?:your opponent controls|on the field|your opponent's)/i,
    draw: /\bdraw (\d|one|two|three) cards?\b/i,
    gyUse: /(?:in your (?:gy|graveyard)|from your (?:gy|graveyard)|if this card is sent to the (?:gy|graveyard)|while this card is in your (?:gy|graveyard))/i,
    deckUse: /from your (?:main )?deck/i,
    floodgate: /your opponent cannot|neither player can|cannot special summon (?:monsters )?from the extra deck/i,
    protect: /cannot be destroyed|unaffected by|cannot be targeted/i,
    recur: /from your (?:gy|graveyard)[^.]{0,60}?(?:to your hand|special summon)|(?:add|special summon)[^.]{0,60}?from your (?:gy|graveyard)/i,
    burn: /inflict [^.]{0,40}?damage to your opponent/i,
    ssSelfLock: /you cannot special summon[^.]{0,80}?except/i,
  };
  const ROLE_ORDER = ["starter", "extender", "handtrap", "interrupt", "breaker", "draw", "brick", "other"];
  const ROLE_NAME = { starter: "Starters", extender: "Extenders", handtrap: "Hand traps", interrupt: "Interrupts", breaker: "Board breakers", draw: "Draw / dig", brick: "Hard to use alone", other: "Other" };
  /** One role per card (its main job), plus every tag that applies. */
  function rolesOf(c) {
    const t = String(c.desc || ""), tag = {};
    for (const k in RX) tag[k] = RX[k].test(t);
    const mon = c.kind === "monster", ext = !!c.ext;
    tag.handtrap = mon && !ext && tag.handtrap;
    // a Trap or Quick-Play that stops or removes something on the opponent's turn
    tag.interrupt = !mon && (c.kind === "trap" || /quick/i.test(c.sub || "")) && (tag.negate || tag.breakOne || tag.breakAll);
    // board breakers: Spells that remove or stop the opponent's cards, and monsters that clear a whole board
    tag.breaker = !tag.handtrap && !ext && ((c.kind === "spell" && tag.breakOne) || (mon && tag.breakAll));
    tag.starter = !ext && !tag.handtrap && (tag.search || tag.deckSS) && c.kind !== "trap";
    tag.extender = !ext && !tag.starter && !tag.handtrap && (tag.selfSS || tag.handSS);
    const high = mon && !ext && (c.level || 0) >= 5 && !tag.selfSS && !/ritual/i.test(c.sub || "") && !/special summon this card|cannot be normal summoned/i.test(t);
    const noRole = !tag.starter && !tag.extender && !tag.handtrap && !tag.interrupt && !tag.breaker && !tag.draw;
    tag.brick = !ext && (high || (noRole && (/ritual/i.test(c.sub || "") || (c.kind === "trap" && !tag.negate && !tag.breakOne))));
    let role = "other";
    for (const r of ["starter", "handtrap", "breaker", "interrupt", "extender", "draw", "brick"]) if (tag[r]) { role = r; break; }
    return { role, tag };
  }

  // ---------- how each card really opens: its lines and what they need (KodeX 10.5.4) ----------
  // A starter only counts in a hand when what it asks for is there: a card to discard or send, another card to reveal
  // ("K9-66a Jokul" needs another Level 5 monster in hand), a Normal Summon nobody else used, a monster on the field.
  // Lines can also be fed by a search from another card in the same hand. Every number comes from dealing many hands.
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 };
  const RACE_W = ["Beast-Warrior", "Winged Beast", "Sea Serpent", "Divine-Beast", "Spellcaster", "Dinosaur", "Cyberse", "Illusion", "Machine", "Psychic", "Reptile", "Thunder", "Warrior", "Zombie", "Dragon", "Insect", "Beast", "Fairy", "Fiend", "Plant", "Aqua", "Fish", "Pyro", "Rock", "Wyrm"];
  const SUB_W = ["Tuner", "Pendulum", "Ritual", "Normal", "Effect", "Flip", "Gemini", "Spirit", "Union", "Toon"];
  /** What a phrase like '1 non-Aqua "K9" monster' or '1 Level 5 monster' or '1 "Solfachord" card' asks for. */
  function parseFilter(ph, self) {
    ph = String(ph || "");
    const f = { names: [], not: [], level: null, lvOp: "=", attr: null, race: null, kind: null, subs: [], other: /\bother\b/i.test(ph), self };
    for (const m of ph.matchAll(/(non-)?"([^"]{2,60})"/g)) (m[1] ? f.not : f.names).push(m[2].toLowerCase());
    const lv = /level (\d+)(?: or (lower|less|higher|more))?/i.exec(ph); if (lv) { f.level = +lv[1]; f.lvOp = /lower|less/i.test(lv[2] || "") ? "<=" : /higher|more/i.test(lv[2] || "") ? ">=" : "="; }
    const at = /\b(LIGHT|DARK|EARTH|WATER|FIRE|WIND|DIVINE)\b/.exec(ph); if (at && !new RegExp("non-" + at[1]).test(ph)) f.attr = at[1];
    for (const r of RACE_W) { const i = ph.toLowerCase().indexOf(r.toLowerCase()); if (i >= 0) { if (ph.slice(Math.max(0, i - 4), i).toLowerCase() === "non-") f.not.push(r.toLowerCase()); else if (!f.race) f.race = r; } }
    for (const m of ph.matchAll(/non-(LIGHT|DARK|EARTH|WATER|FIRE|WIND|DIVINE|Tuner|Pendulum|Effect|Normal)/g)) f.not.push(m[1].toLowerCase());
    for (const s of SUB_W) { const m = new RegExp("(^|[^-])\\b" + s + "\\b").exec(ph); if (m && !/non$/i.test(ph.slice(0, m.index + m[1].length))) f.subs.push(s.toLowerCase()); }
    f.kind = /spell\/trap|spell or trap/i.test(ph) ? "st" : /\bmonsters?\b/i.test(ph) ? "monster" : /\bspells?\b/i.test(ph) ? "spell" : /\btraps?\b/i.test(ph) ? "trap" : null;
    return f;
  }
  const isNamed = (c, q) => { const n = String(c.name || "").toLowerCase(); return n === q || n.includes(q) || String(c.arch || "").toLowerCase() === q || String(c.desc || "").toLowerCase().includes(`always treated as a "${q}"`); };
  function fits(c, f) {
    if (!c || !f) return false;
    if (f.other && f.self && c.name === f.self) return false;
    if (f.names.length && !f.names.some((q) => isNamed(c, q))) return false;
    const subTxt = (c.sub + " " + c.ext + " " + (c.subs || "")).toLowerCase();
    for (const q of f.not) if (isNamed(c, q) || String(c.race).toLowerCase() === q || String(c.attr).toLowerCase() === q || subTxt.includes(q)) return false;
    if (f.kind === "monster" && c.kind !== "monster") return false;
    if (f.kind === "spell" && c.kind !== "spell") return false;
    if (f.kind === "trap" && c.kind !== "trap") return false;
    if (f.kind === "st" && c.kind === "monster") return false;
    if (f.level != null) { if (c.kind !== "monster") return false; const L = c.level || 0; if (f.lvOp === "=" ? L !== f.level : f.lvOp === "<=" ? L > f.level : L < f.level) return false; }
    if (f.attr && String(c.attr).toUpperCase() !== f.attr) return false;
    if (f.race && String(c.race).toLowerCase() !== f.race.toLowerCase()) return false;
    for (const s of f.subs) if (s !== "effect" && !subTxt.includes(s)) return false;
    return true;
  }
  /** The lines a card can open from the hand. Each: { how, needs:[{any:n}|{hand:filter}|{field:filter}], ns, deck, adds, gives, alone } */
  function linesOf(c) {
    if (c.kind === "trap" || c.ext) return [];
    const t = String(c.desc || "").replace(/\s+/g, " "), self = c.name, out = [];
    const mon = c.kind === "monster";
    if (mon && /\[ ?pendulum effect ?\]/i.test(t)) { /* use the monster text */ }
    const body = mon ? t.replace(/^.*?\[ ?monster effect ?\]/i, "") : t;
    const handTrapLike = /\(quick effect\)[^.]{0,120}?discard this card|during your opponent's (?:turn|main phase)[^.]{0,80}?(?:discard|from your hand)/i.test(body);
    if (mon && handTrapLike && !/add [^.;]{0,80}? from your deck/i.test(body.replace(/\(quick effect\)[^.]*?discard this card[^.]*\./i, ""))) return [];
    const clauses = body.split(/\.\s+(?=[A-Z●"(])|●/).map((x) => x.trim()).filter(Boolean);
    // How this monster gets onto the field from the hand
    const lv = c.level || 0;
    const noNS = /cannot be normal summoned|must (?:first )?be (?:special summoned|ritual summoned)/i.test(body) || /ritual/i.test(c.sub);
    const tributeless = /without tributing/i.test(body) && (/(?:opponent has \d or more cards in their hand|you control no monsters)/i.test(body) || /(?:^|\. )you can normal summon this card without tributing/i.test(body)) && !/if your opponent controls (?:more|a) monsters?[^.]{0,40}without tributing/i.test(body);
    const nsOK = mon && !noNS && (lv <= 4 || tributeless);
    const ss = [];
    for (const cl of clauses) {
      const m = /(.*?)(?:you can )?special summon this card(?: \(from your hand\)| from your hand(?: or (?:gy|graveyard))?)?(?: in (?:attack|defense) position)?(?: by ([^.]+))?/i.exec(cl);
      if (!m || !/special summon this card/i.test(cl) || /if this card is (?:in your (?:gy|graveyard)|banished|sent)/i.test(cl) || /from your (?:gy|graveyard)\b(?! or)/i.test(cl.split(/special summon this card/i)[1] || "") || /during your opponent's|opponent (?:has )?activated|if your opponent (?:special summons|activates)|when (?:your )?opponent/i.test(cl)) continue;
      const needs = [], pre = (m[1] || "") + " " + (m[2] || "");
      if (/if your opponent controls (?:a|more) monsters?/i.test(pre) && !/or if/i.test(pre)) continue; // never true going first
      const ctl = /if you control (?:a|an) ([^,:;]{2,70}?)(?: monster)?[,:]/i.exec(pre); if (ctl && !/no monsters/i.test(ctl[0])) needs.push({ field: parseFilter(ctl[1] + " monster", self) });
      const cost = /(?:send|discard|banish|tribute|reveal|shuffle)(?:ing)? (\d|one|a|two) ([^.;]{0,70}?)(?: from (?:your hand|your hand or field|your hand and\/or field|your hand or gy)| to the (?:gy|graveyard))/i.exec(pre);
      if (cost) { const ph = cost[2]; needs.push(/\bcards?\b/i.test(ph) && !/"/.test(ph) && !/monster|spell|trap/i.test(ph) ? { any: NUM[cost[1].toLowerCase()] || 1 } : { hand: parseFilter(ph, self), n: NUM[cost[1].toLowerCase()] || 1 }); }
      else if (/\btribut(?:e|ing) (?:\d|one|a)\b/i.test(pre)) needs.push({ field: parseFilter("monster", self) });
      ss.push({ needs });
    }
    const reveal = /reveal this card and (\d|one|a) (?:other )?([^.;]{2,80}?) in your hand[^.;]*; special summon both/i.exec(body);
    // Each clause that does something worth starting from
    for (const cl of clauses) {
      const add = /\badd (?:up to )?(\d|one|two|a)? ?([^.;]{0,90}?) from your (?:main )?deck(?: or (?:gy|graveyard))?(?: to your hand)?/i.exec(cl);
      const dss = /special summon (?:up to )?(\d|one|two|a)? ?([^.;]{0,90}?) from your (?:hand or )?(?:main )?deck/i.exec(cl);
      const setD = /set (?:1|one) ([^.;]{0,60}?) (?:directly )?from your deck/i.exec(cl);
      const mill = /send (?:1|one|up to \w+) ([^.;]{0,60}?) from your deck to the (?:gy|graveyard)/i.exec(cl);
      const rit = /ritual summon[^.;]{0,80}?from your (?:hand|deck)/i.test(cl);
      if (!add && !dss && !setD && !mill && !(rit && !mon)) continue;
      if (/if this card is (?:sent to the (?:gy|graveyard)|banished|in your (?:gy|graveyard)|destroyed|tributed|detached|used as)|while this card is in your (?:gy|graveyard)|during the end phase|during your opponent's|(?:your )?opponent (?:has )?activated|if your opponent (?:special summons|activates|controls a)|during (?:the|your) standby phase|when (?:a|your) opponent|you can banish this card from your (?:gy|graveyard)/i.test(cl)) continue;
      if (/\(quick effect\)/i.test(cl) && /discard this card/i.test(cl) && !add) continue;
      const needs = [];
      const pre = cl.split(";")[0];
      const cost = cl.includes(";") ? /(?:discard|send|banish|reveal|shuffle|tribute) (\d|one|a|two) ([^.;]{0,70}?)(?: from (?:your hand|your hand or field|your hand and\/or field|your hand and\/or gy|your hand or gy)| to the (?:gy|graveyard)|$)/i.exec(pre) : null;
      if (cost && !/this card/i.test(cost[0])) { const ph = cost[2]; if (/field|you control/i.test(cost[0]) && /tribute/i.test(cost[0])) needs.push({ field: parseFilter(ph, self) }); else needs.push(/\bcards?\b/i.test(ph) && !/"/.test(ph) && !/monster|spell|trap/i.test(ph) ? { any: NUM[cost[1].toLowerCase()] || 1 } : { hand: parseFilter(ph, self), n: NUM[cost[1].toLowerCase()] || 1 }); }
      else if (/\bdiscard (\d|one|a) (?:other )?cards?\b(?!.{0,8}this)/i.test(cl)) needs.push({ any: 1 });
      else if (/tribute (?:1|one) ([^.;]{0,50}?)(?:;|,)/i.test(pre) && !/from your hand/i.test(pre)) needs.push({ field: parseFilter(/tribute (?:1|one) ([^.;]{0,50}?)(?:;|,)/i.exec(pre)[1], self) });
      const ctl = /^(?:if|while) you control (?:a|an) ([^,:;]{2,70}?)(?: monster)?[,:]/i.exec(cl); if (ctl && !/no monsters/i.test(ctl[0])) needs.push({ field: parseFilter(ctl[1] + " monster", self) });
      const shPh = add ? add[2] : dss ? dss[2] : setD ? setD[1] : mill ? mill[1] : "monster";
      const gives = parseFilter(shPh, self);
      const kindOf = add ? "search" : dss ? "summon" : setD ? "set" : mill ? "mill" : "ritual";
      const base = { how: kindOf, deck: true, adds: !!add, gives: add ? gives : null, monsterFx: mon };
      if (!mon) { out.push({ ...base, needs, ns: false, src: "activate" }); continue; }
      const onSummon = /if this card is (?:normal (?:or special )?|special |flip )?summoned|if this card is normal or special summoned|when this card is normal summoned/i.test(cl);
      const special = /if this card is special summoned/i.test(cl) && !/normal or special/i.test(cl);
      const fromHand = /discard this card|reveal this card|(?:if|while) this card is in your hand|from your hand\)?[;:]|\(from your hand\)/i.test(pre) || /^you can discard this card/i.test(cl);
      if (fromHand && !onSummon) { out.push({ ...base, needs, ns: false, src: "hand" }); continue; }
      // a monster effect used once it is on the field (or when it arrives)
      if (nsOK && !special) out.push({ ...base, needs: [...needs], ns: true, src: "ns", weakNS: lv >= 5 && kindOf !== "summon" && kindOf !== "ritual" });
      for (const w of ss) out.push({ ...base, needs: [...needs, ...w.needs], ns: false, src: "ss" });
      if (reveal) out.push({ ...base, needs: [...needs, { hand: Object.assign(parseFilter(reveal[2], self), { other: true }), n: 1 }], ns: false, src: "reveal" });
    }
    // Bodies without a deck effect: the reveal line itself and free Special Summons still start Xyz/Link plays
    if (mon && reveal && !out.some((l) => l.src === "reveal")) out.push({ how: "reveal", deck: false, adds: false, gives: null, monsterFx: true, needs: [{ hand: Object.assign(parseFilter(reveal[2], self), { other: true }), n: 1 }], ns: false, src: "reveal", body2: true });
    for (const l of out) l.alone = !l.needs.length;
    // how it reaches the field: by Normal Summon (no Tribute needed going first), or by Special Summoning itself from
    // the hand (with what that needs)
    out.nsOK = nsOK; out.ss = ss;
    return out;
  }
  /** Can this monster come out of the hand by itself (no Normal Summon, nothing else needed)? */
  function freeSS(c) {
    if (c.kind !== "monster" || c.ext) return false;
    const t = String(c.desc || "").replace(/^.*?\[ ?monster effect ?\]/i, "");
    return /(?:^|\. )(?:if you control no monsters(?:, or [^,:]+)?[,:] )?you can special summon this card(?: \(from your hand\)| from your hand)?(?:\.|,? in )/i.test(t) && !/if your opponent controls (?:a|more) monsters?[^.]{0,40}special summon this card/i.test(t);
  }
  /** Words for what a line needs ("another Level 5 monster in hand"). */
  function needWords(q) {
    if (q.any) return q.any === 1 ? "1 other card to discard or send" : `${q.any} other cards`;
    const f = q.hand || q.field, bits = [];
    if (f.level != null) bits.push(`Level ${f.level}${f.lvOp === "<=" ? " or lower" : f.lvOp === ">=" ? " or higher" : ""}`);
    if (f.attr) bits.push(f.attr);
    if (f.race) bits.push(f.race);
    if (f.names.length) bits.push(f.names.map((x) => `"${x.replace(/\b\w/g, (m) => m.toUpperCase())}"`).join(" or "));
    bits.push(f.kind === "st" ? "Spell/Trap" : f.kind || "card");
    return (q.hand ? (f.other ? "another " : "a ") : "a ") + bits.join(" ") + (q.hand ? " in hand" : " on your field");
  }
  function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  /**
   * Deal many hands and see which really open. cards: [{ c, n, lines }]. Returns probabilities.
   */
  function dealHands(cards, n, trials = 12000, seed = 20261220) {
    const deck = []; cards.forEach((x, i) => { for (let k = 0; k < x.n; k++) deck.push(i); });
    const N = deck.length, r = rng(seed + n);
    const res = { live: 0, strong: 0, ash: 0, droll: 0, veiler: 0, brick: 0, one: 0, oneHalf: 0, two: 0, nsOnly: 0, lines: 0 };
    const usedBy = new Float64Array(cards.length), liveWhenDrawn = new Float64Array(cards.length), drawn = new Float64Array(cards.length);
    if (N < n) return { ...res, usedBy: [], liveWhenDrawn: [] };
    const hand = new Array(n), pool = deck.slice();
    for (let t = 0; t < trials; t++) {
      for (let i = 0; i < n; i++) { const j = i + Math.floor(r() * (N - i)); const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; hand[i] = pool[i]; }
      const ev = evalHand(cards, hand);
      if (ev.live) res.live++; else if (!ev.body) res.brick++;
      if (ev.indep >= 2) res.strong++;
      if (ev.ash) res.ash++; if (ev.droll) res.droll++; if (ev.veiler) res.veiler++;
      if (ev.best === 1) res.one++; else if (ev.best === 1.5) res.oneHalf++; else if (ev.best === 2) res.two++;
      res.lines += ev.indep;
      const seen = new Set(hand);
      for (const i of seen) { drawn[i]++; if (ev.liveCards.has(i)) liveWhenDrawn[i]++; }
      for (const i of ev.liveCards) usedBy[i]++;
    }
    for (const k in res) res[k] /= trials;
    return { ...res, liveWhenDrawn: Array.from(liveWhenDrawn, (v, i) => (drawn[i] ? v / drawn[i] : null)) };
  }
  /** One hand: which lines are open, and how well the hand stands up to Ash Blossom, Droll & Lock Bird, Veiler. */
  function evalHand(cards, hand) {
    const inHand = hand.map((i) => cards[i]);
    // searches open in this hand feed the others (two passes: a search can open a line that searches again)
    let fed = [];
    const satisfied = (x, idx, l) => {
      let anyLeft = hand.length - 1;
      for (const q of l.needs) {
        if (q.any) { if (anyLeft < q.any) return false; anyLeft -= q.any; continue; }
        if (q.hand) {
          const pos = hand.findIndex((h, k) => k !== idx && fits(cards[h].c, q.hand));
          if (pos >= 0) { anyLeft--; continue; }
          if (fed.some((g) => g.from !== idx && g.ids.some((id) => fits(cards[id].c, q.hand)))) continue;
          return false;
        }
        if (q.field) {
          // another card in this hand must put a fitting monster on the field
          const ok = hand.some((h, k) => k !== idx && (cards[h].body && fits(cards[h].c, q.field))) || fed.some((g) => g.from !== idx && g.ids.some((id) => cards[id].body && fits(cards[id].c, q.field)));
          if (!ok) return false;
        }
      }
      return true;
    };
    let open = [];
    for (let pass = 0; pass < 2; pass++) {
      open = [];
      hand.forEach((h, idx) => {
        if (hand.indexOf(h) !== idx) return;
        for (const l of cards[h].lines) if (satisfied(cards[h], idx, l)) open.push({ h, idx, l });
      });
      fed = open.filter((o) => o.l.adds && o.l.gives).map((o) => ({ from: o.idx, ids: cards[o.h].targets.get(o.l) || [] }));
    }
    // a Level 5+ monster Normal Summoned without Tributing that only searches is one body: it opens nothing unless
    // what it searches can come out too
    open = open.filter((o) => !o.l.weakNS || (cards[o.h].targets.get(o.l) || []).some((id) => cards[id].freeBody));
    // Two bodies on the field start most Xyz and Link plays: one Normal Summon plus monsters that Special Summon
    // themselves from the hand (what they need must be in the hand too)
    {
      const nsCard = hand.findIndex((h) => cards[h].lines.nsOK);
      let ssN = 0, spare = hand.length - (nsCard >= 0 ? 1 : 0);
      hand.forEach((h, k) => {
        if (k === nsCard) return;
        const w = (cards[h].lines.ss || []).find((x) => x.needs.every((q) => q.any && q.any < spare));
        if (w) { ssN++; spare -= 1 + w.needs.reduce((t, q) => t + q.any, 0); }
      });
      if ((nsCard >= 0 ? 1 : 0) + ssN >= 2 && !open.length) open.push({ h: hand[nsCard >= 0 ? nsCard : 0], idx: Math.max(0, nsCard), l: { how: "bodies", needs: [{ any: 1 }], ns: nsCard >= 0, deck: false, adds: false, monsterFx: true, alone: false } });
    }
    const liveCards = new Set(open.map((o) => o.h));
    // independent lines: one per card, and only one of them may use the Normal Summon
    const perCard = new Map();
    for (const o of open) { const p = perCard.get(o.h); if (!p || (p.ns && !o.l.ns) || (p.needs.length > o.l.needs.length)) perCard.set(o.h, o.l); }
    const ls = [...perCard.values()];
    const nonNS = ls.filter((l) => !l.ns).length, withNS = ls.some((l) => l.ns) ? 1 : 0;
    const indep = nonNS + withNS;
    const best = ls.length ? Math.min(...ls.map((l) => (l.alone ? 1 : l.needs.some((q) => q.any) && !l.needs.some((q) => q.hand || q.field) ? 1.5 : 2))) : 0;
    const body = hand.some((h) => cards[h].freeBody);
    return {
      live: indep > 0, indep, best, liveCards, body,
      ash: ls.some((l) => !l.deck) || indep >= 2,
      droll: ls.some((l) => !l.adds) || (indep >= 2 && ls.filter((l) => !l.adds).length >= 1),
      veiler: ls.some((l) => !l.monsterFx || l.src === "hand") || indep >= 2,
    };
  }

  // ---------- the analysis ----------
  /**
   * main/extra: lists of cards (one entry per copy): { id, name, kind: monster|spell|trap, sub, ext, level, atk, def,
   * attr, race, desc, arch }. opts.atkPool: ATK values of every monster in the card database (for "strength").
   * opts.known: (name) => true when a card of that name exists (suggestions only name real cards).
   */
  function analyze(main, extra, opts = {}) {
    const N = main.length, uniq = new Map();
    for (const c of main) { const u = uniq.get(String(c.id)); if (u) u.n++; else uniq.set(String(c.id), { c, n: 1, ...rolesOf(c) }); }
    const cards = [...uniq.values()];
    // the real lines of each card, what they search, and which cards come out by themselves
    for (const x of cards) {
      x.lines = linesOf(x.c); x.targets = new Map(); x.freeBody = freeSS(x.c);
      x.body = x.c.kind === "monster" && !x.c.ext && (x.freeBody || ((x.c.level || 0) <= 4 && !/cannot be normal summoned|ritual/i.test((x.c.desc || "") + " " + x.c.sub)));
      if (x.lines.length && !x.tag.handtrap) { x.tag.starter = true; if (x.role !== "starter" && x.role !== "breaker") x.role = "starter"; }
      else if (x.role === "starter" && !x.lines.length) { x.tag.starter = false; x.role = x.tag.selfSS || x.tag.handSS ? "extender" : "other"; }
    }
    for (const x of cards) for (const l of x.lines) if (l.gives) x.targets.set(l, cards.map((y, i) => (fits(y.c, l.gives) ? i : -1)).filter((i) => i >= 0));
    const sim5 = dealHands(cards, 5, opts.trials || 12000), sim6 = dealHands(cards, 6, opts.trials || 12000);
    const lineCards = cards.map((x, i) => {
      if (!x.lines.length) return null;
      const ok = x.lines.filter((l) => !l.weakNS || (x.targets.get(l) || []).some((id) => cards[id].freeBody));
      const pickL = ok.length ? ok : x.lines;
      const alone = pickL.some((l) => l.alone && !l.weakNS);
      const half = !alone && pickL.some((l) => l.needs.length && l.needs.every((q) => q.any));
      const cls = alone ? "1 card" : half ? "1.5 cards" : "2+ cards";
      const need = alone ? "" : [...new Set(pickL.filter((l) => !l.alone || l.weakNS).flatMap((l) => (l.weakNS && !l.needs.length ? [`a second monster to summon with it (alone it is just one Level ${x.c.level} monster)`] : l.needs.map(needWords))))].slice(0, 3).join("; or ");
      return { id: x.c.id, name: x.c.name, n: x.n, cls, need, ns: pickL.every((l) => l.ns), deck: pickL.every((l) => l.deck), adds: pickL.every((l) => l.adds),
        how: [...new Set(pickL.map((l) => l.how))], live5: sim5.liveWhenDrawn[i], live6: sim6.liveWhenDrawn[i] };
    }).filter(Boolean).sort((a, b) => ({ "1 card": 0, "1.5 cards": 1, "2+ cards": 2 })[a.cls] - ({ "1 card": 0, "1.5 cards": 1, "2+ cards": 2 })[b.cls] || b.n - a.n);
    for (const x of cards) x.role = x.role || "other";
    const count = (f) => cards.reduce((a, x) => a + (f(x) ? x.n : 0), 0);
    const roles = {}; for (const r of ROLE_ORDER) roles[r] = count((x) => x.role === r);
    const tagN = (k) => count((x) => x.tag[k]);
    const S = roles.starter, E = roles.extender, H = roles.handtrap, I = roles.interrupt, B = roles.breaker, Br = roles.brick;
    const go = (n) => {
      // groups: starters, extenders, hand traps + interrupts, bricks, the rest
      const sizes = [S, E, H + I, Br, Math.max(0, N - S - E - H - I - Br)];
      return {
        n,
        starter: atLeast(N, S, n),
        strong: multi(sizes, n, (k) => k[0] >= 2 || (k[0] >= 1 && k[1] >= 1)),
        interact: atLeast(N, H + I, n),
        breaker: atLeast(N, B, n),
        answer: atLeast(N, H + I + B, n),
        brick: multi(sizes, n, (k) => k[0] === 0 && k[1] === 0),
        twoBricks: atLeast(N, Br, n, 2),
        fullCombo: multi(sizes, n, (k) => k[0] >= 1 && k[2] >= 1),
        starters: dist(N, S, n),
        mean: N ? (n * S) / N : 0,
        sd: N > 1 ? Math.sqrt(n * (S / N) * (1 - S / N) * ((N - n) / (N - 1))) : 0,
      };
    };
    const first = go(5), second = go(6);
    // what really opens, from dealt hands (replaces "holds a starter", which counted starters that can't start alone)
    const real = (g, sim) => Object.assign(g, { starter: sim.live, strong: sim.strong, brick: sim.brick, throughAsh: sim.ash, throughDroll: sim.droll, throughVeiler: sim.veiler,
      oneCard: sim.one, oneHalf: sim.oneHalf, twoCard: sim.two, linesAvg: sim.lines, naiveStarter: atLeast(N, S, g.n) });
    real(first, sim5); real(second, sim6);
    first.fullCombo = Math.min(first.starter, first.fullCombo); second.fullCombo = Math.min(second.starter, second.fullCombo);
    const at40 = N > 40 ? atLeast(40, Math.round((S * 40) / N), 5) : null;
    // the cards one by one: how often you see at least one copy in your opening hand
    const perCard = cards.map((x) => ({ id: x.c.id, name: x.c.name, n: x.n, role: x.role, first: atLeast(N, x.n, 5), second: atLeast(N, x.n, 6) }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    // make-up
    const mons = main.filter((c) => c.kind === "monster");
    const by = (list, key) => { const o = {}; for (const c of list) { const k = key(c); if (k !== "" && k != null) o[k] = (o[k] || 0) + 1; } return o; };
    const levels = by(mons.filter((c) => !c.ext), (c) => c.level || 0);
    const atks = mons.filter((c) => c.atk >= 0).map((c) => c.atk).sort((a, b) => a - b);
    const med = (a) => (a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : 0);
    const atkMed = med(atks), atkMean = atks.length ? atks.reduce((a, b) => a + b, 0) / atks.length : 0;
    let strength = null;
    if (opts.atkPool && opts.atkPool.length && atks.length) {
      // where the deck's monsters sit among all monsters (median vs median, and the top of the deck vs everything)
      const pool = opts.atkPool, top = atks.slice(-3), topMean = top.reduce((a, b) => a + b, 0) / top.length;
      const pct = (v) => { let lo = 0, hi = pool.length; while (lo < hi) { const m = (lo + hi) >> 1; if (pool[m] < v) lo = m + 1; else hi = m; } return lo / pool.length; };
      strength = { median: pct(atkMed), top: pct(topMean), topMean };
    }
    const exMake = by(extra, (c) => c.ext || "");
    const kinds = { monster: mons.length, spell: main.filter((c) => c.kind === "spell").length, trap: main.filter((c) => c.kind === "trap").length };
    const archs = Object.entries(by(main, (c) => c.arch || "")).sort((a, b) => b[1] - a[1]);
    const attrs = Object.entries(by(mons, (c) => c.attr || "")).sort((a, b) => b[1] - a[1]);
    const races = Object.entries(by(mons, (c) => c.race || "")).sort((a, b) => b[1] - a[1]);
    // exposure to common answers: how much of the deck each one stops
    const starterCards = cards.filter((x) => x.role === "starter");
    const sOnDeck = starterCards.filter((x) => x.tag.deckUse).reduce((a, x) => a + x.n, 0);
    const ex = {
      deck: S ? sOnDeck / S : 0,                      // Ash Blossom, Droll & Lock Bird
      gy: N ? tagN("gyUse") / N : 0,                  // D.D. Crow, Ghost Belle, Dimension Shifter
      monsterFx: N ? count((x) => x.c.kind === "monster" && !x.tag.handtrap && /you can|\(quick effect\)/i.test(x.c.desc || "")) / N : 0, // Effect Veiler, Infinite Impermanence
      summons: N ? count((x) => x.tag.selfSS || x.tag.handSS || x.tag.deckSS) / N : 0, // Nibiru, Maxx "C"
      spells: N ? kinds.spell / N : 0,
    };
    // ---------- ratings: each one is a probability, so 80 means "8 hands in 10" ----------
    const pc = (v) => Math.round(v * 100);
    const band = (v, cuts, words) => { for (let i = 0; i < cuts.length; i++) if (v >= cuts[i]) return words[i]; return words[words.length - 1]; };
    const rating = [
      { k: "con", label: "Consistency", v: pc(first.starter), word: band(first.starter, [0.9, 0.8, 0.68, 0.55], ["Very consistent", "Consistent", "Average", "Shaky", "Inconsistent"]),
        why: `5-card hands that can really start a line: ${(first.starter * 100).toFixed(1)}% (a starter only counts when what it needs is in the hand or can be searched; holding any starter: ${(first.naiveStarter * 100).toFixed(1)}%)` },
      { k: "pow", label: "Strong openings", v: pc(first.strong), word: band(first.strong, [0.6, 0.45, 0.3], ["High", "Good", "Fair", "Low"]),
        why: `Hands with 2 lines that work separately (only one of them may use the Normal Summon): ${(first.strong * 100).toFixed(1)}%` },
      { k: "res", label: "Through hand traps", v: pc((first.throughAsh + first.throughDroll + first.throughVeiler) / 3), word: band((first.throughAsh + first.throughDroll + first.throughVeiler) / 3, [0.7, 0.55, 0.4], ["Resilient", "Fair", "Fragile", "Very fragile"]),
        why: `Hands that still start after one Ash Blossom: ${pc(first.throughAsh)}%, after Droll & Lock Bird: ${pc(first.throughDroll)}%, after Effect Veiler / Infinite Impermanence: ${pc(first.throughVeiler)}%` },
      { k: "int", label: "Interaction (going second)", v: pc(second.interact), word: band(second.interact, [0.85, 0.7, 0.5], ["High", "Good", "Fair", "Low"]),
        why: `At least 1 of ${H} hand traps / ${I} interrupts in 6 cards: ${(second.interact * 100).toFixed(1)}%` },
      { k: "brk", label: "Board breaking", v: pc(second.breaker), word: band(second.breaker, [0.6, 0.4, 0.2], ["High", "Good", "Fair", "Low"]),
        why: `At least 1 of ${B} board breakers in 6 cards: ${(second.breaker * 100).toFixed(1)}%` },
      { k: "safe", label: "Brick safety", v: pc(1 - first.brick), word: band(1 - first.brick, [0.92, 0.84, 0.72], ["Safe", "Mostly safe", "Risky", "Brick-prone"]),
        why: `5-card hands with no working line and no monster that comes out by itself: ${(first.brick * 100).toFixed(1)}%` },
    ];
    if (strength) rating.push({ k: "atk", label: "Monster strength", v: pc(strength.top), word: band(strength.top, [0.9, 0.7, 0.45], ["Very high", "High", "Average", "Low"]),
      why: `Your 3 strongest main-deck monsters average ${Math.round(strength.topMean)} ATK: higher than ${pc(strength.top)}% of all monsters` });
    // ---------- weaknesses, things to improve, suggestions ----------
    const weak = [], improve = [], suggest = [];
    const has = (name) => main.some((c) => c.name === name) || extra.some((c) => c.name === name);
    const known = (name) => (opts.known ? opts.known(name) : true);
    const exTypes = Object.entries(exMake).sort((a, b) => b[1] - a[1]);
    const dbar = extra.length ? exTypes[0][1] / extra.length : 0;
    ex.dbarrier = dbar; ex.dbarrierType = exTypes.length ? exTypes[0][0] : "";
    if (first.throughAsh < 0.45) weak.push({ k: "ash1", t: "One Ash Blossom stops most hands", d: `Only ${pc(first.throughAsh)}% of hands still start after one Ash Blossom & Joyous Spring: most hands have one line, and it uses the Deck.` });
    if (first.throughDroll < 0.45) weak.push({ k: "droll", t: "Droll & Lock Bird", d: `Only ${pc(first.throughDroll)}% of hands have a line that does not add cards from the Deck.` });
    if (extra.length >= 8 && dbar >= 0.7) weak.push({ k: "dbar", t: "Dimensional Barrier", d: `${pc(dbar)}% of your Extra Deck is ${exTypes[0][0]}: one declaration stops most of your plays.` });
    const twoCard = lineCards.filter((x) => x.cls === "2+ cards").reduce((a, x) => a + x.n, 0);
    if (twoCard >= 6) weak.push({ k: "two", t: "Starters that need a partner", d: `${twoCard} of your starters need a specific second card (${lineCards.filter((x) => x.cls === "2+ cards").slice(0, 3).map((x) => x.name).join(", ")}). Without it they are bricks.` });
    if (S && ex.deck >= 0.6 && first.throughAsh >= 0.45) weak.push({ k: "ash", t: `Ash Blossom & Joyous Spring and Droll & Lock Bird`, d: `${pc(ex.deck)}% of your starters use the Deck. Play more than one starter per hand when you can, or a way through (Called by the Grave, Crossout Designator).` });
    if (ex.gy >= 0.3) weak.push({ k: "gy", t: "GY hate (D.D. Crow, Ghost Belle & Haunted Mansion, Dimension Shifter)", d: `${pc(ex.gy)}% of the deck has effects that use the GY.` });
    if (ex.summons >= 0.35) weak.push({ k: "ss", t: `Maxx "C" and Nibiru, the Primal Being`, d: `${pc(ex.summons)}% of the deck Special Summons; long combos give them value.` });
    if (ex.monsterFx >= 0.45) weak.push({ k: "veil", t: "Effect Veiler and Infinite Impermanence", d: `${pc(ex.monsterFx)}% of the deck are monsters that need their effects.` });
    if (second.interact < 0.6) weak.push({ k: "slow", t: "Going second", d: `Only ${pc(second.interact)}% of 6-card hands hold a hand trap or interrupt.` });
    if (kinds.trap / Math.max(1, N) > 0.3) weak.push({ k: "trap", t: "Slow starts", d: `${kinds.trap} Traps (${pc(kinds.trap / N)}% of the deck) can't be used the turn you draw them.` });
    if (Br >= 4) weak.push({ k: "brick", t: "Bricks", d: `${Br} cards are hard to use alone; ${(first.twoBricks * 100).toFixed(1)}% of hands open 2 or more of them.` });
    if (N > 40) improve.push({ t: `Go down to 40 cards`, d: `At 40 cards (same share of starters) you open one ${pc(at40)}% of the time instead of ${pc(first.starter)}%.` });
    for (const [target, label] of [[0.85, "85%"], [0.9, "90%"]]) {
      if (first.starter < target) { const need = needFor(N, 5, target, S); if (need != null) { improve.push({ t: `Starters: ${S} → ${need}`, d: `${need - S} more starter${need - S === 1 ? "" : "s"} raise your chance to open one to ${label} or more.` }); break; } }
    }
    if (H + I < 9) { const need = needFor(N, 6, 0.85, H + I); if (need != null && need > H + I) improve.push({ t: `Hand traps / interrupts: ${H + I} → ${need}`, d: `For 85% of 6-card hands to hold one.` }); }
    if (extra.length < 15) improve.push({ t: `Extra Deck: ${extra.length}/15`, d: `${15 - extra.length} free slot${15 - extra.length === 1 ? "" : "s"} for more options or answers.` });
    const pick = (names, n) => names.filter((x) => !has(x) && known(x)).slice(0, n);
    if (H + I < 9) for (const x of pick(["Ash Blossom & Joyous Spring", 'Maxx "C"', "Infinite Impermanence", "Effect Veiler", "Ghost Belle & Haunted Mansion", "Nibiru, the Primal Being", "Droll & Lock Bird", "Ghost Ogre & Snow Rabbit"], 4)) suggest.push({ t: x, d: "Hand trap: interaction on the opponent's turn, from your hand." });
    if (second.breaker < 0.4) for (const x of pick(["Forbidden Droplet", "Triple Tactics Talent", "Evenly Matched", "Dark Ruler No More", "Harpie's Feather Duster", "Lightning Storm", "Kaiju Slumber"], 3)) suggest.push({ t: x, d: "Board breaker for going second." });
    if (S && ex.deck >= 0.6) for (const x of pick(["Called by the Grave", "Crossout Designator"], 1)) suggest.push({ t: x, d: "Gets your starter through a hand trap." });
    if (first.starter < 0.84 && tagN("draw") < 3) for (const x of pick(["Pot of Prosperity", "Pot of Extravagance", "Pot of Desires", "Upstart Goblin"], 1)) suggest.push({ t: x, d: "Digs for your starters." });
    return {
      N, extraN: extra.length, roles, ROLE_ORDER, ROLE_NAME, cards: cards.map((x) => ({ id: x.c.id, name: x.c.name, n: x.n, role: x.role, tag: x.tag })),
      first, second, at40, perCard, kinds, levels, atks, atkMed, atkMean, strength, exMake, archs, attrs, races, exposure: ex,
      rating, weak, improve, suggest, lineCards, sim: { first: sim5, second: sim6 },
      // real-time "what if": the chance with a different number of starters or a different deck size
      whatIf: (starters, size, hand = 5) => atLeast(size, Math.min(size, starters), hand),
      seeBy: (copies, turns, goingFirst = true) => Array.from({ length: turns }, (_, t) => atLeast(N, copies, Math.min(N, (goingFirst ? 5 : 6) + t))),
    };
  }

  // ---------- turning card data into the shape analyze() reads ----------
  /** KodeX card objects (type and race as text). */
  function fromKodex(c) {
    const t = String(c.type || ""), r = String(c.race || "");
    const kind = /spell/i.test(t) ? "spell" : /trap/i.test(t) ? "trap" : "monster";
    const ext = /link/i.test(t) ? "Link" : /xyz/i.test(t) ? "Xyz" : /synchro/i.test(t) ? "Synchro" : /fusion/i.test(t) ? "Fusion" : "";
    return { id: String(c.id), name: c.name || "", kind, sub: kind === "monster" ? (/ritual/i.test(t) ? "Ritual" : /normal/i.test(t) ? "Normal" : "") : r, ext,
      level: Number(c.lv || c.rk || c.lk || c.level || 0) || 0, atk: c.atk == null ? -1 : Number(c.atk), def: c.def == null ? -1 : Number(c.def),
      attr: c.attr || c.attribute || "", race: kind === "monster" ? r : "", desc: c.desc || "", arch: c.arch || c.archetype || "", subs: t };
  }
  /** Arena engine records (type, attribute and race as bit flags). */
  function fromEngine(c, K) {
    const T = K.TYPE, ty = c.type || 0;
    const kind = ty & T.SPELL ? "spell" : ty & T.TRAP ? "trap" : "monster";
    const ext = ty & T.LINK ? "Link" : ty & T.XYZ ? "Xyz" : ty & T.SYNCHRO ? "Synchro" : ty & T.FUSION ? "Fusion" : "";
    const sub = kind === "monster" ? (ty & T.RITUAL ? "Ritual" : ty & T.NORMAL ? "Normal" : "")
      : ty & T.QUICKPLAY ? "Quick-Play" : ty & T.CONTINUOUS ? "Continuous" : ty & T.FIELD ? "Field" : ty & T.EQUIP ? "Equip" : ty & T.COUNTER ? "Counter" : ty & T.RITUAL ? "Ritual" : "Normal";
    const attr = (K.ATTRIBUTES.find((a) => a[0] === c.attribute) || [0, ""])[1];
    let race = ""; for (let i = 0; i < K.RACES.length; i++) if ((c.race || 0) & (2 ** i)) { race = K.RACES[i]; break; }
    return { id: String(c.code), name: c.name || "", kind, sub, ext, level: (c.level || 0) & 0xff, atk: c.atk == null ? -1 : c.atk, def: c.def == null ? -1 : c.def,
      attr: attr ? attr[0] + attr.slice(1).toLowerCase() : "", race: kind === "monster" ? race : "", desc: c.desc || "", arch: "",
      subs: [ty & T.TUNER ? "Tuner" : "", ty & T.PENDULUM ? "Pendulum" : "", ty & T.FLIP ? "Flip" : "", ty & T.EFFECT ? "Effect" : ""].join(" ") };
  }

  // ---------- matchups against the decks topping tournaments now (live/meta.json, rebuilt every day) ----------
  const HT = {
    ash: ["Ash Blossom & Joyous Spring"],
    droll: ["Droll & Lock Bird"],
    veiler: ["Effect Veiler", "Infinite Impermanence", "Ghost Ogre & Snow Rabbit"],
    gy: ["Ghost Belle & Haunted Mansion", "D.D. Crow", "Dimension Shifter", "Bystial Magnamhut", "Bystial Saronir", "Bystial Druiswurm", "Called by the Grave", "Crossout Designator"],
    summons: ['Maxx "C"', "Nibiru, the Primal Being", "Mulcharmy Fuwalos", "Mulcharmy Purulia", "Mulcharmy Meowls"],
    dbarrier: ["Dimensional Barrier"],
    breaker: ["Forbidden Droplet", "Evenly Matched", "Dark Ruler No More", "Triple Tactics Talent", "Harpie's Feather Duster", "Lightning Storm", "Kaiju Slumber", "Raigeki", "Super Polymerization"],
  };
  /** The few numbers a matchup needs, from an analysis and the Main Deck's card names. */
  function traits(A, names) {
    const hand = {};
    for (const k in HT) hand[k] = names.filter((n) => HT[k].includes(n)).length;
    const ex = A.exposure || {};
    const r = (v) => Math.round((v || 0) * 1000) / 1000;
    return { n: A.N, starter: r(A.first.starter), strong: r(A.first.strong), throughAsh: r(A.first.throughAsh), throughDroll: r(A.first.throughDroll), throughVeiler: r(A.first.throughVeiler),
      interact: r(A.second.interact), breaker: r(A.second.breaker), gy: r(ex.gy), deck: r(ex.deck), summons: r(ex.summons), monsterFx: r(ex.monsterFx), dbarrier: r(ex.dbarrier), hand };
  }
  /**
   * How a deck fares against one meta deck: 50 is even. Built from the two lists: who opens more often, who
   * stands up to hand traps better, and how well each side's hand traps hit what the other side relies on.
   */
  function matchup(me, opp) {
    const draw6 = (k, n) => (k > 0 ? atLeast(n || 40, k, 6) : 0), draw5 = (k, n) => (k > 0 ? atLeast(n || 40, k, 5) : 0);
    const hits = (a, d, dn, an) => {
      // what a's hand traps do to d (a going second draws 6; going first 5: average)
      const g = (k) => (draw6(k, an) + draw5(k, an)) / 2;
      return [
        ["Ash Blossom", g(a.hand.ash) * d.deck * (1 - d.throughAsh)],
        ["Droll & Lock Bird", g(a.hand.droll) * (1 - d.throughDroll)],
        ["Veiler / Impermanence", g(a.hand.veiler) * d.monsterFx * (1 - d.throughVeiler) * 1.4],
        ["GY hate", g(a.hand.gy) * d.gy * 0.9],
        ['Maxx "C" / Nibiru', g(a.hand.summons) * d.summons * 0.9],
        ["Dimensional Barrier", g(a.hand.dbarrier) * d.dbarrier],
        ["Board breakers", g(a.hand.breaker) * 0.35],
      ];
    };
    const mine = hits(me, opp, opp.n, me.n), theirs = hits(opp, me, me.n, opp.n);
    const sum = (l) => l.reduce((t, x) => t + x[1], 0);
    const parts = [
      ["Opens more often", (me.starter - opp.starter) * 45],
      ["Two-line hands", (me.strong - opp.strong) * 20],
      ["Plays through hand traps", ((me.throughAsh + me.throughDroll + me.throughVeiler) - (opp.throughAsh + opp.throughDroll + opp.throughVeiler)) / 3 * 30],
      ["Your hand traps hit them", sum(mine) * 22],
      ["Their hand traps hit you", -sum(theirs) * 22],
      ["Going second", (me.interact - opp.interact) * 8 + (me.breaker - opp.breaker) * 8],
    ];
    const score = Math.max(15, Math.min(85, Math.round(50 + parts.reduce((t, p) => t + p[1], 0))));
    const why = parts.filter((p) => Math.abs(p[1]) >= 1.5).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map((p) => ({ t: p[0], v: Math.round(p[1]) }));
    const best = mine.filter((x) => x[1] > 0.05).sort((a, b) => b[1] - a[1])[0], worst = theirs.filter((x) => x[1] > 0.05).sort((a, b) => b[1] - a[1])[0];
    return { score, word: score >= 56 ? "Favorable" : score <= 44 ? "Unfavorable" : "Even", why, yourBest: best ? best[0] : "", theirBest: worst ? worst[0] : "" };
  }

  return { analyze, fromKodex, fromEngine, atLeast, dist, multi, needFor, rolesOf, linesOf, parseFilter, fits, traits, matchup, HT, ROLE_ORDER, ROLE_NAME };
})();
export default DeckStats;
