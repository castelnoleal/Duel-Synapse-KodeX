// Exact combos (KodeX 10.5.4): a person plays a whole turn, choosing at random at every prompt (which card to search,
// what to discard, options, zones, positions). On the same dealt hand Synapse AI with the learned book must give the
// very same answers, every one of them. The turn is also learned from the duel's replay file, the same way.
// usage: node tests/duel/ai-exact.mjs <CardScripts dir> [cases]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OcgCore } from "../../duel/engine/core.js";
import { CardDB, ScriptStore } from "../../duel/engine/data.js";
import { DuelHost } from "../../duel/engine/host.js";
import { botAnswer } from "../../duel/engine/bot.js";
import { observe } from "../../duel/engine/smart.js";
import { Book, Recorder, stepOf, decodeResponse } from "../../duel/engine/learn.js";
import { readReplay } from "../../duel/engine/replayfile.js";
import { MSG } from "../../duel/engine/constants.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scriptsDir = process.argv[2], CASES = Number(process.argv[3] || 5);
const db = new CardDB(JSON.parse(fs.readFileSync(path.join(root, "duel/data/cards.json"))), JSON.parse(fs.readFileSync(path.join(root, "duel/data/strings.json"))));
const index = JSON.parse(fs.readFileSync(path.join(root, "duel/data/scripts.json")));
const scripts = new ScriptStore(index, async (p) => { try { return fs.readFileSync(path.join(scriptsDir, p), "utf8"); } catch { return null; } });
const core = await OcgCore.load(fs.readFileSync(path.join(root, "duel/engine/ocgcore.wasm")));
// a deck with searches, options and choices: Dark Magician, Blue-Eyes and staples
const deck = { main: [46986414, 46986414, 89631139, 89631139, 12580477, 5318639, 83764718, 14558127, 14558127, 44095762, 26202165, 53129443,
  70781052, 91152256, 6368038, 40640057, 54652250, 31560081, 72302403, 4206964, 97077563, 24094653, 24094653, 70781052,
  91152256, 6368038, 40640057, 54652250, 31560081, 4206964, 97077563, 26202165, 46986414, 89631139, 5318639, 44095762,
  14558127, 53129443, 12580477, 83764718], extra: [11901678, 66889139, 1861629, 84013237, 44508094] };
await scripts.preload([...deck.main, ...deck.extra]);
const fail = (m) => { console.error("FAIL:", m); process.exit(1); };
const key = (msg, ans) => JSON.stringify(stepOf(msg, ans));

/** Turn 1 for seat 0 with `chooser`; every answer seat 0 gives in that turn, the recorder rows and the replay. */
function turnOne(seed, chooser, decks) {
  const view = [null, null], rec = new Recorder(), mem = {};
  const host = new DuelHost({ core, db, scripts, decks, names: ["P", "Q"], seed, options: { noShuffle: true },
    emit: (v, p) => { if (v < 2) { view[v] = p; if (v === 0) { rec.observe(0, p); observe(p, mem); } } } });
  host.start();
  const answers = [];
  for (let steps = 0; steps < 3000 && !host.ended && host.turn <= 1; steps++) {
    const { player, msg } = host.pending;
    const ans = player === 0 ? chooser(msg, { view: view[0], mem }) : botAnswer(msg, { mode: "passive", db });
    if (player === 0 && host.turn === 1) { answers.push(key(msg, ans)); rec.answer(0, msg, ans, host.pending.hint); }
    const err = host.respond(player, ans); if (err) throw new Error(err + " for message " + msg.type);
  }
  const replay = host.replayFile();
  host.destroy();
  return { answers, rows: rec.flush(), replay };
}
/** Learn a turn from a replay file, as the Arena does when a replay is opened. */
function learnFromReplay(bytes) {
  const r = readReplay(bytes), rec = new Recorder();
  const h = new DuelHost({ core, db, scripts, decks: r.decks.map((d) => ({ main: d.main, extra: d.extra })), names: r.names, options: { replay: r },
    emit: (v, p) => { if (v === 3 && p && p.state) { rec.observe(0, p); rec.observe(1, p); } } });
  h.start();
  let i = 0;
  while (h.pending && !h.ended && i < r.responses.length) { const pend = h.pending, b = r.responses[i++]; const ans = decodeResponse(pend.msg, b); if (ans && pend.player < 2) rec.answer(pend.player, pend.msg, ans, pend.hint); h.respondRaw(b); }
  h.destroy();
  return rec.flush();
}

let tested = 0, fromReplay = 0;
for (let i = 1; i <= 60 && tested < CASES; i++) {
  const seed = [BigInt(i * 11 + 3), 3n, 5n, 7n];
  let q = i * 197; const qr = () => { q = (q * 1103515245 + 12345) & 0x7fffffff; return q / 0x7fffffff; };
  const main = [...deck.main]; for (let k = main.length - 1; k > 0; k--) { const j = Math.floor(qr() * (k + 1)); [main[k], main[j]] = [main[j], main[k]]; }
  const decks = [{ main, extra: deck.extra }, { main: [...main].reverse(), extra: deck.extra }];
  // the person: random legal plays (up to 7) and random answers to every question
  let made = 0, r = i * 991;
  const prnd = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  const person = turnOne(seed, (msg) => {
    if (msg.type === MSG.SELECT_IDLECMD && made < 7) {
      const opts = [];
      [[1, msg.special_summons], [0, msg.summons], [5, msg.activates], [4, msg.spell_sets], [3, msg.monster_sets]].forEach(([action, arr]) => arr.forEach((_, index) => opts.push({ t: msg.type, action, index })));
      if (opts.length) { made++; return opts[Math.floor(prnd() * opts.length)]; }
    }
    return botAnswer(msg, { mode: "random", db, rnd: prnd });
  }, decks);
  const plays = person.answers.filter((a) => /"k":"[ASPMT]/.test(a)).length;
  if (plays < 3) continue;
  for (const [label, rows] of [["the duel", person.rows], ["its replay", learnFromReplay(person.replay)]]) {
    const book = new Book().mergeRows(rows);
    if (!Object.keys(book.scripts).length) fail(`no exact turn was remembered from ${label} (seed ${i})`);
    if (!Object.values(book.scripts).every((o) => o.h && o.h.length >= 5)) fail(`the remembered turn from ${label} lost its opening hand (seed ${i})`);
    const ai = turnOne(seed, (msg, ctx) => botAnswer(msg, { mode: "smart", db, view: ctx.view, mem: ctx.mem, book }), decks);
    const n = person.answers.length, same = ai.answers.slice(0, n).filter((a, k) => a === person.answers[k]).length;
    console.log(`seed ${i} (${label}): ${n} answers, ${plays} plays — AI gave ${same}/${n} the same`);
    if (same !== n) {
      const k = ai.answers.findIndex((a, j) => a !== person.answers[j]);
      fail(`AI did not replay the turn exactly for seed ${i} from ${label}: answer ${k + 1} was ${ai.answers[k]} instead of ${person.answers[k]}`);
    }
    if (label === "its replay") fromReplay++;
  }
  tested++;
}
if (tested < Math.min(3, CASES)) fail(`only ${tested} person turns with 3+ plays found`);
// storage keeps the exact turns
const b = new Book(); b.addScript("A1.0>P2>S3", [{ t: 11, k: "A1.0" }, { t: 15, c: ["2@2"] }], 1);
const back = new Book().mergeRows(b.rows());
if (!back.scripts["A1.0>P2>S3"] || back.scripts["A1.0>P2>S3"].s.length !== 2) fail("exact turns lost in rows()/mergeRows()");
if (!new Book(JSON.parse(JSON.stringify(b.toJSON()))).scripts["A1.0>P2>S3"]) fail("exact turns lost when saved");
console.log(`OK exact combos: ${tested} turns replayed answer for answer (${fromReplay} learned from replay files)`);
