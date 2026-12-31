/* ===================================================================================================================
   KodeX 10.5.5 · module: deck-search-and-banlists
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   - Deck building: "Add cards" searches every card right on the deck page (name, archetype, effect text) with
     Monster / Spell / Trap / Extra Deck chips. Each result adds to the Main or Extra Deck, the Side Deck, or takes a
     copy out, and shows how many the deck has and its status on the deck's list. The search stays open while you
     build; the deck updates behind it.
   - Each deck has its own banlist: OCG, TCG, Asian-English or No limits (the list button next to its legality). The
     deck is marked and checked with that list, and the Arena checks it with that list by default. Choosing a list
     never takes a card out of a deck.
   - Settings: the version card opens to the notes of this version (kxNotes()).
   =================================================================================================================== */
/** What is new in this version, shown when the version card in Settings is opened. */
function kxNotes() {
  return {
    version: '10.5.8',
    date: 'January 2027',
    items: [
      'Offline database: downloads of pictures and rulings pause when the connection drops and carry on by themselves when it is back. A picture cut short is never kept, failures are retried, and whatever is already saved works offline even if the download did not finish.',
      'The card database loads on slow connections too, with progress, and from a backup copy if kodex.meiocg.org is unreachable.',
      'Duel Arena: new Fusion (the materials circle into a vortex and become the monster), Synchro (the Tuner’s rings, the stars and the beam) and Pendulum (pillars, Scales, scale markers, the swing and the portal) Summon animations.',
      'Duel Arena card details show the materials attached, counters, status effects with their source, and the game’s rules on the card: how it was summoned, summoned or Set this turn, attacked, equips and targets.',
      'Also in 10.5.7: the Rulebook updates itself, no app update needed.'
    ]
  };
}

/* ---------- each deck's list ---------- */
function kxDeckBanPicker(id) {
  const d = deckById(id);
  if (!d) return;
  const cur = KX_BAN_ALL[d.banlist] ? d.banlist : '';
  const opt = (k, l, sub) =>
    `<button type="button" role="radio" class="kx-bp${(k || '') === cur ? ' on' : ''}" aria-checked="${(k || '') === cur}" data-bpick="${k}"><b>${esc(l)}</b><small>${esc(sub)}</small></button>`;
  const m = openModal(
    `<div class="dk-hd"><h3>Banlist for ${esc(d.name)}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
<p class="kx-bp-n">The deck is marked and checked with this list, and the Duel Arena uses it for this deck by default. No card is taken out.</p>
<div class="kx-bps" role="radiogroup" aria-label="Banlist">${opt('', 'Follow KodeX', `The list chosen in Banlist (now ${KX_BAN_NAME[kxBanList()]})`)}${opt('ocg', 'OCG', 'Japan and Asia, Japanese cards')}${opt('tcg', 'TCG', 'Rest of the world')}${opt('ae', 'Asian-English', 'Asian English-language events')}${opt('none', 'No limits', 'Any card, up to 3 copies: casual and testing')}</div>`,
    'kx-bp-dlg'
  );
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-bpick]');
    if (!b) return;
    const a = deckStore(),
      x = a.find(y => String(y.id) === String(id));
    if (!x) return;
    if (b.dataset.bpick) x.banlist = b.dataset.bpick;
    else delete x.banlist;
    saveDecks(a);
    try {
      kxpDecksToArena();
    } catch (er) {}
    closeModal();
    toast(b.dataset.bpick ? `${x.name}: ${KX_BAN_ALL[b.dataset.bpick]} list` : `${x.name} follows KodeX's list`);
    showDeck(id);
  });
}
// the deck's list survives normalizing (normalizeDeck rebuilds the deck object's cards only)
document.addEventListener(
  'click',
  e => {
    const b = e.target.closest('[data-deckban]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    kxDeckBanPicker(b.dataset.deckban);
  },
  true
);

/* ---------- search and add cards from the deck page ---------- */
const KX_DS_KINDS = [
  ['', 'All'],
  ['monster', 'Monster'],
  ['spell', 'Spell'],
  ['trap', 'Trap'],
  ['extra', 'Extra Deck']
];
function kxDeckSearch(id) {
  let kind = '',
    qtxt = '';
  const m = openModal(
    `<div class="dk-hd"><h3>Add cards</h3><button class="ibtn" data-close aria-label="Done">${ic('x')}</button></div>
<div class="kh-s kx-ds-s">${ic('search', 18)}<input id="kxDsQ" type="search" placeholder="Card name, archetype or effect" autocomplete="off" enterkeyhint="search" aria-label="Search cards to add"></div>
<div class="kx-ds-k" role="radiogroup" aria-label="Card kind">${KX_DS_KINDS.map(([k, l]) => `<button type="button" role="radio" data-dsk="${k}" aria-checked="${k === ''}" class="${k === '' ? 'on' : ''}">${l}</button>`).join('')}</div>
<div class="kx-ds-sum" id="kxDsSum"></div>
<div class="kx-ds-l" id="kxDsL"></div>
<div class="dact"><button class="btn p" data-close>Done</button></div>`,
    'big kx-ds-dlg',
    'kxds'
  );
  const inp = m.querySelector('#kxDsQ'),
    out = m.querySelector('#kxDsL'),
    sum = m.querySelector('#kxDsSum');
  const deck = () => deckById(id);
  const fitsKind = c => {
    const t = String(c.type || '');
    if (!kind) return true;
    if (kind === 'extra') return extraType(c);
    if (kind === 'monster') return /monster/i.test(t) && !extraType(c);
    if (kind === 'spell') return /spell/i.test(t);
    return /trap/i.test(t);
  };
  const find = () => {
    const s = nt(qtxt);
    if (!s) return [];
    const w = s.split(' ').filter(Boolean),
      res = [];
    for (const k of K) {
      if (!fitsKind(k.c)) continue;
      const sc = score(k, s, w);
      if (sc) res.push([sc, k.c]);
    }
    res.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
    return res.slice(0, 60).map(x => x[1]);
  };
  const row = (c, d) => {
    const list = kxDeckBan(d),
      ban = kxBanIn(c, list),
      inD = copiesOf(d, c),
      sec = extraType(c) ? 'extra' : 'main',
      inMain = d.cards.filter(x => String(x.id) === String(c.id) && x.section === sec).reduce((n, x) => n + x.qty, 0),
      inSide = d.cards.filter(x => String(x.id) === String(c.id) && x.section === 'side').reduce((n, x) => n + x.qty, 0),
      full = inD >= 3;
    const tag = ban in BANMAX ? `<em class="tg lgl l${BANMAX[ban]}">${ban === 'Forbidden' ? 'Banned' : esc(ban)}</em>` : '';
    return `<div class="kx-ds-r" data-dsid="${esc(c.id)}"><button type="button" class="kx-ds-c" data-quickview="${esc(c.id)}" aria-label="Details ${esc(c.name)}">${c.sm || c.img ? `<img src="${esc(c.sm || c.img)}" alt="" loading="lazy" data-id="${esc(c.id)}">` : '<i></i>'}<span><b>${esc(c.name)}</b><small>${esc(c.type || '')}${tag ? ' ' : ''}${tag}</small></span></button>
<span class="kx-ds-a"><span class="kx-ds-n" aria-label="${inD} in deck">${inD ? '×' + inD : ''}</span><button type="button" class="kx-ds-b minus" data-dsop="-" aria-label="Take one ${esc(c.name)} out"${inMain || inSide ? '' : ' disabled'}>−</button><button type="button" class="kx-ds-b add" data-dsop="${sec}" aria-label="Add one to the ${SEC[sec]} Deck"${full ? ' disabled' : ''}>+ ${sec === 'extra' ? 'Extra' : 'Main'}</button><button type="button" class="kx-ds-b side" data-dsop="side" aria-label="Add one to the Side Deck"${full ? ' disabled' : ''}>+ Side</button></span></div>`;
  };
  const draw = () => {
    const d = deck();
    if (!d) return closeModal();
    normalizeDeck(d);
    sum.innerHTML = `<b>${esc(d.name)}</b> · Main ${cnt(d, 'main')} · Extra ${cnt(d, 'extra')} · Side ${cnt(d, 'side')} · ${esc(KX_BAN_ALL[kxDeckBan(d)])}`;
    if (!qtxt.trim()) {
      out.innerHTML = `<p class="kh-none">Type a card name, an archetype or words from its effect.</p>`;
      return;
    }
    const xs = find();
    out.innerHTML = xs.length ? xs.map(c => row(c, d)).join('') : '<p class="kh-none">No cards found.</p>';
  };
  const redrawRow = cid => {
    const d = deck(),
      c = M.get(String(cid)),
      r = out.querySelector(`[data-dsid="${CSS.escape(String(cid))}"]`);
    if (d && c && r) r.outerHTML = row(c, d);
    if (d) sum.innerHTML = `<b>${esc(d.name)}</b> · Main ${cnt(d, 'main')} · Extra ${cnt(d, 'extra')} · Side ${cnt(d, 'side')} · ${esc(KX_BAN_ALL[kxDeckBan(d)])}`;
  };
  let tm = 0;
  inp.addEventListener('input', () => {
    clearTimeout(tm);
    tm = setTimeout(() => {
      qtxt = inp.value;
      draw();
    }, 140);
  });
  m.addEventListener('click', e => {
    const k = e.target.closest('[data-dsk]');
    if (k) {
      kind = k.dataset.dsk;
      m.querySelectorAll('[data-dsk]').forEach(b => {
        b.classList.toggle('on', b === k);
        b.setAttribute('aria-checked', String(b === k));
      });
      draw();
      return;
    }
    const op = e.target.closest('[data-dsop]');
    if (!op) return;
    e.stopPropagation();
    const cid = op.closest('[data-dsid]').dataset.dsid,
      c = M.get(String(cid)),
      a = deckStore(),
      d = a.find(x => String(x.id) === String(id));
    if (!c || !d) return;
    if (op.dataset.dsop === '-') {
      // take one out: the Side Deck first only when the Main/Extra Deck has none
      const sec = extraType(c) ? 'extra' : 'main';
      if (!dropCopy(d, c.id, sec)) dropCopy(d, c.id, 'side');
    } else {
      const r = addCopy(d, c, op.dataset.dsop);
      if (r !== 'ok') {
        toast(r);
        return;
      }
      const ban = kxBanIn(c, kxDeckBan(d));
      if (ban in BANMAX && copiesOf(d, c) > BANMAX[ban]) toast(`${c.name} is ${ban} in the ${KX_BAN_ALL[kxDeckBan(d)]} list: added, and the deck's legality shows it`);
    }
    saveDecks(a);
    redrawRow(cid);
    // the deck page behind follows at once
    if (L.includes('tool') && String(window.activeDeckId) === String(id)) showDeck(id);
  });
  draw();
  setTimeout(() => inp.focus(), 80);
}
{
  const sd = showDeck;
  showDeck = function (deckId) {
    const d = deckById(deckId);
    // the deck's cards are marked with the deck's own list while it shows
    kxDeckBanNow = d ? kxDeckBan(d) : null;
    try {
      sd.apply(this, arguments);
    } finally {
      kxDeckBanNow = null;
    }
    const tb = $('tb');
    if (!tb || tb.querySelector('.kx-ds-open')) return;
    const view = tb.querySelector('.dk-tools');
    if (!view) return;
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.className = 'kx-ds-open';
    bar.innerHTML = `${ic('search', 18)}<span>Search cards to add…</span><b>${ic('plus', 16)}Add cards</b>`;
    bar.onclick = () => kxDeckSearch(deckId);
    view.after(bar);
  };
}
