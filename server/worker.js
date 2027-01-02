import { DuelRoom, handleDuelRoom } from "./duel-room.js";
import { PlayBook, handlePlayBook } from "./playbook.js";
import { handleLens } from "./lens.js";
import { handleTranslate } from "./translate.js";
import { PlayerBoard, handlePlayers } from "./players.js";
export { DuelRoom, PlayBook, PlayerBoard };

const REPO = "castelnoleal/Duel-Synapse-KodeX";
const BRANCH = "main";
const CACHE_NAME = "kodex-private-origin-v11";

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=60, stale-while-revalidate=300" : "no-store",
      ...corsHeaders(),
    },
  });
}

const RAW_TYPES = { json: "application/json; charset=utf-8", html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", png: "image/png", jpg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml", wasm: "application/wasm", md: "text/plain; charset=utf-8", txt: "text/plain; charset=utf-8", webmanifest: "application/manifest+json" };
async function githubFile(path, env, cacheSeconds = 300) {
  if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is not configured");
  const cache = await caches.open(CACHE_NAME);
  const cacheKey = new Request(`https://kodex-private-cache.invalid/${path}`);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;
  // The repository's public copy first: it doesn't use the token's GitHub API allowance (about 5,000 requests an
  // hour for everything), which rulings downloads used up, making every ruling fail until the hour was over.
  // The API with the token is the fallback (and the only way if the repository is private).
  try {
    const pub = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${path}`, { cf: { cacheTtl: cacheSeconds, cacheEverything: true } });
    if (pub.ok) {
      const ext = path.split(".").pop().toLowerCase();
      const copy = new Response(pub.body, {
        status: 200,
        headers: {
          "Content-Type": RAW_TYPES[ext] || "application/octet-stream",
          "Cache-Control": `public, max-age=${cacheSeconds}, stale-while-revalidate=1800`,
        },
      });
      await cache.put(cacheKey, copy.clone());
      return copy;
    }
  } catch (error) { /* fall back to the API */ }
  const url = `https://api.github.com/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(BRANCH)}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github.raw",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "MEIOCG-KodeX-Private-Origin/8.0",
    },
  });
  if (!response.ok) throw Object.assign(new Error(`Private KodeX origin returned ${response.status}`), { status: response.status });
  const copy = new Response(response.body, {
    status: 200,
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "application/octet-stream",
      "Cache-Control": `public, max-age=${cacheSeconds}, stale-while-revalidate=1800`,
    },
  });
  await cache.put(cacheKey, copy.clone());
  return copy;
}

function withHeaders(response, headers = {}) {
  const result = new Response(response.body, response);
  Object.entries({...headers, ...corsHeaders()}).forEach(([key, value]) => result.headers.set(key, value));
  return result;
}

// ---------------------------------------------------------------------------
// Duel Synapse online duels (/duel). Static files come from the duel/ folder of this
// repository; card scripts are proxied from the pinned public Project Ignis commit.
const DUEL_TYPES = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", html: "text/html; charset=utf-8",
  json: "application/json; charset=utf-8", wasm: "application/wasm", svg: "image/svg+xml",
  md: "text/plain; charset=utf-8", png: "image/png", webp: "image/webp", woff: "font/woff", txt: "text/plain; charset=utf-8", cpp: "text/plain; charset=utf-8", sh: "text/plain; charset=utf-8" };
const DUEL_FILE = /^duel\/(?:[a-z0-9-]+\.(?:js|css|html|svg)|README\.md|assets\/[a-z0-9-]+\.(?:png|webp)|assets\/fonts\/[a-z0-9-]+\.(?:woff|txt)|engine\/[a-z0-9-]+\.(?:js|wasm)|engine\/build\/(?:kx_shim\.cpp|build\.sh|build-runtimes\.sh)|data\/(?:cards|strings|scripts)\.json)$/;
const DUEL_SCRIPT = /^\/duel\/scripts\/([0-9a-f]{40})\/((?:official|pre-release)\/c\d{1,10}\.lua|unofficial\/(?:proc_unofficial|rankup_functions)\.lua|[a-z_]{3,40}\.lua)$/;

async function handleDuel(request, url, env) {
  const p = url.pathname;
  const room = p.match(/^\/api\/duel\/room\/([A-Z0-9]{4,12})$/);
  if (room) return handleDuelRoom(request, env, room[1]);
  if (p === "/api/duel/book" || p === "/api/duel/book/learn") return handlePlayBook(request, env);
  if (!p.startsWith("/duel")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed" }, 405);
  if (p === "/duel") return Response.redirect(new URL("/duel/" + url.search + url.hash, url).toString(), 301);
  try {
    const script = p.match(DUEL_SCRIPT);
    if (script) {
      const upstream = await fetch(`https://raw.githubusercontent.com/ProjectIgnis/CardScripts/${script[1]}/${script[2]}`, {
        cf: { cacheEverything: true, cacheTtl: 31536000 },
      });
      if (!upstream.ok) return json({ error: "Script unavailable" }, upstream.status === 404 ? 404 : 502);
      return new Response(upstream.body, { headers: {
        "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff", ...corsHeaders() } });
    }
    const file = p === "/duel/" ? "duel/index.html" : p.slice(1);
    if (!DUEL_FILE.test(file)) return json({ error: "Not found" }, 404);
    const ext = file.split(".").pop();
    const big = ext === "wasm" || file.startsWith("duel/data/") || file.startsWith("duel/assets/");
    const response = await githubFile(file, env, big ? 3600 : 120);
    return withHeaders(response, {
      "Content-Type": DUEL_TYPES[ext],
      "Cache-Control": big ? "public, max-age=3600, stale-while-revalidate=86400" : "public, max-age=120, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
    });
  } catch (error) {
    console.error(error);
    return json({ error: "Duel service unavailable" }, 503);
  }
}


// Compact server-side results for older Safari, sourced from the same live KodeX index.
let legacyIndex = null, legacyIndexAt = 0, legacyPending = null;
async function legacyCards(env) {
  if (legacyIndex && Date.now() - legacyIndexAt < 300000) return legacyIndex;
  if (!legacyPending) legacyPending = githubFile("indexes/search.json", env, 300).then(r => r.json()).then(rows => {
    if (!Array.isArray(rows)) throw new Error("Invalid card index");
    legacyIndex = rows; legacyIndexAt = Date.now(); return rows;
  }).finally(() => { legacyPending = null; });
  return legacyPending;
}
function legacyNorm(v) { return String(v || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim(); }
function legacyScore(c,q) {
  const n=legacyNorm(c.name),a=legacyNorm(c.archetype),d=legacyNorm(c.desc), words=q.split(" ");
  if(n===q) return 100000;
  if(String(c.id)===q || String(c.konami_id)===q) return 95000;
  if(n.startsWith(q)) return 80000;
  if(n.includes(q)) return 60000;
  if(words.every(x=>n.includes(x))) return 50000;
  if(a.includes(q)) return 40000;
  if(d.includes(q)) return 30000;
  return 0;
}
async function handleLegacySearch(url,env) {
  const raw=(url.searchParams.get("q")||"").slice(0,100), q=legacyNorm(raw), type=url.searchParams.get("type")||"all";
  const limit=Math.max(1,Math.min(50,parseInt(url.searchParams.get("limit")||"20",10)||20));
  const offset=Math.max(0,Math.min(25000,parseInt(url.searchParams.get("offset")||"0",10)||0));
  const rows=await legacyCards(env), hits=[];
  for(const card of rows) {
    if(/skill|token|anime|manga|illegal/i.test(String(card.type||"")+" "+String(card.frameType||""))) continue;
    if(["Monster","Spell","Trap"].includes(type) && !String(card.type||"").toLowerCase().includes(type.toLowerCase())) continue;
    const s=q?legacyScore(card,q):1;
    if(s) hits.push({card,s});
  }
  const date=c=>[c.tcg_date,c.ocg_date].filter(Boolean).sort().pop()||"";
  hits.sort((a,b)=>q?b.s-a.s||String(a.card.name).localeCompare(String(b.card.name)):date(b.card).localeCompare(date(a.card))||Number(b.card.id)-Number(a.card.id));
  return json({data:hits.slice(offset,offset+limit).map(x=>x.card),total:hits.length,offset,limit,source:"KodeX live index"});
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });
    const duel = await handleDuel(request, url, env);
    if (duel) return duel;
    if (url.pathname === "/api/lens") return handleLens(request, env, ctx);
    if (url.pathname === "/api/players" || url.pathname.startsWith("/api/players/")) return handlePlayers(request, env);
    if (url.pathname === "/translate") return handleTranslate(request, env, ctx, json);
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);

    try {
      if (url.pathname === "/api/legacy/search") return await handleLegacySearch(url, env);
      if (url.pathname === "/health" || url.pathname === "/api/health") {
        return json({ ok: true, service: "Duel Synapse KodeX private origin" });
      }

      // kodex.meiocg.org: the KodeX home page (home.html) at /, and KodeX Web, the card search (index.html), at /web/.
      if (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/home.html") {
        const response = await githubFile("home.html", env, 120);
        return withHeaders(response, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=120, stale-while-revalidate=600",
        });
      }
      if (url.pathname === "/web" || url.pathname === "/kodex" || url.pathname === "/kodex/") {
        return Response.redirect(new URL("/web/" + url.search, url).toString(), 301);
      }
      if (url.pathname === "/web/" || url.pathname === "/web/index.html") {
        const response = await githubFile("index.html", env, 120);
        return withHeaders(response, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=120, stale-while-revalidate=600",
        });
      }
      // The old site-wide service worker is replaced by one that removes itself (see sw.js).
      if (url.pathname === "/sw.js") {
        const response = await githubFile("sw.js", env, 300);
        return withHeaders(response, {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
          "Service-Worker-Allowed": "/",
        });
      }

      if (url.pathname === "/license" || url.pathname === "/license.html" || url.pathname === "/LICENSE") {
        const response = await githubFile("license.html", env, 3600);
        return withHeaders(response, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
          "X-Content-Type-Options": "nosniff",
        });
      }

      if (url.pathname === "/privacy-policy.html" || url.pathname === "/privacy-policy") {
        const response = await githubFile("privacy-policy.html", env, 3600);
        return withHeaders(response, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
          "X-Content-Type-Options": "nosniff",
        });
      }

      // /img/ID.jpg: the small picture (lists, the Arena). /img/full/ID.jpg: the full picture (offline card databases,
      // same size desktop duel clients keep in their "pics" folder).
      const art = url.pathname.match(/^\/img\/(full\/)?([0-9]{3,10})\.jpg$/);
      if (art) {
        // Card art comes from YGOPRODeck, which throttles bursts: retry a few times and only cache real pictures
        // (a cached error would keep a card broken for weeks). "v=2" skips error entries cached by the first release.
        const id = art[2], small = `https://images.ygoprodeck.com/images/cards_small/${id}.jpg?v=2`, full = `https://images.ygoprodeck.com/images/cards/${id}.jpg?v=2`;
        const sources = art[1] ? [full, small] : [small, full];
        let upstream = null;
        for (let attempt = 0; attempt < 3 && !(upstream && upstream.ok); attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 300 * attempt));
          let gone = 0;
          for (const src of sources) {
            upstream = await fetch(src, { cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 2592000, "300-599": -1 } } }).catch(() => null);
            if (upstream && upstream.ok) break;
            if (upstream && upstream.status === 404) gone++;
          }
          if (gone === sources.length) break;
        }
        if (!upstream || !upstream.ok) {
          const status = upstream ? upstream.status : 0;
          return json({ error: "Card image unavailable", upstream: status }, status === 404 ? 404 : 502);
        }
        // the size lets the app tell a whole picture from one cut short by a dropped connection
        const size = upstream.headers.get("Content-Length");
        return new Response(upstream.body, {
          status: 200,
          headers: {
            ...(size && !upstream.headers.get("Content-Encoding") ? { "Content-Length": size } : {}),
            "Content-Type": "image/jpeg",
            "Cache-Control": "public, max-age=2592000, immutable",
            "X-Content-Type-Options": "nosniff",
            ...corsHeaders(),
          },
        });
      }

      if (url.pathname === "/players" || url.pathname === "/players.html" || url.pathname === "/players/") {
        // MEIOCG Players: the leaderboard and each player's public profile (players.html#<pid>)
        const response = await githubFile("players.html", env, 300);
        return withHeaders(response, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        });
      }

      if (url.pathname === "/deck.html" || url.pathname === "/deck") {
        const response = await githubFile("deck.html", env, 600);
        return withHeaders(response, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=600, stale-while-revalidate=3600",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        });
      }

      if (url.pathname === "/indexes/search.json") {
        const response = await githubFile("indexes/search.json", env, 300);
        return withHeaders(response, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300, stale-while-revalidate=1800",
        });
      }

      const scan = url.pathname.match(/^\/scan\/(art|cards)\.json$/);
      if (scan) {
        const response = await githubFile(`scan/${scan[1]}.json`, env, 3600);
        return withHeaders(response, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
        });
      }

      // Rulings: one file per card, plus the name index the Duel Arena uses to find a card's file.
      const ruling = url.pathname.match(/^\/data\/rulings\/(cards\/[0-9]{1,12}|card-name-index)\.json$/);
      if (ruling) {
        const response = await githubFile(`data/rulings/${ruling[1]}.json`, env, 1800);
        return withHeaders(response, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400",
        });
      }

      // KodeX for iPhone as a web app (app/index.html, its manifest, service worker and icons)
      if (url.pathname === "/app" || url.pathname === "/control") return Response.redirect(new URL(url.pathname + "/" + url.search + url.hash, url).toString(), 301);
      const appFile = url.pathname === "/app/" ? "app/index.html" : /^\/app\/(?:index\.html|manifest\.webmanifest|sw\.js|icons\/[a-z0-9-]+\.png)$/.test(url.pathname) ? url.pathname.slice(1) : "";
      if (appFile) {
        const ext = appFile.split(".").pop();
        return withHeaders(await githubFile(appFile, env, ext === "png" ? 86400 : 120), {
          "Content-Type": { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", webmanifest: "application/manifest+json", png: "image/png" }[ext],
          "Cache-Control": ext === "png" ? "public, max-age=86400" : "public, max-age=120, stale-while-revalidate=600",
          "X-Content-Type-Options": "nosniff",
          ...(ext === "js" ? { "Service-Worker-Allowed": "/app/" } : {}),
        });
      }

      // The MEIOCG Perfect Rulebook: its page (rulebook/index.html) and its data for KodeX (data/rulebook.json)
      if (url.pathname === "/rulebook") return Response.redirect(new URL("/rulebook/" + url.search + url.hash, url).toString(), 301);
      // A shared ruling (/rulebook/KD-007): the same page, with that ruling's title and text for link previews
      const ruleLink = url.pathname.match(/^\/rulebook\/(KD-\d{1,5})\/?$/i);
      if (ruleLink) {
        let html = await (await githubFile("rulebook/index.html", env, 300)).text();
        try {
          const book = await (await githubFile("data/rulebook.json", env, 300)).json();
          let e = (book.entries || []).find(x => x.id === ruleLink[1].toUpperCase());
          if (e && e.aliasOf) e = book.entries.find(x => x.id === e.aliasOf) || e;
          if (e) {
            const at = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
            const title = `${e.term} · MEIOCG Perfect Rulebook`, desc = (e.kind === "Ruling case" ? `${e.use} ${e.definition}` : e.definition).slice(0, 280);
            const link = `https://kodex.meiocg.org/rulebook/${e.id}`;
            html = html.replace(/<!--og-->[\s\S]*?<!--\/og-->/, `<title>${at(title)}</title><meta name="description" content="${at(desc)}"><meta property="og:type" content="article"><meta property="og:site_name" content="KodeX · Meta Insider OCG"><meta property="og:title" content="${at(e.term)}"><meta property="og:description" content="${at(desc)}"><meta property="og:url" content="${link}"><meta property="og:image" content="https://kodex.meiocg.org/og/rulebook.png"><meta name="twitter:card" content="summary_large_image"><link rel="canonical" href="${link}">`);
          }
        } catch (error) { console.error(error); }
        return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300, stale-while-revalidate=1800", "X-Content-Type-Options": "nosniff", ...corsHeaders() } });
      }
      if (url.pathname === "/rulebook/" || url.pathname === "/rulebook/index.html") {
        return withHeaders(await githubFile("rulebook/index.html", env, 300), {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300, stale-while-revalidate=1800",
          "X-Content-Type-Options": "nosniff",
        });
      }
      if (url.pathname === "/data/rulebook.json") {
        return withHeaders(await githubFile("data/rulebook.json", env, 300), {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300, stale-while-revalidate=1800",
          "Access-Control-Allow-Origin": "*",
          "X-Content-Type-Options": "nosniff",
        });
      }
      // KodeX Control: the page MEIOCG publishes announcements, ads, codes and skins with (control/index.html)
      if (url.pathname === "/control/" || url.pathname === "/control/index.html" || url.pathname === "/control/manifest.webmanifest") {
        const file = url.pathname === "/control/" ? "control/index.html" : url.pathname.slice(1), html = file.endsWith(".html");
        return withHeaders(await githubFile(file, env, 60), {
          "Content-Type": html ? "text/html; charset=utf-8" : "application/manifest+json",
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow",
          "Referrer-Policy": "no-referrer",
        });
      }

      // The live list every KodeX reads (live/kodex-live.json) and its pictures (live/media/, live/skins/; their names
      // never change once published)
      if (url.pathname === "/live/kodex-live.json") {
        return withHeaders(await githubFile("live/kodex-live.json", env, 45), {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=30",
          "X-Content-Type-Options": "nosniff",
        });
      }
      // The decks topping tournaments now, rated for matchups (live/meta.json, rebuilt every day by build-meta.yml)
      if (url.pathname === "/live/meta.json") {
        return withHeaders(await githubFile("live/meta.json", env, 900), {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=900",
          "Access-Control-Allow-Origin": "*",
          "X-Content-Type-Options": "nosniff",
        });
      }
      const livePic = url.pathname.match(/^\/live\/(media|skins)\/([a-z0-9_-]{1,80}\.(jpg|png|webp))$/);
      if (livePic) {
        return withHeaders(await githubFile(`live/${livePic[1]}/${livePic[2]}`, env, 2592000), {
          "Content-Type": { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[livePic[3]],
          "Cache-Control": "public, max-age=2592000, immutable",
          "X-Content-Type-Options": "nosniff",
        });
      }

      if (url.pathname === "/meiocglogo.png") return withHeaders(await githubFile("meiocglogo.png", env, 86400));
      // Social share images for meiocg.org pages (deck pages, Why KodeX).
      const og = url.pathname.match(/^\/og\/([a-z0-9-]{1,60})\.png$/);
      if (og) return withHeaders(await githubFile(`assets/og/${og[1]}.png`, env, 86400), { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" });
      if (url.pathname === "/assets/meiocg-watermark.svg") return withHeaders(await githubFile("assets/meiocg-watermark.svg", env, 86400));

      return json({ error: "Not found" }, 404);
    } catch (error) {
      console.error(error);
      // a file that isn't in the repository (say, a card with no rulings) is "not found", not "unavailable"
      if (error && error.status === 404) return json({ error: "Not found" }, 404);
      return json({ error: "KodeX service unavailable" }, 503);
    }
  },
};