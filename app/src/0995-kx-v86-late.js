/* ===================================================================================================================
   KodeX 10.5.4 · module: lines-and-matchups
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   - Deck statistics › Starters: each starter's real line read from its text: a 1-card starter, a 1.5-card starter
     (needs any other card, like Solfachord Happiness's discard) or a 2-card starter (needs a certain card, like
     K9-66a Jokul's other Level 5), what it needs, how often it works when you draw it, and how hands stand up to
     Ash Blossom, Droll & Lock Bird and Veiler. The numbers come from thousands of dealt hands (duel/deckstats.js).
   - Deck statistics › Matchups: the deck against the decks topping OCG or TCG tournaments over the last weeks
     (live/meta.json on kodex.meiocg.org, rebuilt every day from the tournament deck lists; KodeX keeps the last copy
     for offline use). Nothing to update by hand: the list follows the tournaments by itself.
   =================================================================================================================== */
/* Deck statistics deal thousands of hands: the last deck's numbers are kept, so tabs and other screens reuse them */
{
  const dso = deckStatsOf,
    memo = new Map();
  deckStatsOf = function (d) {
    const k = copies(d, 'main').map(c => c.id).join(',') + '|' + copies(d, 'extra').map(c => c.id).join(',');
    if (memo.has(k)) return memo.get(k);
    const A = dso.apply(this, arguments);
    if (memo.size > 3) memo.clear();
    memo.set(k, A);
    return A;
  };
}
const KX_META_URLS = ['https://kodex.meiocg.org/live/meta.json'];
let kxMetaMem = null;
/** The tournament meta: the saved copy at once, refreshed from the site when it is older than 6 hours. */
async function kxMeta(force) {
  if (!kxMetaMem) kxMetaMem = S.g('kx_meta', null);
  const age = kxMetaMem && kxMetaMem._got ? Date.now() - kxMetaMem._got : Infinity;
  if (!force && age < 6 * 3600e3) return kxMetaMem;
  for (const u of KX_META_URLS) {
    try {
      const ctl = new AbortController(),
        t = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(u + '?t=' + Math.floor(Date.now() / 600e3), { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      if (!j || !j.formats) continue;
      j._got = Date.now();
      kxMetaMem = j;
      try {
        S.s('kx_meta', j);
      } catch (e) {}
      return j;
    } catch (e) {}
  }
  return kxMetaMem;
}
const kxPc = v => (v == null ? '–' : Math.round(v * 100) + '%');
const kxCardImg = id => {
  const c = cards.find(x => String(x.id) === String(id));
  return c ? c.sm || c.img || '' : '';
};
function kxStartersHtml(A) {
  const f = A.first,
    s = A.second;
  const chip = (v, l, bad) => `<div class="ds-k${bad ? ' bad' : ''}"><b>${kxPc(v)}</b><small>${l}</small></div>`;
  const cls = { '1 card': 'one', '1.5 cards': 'half', '2+ cards': 'two' };
  const rows = (A.lineCards || [])
    .map(x => {
      const img = kxCardImg(x.id);
      const tags = [
        x.ns ? 'uses the Normal Summon' : '',
        x.adds ? 'adds from the Deck (Droll)' : x.deck ? 'uses the Deck (Ash)' : 'no Deck needed'
      ].filter(Boolean);
      return `<button type="button" class="kx-ln" data-quickview="${esc(x.id)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '<i></i>'}<span class="kx-ln-t"><b>${esc(x.name)} <em>×${x.n}</em></b><small>${x.need ? 'Needs ' + esc(x.need) : 'Starts a line by itself'}</small><small class="kx-ln-tags">${tags.map(esc).join(' · ')}</small></span><span class="kx-ln-r"><span class="kx-cls ${cls[x.cls]}">${esc(x.cls)}</span><small>${kxPc(x.live5)} live when drawn</small></span></button>`;
    })
    .join('');
  return `<h6>Opening hands, going first (5 cards)</h6><div class="ds-kp">${chip(f.starter, 'can start a line')}${chip(f.oneCard, 'have a 1-card starter')}${chip(f.oneHalf, 'best is a 1.5-card starter')}${chip(f.twoCard, 'need a 2-card combo')}${chip(f.strong, 'have 2 separate lines')}${chip(f.brick, 'brick', 1)}</div>
<h6>After one hand trap</h6><div class="ds-kp">${chip(f.throughAsh, 'still start after Ash Blossom')}${chip(f.throughDroll, 'still start after Droll & Lock Bird')}${chip(f.throughVeiler, 'still start after Veiler / Impermanence')}${chip(s.starter, 'start a line going second (6 cards)')}</div>
<h6>Your starters</h6>${rows ? `<div class="kx-lns">${rows}</div>` : '<p class="note">No card in this deck starts a line from the hand, going by the card text.</p>'}
<p class="note">A starter counts only when its line works: what it discards, reveals or needs on the field must be in the same hand, or come from a search in that hand, and only one card can use the Normal Summon. Holding any starter: ${kxPc(f.naiveStarter)}; really starting: ${kxPc(f.starter)}.</p>`;
}
function kxMatchupsHtml(A, d, fmt, meta) {
  const list = meta && meta.formats ? meta.formats[fmt] || [] : [];
  const seg = `<div class="ds-seg" role="radiogroup" aria-label="Format"><button data-mfmt="ocg" class="${fmt === 'ocg' ? 'on' : ''}">OCG</button><button data-mfmt="tcg" class="${fmt === 'tcg' ? 'on' : ''}">TCG</button></div>`;
  if (!list.length)
    return `${seg}<div class="st-empty"><b>The tournament list isn't here yet</b><span>${navigator.onLine ? 'It loads from kodex.meiocg.org. Try again in a moment.' : 'Connect to the internet once; KodeX keeps the list for offline use.'}</span></div><button type="button" class="btn" data-mreload>Load the tournament list</button>`;
  const names = copies(d, 'main').map(c => (resolveDeckCard(c) || c).name || '');
  const mine = DeckStats.traits(A, names);
  const myIds = new Set(copies(d, 'main').map(c => Number((resolveDeckCard(c) || c).id)));
  const rows = list
    .map(o => {
      const mirror = o.core && o.core.length && o.core.filter(id => myIds.has(Number(id))).length >= Math.max(3, o.core.length * 0.5);
      const m = mirror
        ? { score: 50, word: 'Mirror', why: [], yourBest: '', theirBest: '' }
        : o.traits
          ? DeckStats.matchup(mine, o.traits)
          : { score: 50, word: 'Not rated yet', why: [], yourBest: '', theirBest: '', newCards: true };
      const img = kxCardImg(o.cover);
      const tone = m.word === 'Favorable' ? 'good' : m.word === 'Unfavorable' ? 'bad' : 'even';
      const why = m.why.map(w => `${w.v > 0 ? '+' : '−'} ${esc(w.t)}`).join(' · ');
      return `<div class="kx-mu ${tone}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '<i></i>'}<div class="kx-mu-t"><b>${esc(o.name)}</b><small>${o.share}% of tops · ${o.decks} list${o.decks === 1 ? '' : 's'}${o.wins ? ` · ${o.wins} win${o.wins === 1 ? '' : 's'}` : ''} · best ${esc(o.best || '')}</small>${why ? `<small class="kx-mu-why">${why}</small>` : ''}${m.newCards ? '<small class="kx-mu-why">Plays cards newer than KodeX\'s card list; rated once the list has them.</small>' : ''}${m.yourBest || m.theirBest ? `<small class="kx-mu-why">${m.yourBest ? 'Your best answer: ' + esc(m.yourBest) : ''}${m.yourBest && m.theirBest ? ' · ' : ''}${m.theirBest ? 'Watch out for: ' + esc(m.theirBest) : ''}</small>` : ''}</div><div class="kx-mu-s"><em>${m.word}</em><i><b style="width:${m.score}%"></b></i><small>${m.score}/100</small></div></div>`;
    })
    .join('');
  const when = meta.updated ? new Date(meta.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return `${seg}<p class="note">Against the decks topping ${fmt.toUpperCase()} tournaments over the last ${meta.weeks || 10} weeks${when ? `, updated ${esc(when)}` : ''}. Rated from both deck lists: who opens more, who plays through hand traps, and whose hand traps hit what the other relies on.</p><div class="kx-mus">${rows}</div><p class="note">An estimate from the lists, not match results. Source: ${esc(meta.source || 'tournament deck lists')}; the list updates every day by itself.</p>`;
}
{
  const ods = openDeckStats;
  openDeckStats = function (id) {
    ods.apply(this, arguments);
    const m = document.querySelector('.ds-dlg');
    const d = deckById(id);
    if (!m || !d || m.dataset.kx86) return;
    m.dataset.kx86 = '1';
    const tabs = m.querySelector('.ds-tabs'),
      body = m.querySelector('.ds-body');
    if (!tabs || !body) return;
    const A = deckStatsOf(d);
    let fmt = S.g('kx_meta_fmt', 'ocg');
    tabs.insertAdjacentHTML('beforeend', '<button role="tab" data-dt2="lines">Starters</button><button role="tab" data-dt2="mu">Matchups</button>');
    const show = async which => {
      tabs.querySelectorAll('[role=tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.dt2 === which)));
      if (which === 'lines') body.innerHTML = kxStartersHtml(A);
      else {
        body.innerHTML = kxMatchupsHtml(A, d, fmt, kxMetaMem || S.g('kx_meta', null));
        const meta = await kxMeta();
        if (body.isConnected && tabs.querySelector('[data-dt2="mu"]').getAttribute('aria-selected') === 'true') body.innerHTML = kxMatchupsHtml(A, d, fmt, meta);
      }
    };
    m.addEventListener(
      'click',
      async e => {
        const t = e.target.closest('[data-dt2],[data-mfmt],[data-mreload]');
        if (!t) return;
        e.stopPropagation();
        if (t.dataset.dt2) show(t.dataset.dt2);
        else if (t.dataset.mfmt) {
          fmt = t.dataset.mfmt;
          S.s('kx_meta_fmt', fmt);
          show('mu');
        } else if (t.hasAttribute('data-mreload')) {
          t.disabled = true;
          t.textContent = 'Loading…';
          await kxMeta(true);
          show('mu');
        }
      },
      true
    );
    // the built-in tabs take the selection back when tapped
    tabs.addEventListener('click', e => {
      const b = e.target.closest('[data-dt]');
      if (b) tabs.querySelectorAll('[data-dt2]').forEach(x => x.setAttribute('aria-selected', 'false'));
    });
  };
}
// fetch the meta list quietly once KodeX is open, so Matchups works offline later
setTimeout(() => {
  if (navigator.onLine) kxMeta().catch(() => {});
}, 6000);
