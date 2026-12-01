/* ===================================================================================================================
   KodeX 10.4 · module: premium-codes, share-links
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   - Premium by code: a signed key (made by MEIOCG with scripts/kodex_keys.mjs) or a promo code unlocks Premium in the
     free app, for Premium bought another way than Google Play. Keys are checked with the public key in
     app/premium-codes.json (window.KX_CODES); nothing goes online. The code is checked again on every start.
   - Share a ruling: a link to that Q&A on kodex.meiocg.org (it opens the card there and highlights the Q&A).
   - Share a combo: a link that plays it in the Arena in any browser, or its picture.
   =================================================================================================================== */
const KX_B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ',
  KX_EPOCH = Date.UTC(2024, 0, 1),
  KX_DAY = 864e5;
/** The codes: those built into the app (app/premium-codes.json), plus the live ones MEIOCG publishes with KodeX Control
 *  (live/kodex-live.json, module live-feed): live promos and skins are added, live "drop" turns built-in promos off,
 *  revoked keys add up. */
const kxCodes = () => {
  const b = window.KX_CODES || { pub: '', promos: [], revoked: [] },
    l = window.KX_LIVE && window.KX_LIVE.data;
  if (!l) return b;
  const drop = new Set(Array.isArray(l.drop) ? l.drop : []),
    promos = new Map(),
    skins = new Map();
  for (const x of b.promos || []) if (x && x.h && !drop.has(x.h)) promos.set(x.h, x);
  for (const x of Array.isArray(l.promos) ? l.promos : [])
    if (x && /^[0-9a-f]{64}$/.test(String(x.h))) promos.set(x.h, x);
  for (const x of b.skins || []) if (x && x.id) skins.set(x.id, x);
  for (const x of Array.isArray(l.skins) ? l.skins : []) if (x && x.id) skins.set(String(x.id), x);
  return {
    pub: b.pub,
    promos: [...promos.values()],
    skins: [...skins.values()],
    revoked: [...new Set([...(b.revoked || []), ...(Array.isArray(l.revoked) ? l.revoked : [])])]
  };
};
/** A promo code that only the live list has (it may not be known until the list has loaded). */
const kxIsLivePromo = h =>
  !!(window.KX_LIVE && window.KX_LIVE.data && (window.KX_LIVE.data.promos || []).some(x => x && x.h === h));
/** Codes are only taken away once the live list has loaded on this start (offline, a live code keeps working). */
const kxCanPrune = x => !x.live || !!(window.KX_LIVE && window.KX_LIVE.fresh);
function kxUnb32(s) {
  let bits = 0,
    v = 0;
  const out = [];
  for (const ch of s) {
    const i = KX_B32.indexOf(ch);
    if (i < 0) return null;
    v = (v << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
    v &= (1 << bits) - 1;
  }
  return Uint8Array.from(out);
}
const kxNormPromo = s =>
  String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
async function kxSha256(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
/** Reads a code: a key ("KX1-…", checked against MEIOCG's public key) or a promo code. Resolves to
 *  { ok, kind, end, id, why } — end is when Premium stops (0: no end). */
async function kxCodeRead(input, redeeming) {
  const s = String(input || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
  const C = kxCodes();
  if (s.startsWith('KX1') && s.length > 100) {
    const b = kxUnb32(s.slice(3).replace(/O/g, '0').replace(/[IL]/g, '1'));
    if (!b || b.length < 74 || b[0] !== 1 || b[1] !== 1)
      return { ok: false, why: 'That key is not complete. Copy it again, all of it.' };
    let good = false;
    try {
      const der = Uint8Array.from(atob(C.pub), x => x.charCodeAt(0));
      const key = await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      good = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b.subarray(10, 74), b.subarray(0, 10));
    } catch (e) {
      return { ok: false, why: 'Keys cannot be checked on this device.' };
    }
    if (!good) return { ok: false, why: 'That key is not valid.' };
    const id = [...b.subarray(2, 6)].map(x => x.toString(16).padStart(2, '0')).join(''),
      issued = (b[6] << 8) | b[7],
      days = (b[8] << 8) | b[9];
    if ((C.revoked || []).includes(id)) return { ok: false, why: 'That key no longer works.' };
    const end = days ? KX_EPOCH + (issued + days) * KX_DAY : 0;
    if (end && Date.now() >= end) return { ok: false, why: 'That key has ended.' };
    return { ok: true, kind: 'key', end, id, code: 'KX1' + s.slice(3) };
  }
  const n = kxNormPromo(input);
  if (n.length < 6) return { ok: false, why: 'Type the whole code.' };
  const h = await kxSha256('kodex-promo|' + n),
    p = (C.promos || []).find(x => x.h === h);
  if (!p) return { ok: false, why: 'That code is not valid.' };
  if (redeeming && p.until && Date.now() > Date.parse(p.until + 'T23:59:59'))
    return { ok: false, why: 'That code has ended.' };
  // v81: a promo code can unlock exclusive skins too (app/premium-codes.json "skins"), for good or for skinDays days
  const skins = (Array.isArray(p.skins) ? p.skins : []).map(String).filter(Boolean);
  return {
    ok: true,
    kind: 'promo',
    h,
    days: +p.days || 0,
    code: 'P:' + h,
    premium: p.premium !== false,
    skins,
    skinDays: p.skinDays == null ? +p.days || 0 : +p.skinDays || 0
  };
}
/** The exclusive skins redeemed on this device: [{ h, skins: [ids], end, at }] (end 0: for good). */
function kxSkinCodes() {
  try {
    const a = JSON.parse(localStorage.getItem('kx_skin_codes') || '[]');
    return Array.isArray(a) ? a.filter(x => x && x.h && Array.isArray(x.skins)) : [];
  } catch (e) {
    return [];
  }
}
function kxSkinCodesSave(a) {
  try {
    localStorage.setItem('kx_skin_codes', JSON.stringify(a));
    return true;
  } catch (e) {
    return false;
  }
}
/** Every start: the code that unlocked Premium is checked again; one that no longer checks out is removed. So are
 *  exclusive skins whose code MEIOCG has removed, and ones that ended. */
async function kxKeyCheck() {
  {
    const live = new Set((kxCodes().promos || []).map(x => x.h)),
      now = Date.now(),
      had = kxSkinCodes(),
      keep = had.filter(x => (live.has(x.h) || !kxCanPrune(x)) && (!x.end || now < x.end));
    if (keep.length !== had.length) {
      kxSkinCodesSave(keep);
      if (typeof skinsToArena === 'function') setTimeout(skinsToArena, 400);
    }
  }
  if (!KX_KEY.active) return;
  let ok = false;
  try {
    if (KX_KEY.kind === 'promo') {
      const h = KX_KEY.code.replace(/^P:/, '');
      ok = (kxCodes().promos || []).some(x => x.h === h && x.premium !== false) || !kxCanPrune(KX_KEY);
    } else ok = (await kxCodeRead(KX_KEY.code)).ok;
  } catch (e) {
    ok = false;
  }
  if (ok) return;
  try {
    localStorage.removeItem('kx_key');
  } catch (e) {}
  toast('That Premium code no longer works · back to the free edition');
  setTimeout(() => location.reload(), 1600);
}
setTimeout(kxKeyCheck, 60);
/** The names of exclusive skins (catalog ids → "Name (Sleeves)"). */
function kxSkinNames(ids) {
  const cat = kxCodes().skins || [],
    tl = { field: 'Field', sleeve: 'Sleeves', xsleeve: 'Extra Deck sleeves' };
  return ids
    .map(id => cat.find(x => x && x.id === id))
    .filter(Boolean)
    .map(x => (x.name || 'Skin') + ' (' + (tl[x.type] || x.type) + ')');
}
function kxRedeem() {
  const ed = kxIsEdPremium();
  const m = openModal(
    `<div class="dk-hd"><h3>Redeem a code</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 <p class="note">Type or paste the code or key you got from MEIOCG. ${ed ? 'It unlocks exclusive skins on this device.' : 'It unlocks KodeX Premium (every feature, no ads), exclusive skins, or both, on this device.'}</p>
 <textarea class="kx-code" rows="3" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="KX1-… or your promo code" aria-label="Code or key"></textarea>
 <p class="note kx-code-msg" role="status"></p>
 <div class="dact"><button class="btn" data-close>Cancel</button><button class="btn p" data-redeem-go>Redeem</button></div>`,
    '',
    'redeem'
  );
  const t = m.querySelector('.kx-code'),
    msg = m.querySelector('.kx-code-msg'),
    go = m.querySelector('[data-redeem-go]');
  setTimeout(() => t.focus(), 80);
  go.onclick = async () => {
    go.disabled = true;
    msg.textContent = 'Checking…';
    const r = await kxCodeRead(t.value, true);
    go.disabled = false;
    if (!r.ok) {
      msg.textContent = r.why;
      return;
    }
    const now = Date.now(),
      cat = new Set((kxCodes().skins || []).map(x => x && x.id)),
      skins = r.kind === 'promo' ? r.skins.filter(id => cat.has(id)) : [],
      prem = r.kind === 'key' || r.premium;
    // the skins: theirs for good, or for skinDays days from now (one code counts once on a device)
    let gotSkins = false;
    if (skins.length) {
      const had = kxSkinCodes();
      if (!had.some(x => x.h === r.h)) {
        had.push({ h: r.h, skins, end: r.skinDays ? now + r.skinDays * KX_DAY : 0, at: now, live: kxIsLivePromo(r.h) });
        if (!kxSkinCodesSave(had)) {
          msg.textContent = 'Could not save it (storage is full or blocked).';
          return;
        }
        gotSkins = true;
      } else if (!prem || ed) {
        msg.textContent = 'That code is already redeemed on this device.';
        return;
      }
    }
    // Premium: in the free app only; a longer code replaces a shorter one
    let gotPrem = false,
      end = 0;
    if (prem && !ed) {
      end = r.kind === 'promo' ? (r.days ? now + r.days * KX_DAY : 0) : r.end;
      const better = !KX_KEY.active || (KX_KEY.end && (!end || end > KX_KEY.end));
      if (better) {
        try {
          localStorage.setItem(
            'kx_key',
            JSON.stringify({
              code: r.code,
              kind: r.kind,
              end,
              at: now,
              v: 1,
              live: r.kind === 'promo' && kxIsLivePromo(r.h)
            })
          );
          gotPrem = true;
        } catch (e) {
          msg.textContent = 'Could not save it (storage is full or blocked).';
          return;
        }
      }
    }
    if (!gotSkins && !gotPrem) {
      msg.textContent = ed || KX_KEY.active ? 'You have KodeX Premium already.' : 'That code has nothing to unlock.';
      return;
    }
    closeModal();
    const sk = gotSkins ? kxSkinNames(skins) : [],
      skEnd = gotSkins && r.skinDays ? ' until ' + new Date(now + r.skinDays * KX_DAY).toLocaleDateString() : '';
    if (gotPrem) {
      toast(
        'KodeX Premium unlocked' +
          (end ? ' until ' + new Date(end).toLocaleDateString() : '') +
          (sk.length ? ' · plus ' + sk.length + ' exclusive skin' + (sk.length === 1 ? '' : 's') : '') +
          ' · restarting…',
        3000
      );
      setTimeout(() => location.reload(), 900);
      return;
    }
    toast('Exclusive skin' + (sk.length === 1 ? '' : 's') + ' unlocked' + skEnd + ': ' + sk.join(', '), 4200);
    if (typeof skinsToArena === 'function') skinsToArena();
    if (typeof kxExclusiveRefresh === 'function') kxExclusiveRefresh();
    if (typeof kxLiveSkinImgs === 'function') kxLiveSkinImgs();
  };
}
function kxCodeInfo() {
  const end = KX_KEY.end ? new Date(KX_KEY.end).toLocaleDateString() : '';
  const m = openModal(
    `<div class="dk-hd"><h3>Premium by code</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 <p class="note">KodeX Premium is unlocked on this device by a ${KX_KEY.kind === 'promo' ? 'promo code' : 'Premium key'}${end ? `, until <b>${esc(end)}</b>` : ', with no end'}.</p>
 <div class="dact"><button class="btn" data-kxkey-off>Remove the code</button><button class="btn" data-kxkey-more>Redeem another code</button><button class="btn p" data-close>OK</button></div>`
  );
  m.querySelector('[data-kxkey-more]').onclick = () => {
    closeModal();
    setTimeout(kxRedeem, 200);
  };
  m.querySelector('[data-kxkey-off]').onclick = () => {
    try {
      localStorage.removeItem('kx_key');
    } catch (e) {}
    closeModal();
    toast('Code removed · restarting…');
    setTimeout(() => location.reload(), 800);
  };
}
/* Settings: "Redeem a code" (every edition: exclusive skins come by code too), or what the code gives while it runs */
(function () {
  const bp = $('bPrem');
  if (!bp || $('bRedeem')) return;
  const b = bp.cloneNode(true);
  b.id = 'bRedeem';
  b.querySelector('span').textContent = KX_KEY.active
    ? 'Premium by code' + (KX_KEY.end ? ' · until ' + new Date(KX_KEY.end).toLocaleDateString() : '')
    : kxIsEdPremium()
      ? 'Have a code for exclusive skins? Redeem it'
      : 'Have a Premium code or key? Redeem it';
  b.onclick = () => (KX_KEY.active ? kxCodeInfo() : kxRedeem());
  bp.parentNode.insertBefore(b, bp.nextSibling);
})();
{
  const b = window.bindPremiumCard;
  if (typeof b === 'function')
    window.bindPremiumCard = function (root) {
      b.apply(this, arguments);
      const cta = root.querySelector('.pz-cta');
      if (cta && !KX_KEY.active && !cta.querySelector('[data-redeem]')) {
        const r = document.createElement('button');
        r.type = 'button';
        r.className = 'btn pz-redeem';
        r.dataset.redeem = '';
        r.textContent = 'Redeem a code';
        cta.appendChild(r);
      }
      root.querySelectorAll('[data-redeem]').forEach(x => (x.onclick = kxRedeem));
    };
  const bp = $('bPrem'),
    box = bp && bp.previousElementSibling;
  if (!PREMIUM && box && !box.id && box.tagName === 'DIV' && box.querySelector('.pz-cta')) window.bindPremiumCard(box);
}

/* ---------- sharing a link (a ruling, a combo) ---------- */
/** Opens the phone's share sheet with a link (Messenger, Facebook, Discord, X…); else copies it. */
async function kxShareLink(title, text, url) {
  const A = window.CastelApp;
  if (A && typeof A.share === 'function') {
    try {
      A.share(title, text, url);
      return true;
    } catch (e) {}
  }
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
  }
  copyText(text + '\n' + url, 'Link copied · paste it anywhere');
  return true;
}
const KX_WEB = 'https://kodex.meiocg.org/';
/** The link to one ruling (Q&A) of a card on kodex.meiocg.org: it opens the card there with that Q&A open and
 *  highlighted. */
const kxRulingUrl = (cardId, qa) =>
  KX_WEB + '#card=' + encodeURIComponent(cardId) + (qa ? '&qa=' + encodeURIComponent(qa) : '');
function kxRulingShareButtons(box, c) {
  if (!box || !c) return;
  box.querySelectorAll('details.qa').forEach(d => {
    if (d.querySelector('.qa-share')) return;
    const meta = d.querySelector('summary .meta'),
      m = /#\s*([\w-]+)/.exec(meta ? meta.textContent : ''),
      qa = m ? m[1] : '';
    const title = (d.querySelector('summary').firstChild || {}).textContent || 'Ruling';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm qa-share';
    b.innerHTML = ic('share', 15) + 'Share this ruling';
    b.onclick = e => {
      e.preventDefault();
      kxShareLink(
        c.name + ' · ruling',
        `${c.name} — Q&A${qa ? ' #' + qa : ''}: ${String(title).trim().slice(0, 160)}`,
        kxRulingUrl(c.id, qa)
      );
    };
    const qb = d.querySelector('.qb') || d;
    qb.appendChild(b);
  });
}
{
  const r0 = rulings;
  rulings = async function (c, targetId = 'rul') {
    const out = await r0.apply(this, arguments);
    try {
      kxRulingShareButtons($(targetId), c);
    } catch (e) {}
    return out;
  };
}
/** A combo as a link: it plays in the Arena in any browser (kodex.meiocg.org/duel/#combo=…). */
async function cbLink(c) {
  const p = await cbPayload(c);
  if (p.intro) delete p.intro.bg;
  delete p.credits;
  delete p.fx;
  delete p.opening;
  p.v = 1;
  const txt = JSON.stringify(p),
    b64 = buf => {
      let s = '';
      const u = new Uint8Array(buf);
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    };
  let s;
  try {
    const z = await new Response(
      new Blob([txt]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    ).arrayBuffer();
    s = 'z' + b64(z);
  } catch (e) {
    s = 'j' + b64(new TextEncoder().encode(txt));
  }
  return KX_WEB + 'duel/#combo=' + s;
}
async function cbShare(c) {
  if (!c || !cbHas(c)) {
    toast('This combo is empty');
    return;
  }
  const m = openModal(
    `<div class="dk-hd"><h3>Share this combo</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
 <p class="note">${esc(cbTitle(c))}</p>
 <div class="cb-share"><button class="btn p" data-cbsh="link">${ic('share', 16)}Share a link<small>It plays the combo step by step, in any browser</small></button>
 <button class="btn" data-cbsh="img">${ic('image', 16)}Share a picture<small>The combo sheet, then Share</small></button></div>`,
    '',
    'cbshare'
  );
  m.querySelector('[data-cbsh=link]').onclick = async () => {
    const url = await cbLink(c);
    closeModal();
    kxShareLink(cbTitle(c), `${cbTitle(c)} · a combo made with Duel Synapse: KodeX`, url);
  };
  m.querySelector('[data-cbsh=img]').onclick = () => {
    closeModal();
    setTimeout(() => cbImage([c.id]), 200);
  };
}
{
  const kc = kxCombos;
  kxCombos = function () {
    const out = kc.apply(this, arguments);
    document.querySelectorAll('#tb .cb-item').forEach(it => {
      const row = it.querySelector('.cb-row');
      if (!row || row.querySelector('[data-cbshare]')) return;
      const b = document.createElement('button');
      b.className = 'btn sm';
      b.dataset.cbshare = '';
      b.innerHTML = ic('share', 15) + 'Share';
      b.onclick = () => cbShare(cbGet(it.dataset.cbid));
      const img = row.querySelector('[data-cbimg]');
      row.insertBefore(b, img ? img.nextSibling : row.firstChild);
    });
    return out;
  };
}
