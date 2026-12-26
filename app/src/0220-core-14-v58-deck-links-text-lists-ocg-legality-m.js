/* ---------- v58: deck links, text lists, OCG legality, match log ---------- */
function showExportNotice(t, msg) {
  openModal(
    `<div class="dk-hd"><h3>${esc(t)}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div><p>${msg}</p><div class="dact"><button class="btn p" data-close>OK</button></div>`
  );
}
const BANMAX = { Forbidden: 0, Limited: 1, 'Semi-Limited': 2 };
const banOf = c => {
  const live = resolveDeckCard(c) || {};
  return kxDeckBanNow ? kxBanIn(live, kxDeckBanNow) : live.ban || '';
};
function ydkeEncode(d) {
  normalizeDeck(d);
  const enc = sec => {
    const ids = copies(d, sec).map(pcOf).filter(Boolean).map(Number);
    const u = new Uint8Array(ids.length * 4),
      v = new DataView(u.buffer);
    ids.forEach((n, i) => v.setUint32(i * 4, n >>> 0, true));
    let b = '';
    u.forEach(x => (b += String.fromCharCode(x)));
    return btoa(b);
  };
  return 'ydke://' + enc('main') + '!' + enc('extra') + '!' + enc('side') + '!';
}
function ydkeDecode(s) {
  const m = String(s || '')
    .trim()
    .match(/^ydke:\/\/([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!?\s*$/);
  if (!m) return null;
  const dec = b => {
    const bin = atob(b || ''),
      out = [];
    if (bin.length % 4) throw new Error('Broken deck link');
    for (let i = 0; i < bin.length; i += 4)
      out.push(
        String(
          (bin.charCodeAt(i) |
            (bin.charCodeAt(i + 1) << 8) |
            (bin.charCodeAt(i + 2) << 16) |
            (bin.charCodeAt(i + 3) << 24)) >>>
            0
        )
      );
    return out;
  };
  return { main: dec(m[1]), extra: dec(m[2]), side: dec(m[3]) };
}
function ydkText(p) {
  return ['#main', ...p.main, '#extra', ...p.extra, '!side', ...p.side].join('\n') + '\n';
}
function textListOf(d) {
  normalizeDeck(d);
  const out = [];
  for (const [k, l] of [
    ['main', 'Main Deck'],
    ['extra', 'Extra Deck'],
    ['side', 'Side Deck']
  ]) {
    const m = new Map();
    for (const c of d.cards) {
      if (c.section !== k) continue;
      const n = (resolveDeckCard(c) || c).name || c.name;
      m.set(n, (m.get(n) || 0) + (c.qty || 1));
    }
    if (!m.size) continue;
    out.push(`${l} (${cnt(d, k)})`);
    for (const [n, q] of m) out.push(`${q} ${n}`);
    out.push('');
  }
  return out.join('\n').trim() + '\n';
}
function cardByName(n) {
  const s = nt(n);
  if (!s) return null;
  const k = K.find(x => x.n === s);
  return k ? k.c : null;
}
function parseTextList(text) {
  const p = { main: [], extra: [], side: [] },
    miss = [];
  let sec = null,
    any = false;
  for (let line of String(text).split(/\r?\n/)) {
    line = line.replace(/ /g, ' ').trim();
    if (!line || /^\/\/|^#created/i.test(line)) continue;
    const h = line
      .toLowerCase()
      .replace(/[:\-–=*#\[\]()0-9]/g, ' ')
      .trim();
    if (/^(main( deck)?|monsters?|spells?|traps?|monster cards?|spell cards?|trap cards?)$/.test(h)) {
      sec = 'main';
      continue;
    }
    if (/^(extra( deck)?)$/.test(h)) {
      sec = 'extra';
      continue;
    }
    if (/^(side( deck)?)$/.test(h)) {
      sec = 'side';
      continue;
    }
    let q = 1,
      name = line;
    let m = line.match(/^(\d{1,2})\s*[x×]?\s+(.+)$/i) || line.match(/^[x×](\d{1,2})\s+(.+)$/i);
    if (m) {
      q = +m[1];
      name = m[2];
    } else if ((m = line.match(/^(.+?)\s+[x×]\s*(\d{1,2})$/i))) {
      name = m[1];
      q = +m[2];
    }
    name = name.replace(/^[-•*]\s*/, '').trim();
    if (!name || q < 1 || q > 3) continue;
    const c = cardByName(name);
    if (!c) {
      miss.push(name);
      continue;
    }
    any = true;
    const target = sec === 'side' ? 'side' : extraType(c) ? 'extra' : 'main';
    for (let i = 0; i < q; i++) p[target].push(String(c.id));
  }
  return any ? { p, miss } : null;
}
function pasteDeckModal() {
  const m = openModal(
    `<div class="dk-hd"><h3>Paste a deck</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div><p class="lk" style="text-align:left;color:var(--muted)">Paste a deck link (ydke://…), a .ydk list or a text list such as <b>3 Ash Blossom &amp; Joyous Spring</b>. Main, Extra and Side headings are kept.</p><input id="dpName" class="fld" maxlength="60" placeholder="Deck name"><textarea id="dpText" class="dk-paste" placeholder="ydke://…  or  3 Card Name"></textarea><div class="dact"><button class="btn" id="dpClip">Paste from clipboard</button><button class="btn p" id="dpOk">Import</button></div>`,
    'big'
  );
  m.querySelector('#dpClip').onclick = async () => {
    try {
      m.querySelector('#dpText').value = await navigator.clipboard.readText();
    } catch (e) {
      toast('Clipboard not available. Long-press the box and paste.');
    }
  };
  m.querySelector('#dpOk').onclick = async () => {
    const t = m.querySelector('#dpText').value,
      n = m.querySelector('#dpName').value.trim();
    if (!t.trim()) {
      toast('Paste a deck first');
      return;
    }
    closeModal();
    setTimeout(() => importDeckText(t, n).catch(e => toast('Import failed: ' + e.message)), 120);
  };
  setTimeout(() => {
    const f = m.querySelector('#dpText');
    if (f) f.focus();
  }, 120);
}
async function importDeckText(t, name) {
  t = String(t || '').trim();
  const y = t.match(/ydke:\/\/\S+/);
  if (y) {
    const p = ydkeDecode(y[0]);
    if (!p) throw new Error('Not a valid deck link');
    if (!p.main.length && !p.extra.length && !p.side.length) throw new Error('The deck link is empty');
    await importYdkText(name || 'Imported Deck', ydkText(p));
    return true;
  }
  if (/(^|\n)\s*(#main|#extra|!side)\s*(\r?\n|$)/i.test(t) || /^\s*\d{4,10}\s*(\r?\n\s*\d{4,10}\s*)+$/.test(t)) {
    await importYdkText(name || 'Imported Deck', t);
    return true;
  }
  const r = parseTextList(t);
  if (!r) throw new Error('No card names were recognised');
  await importYdkText(name || 'Imported Deck', ydkText(r.p));
  if (r.miss.length)
    setTimeout(
      () =>
        showExportNotice(
          'Some lines were skipped',
          `${r.miss.length} line${r.miss.length === 1 ? '' : 's'} did not match a card name: ${r.miss.slice(0, 8).map(esc).join(', ')}${r.miss.length > 8 ? '…' : ''}. Check the spelling and add them by search.`
        ),
      400
    );
  return true;
}
function copyText(t, ok) {
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(
    () => toast(ok),
    () => {
      const m = openModal(
        `<div class="dk-hd"><h3>Copy</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div><textarea class="dk-paste" readonly>${esc(t)}</textarea>`,
        'big'
      );
      const a = m.querySelector('textarea');
      a.focus();
      a.select();
    }
  );
}
function deckLegality(d) {
  normalizeDeck(d);
  const list = kxDeckBan(d),
    LN = KX_BAN_ALL[list];
  const issues = [],
    per = new Map();
  for (const c of d.cards) {
    const live = resolveDeckCard(c) || {},
      key = String(live.id || c.id);
    const e = per.get(key) || { name: live.name || c.name, ban: kxBanIn(live, list), n: 0 };
    e.n += c.qty || 1;
    per.set(key, e);
  }
  for (const e of per.values()) {
    const max = e.ban in BANMAX ? BANMAX[e.ban] : 3;
    if (e.n > max)
      issues.push(
        e.ban
          ? `${e.name}: ${e.ban} in the ${LN} list (${max} allowed, ${e.n} in deck)`
          : `${e.name}: ${e.n} copies (3 allowed)`
      );
  }
  const mn = cnt(d, 'main'),
    ex = cnt(d, 'extra'),
    sd = cnt(d, 'side');
  if (mn < 40) issues.push(`Main Deck has ${mn} cards (40–60 needed)`);
  if (mn > 60) issues.push(`Main Deck has ${mn} cards (60 at most)`);
  if (ex > 15) issues.push(`Extra Deck has ${ex} cards (15 at most)`);
  if (sd > 15) issues.push(`Side Deck has ${sd} cards (15 at most)`);
  const lim = [...per.values()].filter(e => e.ban && e.n <= BANMAX[e.ban]).length;
  return { ok: !issues.length, issues, lim, list, name: LN };
}
function legalityBar(d) {
  const ml = `<button type="button" class="btn dk-mlb" data-matchlog="${esc(d.id)}">${ic('chart', 16)}Match log</button>`;
  if (!deckTotal(d)) return `<div class="dk-lrow">${ml}</div>`;
  const r = deckLegality(d);
  const pick = `<button type="button" class="btn dk-banpick" data-deckban="${esc(d.id)}" aria-label="Banlist for this deck: ${esc(r.name)}">${ic('list', 16)}${esc(r.name)}</button>`;
  if (r.list === 'none')
    return `<div class="dk-lrow"><button type="button" class="dk-legal ok nolim" data-legal="${esc(d.id)}"><b>No limits</b><small>${r.ok ? 'Any card, up to 3 copies' : `${r.issues.length} deck-size problem${r.issues.length === 1 ? '' : 's'} · tap to see`}</small></button>${pick}${ml}</div>`;
  return `<div class="dk-lrow"><button type="button" class="dk-legal ${r.ok ? 'ok' : 'bad'}" data-legal="${esc(d.id)}">${r.ok ? `<b>✓ ${esc(r.name)} legal</b><small>Current ${esc(r.name)} Forbidden &amp; Limited list${r.lim ? ` · ${r.lim} limited card${r.lim === 1 ? '' : 's'}` : ''}</small>` : `<b>✕ Not ${esc(r.name)} legal</b><small>${r.issues.length} problem${r.issues.length === 1 ? '' : 's'} · tap to see</small>`}</button>${pick}${ml}</div>`;
}
function legalityModal(id) {
  const d = deckById(id);
  if (!d) return;
  const r = deckLegality(d);
  openModal(
    `<div class="dk-hd"><h3>${esc(r.name)} legality</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>${r.ok ? `<p>${r.list === 'none' ? 'No limits: any card is fine, up to 3 copies, and the deck sizes are right.' : `This deck follows the current ${esc(r.name)} Forbidden &amp; Limited list and deck size rules.`}</p>` : `<ul class="lg-list">${r.issues.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`}<p class="lk" style="color:var(--muted)">${r.list === 'none' ? 'This deck is set to No limits.' : `Checked against the ${esc(r.name)} list in KodeX's card database, which updates with each card data refresh. Always confirm with the official list before an event.`} Change this deck's list with the list button next to its legality; no card is ever taken out.</p>`
  );
}
const banBadge = c => {
  const b = banOf(c);
  return b in BANMAX ? `<span class="ban b${BANMAX[b]}" title="${esc(b)}">${BANMAX[b]}</span>` : '';
};
/* match log: real-life and online games outside the Arena (Arena duels already feed the Deck Analyzer) */
const mlAll = () => S.g('mlog', []);
const mlSave = a => S.s('mlog', a.slice(-2000));
function mlStats(rows) {
  const n = rows.length,
    w = rows.filter(x => x.r === 'W').length,
    l = rows.filter(x => x.r === 'L').length,
    dr = n - w - l,
    pct = a => {
      const g = a.filter(x => x.r !== 'D').length;
      return g ? Math.round((100 * a.filter(x => x.r === 'W').length) / g) + '%' : '–';
    };
  return {
    n,
    w,
    l,
    dr,
    all: pct(rows),
    first: pct(rows.filter(x => x.f === 1)),
    second: pct(rows.filter(x => x.f === 0))
  };
}
function matchLogModal(id, keep) {
  const d = deckById(id);
  if (!d) return;
  const rows = mlAll().filter(x => x.d === String(d.id)),
    st = mlStats(rows),
    opp = new Map();
  for (const x of rows) {
    const k = (x.o || 'Unknown').trim() || 'Unknown';
    const a = opp.get(k) || [];
    a.push(x);
    opp.set(k, a);
  }
  const st0 = keep || {};
  const body = `<div class="dk-hd"><h3>Match log · ${esc(d.name)}</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div>
<div class="ml-stats"><div class="ml-stat"><b>${st.w}-${st.l}${st.dr ? '-' + st.dr : ''}</b><small>Record</small></div><div class="ml-stat"><b>${st.all}</b><small>Win rate</small></div><div class="ml-stat"><b>${st.first}</b><small>Going 1st</small></div><div class="ml-stat"><b>${st.second}</b><small>Going 2nd</small></div></div>
<div class="ml-sec">Add a game</div><div class="ml-form"><div class="seg-w">${['W', 'L', 'D'].map(r => `<button class="seg${(st0.r || 'W') === r ? ' on' : ''}" data-mlr="${r}">${{ W: 'Win', L: 'Loss', D: 'Draw' }[r]}</button>`).join('')}</div><div class="seg-w">${[
    [1, 'Went 1st'],
    [0, 'Went 2nd']
  ]
    .map(([v, l]) => `<button class="seg${(st0.f ?? 1) === v ? ' on' : ''}" data-mlf="${v}">${l}</button>`)
    .join(
      ''
    )}</div><input id="mlOpp" class="fld" list="mlOpps" maxlength="60" placeholder="Opponent's deck" value="${esc(st0.o || '')}"><datalist id="mlOpps">${[...opp.keys()].map(k => `<option value="${esc(k)}">`).join('')}</datalist><input id="mlKey" class="fld" maxlength="60" placeholder="Deciding card (optional)"><input id="mlNote" class="fld" maxlength="140" placeholder="Event or note (optional)"><div class="dact"><button class="btn p" id="mlAdd">Save game</button></div></div>
${
  opp.size
    ? `<div class="ml-sec">By matchup</div><div>${[...opp]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 12)
        .map(([k, a]) => {
          const s = mlStats(a);
          return `<div class="ml-row"><span>${esc(k)}</span><span>${s.w}-${s.l}${s.dr ? '-' + s.dr : ''} · <b>${s.all}</b></span></div>`;
        })
        .join('')}</div>`
    : ''
}
${
  rows.length
    ? `<div class="ml-sec">Recent games</div><div class="ml-scroll">${rows
        .slice()
        .reverse()
        .slice(0, 60)
        .map(
          x =>
            `<div class="ml-row"><span><span class="ml-r ${x.r}">${x.r}</span>${esc(x.o || 'Unknown')} · ${x.f ? '1st' : '2nd'}${x.k ? ` · ${esc(x.k)}` : ''}${x.n ? `<br><small style="color:var(--muted)">${esc(x.n)}</small>` : ''}</span><span><small style="color:var(--muted)">${new Date(x.t).toLocaleDateString()}</small> <button class="ibtn" data-mldel="${x.t}" aria-label="Delete game">${ic('trash')}</button></span></div>`
        )
        .join('')}</div>`
    : '<p class="lk" style="color:var(--muted)">Log games you play at locals, tournaments or on other platforms. Arena duels are already counted in the Deck Analyzer.</p>'
}`;
  const o = document.querySelector('.mdl[data-k=ml]');
  let m;
  if (o) {
    o.firstChild.innerHTML = body;
    m = o;
  } else m = openModal(body, 'big', 'ml');
  const cur = { r: st0.r || 'W', f: st0.f ?? 1 };
  m.querySelectorAll('[data-mlr]').forEach(
    b =>
      (b.onclick = () => {
        cur.r = b.dataset.mlr;
        m.querySelectorAll('[data-mlr]').forEach(x => x.classList.toggle('on', x === b));
      })
  );
  m.querySelectorAll('[data-mlf]').forEach(
    b =>
      (b.onclick = () => {
        cur.f = +b.dataset.mlf;
        m.querySelectorAll('[data-mlf]').forEach(x => x.classList.toggle('on', x === b));
      })
  );
  m.querySelector('#mlAdd').onclick = () => {
    const o = m.querySelector('#mlOpp').value.trim(),
      k = m.querySelector('#mlKey').value.trim(),
      n = m.querySelector('#mlNote').value.trim();
    const a = mlAll();
    a.push({ d: String(d.id), t: Date.now(), r: cur.r, f: cur.f, o, k, n });
    mlSave(a);
    toast('Game saved');
    matchLogModal(id, { r: cur.r, f: cur.f, o });
  };
  m.querySelectorAll('[data-mldel]').forEach(
    b =>
      (b.onclick = e => {
        e.stopPropagation();
        mlSave(mlAll().filter(x => String(x.t) !== b.dataset.mldel || x.d !== String(d.id)));
        matchLogModal(id, cur);
      })
  );
}

let posterBackground = null;
async function loadPosterBackground(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    toast('Choose an image file.');
    return;
  }
  posterBackground = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const d = deckStore().find(x => x.id === window.activeDeckId);
  if (d) showDeck(d.id);
}
