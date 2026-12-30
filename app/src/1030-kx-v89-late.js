/* ===================================================================================================================
   KodeX 10.5.7 · module: rulebook-live
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   The MEIOCG Perfect Rulebook updates itself: KodeX reads https://kodex.meiocg.org/data/rulebook.json (rulings added in
   KodeX Control or a new edition) when it opens and every half hour while it's open, keeps the newest copy on the
   phone, and uses it everywhere (search, the Rulebook, card pages, links). The copy built into the app (KX_RB) is only
   the starting point and the offline fallback, so new rulings never need an app update.
   =================================================================================================================== */
const KX_RB_LIVE = 'https://kodex.meiocg.org/data/rulebook.json';
/** The website's rulebook.json in the app's compact form (same as scripts/build_rulebook.py). */
function kxRbCompact(D) {
  const byTerm = new Map();
  for (const e of D.entries) byTerm.set(String(e.term).toLowerCase(), e.id);
  for (const e of D.entries) for (const a of e.aliases || []) if (!byTerm.has(String(a).toLowerCase())) byTerm.set(String(a).toLowerCase(), e.id);
  const entries = D.entries.map(e => {
    const o = {
      id: e.id, t: e.term, c: e.category, k: e.kind, r: e.cardRelation, d: e.definition, u: e.use, x: e.technical,
      rl: e.relatedIds && e.relatedIds.length ? e.relatedIds : (e.related || []).map(r => byTerm.get(String(r).toLowerCase()) || r),
      al: e.aliases || [],
      ex: (e.cardExamples || []).map(x => {
        const q = /qa=(\d+)/.exec(x.qaUrl || '');
        const rel = /^Illustrates this topic/.test(x.relevance || '') ? '' : x.relevance || '';
        return [x.cardId || 0, x.konamiId || 0, x.name || '', q ? +q[1] : 0, rel];
      }),
      s: e.sourceIds || [], v: e.verification || '', f: e.format || '', rv: e.reviewed || ''
    };
    if (e.aliasOf) o.of = e.aliasOf;
    if (e.sourceDate) o.sd = e.sourceDate;
    return o;
  });
  const sources = {};
  for (const [k, v] of Object.entries(D.sources || {})) sources[k] = [v.title, v.url, v.authority];
  return { v: D.version, u: D.updated || '', title: D.title, date: D.editionDate, status: D.status, chapters: D.chapters, sources, entries };
}
/** Which copy is newer: by edition number, then by when it was published. */
function kxRbNewer(a, b) {
  const p = s => String(s || '0').split('.').map(n => +n || 0);
  const x = p(a && a.v), y = p(b && b.v);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return String((a && a.u) || '') > String((b && b.u) || '');
}
function kxRbUse(c) {
  if (!c || !Array.isArray(c.entries) || c.entries.length < 10) return false;
  Object.assign(KX_RB, c);
  kxRbMap = null;
  return true;
}
let kxRbChecked = 0;
async function kxRbRefresh() {
  if (!navigator.onLine) return;
  kxRbChecked = Date.now();
  try {
    const r = await fetch(KX_RB_LIVE + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' });
    if (!r.ok) return;
    const D = await r.json();
    if (!D || !Array.isArray(D.entries)) return;
    const c = kxRbCompact(D);
    if (c.v === KX_RB.v && (c.u || '') === (KX_RB.u || '') && c.entries.length === KX_RB.entries.length) return;
    if (kxRbUse(c)) {
      try {
        localStorage.setItem('kx_rulebook_live', JSON.stringify(c));
      } catch (e) {}
      // a Rulebook already open shows the new rulings the next time it's drawn; search uses them at once
      if ($('q') && $('q').value.trim() && typeof run === 'function' && $('detail').hidden) run();
    }
  } catch (e) {}
}
{
  // the newest copy kept on this phone, if it is newer than the one built in
  try {
    const kept = JSON.parse(localStorage.getItem('kx_rulebook_live') || 'null');
    if (kept && kxRbNewer(kept, KX_RB)) kxRbUse(kept);
  } catch (e) {}
  setTimeout(kxRbRefresh, 2500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - kxRbChecked > 30 * 60000) kxRbRefresh();
  });
  addEventListener('online', () => {
    if (Date.now() - kxRbChecked > 5 * 60000) kxRbRefresh();
  });
}
