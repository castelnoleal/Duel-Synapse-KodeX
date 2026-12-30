/* ===================================================================================================================
   KodeX 10.5.6 · module: perfect-rulebook
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   The MEIOCG Perfect Rulebook (KX_RB, built from rulebook/index.html by scripts/build_rulebook.py), inside KodeX:
   - Search: typing in KodeX's search shows the matching rulings first (terms, other names, definitions), above the
     cards. "See all" lists every match.
   - Rulebook: chapters, topics and rulings to browse, with its own search. A ruling shows its definition, how to use
     it, the technical point, the cards it is about (each opens that card in KodeX, and its Q&A when the rulebook
     names one), related rulings and sources.
   - Cards: a card's page shows the rulings of the Rulebook that are about it.
   - Links: kodex.meiocg.org/#rule=KD-007 opens a ruling, #rulebook the Rulebook, #card=ID (&qa=N) a card (and its
     Q&A), in the app and on the website. The full page is at kodex.meiocg.org/rulebook/.
   =================================================================================================================== */
const KX_RB_WEB = 'https://kodex.meiocg.org/';
const kxRbAll = () => (typeof KX_RB === 'object' && KX_RB && KX_RB.entries) || [];
let kxRbMap = null;
const kxRbGet = id => {
  if (!kxRbMap) kxRbMap = new Map(kxRbAll().map(e => [e.id, e]));
  return kxRbMap.get(id) || null;
};
/** An alias's main ruling (the alias itself when it has none). */
const kxRbMain = e => (e && e.of ? kxRbGet(e.of) || e : e);
/** The card in KodeX for a rulebook example: by passcode, then Konami ID, then name. */
function kxRbCard(x) {
  const [id, kid, name] = x;
  return (
    M.get(String(id)) ||
    (kid && cards.find(c => String(c.kid) === String(kid))) ||
    cards.find(c => c.name === name) ||
    null
  );
}
/** The rulings that match a search: ranked, aliases folded into their main ruling. */
function kxRbSearch(q, limit = 40) {
  const s = nt(q || '');
  if (s.length < 2) return [];
  const w = s.split(' ').filter(Boolean);
  const best = new Map();
  for (const e of kxRbAll()) {
    const t = nt(e.t),
      al = (e.al || []).map(nt),
      body = nt([e.d, e.u, e.x, e.c].join(' '));
    let sc = 0;
    if (t === s) sc = 100;
    else if (al.includes(s)) sc = 92;
    else if (t.startsWith(s)) sc = 75;
    else if (al.some(a => a.startsWith(s))) sc = 65;
    else if (t.includes(s)) sc = 55;
    else if (w.every(x => t.includes(x) || al.some(a => a.includes(x)))) sc = 45;
    else if (w.every(x => body.includes(x) || t.includes(x))) sc = 18 + Math.min(10, w.length * 3);
    else if (e.ex.some(x => nt(x[2]).includes(s))) sc = 30; // a card it is about
    if (!sc) continue;
    if (e.k === 'Ruling case') sc += 2;
    const m = kxRbMain(e),
      hit = m === e ? null : e.t;
    const o = best.get(m.id);
    if (!o || sc > o.sc) best.set(m.id, { e: m, sc, via: hit });
  }
  return [...best.values()].sort((a, b) => b.sc - a.sc || a.e.t.localeCompare(b.e.t)).slice(0, limit);
}
/** The rulings that are about a card (by passcode, Konami ID or name). */
function kxRbForCard(c) {
  if (!c) return [];
  const out = new Map();
  for (const e of kxRbAll())
    for (const x of e.ex)
      if (String(x[0]) === String(c.id) || (c.kid && String(x[1]) === String(c.kid)) || x[2] === c.name) {
        const m = kxRbMain(e);
        if (!out.has(m.id)) out.set(m.id, { e: m, qa: x[3], rel: x[4] });
      }
  return [...out.values()];
}
const kxRbIcon = s =>
  `<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M8 7h8M8 11h6"/></svg>`;
const kxRbHit = (h, extra) =>
  `<button type="button" class="rb-hit" data-rule="${esc(h.e.id)}"><span class="rb-hit-t"><b>${esc(h.e.t)}</b>${h.via ? `<em>also “${esc(h.via)}”</em>` : ''}</span><small>${esc(h.e.c)} · ${esc(h.e.k)}${h.e.ex.length ? ` · ${h.e.ex.length} card${h.e.ex.length === 1 ? '' : 's'}` : ''}</small><span class="rb-hit-d">${esc(String(h.e.d).slice(0, 150))}${String(h.e.d).length > 150 ? '…' : ''}</span>${extra || ''}</button>`;

/* ---------- KodeX's search: rulings first ---------- */
{
  const sh = show;
  show = function (items, msg) {
    sh.apply(this, arguments);
    try {
      const q = ($('q') && $('q').value) || '';
      const hits = q.trim().length >= 2 ? kxRbSearch(q, 40) : [];
      if (!hits.length) return;
      const box = document.createElement('div');
      box.className = 'rb-hits';
      box.innerHTML = `<div class="rb-hd">${kxRbIcon(18)}<b>Rulebook</b><span>${hits.length} ruling${hits.length === 1 ? '' : 's'} for “${esc(q.trim().slice(0, 40))}”</span>${hits.length > 3 ? `<button type="button" class="rb-all" data-rbq="${esc(q.trim())}">See all</button>` : ''}</div>${hits
        .slice(0, 3)
        .map(h => kxRbHit(h))
        .join('')}`;
      list.prepend(box);
    } catch (e) {}
  };
}

/* ---------- the Rulebook ---------- */
let kxRbHist = [];
function kxRulebook(target) {
  kxRbHist = [];
  let m = document.querySelector('.mdl[data-k=rulebook]');
  if (!m) m = openModal('<div class="rb-v"></div>', 'big rb-dlg', 'rulebook');
  const v = m.querySelector('.rb-v');
  const go = (t, push = true) => {
    if (push && v.dataset.at) kxRbHist.push(v.dataset.at);
    v.dataset.at = t || 'home';
    v.innerHTML = kxRbView(t || 'home');
    v.scrollTop = 0;
    const box = m.querySelector('.mdl-b, .md, section') || m;
    try {
      box.scrollTop = 0;
    } catch (e) {}
    const inp = v.querySelector('#rbQ');
    if (inp) {
      let tm = 0;
      inp.addEventListener('input', () => {
        clearTimeout(tm);
        tm = setTimeout(() => {
          const out = v.querySelector('#rbRes'),
            q = inp.value.trim();
          out.innerHTML = q.length >= 2 ? kxRbResults(q) : kxRbChapters();
        }, 120);
      });
      if (t && t.startsWith('q:')) inp.value = t.slice(2);
    }
  };
  if (!m.dataset.rbBound) {
    m.dataset.rbBound = '1';
    m.addEventListener('click', e => {
      const b = e.target.closest('[data-rule],[data-rbcat],[data-rbback],[data-rbcard],[data-rbshare],[data-rbsrc],[data-rbpage],[data-rbkind]');
      if (!b || !m.contains(b)) return;
      e.preventDefault();
      e.stopPropagation();
      if (b.dataset.rule) go('e:' + b.dataset.rule);
      else if (b.dataset.rbcat) go('c:' + b.dataset.rbcat);
      else if (b.dataset.rbkind) go('k:' + b.dataset.rbkind);
      else if (b.hasAttribute('data-rbback')) go(kxRbHist.pop() || 'home', false);
      else if (b.dataset.rbcard) {
        const [id, qa] = b.dataset.rbcard.split('|');
        kxCloseThen(() => kxOpenCardQA(id, qa));
      } else if (b.dataset.rbshare) {
        const e2 = kxRbGet(b.dataset.rbshare);
        kxShareLink('Rulebook · ' + e2.t, `${e2.t} — ${e2.d}`, KX_RB_WEB + '#rule=' + encodeURIComponent(e2.id));
      } else if (b.dataset.rbsrc) openOut(b.dataset.rbsrc);
      else if (b.hasAttribute('data-rbpage')) openOut(KX_RB_WEB + 'rulebook/');
    });
  }
  go(target || 'home', false);
  return m;
}
function kxRbChapters() {
  const ch = (KX_RB && KX_RB.chapters) || [];
  const count = cat => kxRbAll().filter(e => !e.of && e.c === cat).length;
  return `${ch
    .map(
      (c, i) =>
        `<section class="rb-ch"><h4><span>${i + 1}</span>${esc(c.title)}</h4><p>${esc(c.intro || '')}</p><div class="rb-cats">${(c.categories || []).map(k => `<button type="button" class="rb-cat" data-rbcat="${esc(k)}">${esc(k)}<small>${count(k)}</small></button>`).join('')}</div></section>`
    )
    .join('')}<section class="rb-ch"><h4><span>★</span>Ruling cases</h4><p>Real card interactions worked through step by step, from official Q&amp;A and rulings updates.</p><div class="rb-cats"><button type="button" class="rb-cat" data-rbkind="Ruling case">All ruling cases<small>${kxRbAll().filter(e => e.k === 'Ruling case').length}</small></button></div></section>`;
}
function kxRbResults(q) {
  const hits = kxRbSearch(q, 80);
  return hits.length ? `<p class="rb-n">${hits.length} ruling${hits.length === 1 ? '' : 's'}</p>${hits.map(h => kxRbHit(h)).join('')}` : '<p class="rb-n">No rulings found. Try another word, or a card name.</p>';
}
function kxRbView(at) {
  const head = (title, back) =>
    `<div class="dk-hd rb-top">${back ? `<button class="ibtn" data-rbback aria-label="Back">${ic('back')}</button>` : ''}<h3>${title}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>`;
  if (at === 'home' || at.startsWith('q:')) {
    const q = at.startsWith('q:') ? at.slice(2) : '';
    return `${head(`${kxRbIcon(20)} Rulebook`)}<p class="rb-sub">${esc(KX_RB.title || 'MEIOCG Perfect Rulebook')} · v${esc(KX_RB.v || '')}${KX_RB.date ? ' · ' + esc(KX_RB.date) : ''}</p>
<div class="kh-s rb-s">${ic('search', 18)}<input id="rbQ" type="search" placeholder="Search rulings: a term, a phrase or a card" autocomplete="off" enterkeyhint="search" aria-label="Search the Rulebook"></div>
<div id="rbRes">${q ? kxRbResults(q) : kxRbChapters()}</div>
<p class="rb-foot">${esc(KX_RB.status || '')}. Written by MEIOCG; always check the official card text and Konami's Q&amp;A before an event. <button type="button" class="lk" data-rbpage>Open the full Rulebook page</button></p>`;
  }
  if (at.startsWith('c:') || at.startsWith('k:')) {
    const k = at.slice(2),
      xs = kxRbAll()
        .filter(e => !e.of && (at[0] === 'c' ? e.c === k : e.k === k))
        .sort((a, b) => a.t.localeCompare(b.t));
    return `${head(esc(k), true)}<p class="rb-n">${xs.length} ruling${xs.length === 1 ? '' : 's'}</p>${xs.map(e => kxRbHit({ e })).join('')}`;
  }
  if (at.startsWith('e:')) {
    const e = kxRbMain(kxRbGet(at.slice(2)));
    if (!e) return `${head('Rulebook', true)}<p class="rb-n">This ruling isn't in this edition of the Rulebook.</p>`;
    const sec = (l, t) => (t ? `<div class="rb-sec"><h5>${l}</h5><p>${esc(t)}</p></div>` : '');
    const exs = e.ex
      .map(x => {
        const c = kxRbCard(x);
        const img = c ? c.sm || c.img : '';
        const id = c ? c.id : x[0];
        return `<div class="rb-card"><button type="button" class="rb-card-m" data-rbcard="${esc(id)}|" aria-label="Open ${esc(x[2])}">${img ? `<img src="${esc(img)}" alt="" loading="lazy" data-id="${esc(id)}">` : '<i></i>'}<span><b>${esc(c ? c.name : x[2])}</b>${x[4] ? `<small>${esc(x[4])}</small>` : ''}</span></button>${x[3] ? `<button type="button" class="btn sm rb-qa" data-rbcard="${esc(id)}|${x[3]}">Q&amp;A #${x[3]}</button>` : `<button type="button" class="btn sm rb-qa" data-rbcard="${esc(id)}|">Rulings</button>`}</div>`;
      })
      .join('');
    const rel = (e.rl || [])
      .map(r => kxRbMain(kxRbGet(r)))
      .filter(Boolean)
      .filter((x, i, a) => a.indexOf(x) === i && x !== e);
    const aliases = kxRbAll()
      .filter(x => x.of === e.id)
      .map(x => x.t)
      .concat(e.al || [])
      .filter((a, i, all) => nt(a) !== nt(e.t) && all.findIndex(b => nt(b) === nt(a)) === i);
    const srcs = (e.s || []).map(k => [k, (KX_RB.sources || {})[k]]).filter(x => x[1]);
    return `${head(esc(e.t), true)}<div class="rb-tags"><em>${esc(e.c)}</em><em>${esc(e.k)}</em>${e.f ? `<em>${esc(e.f)}</em>` : ''}${e.r && e.r !== 'General' ? `<em>${esc(e.r)}</em>` : ''}</div>
${aliases.length ? `<p class="rb-al">Also searched as: ${aliases.map(esc).join(', ')}</p>` : ''}
<div class="rb-def">${esc(e.d)}</div>${sec(e.k === 'Ruling case' ? 'The situation' : 'How to use it', e.u)}${sec(e.k === 'Ruling case' ? 'The principle' : 'Technical point', e.x)}
${exs ? `<div class="rb-sec"><h5>Cards</h5><div class="rb-cards">${exs}</div></div>` : ''}
${rel.length ? `<div class="rb-sec"><h5>Related rulings</h5><div class="rb-rel">${rel.map(x => `<button type="button" class="rb-chip" data-rule="${esc(x.id)}">${esc(x.t)}</button>`).join('')}</div></div>` : ''}
${srcs.length ? `<div class="rb-sec"><h5>Sources</h5><ul class="rb-src">${srcs.map(([k, s]) => `<li><button type="button" class="lk" data-rbsrc="${esc(s[1])}">${esc(s[0])}</button><small>${esc(s[2] || '')}</small></li>`).join('')}</ul></div>` : ''}
<p class="rb-ver">${esc(e.v)}${e.rv ? ' · reviewed ' + esc(e.rv) : ''}${e.sd ? ' · source ' + esc(e.sd) : ''} · ${esc(e.id)}</p>
<div class="dact"><button class="btn" data-rbshare="${esc(e.id)}">${ic('share', 16)}Share this ruling</button></div>`;
  }
  return kxRbView('home');
}

/** Closes the open dialog, then runs fn once its history step is gone (opening a page earlier would be undone). */
function kxCloseThen(fn) {
  if (!(L[L.length - 1] || '').startsWith('m:')) return fn();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    removeEventListener('popstate', on);
    setTimeout(fn, 0);
  };
  const on = () => go();
  addEventListener('popstate', on);
  setTimeout(go, 400);
  closeModal();
}
/* ---------- a card's page: its rulings in the Rulebook; opening a card at one Q&A ---------- */
async function kxOpenCardQA(id, qa) {
  const c = M.get(String(id)) || cards.find(x => String(x.kid) === String(id));
  if (!c) {
    toast('This card is not in KodeX yet');
    return;
  }
  await openCard(c.id);
  if (!qa) return;
  // its Q&A load after the page opens: open and show the one asked for
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 150));
    const box = $('rul');
    if (!box || cur !== c) return;
    const d = [...box.querySelectorAll('details.qa')].find(x => new RegExp('#\\s*' + qa + '\\b').test((x.querySelector('.meta') || {}).textContent || ''));
    if (d) {
      d.open = true;
      d.classList.add('qa-hl');
      d.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (box.querySelector('details.qa') || /No Q&A|not available/i.test(box.textContent)) {
      if (i > 6) {
        toast(`Q&A #${qa} isn't in this card's saved rulings yet`);
        return;
      }
    }
  }
}
{
  const oc = window.openCard;
  window.openCard = async function (id) {
    const out = await oc.apply(this, arguments);
    try {
      const c = M.get(String(id));
      const rs = kxRbForCard(c);
      const rul = $('rul');
      if (rs.length && rul && !detail.querySelector('.rb-in')) {
        const p = document.createElement('div');
        p.className = 'panel rb-in';
        p.innerHTML = `<div class="label">${kxRbIcon(16)} In the Rulebook</div><div class="rb-inl">${rs
          .map(r => `<button type="button" class="rb-chip" data-rbopen="${esc(r.e.id)}">${esc(r.e.t)}${r.qa ? `<small>Q&amp;A #${r.qa}</small>` : ''}</button>`)
          .join('')}</div>`;
        rul.closest('.panel').after(p);
      }
    } catch (e) {}
    return out;
  };
}

/* ---------- ways in: the search page, links, opening from anywhere ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-rbopen],.rb-hits [data-rule],[data-rbq]');
  if (!b || b.closest('.mdl[data-k=rulebook]')) return;
  e.preventDefault();
  if (b.dataset.rbq) kxRulebook('q:' + b.dataset.rbq);
  else kxRulebook('e:' + (b.dataset.rbopen || b.dataset.rule));
});
(function kxRbEntry() {
  const s = document.querySelector('.search');
  if (!s || s.querySelector('.rb-open')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rb-open';
  b.innerHTML = `${kxRbIcon(16)}<span>Rulebook</span>`;
  b.setAttribute('aria-label', 'Open the MEIOCG Perfect Rulebook');
  b.onclick = () => kxRulebook();
  const st = s.querySelector('.status');
  if (st) st.appendChild(b);
  else s.appendChild(b);
})();
/** kodex.meiocg.org/#rule=KD-007, #rulebook, #card=ID&qa=N: open them once the cards are loaded. */
function kxDeepLink() {
  const h = String(location.hash || '').replace(/^#/, '');
  if (!h) return false;
  const p = new URLSearchParams(h.replace(/^\?/, ''));
  const go = () => {
    if (p.get('rule')) kxRulebook('e:' + p.get('rule'));
    else if (p.has('rulebook')) kxRulebook(p.get('rulebook') ? 'q:' + p.get('rulebook') : 'home');
    else if (p.get('card')) kxOpenCardQA(p.get('card'), p.get('qa') || '');
    else return false;
    return true;
  };
  if (!/(^|&)(rule|rulebook|card)(=|&|$)/.test(h)) return false;
  let n = 0;
  const wait = () => {
    if (typeof cards !== 'undefined' && cards.length > 1000) {
      go();
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch (e) {}
    } else if (n++ < 120) setTimeout(wait, 250);
  };
  wait();
  return true;
}
addEventListener('hashchange', kxDeepLink);
setTimeout(kxDeepLink, 50);
