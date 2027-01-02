/* ---------- layers + Android back button ---------- */
const L = [];
const view0 = (n, on) => {
  if (n === 'dv' || n === 'noop' || !n) return;
  if (n.startsWith('m:')) {
    if (!on) {
      const e = document.getElementById(n.slice(2));
      if (e) e.remove();
    }
    return;
  }
  if (on && n !== 'detail')
    setTimeout(() => {
      const b = $('L' + n).querySelector('[data-close]');
      if (b) b.focus();
    }, 60);
  if (n === 'detail') {
    // the results keep their place: back from a card returns to where the list was, not to the top
    if (on && !list.hidden) view0.listTop = $('main').scrollTop;
    detail.hidden = !on;
    list.hidden = on;
    if (on) $('main').scrollTop = 0;
    else if (view0.listTop) {
      const y = view0.listTop;
      $('main').scrollTop = y;
      requestAnimationFrame(() => {
        if (!list.hidden) $('main').scrollTop = y;
      });
    }
  } else $('L' + n).classList.toggle('open', on);
};

/* KodeX Premium trial: 5 days, once per device, then back to free on its own (see module premium-pitch-and-trial) */ const KX_TRIAL =
  (() => {
    const D = 5 * 864e5;
    let t = null;
    try {
      t = JSON.parse(localStorage.getItem('kx_trial') || 'null');
    } catch (e) {}
    const now = Date.now(),
      start = (t && +t.start) || 0;
    const active = !!start && now >= start - 6e4 && now - start < D;
    return { start, used: !!start, active, left: active ? start + D - now : 0 };
  })();
/* KodeX Premium by code: a signed key or a promo code from MEIOCG unlocks Premium in the free app (checked again on every
   start by kxKeyCheck in module premium-codes; a code that does not check out is removed). */
const KX_KEY = (() => {
  let k = null;
  try {
    k = JSON.parse(localStorage.getItem('kx_key') || 'null');
  } catch (e) {}
  const now = Date.now(),
    end = (k && +k.end) || 0;
  const active = !!(k && k.code && (!end || now < end));
  return {
    code: active ? String(k.code) : '',
    kind: (k && k.kind) || '',
    end,
    active,
    name: (k && k.name) || '',
    live: !!(k && k.live)
  };
})();
const PREMIUM =
  (document.querySelector('meta[name=kodex-edition]') || {}).content === 'premium' || KX_TRIAL.active || KX_KEY.active;
/* no ad while a trial or a code runs (html.kx-trial hides it) */
if (
  (KX_TRIAL.active || KX_KEY.active) &&
  (document.querySelector('meta[name=kodex-edition]') || {}).content !== 'premium'
)
  document.documentElement.classList.add('kx-trial');
const SKIN_T = [
  ['field', 'Field'],
  ['sleeve', 'Main Deck sleeves'],
  ['xsleeve', 'Extra Deck sleeves']
];
const safeImg = u => {
  u = String(u || '');
  return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(u) || /^https:\/\/[^\s"'()<>\\]+$/.test(u)
    ? u
    : '';
};
function skinPacks() {
  if (!skinPacks.v) {
    let a = [];
    try {
      a = JSON.parse(document.getElementById('kx-skin-packs').textContent);
    } catch (e) {}
    skinPacks.v = (Array.isArray(a) ? a : [])
      .filter(x => x && x.id && safeImg(x.img) && SKIN_T.some(t => t[0] === x.type))
      .map(x => ({ id: 'p:' + x.id, type: x.type, name: String(x.name || ''), img: x.img, pre: 1 }));
  }
  // exclusive skins unlocked with a code (v81, module premium-codes): theirs while the code lasts
  return [...skinPacks.v, ...skinExclusive()];
}
/** Exclusive skins (app/premium-codes.json → "skins") that a redeemed code has unlocked on this device, now. */
function skinExclusive() {
  const cat = ((typeof kxCodes === 'function' ? kxCodes() : window.KX_CODES || {}).skins || []).filter(
    x => x && x.id && safeImg(x.img) && SKIN_T.some(t => t[0] === x.type)
  );
  if (!cat.length) return [];
  let got = [];
  try {
    got = JSON.parse(localStorage.getItem('kx_skin_codes') || '[]');
  } catch (e) {}
  const now = Date.now(),
    on = new Set();
  for (const g of Array.isArray(got) ? got : [])
    if (g && (!g.end || now < g.end)) for (const id of g.skins || []) on.add(id);
  return cat
    .filter(x => on.has(x.id))
    .map(x => ({
      id: 'x:' + x.id,
      type: x.type,
      name: String(x.name || ''),
      // a live skin's picture is kept on the device once unlocked (the Arena only takes pictures it is given)
      img: (typeof kxLiveImg === 'function' && kxLiveImg(x)) || x.img,
      pre: 1,
      exc: 1
    }));
}
function skinsOwn() {
  try {
    const a = JSON.parse(localStorage.getItem('kx_skins') || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}
function skinsSave(a) {
  try {
    localStorage.setItem('kx_skins', JSON.stringify(a));
    return true;
  } catch (e) {
    toast('Not enough space for that picture');
    return false;
  }
}
const skinSel = () => S.g('skin_sel', {});
function skinImg(t) {
  const id = skinSel()[t];
  if (!id) return '';
  // Premium: every skin; the free edition: an exclusive skin unlocked with a code
  const s = (PREMIUM ? [...skinPacks(), ...skinsOwn()] : skinExclusive()).find(x => x.id === id && x.type === t);
  return s ? safeImg(s.img) : '';
}
const FIELD0 = { zoom: 100, x: 50, y: 50, dim: 35 };
function fieldCfg(id) {
  return Object.assign({}, FIELD0, (S.g('skin_field', {}) || {})[id] || {});
}
function fieldSkin() {
  const img = skinImg('field');
  return img ? Object.assign({ img }, fieldCfg(skinSel().field)) : null;
}
function sigCards() {
  const a = S.g('sig_cards', []);
  return Array.isArray(a) ? a.filter(x => /^\d{3,10}$/.test(String(x))).slice(0, 60) : [];
}
const FIN_T = [
  ['shatter', 'Shatter'],
  ['meteor', 'Meteor'],
  ['thunder', 'Thunder'],
  ['vortex', 'Vortex'],
  ['slash', 'Slash']
];
const FIN_ICON = {
  shatter:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path class="p1" d="M24 24 9 8l-2 14z"/><path class="p2" d="M24 24 9 8h22z"/><path class="p3" d="M24 24l7-16 10 12z"/><path class="p4" d="M24 24l17-4-3 18z"/><path class="p5" d="M24 24l14 14H16z"/><path class="p6" d="M24 24 16 38 6 30z"/><path class="p7" d="M24 24 6 30l1-8z"/></g></svg>',
  meteor:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path class="tail" d="M42 6 26 22M36 4 24 16M44 14 32 26"/></g><circle class="rock" cx="17" cy="31" r="9" fill="currentColor"/><circle cx="14" cy="28" r="2.6" fill="#0c0f1f" opacity=".45"/></svg>',
  thunder:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path class="bolt" d="M27 3 10 27h12l-4 18 20-26H26z" fill="currentColor"/></svg>',
  vortex:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path class="spin" d="M24 24c0-3 3-4 5-2s1 7-4 8-10-3-9-9 7-11 14-9 12 10 9 17-12 12-19 9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  slash:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path class="s1" d="M8 40 40 8"/><path class="s2" d="M10 12 38 38"/></g></svg>'
};
function finTiles(sel) {
  return `<div class="fin-row" role="radiogroup" aria-label="Finishing move">${FIN_T.map(([k, l]) => `<button type="button" class="fin-t fin-${k}${sel === k ? ' on' : ''}" role="radio" aria-checked="${sel === k}" data-fin="${k}">${FIN_ICON[k]}<span>${l}</span></button>`).join('')}</div>`;
}
function previewFin(k) {
  const m = openModal(
    `<div class="dk-hd"><h3>${(FIN_T.find(x => x[0] === k) || ['', 'Finishing move'])[1]}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div><iframe class="pv-wrap" title="Finishing move preview" src="${ARENA_URL}preview.html#${k}"></iframe><p class="note">What your opponent sees when you win${PREMIUM ? '' : ' with KodeX Premium'}.</p>`,
    '',
    'pv'
  );
}
const finStyle = () => {
  const v = S.g('fin_style', 'shatter');
  return FIN_T.some(x => x[0] === v) ? v : 'shatter';
};
function sigFx() {
  const o = S.g('sig_fx', {}),
    out = {};
  if (o && typeof o === 'object') for (const k of sigCards()) if (FIN_T.some(x => x[0] === o[k])) out[k] = o[k];
  return out;
}
function skinsToArena() {
  const f = $('arenaFrame');
  if (!PREMIUM || !f || !f.contentWindow) return;
  try {
    f.contentWindow.postMessage(
      {
        kx: 'skin',
        premium: PREMIUM,
        sleeve: skinImg('sleeve'),
        xsleeve: skinImg('xsleeve'),
        field: fieldSkin(),
        signature: sigCards().map(Number),
        finisher: finStyle(),
        sigFx: sigFx(),
        entrance: entStyle(),
        attack: atkStyle(),
        entFx: perCardFx('sig_ent', ENT_T),
        atkFx: perCardFx('sig_atk', ATK_T),
        emotes: emotesOwn().map(x => ({ name: x.name, src: x.src }))
      },
      '*'
    );
  } catch (e) {}
  audioToArena();
}
const SND_T = [
  ['music', 'Duel music'],
  ['summon', 'Summon'],
  ['activate', 'Card activation'],
  ['damage', 'Damage'],
  ['win', 'Victory']
];
async function audioToArena() {
  const f = $('arenaFrame');
  if (!PREMIUM || !f || !f.contentWindow) return;
  const sfx = {};
  let music = null;
  for (const [k] of SND_T) {
    const v = await kv('get', 'snd_' + k);
    const b = v && v.buf instanceof ArrayBuffer ? v.buf : null;
    if (k === 'music') music = b;
    else if (b) sfx[k] = b;
  }
  try {
    f.contentWindow.postMessage({ kx: 'audio', premium: true, music, sfx }, '*');
  } catch (e) {}
}
function shrinkImage(file, max) {
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(file),
      im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)),
        c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k);
      c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      let q = 0.85,
        d = c.toDataURL('image/jpeg', q);
      while (d.length > 420000 && q > 0.4) {
        q -= 0.1;
        d = c.toDataURL('image/jpeg', q);
      }
      ok(d);
    };
    im.onerror = () => {
      URL.revokeObjectURL(u);
      no(new Error('bad image'));
    };
    im.src = u;
  });
}
/** Field editor: zoom, position and darkness of your half of the duel field, as you and your opponent will see it. */
function openFieldEditor() {
  const id = skinSel().field,
    img = skinImg('field');
  if (!img) return;
  const c = fieldCfg(id);
  const m = openModal(
    `<div class="dk-hd"><h3>Field</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div><div class="fprev" id="fPrev"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>${[
      ['zoom', 'Zoom', 100, 300],
      ['x', 'Left / right', 0, 100],
      ['y', 'Up / down', 0, 100],
      ['dim', 'Darkness', 0, 90]
    ]
      .map(
        ([k, l, a, b]) =>
          `<div class="row"><div><strong>${l}</strong></div><input type="range" min="${a}" max="${b}" step="1" value="${c[k]}" data-fk="${k}" aria-label="${l}" style="width:150px"></div>`
      )
      .join(
        ''
      )}<div class="sacts" style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-freset>Reset</button><button class="btn p" data-fsave>Save</button></div>`
  );
  const pv = m.querySelector('#fPrev'),
    draw = () => {
      const a = (c.dim / 100).toFixed(2);
      pv.style.backgroundImage = `linear-gradient(rgba(5,8,15,${a}),rgba(5,8,15,${a})),url('${img}')`;
      pv.style.backgroundSize = `auto,${c.zoom}% auto`;
      pv.style.backgroundPosition = `center,${c.x}% ${c.y}%`;
    };
  m.querySelectorAll('[data-fk]').forEach(
    r =>
      (r.oninput = () => {
        c[r.dataset.fk] = +r.value;
        draw();
      })
  );
  m.querySelector('[data-freset]').onclick = () => {
    Object.assign(c, FIELD0);
    m.querySelectorAll('[data-fk]').forEach(r => (r.value = c[r.dataset.fk]));
    draw();
  };
  m.querySelector('[data-fsave]').onclick = () => {
    const all = S.g('skin_field', {}) || {};
    all[id] = { zoom: c.zoom, x: c.x, y: c.y, dim: c.dim };
    S.s('skin_field', all);
    skinsToArena();
    toast('Field saved');
    history.back();
  };
  draw();
}
const ARENA_LOCAL = !!document.querySelector('meta[name=kodex-arena][content=local]'),
  ARENA_URL = ARENA_LOCAL ? new URL('duel/', location.href).href : IMG_BASE + '/duel/';
let arenaHash = '';
const ARENA_HOME = ARENA_URL + '?app=1&embed=1';
/* The Arena is loaded in the background after KodeX starts and kept loaded, so it opens at once; closing it reloads a fresh lobby behind the scenes (that also ends any duel). */ function arenaSet0(
  on
) {
  const f = $('arenaFrame');
  if (on) {
    const l = document.querySelector('header .logo img');
    if (l) $('arLogo').src = l.src;
    const want = ARENA_HOME + (arenaHash ? '#' + arenaHash : '');
    if (
      f.dataset.ready &&
      String(f.dataset.url || '').split('#')[0] === ARENA_HOME &&
      (!arenaHash || /^(deck=|join=|watch=|tutorial)/.test(arenaHash))
    ) {
      if (arenaHash) {
        f.dataset.url = want;
        try {
          f.contentWindow.location.hash = arenaHash;
        } catch (e) {
          frameGo(f, want);
        }
      }
    } else {
      f.dataset.ready = '';
      const same = String(f.dataset.url || '').split('#')[0] === ARENA_HOME;
      frameGo(f, same && arenaHash ? ARENA_HOME + '&t=' + Date.now() + '#' + arenaHash : want);
    }
  } else {
    f.dataset.ready = '';
    frameGo(f, ARENA_HOME);
  }
}
$('arenaFrame').addEventListener('load', function () {
  if (this.dataset.url && this.dataset.url !== 'about:blank') this.dataset.ready = '1';
});
setTimeout(() => {
  const f = $('arenaFrame');
  if (!f.dataset.url && (ARENA_LOCAL || navigator.onLine) && !L.includes('arena')) frameGo(f, ARENA_HOME);
}, 2500);
// Load the Arena without adding a step to Back: an iframe page load normally becomes its own history entry, so Back
// or X would first take the Arena to a blank page instead of closing it.
function frameGo(f, u) {
  f.dataset.url = u;
  try {
    f.contentWindow.location.replace(u);
  } catch (e) {
    f.src = u;
  }
}
const view = (n, on) => {
  view0(n, on);
  if (n === 'arena') arenaSet(on);
};
const push = n => {
  L.push(n);
  history.pushState(1, '');
  view(n, true);
  navSync();
};
let skip = 0;
function navSync() {
  const t = L[L.length - 1] || '';
  document.body.classList.toggle('lay', t !== '');
  [
    ['nSearch', t === '' || t === 'detail'],
    ['nTest', t === 'arena'],
    ['nDeck', t === 'tool' && $('tt').textContent === 'Decks'],
    ['bSet', t === 'set']
  ].forEach(([i, on]) => $(i).classList.toggle('on', on));
}

const hideAll = () =>
  L.forEach((x, i) => {
    view(x, false);
    L[i] = 'noop';
  });
function settle() {
  let k = 0;
  while (L.length && L[L.length - 1] === 'noop') {
    L.pop();
    k++;
  }
  if (k) {
    skip = 1;
    history.go(-k);
  }
}
addEventListener('popstate', () => {
  if (skip) {
    skip = 0;
    navSync();
    return;
  }
  if (L[L.length - 1] === 'arena' && arenaActive && !arenaBye && !(typeof arenaMin !== 'undefined' && arenaMin)) {
    history.pushState(1, '');
    confirmLeaveArena();
    return;
  }
  const n = L.pop();
  if (n === 'arena' && !(typeof arenaMin !== 'undefined' && arenaMin)) {
    arenaBye = false;
    arenaActive = false;
  }
  if (n === 'dv') {
    if (L.includes('tool')) openDeckPanel();
  } else if (n) view(n, false);
  settle();
  navSync();
});
document.addEventListener('click', e => {
  if (!L.length) return;
  const x = e.target.closest('[data-close]');
  if (x || e.target.classList.contains('layer')) {
    if (L[L.length - 1] === 'dv' && ((x && x.closest('#Ltool')) || e.target.id === 'Ltool')) {
      L.pop();
      history.go(-2);
      return;
    }
    history.back();
  }
});
