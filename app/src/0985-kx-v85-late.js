/* ===================================================================================================================
   KodeX 10.5.3 · module: release-and-exports
   Blueprint: app/BLUEPRINT.md. KodeX is created by Castel Noleal, creator of MEIOCG (Meta Insider OCG).
   - Settings opens with a card that names this release (version, release number, edition), easy to read and copy.
   - Every exported picture (deck images, deck stats, combo images and pages) ends with a band that carries MEIOCG's
     Facebook and YouTube and kodex.meiocg.org. KodeX Premium can leave Facebook and YouTube out (Settings › Exports);
     kodex.meiocg.org always stays. Combo videos say the same in their end credits.
   =================================================================================================================== */
const KX_FB = 'facebook.com/meiocgOfficial',
  KX_YT = 'youtube.com/@meiocg',
  KX_SITE = 'kodex.meiocg.org';
/** This release: { build: "10.5.3" (Premium "10.5.3.1"), release: 85, edition: "Free"|"Premium" }. */
function kxRelease() {
  const m = n => (document.querySelector('meta[name=' + n + ']') || {}).content || '';
  return {
    build: m('kodex-build').replace('KODEX-', '') || '?',
    release: +m('kodex-release') || 0,
    edition: m('kodex-edition') === 'premium' ? 'Premium' : PREMIUM ? 'Free · Premium unlocked' : 'Free'
  };
}
/** Facebook and YouTube on exports: always in the free edition; Premium may turn them off. */
const kxSocialOn = () => !PREMIUM || S.g('exp_social', true) !== false;

/* ----- the band at the foot of every exported picture ----- */
function kxFootSvg(svg) {
  if (typeof svg !== 'string' || svg.indexOf('data-kxfoot') >= 0) return svg;
  const m = /<svg\b[^>]*>/.exec(svg);
  if (!m) return svg;
  const tag = m[0],
    num = a => {
      const r = new RegExp('\\s' + a + '="([\\d.]+)').exec(tag);
      return r ? +r[1] : 0;
    },
    vb = (/viewBox="([^"]+)"/.exec(tag) || [])[1],
    v = vb ? vb.split(/[\s,]+/).map(Number) : null,
    W = v ? v[2] : num('width'),
    H = v ? v[3] : num('height');
  if (!W || !H) return svg;
  const social = kxSocialOn();
  // Premium without Facebook and YouTube: the picture keeps its own kodex.meiocg.org, or gets a slim band with it
  if (!social && /kodex\.meiocg\.org/i.test(svg)) return svg;
  const bh = Math.round(Math.max(46, Math.min(84, W * 0.05))),
    fs = Math.round(bh * 0.34),
    ic = Math.round(bh * 0.46),
    pad = Math.round(Math.max(24, W * 0.04)),
    y = H,
    cy = y + bh / 2,
    F = "'Chakra Petch','Plus Jakarta Sans',Arial,sans-serif";
  const fb = (x) =>
    `<g transform="translate(${x},${cy - ic / 2})"><rect width="${ic}" height="${ic}" rx="${ic * 0.22}" fill="#1877f2"/><path transform="scale(${ic / 24})" d="M15.2 8.1h-1.7c-.6 0-.8.3-.8.9v1.6h2.5l-.3 2.6h-2.2V20h-2.8v-6.8H8.1v-2.6h1.8V8.8c0-1.9 1-3 3-3h2.3z" fill="#fff"/></g>`;
  const yt = (x) =>
    `<g transform="translate(${x},${cy - ic / 2})"><rect y="${ic * 0.12}" width="${ic * 1.36}" height="${ic * 0.76}" rx="${ic * 0.2}" fill="#ff0033"/><path d="M${ic * 0.54} ${ic * 0.3}L${ic * 0.92} ${ic * 0.5}L${ic * 0.54} ${ic * 0.7}Z" fill="#fff"/></g>`;
  const cw = fs * 0.56; // about how wide a letter of the band's font is
  let parts = `<rect x="0" y="${y}" width="${W}" height="${bh}" fill="#070912"/><rect x="0" y="${y}" width="${W}" height="2" fill="#f0b429" fill-opacity=".75"/>`;
  let x = pad;
  if (social) {
    parts += fb(x) + `<text x="${x + ic + fs * 0.45}" y="${cy + fs * 0.36}" font-size="${fs}" font-weight="700" fill="#e6eaf7">${KX_FB}</text>`;
    x += ic + fs * 0.45 + KX_FB.length * cw + fs * 1.3;
    parts += yt(x) + `<text x="${x + ic * 1.36 + fs * 0.45}" y="${cy + fs * 0.36}" font-size="${fs}" font-weight="700" fill="#e6eaf7">${KX_YT}</text>`;
    x += ic * 1.36 + fs * 0.45 + KX_YT.length * cw;
  }
  // kodex.meiocg.org on the right; on a narrow picture with both links it gets its own line
  const siteW = KX_SITE.length * cw * 1.08,
    two = social && x + fs * 1.3 + siteW > W - pad,
    BH = two ? bh + Math.round(fs * 1.5) : bh;
  if (two) parts = parts.replace(`height="${bh}" fill="#070912"`, `height="${BH}" fill="#070912"`);
  parts += `<text x="${two ? W / 2 : W - pad}" y="${two ? y + bh + fs * 0.9 : cy + fs * 0.36}" font-size="${Math.round(fs * 1.08)}" font-weight="900" fill="#f0b429" text-anchor="${two ? 'middle' : 'end'}" letter-spacing="1">${KX_SITE}</text>`;
  const H2 = H + BH;
  let t2 = tag.replace(/\sheight="[\d.]+"/, ` height="${H2}"`);
  if (vb) t2 = t2.replace(/viewBox="[^"]+"/, `viewBox="${v[0]} ${v[1]} ${W} ${H2}"`);
  else t2 = t2.replace('<svg', `<svg viewBox="0 0 ${W} ${H2}"`);
  const band = `<g data-kxfoot="1" font-family="${F}">${parts}</g>`,
    end = svg.lastIndexOf('</svg>');
  return svg.slice(0, m.index) + t2 + svg.slice(m.index + tag.length, end) + band + svg.slice(end);
}
{
  const s2p = svgToPng;
  svgToPng = function (svg) {
    const a = [...arguments];
    a[0] = kxFootSvg(svg);
    return s2p.apply(this, a);
  };
  const dv = deckViewer;
  deckViewer = function (svg) {
    const a = [...arguments];
    a[0] = kxFootSvg(svg);
    return dv.apply(this, a);
  };
}
/* combo videos: the end credits say the same (Premium may leave Facebook and YouTube out) */
if (typeof cbPayload === 'function') {
  const cp = cbPayload;
  cbPayload = async function () {
    const p = await cp.apply(this, arguments);
    if (p && p.credits) p.credits.social = kxSocialOn();
    return p;
  };
}

/* ----- Settings: this release, and the exports' links ----- */
function kxReleaseCard() {
  const sb = document.querySelector('#Lset .sb');
  if (!sb || sb.querySelector('.kx-rel')) return;
  const r = kxRelease();
  const card = document.createElement('div');
  card.className = 'kx-rel';
  // the version, and what is new in it when opened (the notes come from the newest module: kxNotes())
  card.innerHTML = `<details class="kx-rel-d"><summary><span class="kx-rel-l"><small>Duel Synapse: KodeX</small><b>Version ${esc(r.build)}</b><span>${r.release ? 'Release ' + r.release + ' · ' : ''}${esc(r.edition)} edition</span></span><span class="kx-rel-new">What's new</span></summary><div class="kx-rel-notes"></div></details>`;
  const det = card.querySelector('details');
  det.addEventListener('toggle', () => {
    if (!det.open) return;
    const n = typeof kxNotes === 'function' ? kxNotes() : null;
    det.querySelector('.kx-rel-notes').innerHTML = n && n.items && n.items.length
      ? `<p class="kx-rel-h">In ${esc(n.version || r.build)}${n.date ? ' · ' + esc(n.date) : ''}</p><ul>${n.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`
      : '<p class="kx-rel-h">No notes for this version.</p>';
  });
  sb.prepend(card);
  // Exports: MEIOCG's Facebook and YouTube on the pictures and videos (Premium can turn them off)
  const tools = [...sb.querySelectorAll('.sec')].find(x => /^Tools$/i.test(x.textContent.trim()));
  const sec = document.createElement('div');
  sec.className = 'sec';
  sec.textContent = 'Exports';
  const grp = document.createElement('div');
  grp.className = 'grp kx-exp';
  grp.innerHTML = `<div class="row"><div><strong>MEIOCG Facebook &amp; YouTube</strong><small>${PREMIUM ? 'At the foot of exported pictures and in combo video credits. kodex.meiocg.org always stays.' : 'Shown on every exported picture and video. Premium can leave them out.'}</small></div>${PREMIUM ? '' : '<span class="kx-exp-pr">Premium</span>'}<button class="sw" role="switch" id="expSocial" aria-label="MEIOCG Facebook and YouTube on exports"${PREMIUM ? '' : ' aria-disabled="true"'}></button></div>`;
  if (tools) {
    tools.before(sec);
    sec.after(grp);
  } else sb.append(sec, grp);
  const sw = grp.querySelector('#expSocial');
  const paint = () => sw.setAttribute('aria-checked', String(kxSocialOn()));
  paint();
  sw.onclick = () => {
    if (!PREMIUM) {
      toast('KodeX Premium can leave Facebook and YouTube off your exports');
      const p = $('bPrem');
      if (p) setTimeout(() => p.click(), 500);
      return;
    }
    S.s('exp_social', !kxSocialOn());
    paint();
  };
}
kxReleaseCard();
