/* ---------- KodeX splash screen (v91) ----------
   The splash (#kxSplash, top of <body>, styles in 0025-kx-splash.css) is painted before any script runs. This runs
   last: it shows the version, the Premium badge (Premium edition, trial or key), mirrors the status line ("Loading
   card database…"), and fades the splash out once the cards are ready, or once an error or notice is on screen.
   It stays at least MIN ms after the page started loading so it never just flashes, and never more than MAX ms, so a
   first start that downloads the whole database still opens quickly on the app's own loading screen. A tap skips it. */
(() => {
  const sp = document.getElementById('kxSplash');
  if (!sp) return;
  const MIN = 1100,
    MAX = 4500,
    q = s => sp.querySelector(s),
    st = document.getElementById('st'),
    line = q('.kxs-st'),
    meta = n => (document.querySelector('meta[name="' + n + '"]') || {}).content || '';
  const build = meta('kodex-build').replace(/^KODEX-/, '');
  if (build) {
    q('.kxs-ver').textContent = 'v' + build;
    sp.classList.add('kxs-v');
  }
  try {
    if (typeof PREMIUM !== 'undefined' && PREMIUM) q('.kxs-ed').hidden = false;
  } catch (e) {}
  const copy = () => {
    const t = st && st.textContent.trim();
    if (t && line) line.textContent = t;
  };
  let mo = null,
    iv = 0,
    done = false;
  copy();
  try {
    if (st) {
      mo = new MutationObserver(copy);
      mo.observe(st, { childList: true, characterData: true, subtree: true });
    }
  } catch (e) {}
  const hide = () => {
    if (done) return;
    done = true;
    clearInterval(iv);
    if (mo) mo.disconnect();
    sp.classList.add('kxs-out');
    setTimeout(() => sp.remove(), 650);
  };
  const ready = () => {
    try {
      if (typeof cards !== 'undefined' && cards.length) return true;
    } catch (e) {}
    return !!document.querySelector('#list .empty');
  };
  /* performance.now() counts from the start of the page load */
  const tick = () => {
    const t = performance.now();
    if (t >= MAX || (t >= MIN && ready())) hide();
  };
  iv = setInterval(tick, 100);
  tick();
  sp.addEventListener('pointerdown', () => {
    if (performance.now() > 500) hide();
  });
  window.kxSplashHide = hide;
})();
