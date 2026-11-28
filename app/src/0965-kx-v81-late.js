/* ===================================================================================================================
   KodeX 10.4 · module: exclusive-skins
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   - Exclusive skins: sleeves, Extra Deck sleeves and fields that only a promo code from MEIOCG unlocks (catalog:
     app/premium-codes.json → "skins"; the code's "skins" and "skinDays" say which and for how long, 0 = for good).
     They work in the free edition too, in the Arena and online, while the code lasts (module premium-codes).
   - Duelist Studio › Look: an "Exclusive skins" card in every edition, with the unlocked skins, how long they last,
     the ones still to unlock, and Redeem a code.
   =================================================================================================================== */
/** Every exclusive skin of the catalog (the ones marked hidden are only shown once unlocked). */
const kxExcCatalog = () =>
  ((window.KX_CODES || {}).skins || []).filter(x => x && x.id && safeImg(x.img) && SKIN_T.some(t => t[0] === x.type));
/** When each unlocked exclusive skin ends: { id: end } (0: for good; the longest code wins). */
function kxExcEnds() {
  const now = Date.now(),
    out = {};
  for (const g of kxSkinCodes())
    if (!g.end || now < g.end)
      for (const id of g.skins) {
        const e = +g.end || 0;
        if (!(id in out) || (out[id] && (!e || e > out[id]))) out[id] = e;
      }
  return out;
}
/* The free edition sends its exclusive skins to the Arena (sleeves and field only; the rest stays Premium) */
{
  const s2a = skinsToArena;
  skinsToArena = function () {
    if (PREMIUM) return s2a.apply(this, arguments);
    const f = $('arenaFrame');
    if (!f || !f.contentWindow) return;
    const sleeve = skinImg('sleeve'),
      xsleeve = skinImg('xsleeve'),
      field = fieldSkin();
    // nothing exclusive chosen: leave the Arena as it is (a free duelist's default look)
    if (!sleeve && !xsleeve && !field && !s2a.sent) return;
    s2a.sent = !!(sleeve || xsleeve || field);
    try {
      f.contentWindow.postMessage({ kx: 'skin', premium: false, sleeve, xsleeve, field }, '*');
    } catch (e) {}
  };
  // the Arena gets them when it opens (it also asks with "ready", which calls skinsToArena)
  const af = $('arenaFrame');
  if (af) af.addEventListener('load', () => !PREMIUM && setTimeout(skinsToArena, 60));
}
function kxExclusiveCard() {
  const cat = kxExcCatalog(),
    ends = kxExcEnds(),
    sel = skinSel(),
    tl = { field: 'Field', sleeve: 'Sleeves', xsleeve: 'Extra Deck sleeves' },
    chk =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
    lock =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const got = cat.filter(x => x.id in ends),
    locked = cat.filter(x => !(x.id in ends) && !x.hidden);
  const till = id => (ends[id] ? 'until ' + new Date(ends[id]).toLocaleDateString() : 'yours for good');
  const tile = x => {
    const id = 'x:' + x.id,
      on = sel[x.type] === id;
    return `<div class="xs-item"><button type="button" class="sk-t xs-t xs-${x.type}${on ? ' on' : ''}" data-xskin="${esc(id)}" data-xskt="${x.type}" aria-pressed="${on}" style="background-image:url('${safeImg(x.img)}')" aria-label="${esc(x.name || 'Skin')}, ${tl[x.type]}">${on ? `<em>${chk}</em>` : ''}</button><b>${esc(x.name || 'Skin')}</b><small>${tl[x.type]} · ${till(x.id)}</small></div>`;
  };
  const teaser = x =>
    `<div class="xs-item xs-locked"><button type="button" class="sk-t xs-t xs-${x.type}" data-xredeem style="background-image:url('${safeImg(x.img)}')" aria-label="${esc(x.name || 'Skin')}, ${tl[x.type]}: unlock it with a code"><span class="xs-lock">${lock}</span></button><b>${esc(x.name || 'Skin')}</b><small>${tl[x.type]} · with a code</small></div>`;
  const body = `${got.length ? `<div class="xs-grid">${got.map(tile).join('')}</div>` : ''}${locked.length ? `${got.length ? '<p class="xs-sub">Still to unlock</p>' : ''}<div class="xs-grid">${locked.map(teaser).join('')}</div>` : ''}${!cat.length ? '<div class="st-empty"><b>No exclusive skins yet</b><span>MEIOCG gives exclusive sleeves and fields with promo codes at events and giveaways.</span></div>' : ''}<button type="button" class="btn st-wide" data-xredeem>${ic('star', 16)}Redeem a code</button>`;
  return `<section class="st-card xs-card" data-free="1"><div class="st-hd"><h4>Exclusive skins</h4><p>Sleeves and fields that only a MEIOCG promo code unlocks, for good or for a while. ${PREMIUM ? 'They also appear with your other skins below.' : 'They work in the free edition too: tap one to use it.'}</p></div>${body}</section>`;
}
function kxExclusiveBind(root) {
  root.querySelectorAll('[data-xredeem]').forEach(b => (b.onclick = kxRedeem));
  root.querySelectorAll('[data-xskin]').forEach(
    b =>
      (b.onclick = () => {
        const s = skinSel(),
          t = b.dataset.xskt,
          was = s[t];
        if (was === b.dataset.xskin) delete s[t];
        else s[t] = b.dataset.xskin;
        S.s('skin_sel', s);
        skinsToArena();
        openSkins();
        if (t === 'field' && s[t] && was !== s[t]) openFieldEditor();
      })
  );
}
/** After a code: the Studio shows the new skins at once. */
function kxExclusiveRefresh() {
  const tb = $('tb');
  if (tb && tb.querySelector('.studio') && !tb.closest('[hidden]')) openSkins();
}
{
  const os = openSkins;
  openSkins = function () {
    os.apply(this, arguments);
    const p = $('tb').querySelector('.studio [data-spane="look"]');
    if (!p || p.querySelector('.xs-card')) return;
    // Premium edition with no catalog yet: nothing to show
    if (kxIsEdPremium() && !kxExcCatalog().length && !kxSkinCodes().length) return;
    p.insertAdjacentHTML('afterbegin', kxExclusiveCard());
    kxExclusiveBind(p.querySelector('.xs-card'));
    // Premium: the exclusive skins in the rows below carry a star
    p.querySelectorAll('.sk-t[data-skin^="x:"]').forEach(t => t.classList.add('xs-mark'));
  };
}
setTimeout(skinsToArena, 900);
