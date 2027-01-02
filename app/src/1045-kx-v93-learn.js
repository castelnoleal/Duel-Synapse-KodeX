/* ===================================================================================================================
   KodeX 10.5.11 · module: learn
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   Getting started:
   - The beginner deck: "Beginner: Harpie Ladies" (Castel Noleal's list) is added to Decks on the first start. If it is
     deleted it stays deleted; Settings › Learn KodeX and Help can add it back.
   - The quick tour (kxTour): on the very first start, once the splash screen is gone, a short animated tour lights up
     the main buttons one by one (search, scan, filters, Rulebook, the card list, Test, Decks, Settings, Help) with a
     line on each. Next / Back / Skip; replay it from Help (?) or Settings › Learn KodeX.
   - How to play (kxLearn): opens the Duel Arena's guided duel (duel/tutorial.js): the beginner deck against
     Synapse AI, with a coach that shows what to tap and why. From Help, Settings and the end of the tour.
   =================================================================================================================== */
const KX_BEGINNER_ID = 'kx-beginner-harpie';
const KX_BEGINNER_LIST = {
  12206212: 1, 91932350: 2, 73001017: 3, 12800777: 2, 78636495: 3, 31553716: 2, 82005435: 1, 84834865: 3, 43586926: 1, 71413901: 1,
  45778932: 3, 90219263: 3, 14087893: 2, 71044499: 2, 70828912: 1, 45986603: 1, 44763025: 1, 79571449: 1, 55144522: 1, 19613556: 1,
  5318639: 1, 97077563: 1, 44095762: 1, 83555666: 1, 53582587: 1
};
/** Adds the beginner deck to Decks (first in the list). Returns false when it is already there. */
function kxAddBeginner() {
  const a = deckStore();
  if (a.some(d => String(d.id) === KX_BEGINNER_ID)) return false;
  const cards = Object.entries(KX_BEGINNER_LIST).map(([id, qty]) => {
    const c = typeof M !== 'undefined' && M.get(String(id));
    return { id: String(id), name: c ? c.name : 'Card ' + id, kid: c ? c.kid || null : null, section: 'main', qty };
  });
  a.unshift({
    id: KX_BEGINNER_ID,
    name: 'Beginner: Harpie Ladies',
    cards,
    created: Date.now(),
    icon: '',
    banlist: 'none',
    note: 'A beginner deck by MEIOCG: simple, strong monsters and classic Spells and Traps. Used in How to play.'
  });
  saveDecks(a);
  return true;
}
{
  // on the first start (after the card list is in, so the deck has its card names)
  const once = setInterval(() => {
    if (!cards || cards.length < 1000) return;
    clearInterval(once);
    if (!S.g('kx_beginner_added', false)) {
      kxAddBeginner();
      S.s('kx_beginner_added', true);
    }
  }, 700);
}

/* ---------- the quick tour ---------- */
const KX_TOUR = [
  { t: 'Welcome to KodeX', x: 'Every Yu-Gi-Oh! card, its official rulings, your decks and the Duel Arena, in one app. Here is a 30-second tour.' },
  { q: ['#q', '.search'], t: 'Search anything', x: 'Type a card name, words from its text, a passcode or an archetype. Rules and rulings from the MEIOCG Perfect Rulebook show up here too.' },
  { q: ['#bScan'], t: 'Scan a real card', x: 'Point your camera at a card to open it.' },
  { q: ['#bFil', '.kx-filbtn', '[aria-label="Filters"]'], t: 'Filters', x: 'Narrow the list by card type, Attribute, Level, ATK and more.' },
  { q: ['.rb-open'], t: 'The Rulebook', x: 'Every rule, term and ruling case, by chapter, with the cards they are about.' },
  { q: ['#list .card, #list .row, #list > *', '#list'], t: 'Cards and rulings', x: 'Tap a card for its text, its official Q&A rulings and the Rulebook entries about it.' },
  { q: ['#nTest'], t: 'Test: the Duel Arena', x: 'Playtest your decks, duel Synapse AI, or play friends online and nearby.' },
  { q: ['#nDeck'], t: 'Decks', x: 'Build, import and analyze decks. A beginner deck, Harpie Ladies, is already there for you.' },
  { q: ['#bSet'], t: 'Settings', x: 'Theme, your profile, the offline database (pictures and rulings without internet), and Premium. You can replay this tour from here.' },
  { q: ['#bHelp'], t: 'Help', x: 'Find any feature, replay this tour, or learn to play Yu-Gi-Oh! in a guided duel.' },
  { t: 'You are ready', x: 'New to Yu-Gi-Oh!? Learn to play in a guided duel with the beginner deck against Synapse AI. It takes about 10 minutes.', end: true }
];
let kxTourEl = null;
function kxTourVisible(q) {
  for (const s of q)
    for (const e of document.querySelectorAll(s)) {
      const r = e.getBoundingClientRect();
      if (r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden') return e;
    }
  return null;
}
function kxTour() {
  if (kxTourEl) kxTourEl.remove();
  // the tour shows the search page: close what is open over it
  try {
    while (topIsModal()) closeModal();
  } catch (e) {}
  if ($('nSearch') && !$('nSearch').classList.contains('on')) $('nSearch').click();
  const el = document.createElement('div');
  el.id = 'kxTour';
  el.innerHTML = `<div class="kt-spot"></div><div class="kt-card" role="dialog" aria-label="Quick tour"><div class="kt-top"><span class="kt-badge">Quick tour</span><span class="kt-dots"></span><button class="kt-x" data-kt="skip" aria-label="Close the tour">${ic('x', 18)}</button></div><h4></h4><p></p><div class="kt-acts"></div></div>`;
  document.body.append(el);
  kxTourEl = el;
  let i = 0;
  const spot = el.querySelector('.kt-spot'),
    card = el.querySelector('.kt-card');
  const show = () => {
    const s = KX_TOUR[i],
      target = s.q ? kxTourVisible(s.q) : null;
    if (s.q && !target) {
      // that button isn't on this screen (say, no camera): go on to the next one
      i += i < KX_TOUR.length - 1 ? 1 : 0;
      if (KX_TOUR[i] !== s) return show();
    }
    card.querySelector('h4').textContent = s.t;
    card.querySelector('p').textContent = s.x;
    card.querySelector('.kt-dots').innerHTML = KX_TOUR.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    card.querySelector('.kt-acts').innerHTML = s.end
      ? `<button class="btn p" data-kt="learn">${ic('play', 18)}Learn to play</button><button class="btn" data-kt="done">I'm ready</button>`
      : `${i ? `<button class="btn" data-kt="back">${ic('back', 18)}Back</button>` : ''}<button class="btn p" data-kt="next">${i ? 'Next' : 'Start the tour'}</button>${i ? '' : `<button class="btn ghost" data-kt="skip">Skip</button>`}`;
    const W = innerWidth,
      H = innerHeight;
    if (target) {
      const r = target.getBoundingClientRect(),
        pad = 8;
      Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px', borderRadius: Math.min(22, r.height / 2 + pad) + 'px' });
      spot.classList.remove('none');
      const below = r.top + r.height / 2 < H * 0.55;
      card.classList.toggle('at-top', !below);
      card.classList.toggle('at-bottom', below);
    } else {
      Object.assign(spot.style, { left: W / 2 + 'px', top: H / 2 + 'px', width: '0px', height: '0px' });
      spot.classList.add('none');
      card.classList.remove('at-top', 'at-bottom');
    }
    card.classList.remove('kt-in');
    void card.offsetWidth;
    card.classList.add('kt-in');
  };
  const end = () => {
    S.s('kx_tour_done', true);
    el.classList.add('kt-out');
    setTimeout(() => el.remove(), 300);
    if (kxTourEl === el) kxTourEl = null;
    removeEventListener('resize', show);
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-kt]');
    if (!b) return;
    const k = b.dataset.kt;
    if (k === 'next') i = Math.min(KX_TOUR.length - 1, i + 1);
    else if (k === 'back') i = Math.max(0, i - 1);
    else if (k === 'skip' || k === 'done') return end();
    else if (k === 'learn') {
      end();
      return kxLearn();
    }
    show();
  });
  addEventListener('resize', show);
  show();
}
/** How to play: the guided duel in the Duel Arena. */
function kxLearn() {
  const h = 'tutorial&n=' + Date.now().toString(36);
  if (typeof kxInArena === 'function' && kxInArena()) {
    const f = $('arenaFrame');
    try {
      f.contentWindow.location.hash = h;
      return;
    } catch (e) {}
  }
  openArena(h);
}
// the first start: the tour, once the splash screen is gone and nothing else is open
{
  const t0 = Date.now(),
    wait = setInterval(() => {
      if (S.g('kx_tour_done', false)) return clearInterval(wait);
      if (Date.now() - t0 > 120000) return clearInterval(wait);
      if (document.getElementById('kxSplash') || !cards || cards.length < 1000) return;
      if (topIsModal() || document.querySelector('.kx-pop, .kx-popad')) return;
      clearInterval(wait);
      setTimeout(() => {
        if (!S.g('kx_tour_done', false) && !topIsModal()) kxTour();
      }, 900);
    }, 600);
}
/* ---------- Settings › Learn KodeX ---------- */
function kxLearnSettings() {
  const sb = document.querySelector('#Lset .sb');
  if (!sb || sb.querySelector('#kxLearnSec')) return;
  const prem = [...sb.querySelectorAll('.sec')].find(x => /Premium/.test(x.textContent)) || sb.querySelector('.sec');
  const chev = `<svg class="i" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
  const sec = document.createElement('div');
  sec.className = 'sec';
  sec.id = 'kxLearnSec';
  sec.textContent = 'Learn KodeX';
  const grp = document.createElement('div');
  grp.className = 'grp';
  grp.innerHTML = `<button class="lnk" id="bTour">${ic('star', 22)}<span>Quick tour of KodeX</span>${chev}</button>
  <button class="lnk" id="bLearn">${ic('play', 22)}<span>How to play Yu-Gi-Oh! (guided duel)</span>${chev}</button>
  <button class="lnk" id="bBeginner">${ic('deck', 22)}<span>Add the beginner deck (Harpie Ladies)</span>${chev}</button>`;
  if (prem) {
    prem.before(sec);
    sec.after(grp);
  } else sb.prepend(sec, grp);
  grp.querySelector('#bTour').onclick = () => {
    history.back();
    setTimeout(kxTour, 350);
  };
  grp.querySelector('#bLearn').onclick = () => {
    history.back();
    setTimeout(kxLearn, 350);
  };
  grp.querySelector('#bBeginner').onclick = () => toast(kxAddBeginner() ? 'Beginner deck added to Decks' : 'The beginner deck is already in Decks');
}
kxLearnSettings();
setTimeout(kxLearnSettings, 1500);
// Help (?) finds them too
if (typeof KXH !== 'undefined') {
  KXH.unshift(
    ['Quick tour', 'tour guide intro walkthrough start tutorial features how to use', () => kxTour()],
    ['How to play Yu-Gi-Oh!', 'learn play tutorial guide beginner rules how to duel basics lesson', () => kxLearn()],
    ['Beginner deck', 'beginner starter deck harpie', () => toast(kxAddBeginner() ? 'Beginner deck added to Decks' : 'The beginner deck is already in Decks')]
  );
}
