/* ===================================================================================================================
   KodeX 10.5 · module: live-and-decks
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   - Live updates from MEIOCG: KodeX Control (control/index.html) publishes live/kodex-live.json on kodex.meiocg.org.
     Every edition (web, Android, iPhone) reads it on start and every few minutes, so new promo codes, exclusive skins,
     ads for the free edition and announcements reach everyone without an app update. The last copy is kept on the
     device for offline use.
   - Announcements: a count on the glowing help button; Help shows them (newest first), each with its picture and link.
   - Ads from KodeX Control in the free edition: in the ad strip where no ad network fills it (web, iPhone), once a
     day as a card ("pop" ads, every free edition), and in Help.
   - Decks: Sort (by card type, Level/Rank, ATK, name or copies), once or kept sorted.
   - Showdowns retired in 10.5: a saved choice of one becomes the one that replaced it.
   =================================================================================================================== */
IC.sort = '<path d="M7 4v16M3 16l4 4 4-4M14 6h7M14 12h5M14 18h3"/>';
IC.bell = '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>';

/* ---------- saved showdown choices (10.5) ---------- */
(() => {
  try {
    for (const k of ['finale_style', 'ace_style']) {
      const v = S.g(k, '');
      if (SHOW_OLD[v]) S.s(k, SHOW_OLD[v]);
    }
    const o = S.g('sig_show', {});
    if (o && typeof o === 'object' && Object.values(o).some(v => SHOW_OLD[v])) {
      for (const k of Object.keys(o)) if (SHOW_OLD[o[k]]) o[k] = SHOW_OLD[o[k]];
      S.s('sig_show', o);
    }
  } catch (e) {}
})();

/* ---------- the live list ---------- */
const KX_LIVE_URLS = [
  'https://kodex.meiocg.org/live/kodex-live.json',
  'https://raw.githubusercontent.com/castelnoleal/Duel-Synapse-KodeX/main/live/kodex-live.json'
];
const KX_PLATFORM = window.CastelApp && window.CastelApp.platform !== 'ios' ? 'android' : KX_IOS_APP ? 'ios' : 'web';
window.KX_LIVE = (() => {
  let data = null;
  try {
    const c = JSON.parse(localStorage.getItem('kx_live') || 'null');
    if (c && typeof c === 'object' && c.v === 1) data = c;
  } catch (e) {}
  return { data, fresh: false, at: 0 };
})();
const kxLiveOk = d => d && typeof d === 'object' && d.v === 1;
/** Shown now: between its start and end dates, for this edition and this platform. */
function kxLiveOn(x) {
  if (!x || typeof x !== 'object') return false;
  const now = Date.now(),
    t = s => (s ? Date.parse(s) : NaN);
  if (t(x.start) > now || t(x.end) <= now) return false;
  if (x.who === 'free' && PREMIUM) return false;
  if (x.who === 'premium' && !PREMIUM) return false;
  if (Array.isArray(x.where) && x.where.length && !x.where.includes(KX_PLATFORM)) return false;
  return true;
}
let kxLiveBusy = false;
async function kxLiveFetch() {
  if (kxLiveBusy || !navigator.onLine) return false;
  kxLiveBusy = true;
  try {
    for (const u of KX_LIVE_URLS) {
      try {
        const r = await fetch(u + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
        if (!r.ok) continue;
        const d = await r.json();
        if (!kxLiveOk(d)) continue;
        const was = JSON.stringify(KX_LIVE.data || {});
        KX_LIVE.data = d;
        KX_LIVE.fresh = true;
        KX_LIVE.at = Date.now();
        try {
          localStorage.setItem('kx_live', JSON.stringify(d));
        } catch (e) {}
        if (was !== JSON.stringify(d)) kxLiveChanged();
        else kxLiveSkinImgs();
        kxKeyCheck();
        return true;
      } catch (e) {}
    }
    return false;
  } finally {
    kxLiveBusy = false;
  }
}
function kxLiveChanged() {
  kxNewsBadge();
  kxNewsNotify();
  kxLiveSkinImgs();
  if (typeof kxExclusiveRefresh === 'function') kxExclusiveRefresh();
  if (typeof kxHouseRefresh === 'function') kxHouseRefresh();
}
setTimeout(kxLiveFetch, 1200);
setInterval(
  () => {
    if (!document.hidden) kxLiveFetch();
  },
  10 * 60 * 1000
);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - KX_LIVE.at > 2 * 60 * 1000) kxLiveFetch();
});
window.addEventListener('online', () => setTimeout(kxLiveFetch, 800));

/* ---------- live skins: the picture of an unlocked skin is kept on the device ---------- */
function kxLiveImgStore() {
  try {
    const o = JSON.parse(localStorage.getItem('kx_limg') || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) {
    return {};
  }
}
/** A live skin's picture as a data: URL once it is kept here ('' until then). */
function kxLiveImg(x) {
  if (!x || !/^https:/.test(String(x.img || ''))) return '';
  const v = kxLiveImgStore()[x.img];
  return typeof v === 'string' && v.startsWith('data:image/') ? v : '';
}
let kxLimgBusy = false;
async function kxLiveSkinImgs() {
  if (kxLimgBusy || !navigator.onLine) return;
  kxLimgBusy = true;
  try {
    const on = new Set();
    for (const g of kxSkinCodes()) if (!g.end || Date.now() < g.end) for (const id of g.skins) on.add(id);
    const want = (kxCodes().skins || []).filter(x => on.has(x.id) && /^https:/.test(String(x.img || '')));
    const store = kxLiveImgStore(),
      keep = {};
    let got = 0;
    for (const x of want) {
      if (store[x.img]) {
        keep[x.img] = store[x.img];
        continue;
      }
      try {
        const r = await fetch(x.img, { cache: 'no-store' });
        if (!r.ok) continue;
        const b = await r.blob();
        if (b.size > 350000 || !/^image\/(png|jpe?g|webp|gif)$/.test(b.type)) continue;
        keep[x.img] = await new Promise((ok, no) => {
          const fr = new FileReader();
          fr.onload = () => ok(String(fr.result));
          fr.onerror = no;
          fr.readAsDataURL(b);
        });
        got++;
      } catch (e) {}
    }
    try {
      localStorage.setItem('kx_limg', JSON.stringify(keep));
    } catch (e) {}
    if (got) {
      if (typeof skinsToArena === 'function') skinsToArena();
      if (typeof kxExclusiveRefresh === 'function') kxExclusiveRefresh();
    }
  } finally {
    kxLimgBusy = false;
  }
}
setTimeout(kxLiveSkinImgs, 2500);

/* ---------- links out ---------- */
function kxOpenUrl(u) {
  u = String(u || '');
  if (!/^https?:\/\//.test(u)) return;
  if (window.CastelApp && typeof CastelApp.openUrl === 'function') CastelApp.openUrl(u);
  else window.open(u, '_blank', 'noopener');
}
/** Text from KodeX Control: plain text, blank lines are paragraphs, **bold**, and [a link](https://…). */
function kxRich(t) {
  return String(t || '')
    .split(/\n{2,}/)
    .map(
      p =>
        '<p>' +
        esc(p)
          .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
          .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" data-kxurl="$2">$1</a>')
          .replace(/\n/g, '<br>') +
        '</p>'
    )
    .join('');
}
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-kxurl]');
  if (!a) return;
  e.preventDefault();
  kxOpenUrl(a.dataset.kxurl);
});

/* ---------- announcements ---------- */
const kxNews = () =>
  (KX_LIVE.data && Array.isArray(KX_LIVE.data.news) ? KX_LIVE.data.news : [])
    .filter(x => x && x.id && x.title && kxLiveOn(x))
    .sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || String(b.date || '').localeCompare(String(a.date || '')));
const kxNewsRead = () => new Set(S.g('news_read', []));
const kxNewsUnread = () => {
  const r = kxNewsRead();
  return kxNews().filter(x => !r.has(x.id));
};
function kxNewsBadge() {
  const n = kxNewsUnread().length;
  for (const id of ['bHelp', 'arHelp']) {
    const b = $(id);
    if (!b) continue;
    let d = b.querySelector('.kx-nb');
    if (!n) {
      if (d) d.remove();
      b.classList.remove('has-news');
      continue;
    }
    if (!d) {
      d = document.createElement('span');
      d.className = 'kx-nb';
      b.appendChild(d);
    }
    d.textContent = n > 9 ? '9+' : String(n);
    b.classList.add('has-news');
    b.setAttribute('aria-label', `Help and quick settings · ${n} new announcement${n === 1 ? '' : 's'}`);
  }
}
/** A phone notification for an announcement marked so in KodeX Control, once, while KodeX is open. */
function kxNewsNotify() {
  const seen = new Set(S.g('news_pushed', [])),
    fresh = kxNews().filter(x => x.push && !seen.has(x.id) && !kxNewsRead().has(x.id));
  if (!fresh.length) return;
  for (const x of fresh) seen.add(x.id);
  S.s('news_pushed', [...seen].slice(-80));
  const x = fresh[0],
    body = String(x.body || '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\*\*/g, '')
      .slice(0, 160);
  try {
    if (window.CastelApp && typeof CastelApp.notify === 'function') CastelApp.notify(x.title, body, 'kx-news');
    else if ('Notification' in window && Notification.permission === 'granted')
      new Notification(x.title, { body, icon: (document.querySelector('link[rel=icon]') || {}).href, tag: 'kx-news' });
  } catch (e) {}
}
function kxNewsHtml(list) {
  const r = kxNewsRead();
  return list
    .map(
      x =>
        `<button type="button" class="kxn-i${r.has(x.id) ? '' : ' new'}" data-news="${esc(x.id)}">${x.img && safeImg(x.img) ? `<img src="${esc(x.img)}" alt="" loading="lazy">` : `<i class="kxn-ic">${ic('bell', 20)}</i>`}<span><b>${esc(x.title)}</b><small>${esc(x.date ? new Date(x.date).toLocaleDateString() : '')}${x.pin ? ' · pinned' : ''}</small></span>${r.has(x.id) ? '' : '<em>NEW</em>'}</button>`
    )
    .join('');
}
function kxNewsOpen(id) {
  const x = kxNews().find(n => n.id === id);
  if (!x) return;
  const r = kxNewsRead();
  r.add(x.id);
  S.s('news_read', [...r].slice(-200));
  kxNewsBadge();
  const m = openModal(
    `<div class="dk-hd"><h3>${esc(x.title)}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 ${x.img && safeImg(x.img) ? `<img class="kxn-hero" src="${esc(x.img)}" alt="">` : ''}
 <p class="note">${esc(x.date ? new Date(x.date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '')} · MEIOCG</p>
 <div class="kxn-body">${kxRich(x.body)}</div>
 <div class="dact">${x.url ? `<button class="btn p" data-newsgo>${esc(x.cta || 'Open')}</button>` : ''}<button class="btn" data-close>Close</button></div>`,
    'kxn-dlg',
    'news'
  );
  const go = m.querySelector('[data-newsgo]');
  if (go) go.onclick = () => kxOpenUrl(x.url);
}
function kxNewsAll() {
  const list = kxNews();
  const m = openModal(
    `<div class="dk-hd"><h3>Announcements</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 <div class="kxn-list">${list.length ? kxNewsHtml(list) : '<p class="note">No announcements right now.</p>'}</div>`,
    'big',
    'newsall'
  );
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-news]');
    if (b) kxNewsOpen(b.dataset.news);
  });
}
/* Help: the announcements first (and, in the free edition, an ad from MEIOCG) */
function kxHelpLive() {
  kxHelp();
  const m = document.querySelector('.mdl .kh-dlg');
  if (!m) return;
  const list = kxNews(),
    ad = PREMIUM ? null : kxLiveAds('help')[0];
  let html = '';
  if (list.length)
    html += `<section class="kxn-sec"><div class="kxn-hd"><b>${ic('bell', 16)} Announcements</b>${list.length > 3 ? '<button type="button" class="kxn-more" data-newsall>See all</button>' : ''}</div><div class="kxn-list">${kxNewsHtml(list.slice(0, 3))}</div></section>`;
  if (ad) html += kxAdCard(ad, 'help');
  if (!html) return;
  const s = m.querySelector('.kh-s');
  (s || m.querySelector('.dk-hd')).insertAdjacentHTML('afterend', html);
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-news]');
    if (b) {
      kxNewsOpen(b.dataset.news);
      return;
    }
    if (e.target.closest('[data-newsall]')) kxNewsAll();
  });
  kxAdBind(m);
}
(function () {
  for (const id of ['bHelp', 'arHelp']) {
    const b = $(id);
    if (b) b.onclick = kxHelpLive;
  }
  kxNewsBadge();
})();

/* ---------- ads from KodeX Control (free edition) ---------- */
/** The ads for a place: 'strip' (the ad strip), 'pop' (a card once a day) or 'help'. */
function kxLiveAds(place) {
  if (PREMIUM || !KX_LIVE.data || !Array.isArray(KX_LIVE.data.ads)) return [];
  return KX_LIVE.data.ads.filter(
    a =>
      a &&
      a.id &&
      a.title &&
      kxLiveOn(a) &&
      (place === 'pop' ? !!a.pop : place === 'strip' ? a.strip !== false : a.help !== false)
  );
}
function kxAdCard(a, place) {
  return `<button type="button" class="kxad kxad-${place}" data-kxad="${esc(a.id)}">${a.img && safeImg(a.img) ? `<img src="${esc(a.img)}" alt="" loading="lazy">` : ''}<span><small>From MEIOCG</small><b>${esc(a.title)}</b>${a.text ? `<i>${esc(a.text)}</i>` : ''}</span>${a.url ? `<em>${esc(a.cta || 'Open')}</em>` : ''}</button>`;
}
function kxAdBind(root) {
  root.querySelectorAll('[data-kxad]').forEach(b => {
    b.onclick = () => {
      const a = (KX_LIVE.data.ads || []).find(x => x.id === b.dataset.kxad);
      if (!a) return;
      if (a.action === 'premium' && typeof openPremiumInfo === 'function') openPremiumInfo();
      else if (a.action === 'redeem') kxRedeem();
      else kxOpenUrl(a.url);
    };
  });
}
/* once a day: a "pop" ad as a card, a few seconds after KodeX opens */
setTimeout(() => {
  const a = kxLiveAds('pop'),
    day = new Date().toISOString().slice(0, 10),
    seen = S.g('ad_pop', {}) || {};
  const pick = a.find(x => seen[x.id] !== day);
  if (!pick || document.querySelector('.mdl')) return;
  seen[pick.id] = day;
  S.s('ad_pop', seen);
  const m = openModal(
    `<div class="dk-hd"><h3>${esc(pick.title)}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 ${pick.img && safeImg(pick.img) ? `<img class="kxn-hero" src="${esc(pick.img)}" alt="">` : ''}
 ${pick.text ? `<div class="kxn-body">${kxRich(pick.text)}</div>` : ''}
 <p class="note kxad-note">From MEIOCG · KodeX Premium has no ads</p>
 <div class="dact"><button class="btn" data-close>Close</button>${pick.url || pick.action ? `<button class="btn p" data-kxad="${esc(pick.id)}">${esc(pick.cta || 'Open')}</button>` : ''}</div>`,
    'kxn-dlg',
    'adpop'
  );
  kxAdBind(m);
}, 6000);

/* ---------- decks: sort ---------- */
const KX_SORTS = [
  ['type', 'Card type', 'Monsters, then Spells, then Traps; Extra Deck by Fusion, Synchro, Xyz, Link'],
  ['level', 'Level / Rank', 'Highest Level, Rank or Link Rating first'],
  ['atk', 'ATK', 'Strongest monsters first'],
  ['name', 'Name', 'A to Z'],
  ['qty', 'Copies', 'Three-ofs first']
];
function kxSortInfo(c) {
  const x = resolveDeckCard(c) || {},
    t = String(x.type || c.type || '').toLowerCase(),
    grp = /spell/.test(t)
      ? 6
      : /trap/.test(t)
        ? 7
        : /fusion/.test(t)
          ? 2
          : /synchro/.test(t)
            ? 3
            : /xyz/.test(t)
              ? 4
              : /link/.test(t)
                ? 5
                : /ritual/.test(t)
                  ? 1
                  : 0;
  const mon = grp < 6;
  return {
    grp,
    mon,
    lv: mon ? +(x.lv || x.rk || x.lk || 0) : -1,
    atk: mon ? (x.atk == null || x.atk < 0 ? -1 : +x.atk) : -2,
    name: String(c.name || x.name || '').toLowerCase(),
    qty: +c.qty || 1
  };
}
function kxSortDeck(d, how) {
  const info = new Map(d.cards.map(c => [c, kxSortInfo(c)])),
    by = (a, b) => a.name.localeCompare(b.name);
  const cmp = {
    type: (a, b) => a.grp - b.grp || b.lv - a.lv || by(a, b),
    level: (a, b) => b.lv - a.lv || a.grp - b.grp || by(a, b),
    atk: (a, b) => b.atk - a.atk || by(a, b),
    name: by,
    qty: (a, b) => b.qty - a.qty || a.grp - b.grp || by(a, b)
  }[how];
  if (!cmp) return false;
  const order = ['main', 'extra', 'side'],
    before = d.cards.map(c => c.id + c.section).join();
  d.cards = d.cards
    .map((c, i) => [c, i])
    .sort(
      (p, q) =>
        order.indexOf(p[0].section) - order.indexOf(q[0].section) || cmp(info.get(p[0]), info.get(q[0])) || p[1] - q[1]
    )
    .map(p => p[0]);
  return before !== d.cards.map(c => c.id + c.section).join();
}
function kxSortDialog(id) {
  const a = deckStore(),
    d = a.find(x => String(x.id) === String(id));
  if (!d) return;
  const cur = d.sort || S.g('deck_sort', 'type');
  const m = openModal(
    `<div class="dk-hd"><h3>Sort cards</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 <div class="kxs-opts" role="radiogroup" aria-label="Sort by">${KX_SORTS.map(([k, l, s]) => `<button type="button" role="radio" aria-checked="${k === cur}" class="kxs-o${k === cur ? ' on' : ''}" data-sortk="${k}"><b>${esc(l)}</b><small>${esc(s)}</small></button>`).join('')}</div>
 <label class="kxs-keep"><input type="checkbox" id="kxsKeep"${d.sort ? ' checked' : ''}> <span>Keep this deck sorted<small>Cards you add go in their place</small></span></label>
 <div class="dact"><button class="btn" data-close>Cancel</button><button class="btn p" data-sortgo>Sort</button></div>`,
    '',
    'sort'
  );
  let k = cur;
  m.querySelectorAll('[data-sortk]').forEach(
    b =>
      (b.onclick = () => {
        k = b.dataset.sortk;
        m.querySelectorAll('[data-sortk]').forEach(x => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-checked', String(x === b));
        });
      })
  );
  m.querySelector('[data-sortgo]').onclick = () => {
    const a2 = deckStore(),
      d2 = a2.find(x => String(x.id) === String(id));
    if (!d2) return;
    kxSortDeck(d2, k);
    if (m.querySelector('#kxsKeep').checked) d2.sort = k;
    else delete d2.sort;
    S.s('deck_sort', k);
    saveDecks(a2);
    closeModal();
    toast('Sorted by ' + KX_SORTS.find(x => x[0] === k)[1].toLowerCase());
    showDeck(d2.id);
  };
}
{
  const sd = showDeck;
  showDeck = function (deckId) {
    // a deck kept sorted is sorted again before it shows (after cards were added or moved)
    try {
      const a = deckStore(),
        d = a.find(x => String(x.id) === String(deckId));
      if (d && d.sort && kxSortDeck(d, d.sort)) saveDecks(a);
    } catch (e) {}
    sd.apply(this, arguments);
    const t = document.querySelector('#tb .dk-tools');
    if (t && !t.querySelector('[data-sortdeck]')) {
      const b = document.createElement('button');
      b.className = 'dk-tl';
      b.dataset.sortdeck = String(deckId);
      b.innerHTML = `${ic('sort')}<span>Sort</span>`;
      b.onclick = () => kxSortDialog(deckId);
      const after = t.querySelector('[data-cardlist]');
      if (after) after.after(b);
      else t.prepend(b);
    }
  };
}
