/* ---------- offline rulings download ----------
   Saves every card's rulings on the phone. A dropped connection pauses the download and it carries on by itself
   when the phone is back online; a stopped or unfinished download keeps what it saved (KodeX uses it at once) and
   continues from there next time. Each card is tried up to three times before it counts as failed. */
let dl = false;
const dlSay = t => {
  const e = $('dlst');
  if (e) e.textContent = t;
};
$('bDl').onclick = async () => {
  if (dl) {
    dl = false;
    return;
  }
  const ids = [
    ...new Set(
      cards
        .map(c => c.kid)
        .filter(Boolean)
        .map(String)
    )
  ];
  if (!ids.length) {
    dlSay('Card database not loaded yet.');
    return;
  }
  if (!navigator.onLine) {
    dlSay('Waiting for a connection…');
    if (!(await waitOnline(15000))) {
      dlSay('Connect to the internet to download. What is already saved keeps working offline.');
      return;
    }
  }
  dl = true;
  S.s('rul_dl', 1);
  $('bDl').textContent = 'Stop download';
  let n = 0,
    bad = 0,
    i = 0,
    paused = false;
  const show = () => {
    $('pg').style.width = (n / ids.length) * 100 + '%';
    dlSay(
      paused
        ? `Paused: no connection. It continues by itself when you're back online · ${n.toLocaleString()} / ${ids.length.toLocaleString()}`
        : `Downloading… ${n.toLocaleString()} / ${ids.length.toLocaleString()}${bad ? ' • ' + bad + ' failed' : ''}`
    );
  };
  const one = async id => {
    for (let a = 0; a < 3 && dl; a++) {
      try {
        const c = await kv('get', 'r:' + id);
        if (!c || !c.data) await getRul(id, 'bulk');
        return true;
      } catch (e) {
        if (/404/.test(e.message)) {
          await kv('put', 'r:' + id, { t: Date.now(), data: { records: [] } });
          return true;
        }
        if (!navigator.onLine) {
          // a dropped connection isn't this card's fault: wait, then try the same card again
          paused = true;
          show();
          await waitOnline();
          paused = false;
          a--;
          continue;
        }
        await new Promise(r => setTimeout(r, 800 * (a + 1)));
      }
    }
    return !dl;
  };
  const w = async () => {
    while (dl) {
      const id = ids[i++];
      if (id === undefined) return;
      if (!(await one(id))) bad++;
      n++;
      if (n % 10 === 0 || n === ids.length) show();
    }
  };
  await Promise.all([w(), w(), w(), w()]);
  const finished = n >= ids.length;
  if (finished && !bad) S.s('rul_dl', 0);
  dlSay(
    finished
      ? `Done • rulings saved on this device${bad ? ' • ' + bad + ' failed, tap download to retry them' : ''}`
      : `Stopped at ${n.toLocaleString()} / ${ids.length.toLocaleString()}. What's saved works offline; tap download to continue.`
  );
  dl = false;
  $('bDl').textContent = finished && !bad ? 'Download all rulings' : 'Continue download';
};
