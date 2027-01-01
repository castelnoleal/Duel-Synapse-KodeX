#!/usr/bin/env node
// KodeX Guardian: finds damaged KodeX files and puts back their last healthy version from Git history.
//   node scripts/guardian.mjs check             list problems (exit 1 if there are any)
//   node scripts/guardian.mjs repair            restore damaged files in the working tree (the workflow commits them)
//   node scripts/guardian.mjs live <base-url>   check that the live site answers and serves the files of this checkout
// "--report file.json" also writes the result as JSON. Guide: GUARDIAN.md
//
// Only files that are provably broken (missing, emptied, unreadable, code that doesn't parse, a script from an
// unknown host) are restored. A change that works is never undone: it may be a real update.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";

const git = (...a) => execFileSync("git", a, { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const parse = (buf) => JSON.parse(buf.toString("utf8"));

// Hosts a page may load scripts, frames or forms from. Add a host here in the same pull request that starts using it.
export const SCRIPT_HOSTS = new Set(["kodex.meiocg.org", "meiocg.org", "www.meiocg.org", "cdn.jsdelivr.net", "docs.google.com"]);

function checkJs(code, name) {
  if (/^\s*(?:import\b(?!\s*\()|export\b)/m.test(code)) {
    const f = path.join(os.tmpdir(), `guardian-${process.pid}-${crypto.randomUUID()}.mjs`);
    fs.writeFileSync(f, code);
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    fs.rmSync(f, { force: true });
    need(r.status === 0, `${name}: the code does not parse`);
  } else {
    try { new vm.Script(code, { filename: name }); } catch (e) { throw new Error(`${name}: ${e.message}`); }
  }
}
const js = (min = 50) => (buf, name) => { need(buf.length >= min, "emptied or cut short"); checkJs(buf.toString("utf8"), name); };

/** A page: long enough, complete, still ours, its scripts parse, and nothing loads from an unknown host. */
const html = (min, marker) => (buf, name) => {
  const s = buf.toString("utf8");
  need(buf.length >= min, `only ${buf.length} bytes (expected at least ${min})`);
  need(/<\/html>\s*$/i.test(s), "the page is cut short");
  need(s.includes(marker), `"${marker}" is gone from the page`);
  for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(m[1]) || !m[2].trim()) continue;
    const type = (/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1]) || [])[1] || "";
    if (!type || /javascript|module/i.test(type)) checkJs(m[2], `${name} <script>`);
  }
  for (const m of s.matchAll(/<(?:script|iframe|embed|form|base)\b[^>]*?\s(?:src|action|href)\s*=\s*["']?\s*((?:https?:)?\/\/[^"'\s>]+)/gi)) {
    let host = ""; try { host = new URL(m[1], "https://kodex.meiocg.org").hostname; } catch { /* template text */ }
    need(!host || SCRIPT_HOSTS.has(host), `loads from an unknown host: ${host}`);
  }
  need(!/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*url\s*=\s*["']?\s*(?:https?:)?\/\/(?!(?:[a-z]+\.)?meiocg\.org)/i.test(s), "redirects to another site");
};
const list = (min) => (buf) => { const j = parse(buf); need(Array.isArray(j) && j.length >= min, `fewer than ${min} entries`); };
const obj = (test, msg) => (buf) => { const j = parse(buf); need(j && typeof j === "object" && test(j), msg); };
const size = (o) => Object.keys(o || {}).length;
const cardFile = (buf) => { const j = parse(buf); need(j && typeof j === "object", "not a ruling record"); };

/** Every guarded file and what "healthy" means for it. */
export const RULES = {
  "index.html": html(15000, "Duel Synapse KodeX"),
  "home.html": html(15000, "Duel Synapse KodeX"),
  "deck.html": html(5000, "KodeX"),
  "players.html": html(12000, "MEIOCG Players"),
  "license.html": html(3000, "Duel Synapse: KodeX"),
  "privacy-policy.html": html(3000, "Duel Synapse: KodeX"),
  "control/index.html": html(40000, "KodeX Control"),
  "app/index.html": html(500000, "Duel Synapse: KodeX"),
  "duel/index.html": html(18000, "Duel Synapse"),
  "duel/source.html": html(2000, "Duel Synapse"),
  "sw.js": js(500), "app/sw.js": js(200),
  "server/worker.js": js(6000), "server/duel-room.js": js(1500), "server/playbook.js": js(1500),
  "server/players.js": js(1500), "server/translate.js": js(3000), "server/names.js": js(200000), "server/lens.js": js(1500), "server/translation-worker.js": js(3000),
  "price-relay/worker.js": js(200),
  "wrangler.json": obj((j) => j.name === "duel-synapse-kodex" && j.main === "server/worker.js" && size(j.durable_objects) && j.ai?.binding === "AI" && Array.isArray(j.migrations), "the Worker settings are damaged"),
  "CNAME": (buf) => need(buf.toString("utf8").trim() === "kodex.meiocg.org", "the site's address was changed"),
  "meiocglogo.png": (buf) => need(buf.length > 1000 && buf.subarray(1, 4).toString() === "PNG", "not a picture"),
  "duel/engine/ocgcore.wasm": (buf) => { need(buf.length > 100000, "emptied or cut short"); need(WebAssembly.validate(buf), "the rules engine is damaged"); },
  "indexes/search.json": list(10000),
  "data/cards.min.json": list(10000),
  "data/cards.json": list(10000),
  "scan/cards.json": list(10000),
  "scan/art.json": obj((j) => j.count >= 10000 && Array.isArray(j.ids) && j.ids.length === j.count, "the scanner index is damaged"),
  "data/rulings/card-name-index.json": obj((j) => size(j) >= 5000, "the rulings index lost its cards"),
  "duel/data/cards.json": obj((j) => size(j.cards) >= 10000, "the Arena lost its cards"),
  "duel/data/scripts.json": obj((j) => /^[0-9a-f]{40}$/.test(j.commit) && j.repo === "ProjectIgnis/CardScripts" && j.official?.length >= 10000, "the Arena's script list is damaged"),
  "duel/data/strings.json": obj((j) => size(j.system) >= 100, "the Arena's texts are damaged"),
  "live/kodex-live.json": obj((j) => j.v === 1 && ["news", "ads", "promos", "skins", "drop", "revoked"].every((k) => Array.isArray(j[k])), "the live list is damaged"),
  "live/meta.json": obj((j) => j.v === 1 && size(j.formats), "the tournament list is damaged"),
  "app/premium-codes.json": obj((j) => typeof j.pub === "string" && j.pub.length > 80 && Array.isArray(j.promos) && Array.isArray(j.skins) && Array.isArray(j.revoked), "the Premium settings are damaged"),
};

const tracked = () => git("ls-files", "-z").toString().split("\0").filter(Boolean);
const RULINGS = "data/rulings/cards/";

/** The rule for a path: the named ones, the Arena's own code, rulings, and the newest app builds. */
function ruleFor(p) {
  if (RULES[p]) return RULES[p];
  if (/^duel\/(?:engine\/)?[a-z0-9-]+\.js$/.test(p)) return js(50);
  if (p.startsWith(RULINGS) && p.endsWith(".json")) return cardFile;
  const app = /^app\/Kodex_Mei_(?:Production|Premium)_v\d+\.html$/.test(p);
  return app ? html(500000, "Duel Synapse: KodeX") : null;
}

/** Files deleted from Git that should still be there: Arena modules something imports, and rulings deleted in bulk. */
function missing(files) {
  const have = new Set(files), out = new Map();
  for (const p of Object.keys(RULES)) if (!fs.existsSync(p)) out.set(p, "the file is missing");
  for (const p of files) {
    if (!/^(?:duel\/(?:engine\/)?|server\/)[a-z0-9-]+\.js$/.test(p) || !fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, "utf8").matchAll(/^\s*(?:import|export)\b[^'"\n]*?(?:from\s*)?["'](\.{1,2}\/[^"'?]+\.js)["']/gm)) {
      const t = path.posix.join(path.posix.dirname(p), m[1]);
      if (!fs.existsSync(t)) out.set(t, `missing, but ${p} needs it`);
    }
  }
  // The rulings sync never removes cards in bulk: a commit that deletes over 50 of them is damage.
  let sha = "", batch = [];
  const flush = () => { const gone = batch.filter((p) => !have.has(p)); if (batch.length > 50) gone.forEach((p) => out.set(p, `deleted in bulk by ${sha.slice(0, 8)}`)); batch = []; };
  for (const line of git("log", "-n", "300", "--no-renames", "--diff-filter=D", "--name-only", "--format=@%H", "--", RULINGS).toString().split("\n")) {
    if (line.startsWith("@")) { flush(); sha = line.slice(1); } else if (line) batch.push(line);
  }
  flush();
  return out;
}

export function check() {
  const files = tracked(), bad = missing(files);
  const newest = {};
  for (const p of files) { const m = /^app\/Kodex_Mei_(Production|Premium)_v(\d+)\.html$/.exec(p); if (m && !(Number(newest[m[1]]?.v) > Number(m[2]))) newest[m[1]] = { v: m[2], p }; }
  const builds = new Set(Object.values(newest).map((x) => x.p));
  for (const p of files) {
    if (bad.has(p)) continue;
    if (p.startsWith("app/Kodex_Mei_") && !builds.has(p)) continue;
    const rule = ruleFor(p);
    if (!rule) continue;
    if (!fs.existsSync(p)) { bad.set(p, "the file is missing"); continue; }
    try { rule(fs.readFileSync(p), p); } catch (e) { bad.set(p, e.message.slice(0, 200)); }
  }
  return [...bad].map(([file, problem]) => ({ file, problem }));
}

/** The newest version in history that passes the file's own rule. */
function lastHealthy(p) {
  const rule = ruleFor(p);
  if (!rule) return null;
  for (const sha of git("log", "-n", "200", "--format=%H", "--", p).toString().split("\n").filter(Boolean)) {
    for (const ref of [sha, `${sha}^`]) {
      let buf; try { buf = git("show", `${ref}:${p}`); } catch { continue; }
      try { rule(buf, p); return { sha: git("rev-parse", ref).toString().trim(), buf }; } catch { /* damaged there too */ }
    }
  }
  return null;
}

export function repair() {
  const found = check(), restored = [], failed = [];
  for (const b of found) {
    const good = lastHealthy(b.file);
    if (!good) { failed.push(b); continue; }
    fs.mkdirSync(path.dirname(b.file), { recursive: true });
    fs.writeFileSync(b.file, good.buf);
    restored.push({ ...b, from: good.sha });
  }
  // Phones keep the Arena's files until its version changes: a new version makes them fetch the repaired ones.
  if (restored.some((r) => r.file.startsWith("duel/"))) {
    const s = fs.readFileSync("duel/sw.js", "utf8"), used = git("log", "-n", "50", "--format=", "-p", "--", "duel/sw.js").toString();
    const top = Math.max(0, ...[...(s + used).matchAll(/const VERSION = "v(\d+)"/g)].map((m) => Number(m[1])));
    if (top) fs.writeFileSync("duel/sw.js", s.replace(/const VERSION = "v\d+"/, `const VERSION = "v${top + 1}"`));
  }
  if (restored.length) git("add", "-A", "--", ...new Set(restored.map((r) => r.file)), "duel/sw.js");
  const still = restored.length ? check().filter((b) => !failed.some((f) => f.file === b.file)) : [];
  return { found, restored, failed: [...failed, ...still] };
}

export async function live(base, { tries = 5, wait = 30000 } = {}) {
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const ask = async (p, init = {}) => { const r = await fetch(base + p, { ...init, redirect: "follow", signal: AbortSignal.timeout(30000), headers: { "User-Agent": "KodeX-Guardian" } }); return { status: r.status, type: r.headers.get("content-type") || "", body: Buffer.from(await r.arrayBuffer()) }; };
  const page = (p, marker) => [p, (r) => need(r.status === 200 && r.type.includes("text/html") && r.body.includes(marker), `answers ${r.status} ${r.type}`)];
  const same = (p, file) => [p, (r) => { need(r.status === 200, `answers ${r.status}`); need(sha(r.body) === sha(fs.readFileSync(file)), "is not the file in GitHub"); }];
  const tests = [
    page("/", "Duel Synapse KodeX"), page("/web/", "Duel Synapse KodeX"), page("/duel/", "Duel Synapse"), page("/app/", "Duel Synapse: KodeX"), page("/control/", "KodeX Control"),
    page("/deck.html", "KodeX"), page("/players.html", "MEIOCG Players"), page("/privacy-policy.html", "Duel Synapse: KodeX"),
    same("/duel/app.js", "duel/app.js"), same("/duel/deck.js", "duel/deck.js"), same("/duel/net.js", "duel/net.js"), same("/duel/host-worker.js", "duel/host-worker.js"),
    same("/duel/engine/ocgcore.wasm", "duel/engine/ocgcore.wasm"), same("/app/sw.js", "app/sw.js"), same("/live/kodex-live.json", "live/kodex-live.json"),
    ["/health", (r) => need(r.status === 200 && parse(r.body).ok === true, `answers ${r.status}`)],
    ["/indexes/search.json", (r) => { need(r.status === 200, `answers ${r.status}`); list(10000)(r.body); }],
    ["/api/players?limit=1", (r) => need(r.status === 200, `answers ${r.status}`)],
    ["/api/duel/room/GUARD1?role=host&name=Guardian", (r) => need(r.status === 426, `answers ${r.status} (expected 426)`)],
    ["/img/89631139.jpg", (r) => need(r.status === 200 && r.type.startsWith("image/"), `answers ${r.status} ${r.type}`)],
  ];
  // A real translation, with a new text every 6 hours so a cached one can't hide a fault. A redeploy doesn't fix this: it is only reported.
  const n = Math.floor(Date.now() / 21600000), say = { method: "POST", body: JSON.stringify({ q: `自分はデッキから${n}枚のカードを手札に加えます。`, source: "ja", target: "en" }) };
  tests.push(["/translate", (r) => { need(r.status === 200, `translation answers ${r.status}`); const t = parse(r.body).translatedText; need(/[a-z]{3}/i.test(t) && !/[\u3040-\u30FF]/.test(t), "translation does not give English"); }, say]);
  let bad = [];
  for (let i = 0, todo = tests; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, wait));
    bad = [];
    const again = [];
    for (const t of todo) { try { t[1](await ask(t[0], t[2])); } catch (e) { bad.push({ file: base + t[0], problem: e.message.slice(0, 200), ...(t[2] && { reportOnly: true }) }); again.push(t); } }
    if (!bad.length) break;
    todo = again;
  }
  return bad;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))) {
  const [cmd, arg] = process.argv.slice(2), at = process.argv.indexOf("--report");
  const out = cmd === "check" ? { found: check() } : cmd === "repair" ? repair() : cmd === "live" ? { found: await live(arg) } : null;
  if (!out) { console.error("usage: guardian.mjs check | repair | live <base-url>  [--report file.json]"); process.exit(2); }
  if (at > 0) fs.writeFileSync(process.argv[at + 1], JSON.stringify(out, null, 2));
  for (const b of out.found.slice(0, 100)) console.log(`PROBLEM  ${b.file}: ${b.problem}`);
  for (const r of (out.restored || []).slice(0, 100)) console.log(`RESTORED ${r.file} from ${r.from.slice(0, 8)}`);
  for (const b of (out.failed || []).slice(0, 100)) console.log(`NOT FIXED ${b.file}: ${b.problem}`);
  if (!out.found.length) console.log("Everything is healthy.");
  process.exitCode = (cmd === "repair" ? out.failed : out.found).length ? 1 : 0;
}
