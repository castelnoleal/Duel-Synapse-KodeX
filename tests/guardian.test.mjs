// Drills for the KodeX Guardian: break a copy of the repository the way an intruder or a bad update would, then repair it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-"));
const git = (...a) => execFileSync("git", a, { cwd: dir, maxBuffer: 1 << 28 }).toString();
const run = (cmd) => { const f = path.join(os.tmpdir(), `${path.basename(dir)}.json`), r = spawnSync(process.execPath, ["scripts/guardian.mjs", cmd, "--report", f], { cwd: dir, encoding: "utf8" }); return { code: r.status, ...JSON.parse(fs.readFileSync(f)) }; };
const edit = (p, f) => fs.writeFileSync(path.join(dir, p), f(fs.readFileSync(path.join(dir, p), "utf8")));
const commit = (m) => { git("add", "-A"); git("commit", "-qm", m); };
const hash = (p) => git("hash-object", p).trim();

test.before(() => {
  execFileSync("bash", ["-c", 'git ls-files -z | grep -zvE "^(meiocg-site|ios|data/rulings/(qa-api-cache|yugioh-qa-history|index)/)|^app/Kodex_Mei_.*_v[4-7]" | tar --null -T - -cf - | tar -xf - -C "$0"', dir], { cwd: root });
  git("init", "-q"); git("config", "user.name", "Drill"); git("config", "user.email", "drill@example.com"); git("config", "core.autocrlf", "false");
  commit("healthy");
});
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("a healthy copy has no problems", () => assert.deepEqual(run("check").found, []));

test("damage is repaired to exactly what it was", () => {
  const broken = {
    "index.html": () => "<html><body>hacked</body></html>",
    "deck.html": (s) => s.replace("</body>", '<script src="https://evil.example/x.js"></script></body>'),
    "players.html": (s) => s.replace("<head>", '<head><meta http-equiv="refresh" content="0;url=https://evil.example/">'),
    "server/worker.js": (s) => s.slice(0, s.length / 2),
    "duel/app.js": (s) => s + "\n}}}",
    "indexes/search.json": () => "[]",
    "live/kodex-live.json": () => "{}",
    "CNAME": () => "evil.example",
    "duel/engine/ocgcore.wasm": () => "x",
  };
  const before = Object.fromEntries(Object.keys(broken).map((p) => [p, hash(p)]));
  for (const [p, f] of Object.entries(broken)) edit(p, f);
  fs.rmSync(path.join(dir, "duel/net.js")); // deleted, still imported by the Arena
  const net = git("rev-parse", "HEAD:duel/net.js").trim();
  commit("damage");
  commitNoise();
  const r = run("repair");
  assert.deepEqual(r.restored.map((x) => x.file).sort(), [...Object.keys(broken), "duel/net.js"].sort());
  assert.deepEqual(r.failed, []);
  assert.equal(r.code, 0);
  for (const p of Object.keys(broken)) assert.equal(hash(p), before[p], p);
  assert.equal(hash("duel/net.js"), net);
  commit("repaired");
});
function commitNoise() { edit("README.md", (s) => s + "\n"); commit("a later normal commit"); }

test("phones get a new Arena version after an Arena repair", () => {
  const v = () => Number(/VERSION = "v(\d+)"/.exec(fs.readFileSync(path.join(dir, "duel/sw.js"), "utf8"))[1]);
  const old = v();
  edit("duel/deck.js", () => "");
  commit("damage");
  assert.equal(run("repair").failed.length, 0);
  assert.equal(v(), old + 1);
  commit("repaired");
});

test("rulings deleted in bulk come back", () => {
  const all = fs.readdirSync(path.join(dir, "data/rulings/cards")).slice(0, 80);
  for (const f of all) fs.rmSync(path.join(dir, "data/rulings/cards", f));
  commit("damage");
  assert.equal(run("repair").restored.length, 80);
  for (const f of all) assert.ok(fs.existsSync(path.join(dir, "data/rulings/cards", f)));
  commit("repaired");
});

test("a working update is left alone", () => {
  edit("index.html", (s) => s.replace("</body>", "<p>New feature</p></body>"));
  edit("duel/app.js", (s) => s + "\nconst kxNew = 1;\n");
  commit("a real update");
  const r = run("repair");
  assert.deepEqual([r.found, r.restored, r.code], [[], [], 0]);
});
