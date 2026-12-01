/* ---------- KodeX 8.9: winning-attack finale, Ace cards, card voices, sound emotes, HD GIF emotes ---------- */
const FINALE_T = [
  ['menacing', 'Menacing'],
  ['timestop', 'Time Stop'],
  ['domain', 'Domain Expansion'],
  ['destiny', 'Destiny Draw'],
  ['darkmagic', 'Dark Magic'],
  ['burst', 'Burst Stream'],
  ['shadow', 'Shadow Realm'],
  ['millennium', 'Millennium Eye'],
  ['chain', 'Chain Burst'],
  ['solid', 'Solid Vision']
];
/* KodeX 10.5 retired some showdowns: a saved choice of one plays the one that replaced it */
const SHOW_OLD = {
  rush: 'burst',
  freeze: 'timestop',
  allout: 'chain',
  impact: 'shadow',
  finalblow: 'burst',
  powerup: 'millennium',
  beam: 'burst',
  spotlight: 'solid',
  radiant: 'millennium'
};
const ACE_T = FINALE_T;
const SHOW_ICON = {
  darkmagic:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M24 6 35 39 6 18h36L13 39z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  burst:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="11" cy="30" r="6" fill="currentColor"/><path d="M16 27 44 14M16 33l28-5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><ellipse cx="28" cy="24" rx="3" ry="8" fill="none" stroke="currentColor" stroke-width="2" transform="rotate(-14 28 24)"/><ellipse cx="38" cy="21" rx="3" ry="8" fill="none" stroke="currentColor" stroke-width="2" transform="rotate(-14 38 21)"/></svg>',
  shadow:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 30c6-10 14-4 18-10s14-6 18 2c-4 10-14 16-36 8z" fill="currentColor" opacity=".35"/><ellipse cx="17" cy="22" rx="4" ry="1.8" fill="currentColor"/><ellipse cx="31" cy="22" rx="4" ry="1.8" fill="currentColor"/></svg>',
  millennium:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 22Q24 4 44 22Q24 40 4 22z" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="24" cy="22" r="6" fill="currentColor"/><path d="M18 29q-1 8-7 10M26 29l3 10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  chain:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="14" cy="16" r="8" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="34" cy="16" r="8" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="24" cy="34" r="8" fill="none" stroke="currentColor" stroke-width="2.6"/><text x="24" y="38" text-anchor="middle" font-size="10" font-weight="900" fill="currentColor">3</text></svg>',
  solid:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 44 24 30l10 14" fill="currentColor" opacity=".35"/><rect x="15" y="4" width="18" height="26" rx="2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="3 2"/><path d="M15 12h18M15 20h18" stroke="currentColor" stroke-width="1" opacity=".6"/></svg>',
  domain:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="24" cy="24" r="12" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3"/><circle cx="24" cy="24" r="4" fill="currentColor"/></svg>',
  destiny:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="13" y="10" width="20" height="29" rx="3" fill="none" stroke="currentColor" stroke-width="2.6" transform="rotate(-10 23 24)"/><path d="M37 5l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="currentColor"/></svg>',
  random:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="8" y="8" width="32" height="32" rx="7" fill="none" stroke="currentColor" stroke-width="2.6"/><g fill="currentColor"><circle cx="17" cy="17" r="3"/><circle cx="31" cy="17" r="3"/><circle cx="24" cy="24" r="3"/><circle cx="17" cy="31" r="3"/><circle cx="31" cy="31" r="3"/></g></svg>',
  menacing:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><text class="gg" x="4" y="22" font-size="15" font-weight="900" fill="currentColor">ゴゴ</text><text class="gg g2" x="18" y="42" font-size="15" font-weight="900" fill="currentColor">ゴゴ</text></svg>',
  timestop:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="18" fill="none" stroke="currentColor" stroke-width="3"/><path class="hand" d="M24 24V11M24 24l8 6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>'
};
const finaleStyle = () => {
  const v = S.g('finale_style', 'menacing');
  return v === 'random' || FINALE_T.some(x => x[0] === v) ? v : 'menacing';
};
const aceStyle = () => {
  const v = S.g('ace_style', 'solid');
  return v === 'random' || ACE_T.some(x => x[0] === v) ? v : 'solid';
};
const aceCards = () => {
  const a = S.g('ace_cards', []);
  const sig = new Set(sigCards());
  return Array.isArray(a) ? a.filter(x => sig.has(String(x))).slice(0, 12) : [];
};
function showTiles(kind, sel) {
  const T = kind === 'finale' ? FINALE_T : ACE_T;
  return `<div class="fin-row mv-row show-row" role="radiogroup" aria-label="${kind === 'finale' ? 'Winning attack' : 'Ace showcase'}">${T.map(([k, l], i) => `<button type="button" class="fin-t mv-t sh-${k}${sel === k ? ' on' : ''}${!PREMIUM && kind === 'finale' && i ? ' prem' : ''}" role="radio" aria-checked="${sel === k}" data-show="${kind}" data-showk="${k}">${SHOW_ICON[k]}<span>${l}</span></button>`).join('')}</div>`;
}
// Premium media: kept in the device's database (HD GIFs are too large for settings storage)
const MEDIA = { emotes: [], sounds: [], voices: {}, ready: false };
async function mediaLoad() {
  try {
    let e = await kv('get', 'm56_emotes');
    if (!Array.isArray(e)) {
      const old = S.g('emotes', []);
      e = Array.isArray(old)
        ? old.filter(x => x && typeof x.src === 'string').map(x => ({ id: x.id, name: x.name, src: x.src, snd: '' }))
        : [];
      await kv('put', 'm56_emotes', e);
    }
    MEDIA.emotes = e.slice(0, 8);
    const so = await kv('get', 'm56_sounds');
    MEDIA.sounds = Array.isArray(so) ? so.slice(0, 8) : [];
    const v = await kv('get', 'm56_voices');
    MEDIA.voices = v && typeof v === 'object' ? v : {};
  } catch (x) {}
  MEDIA.ready = true;
}
async function mediaSave() {
  await kv('put', 'm56_emotes', MEDIA.emotes);
  await kv('put', 'm56_sounds', MEDIA.sounds);
  await kv('put', 'm56_voices', MEDIA.voices);
}
const IMG_MAX = 6e6, // HD animated GIFs up to 6 MB (a finishing emote can be one)
  SND_MAX = 650000;
function fileToDataUrl(f) {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = no;
    r.readAsDataURL(f);
  });
}
async function pickAudio(file) {
  if (!file) return null;
  if (!/^audio\//.test(file.type) && !/\.(mp3|m4a|aac|ogg|oga|wav|opus|webm)$/i.test(file.name)) {
    toast('Choose an audio file');
    return null;
  }
  if (file.size > SND_MAX) {
    toast('Sounds must be 650 KB or less (about 30 s of voice)');
    return null;
  }
  let u = await fileToDataUrl(file);
  if (!/^data:audio\//.test(u)) u = u.replace(/^data:[^;,]*/, 'data:audio/mpeg');
  return { name: file.name.replace(/\.\w+$/, '').slice(0, 24) || 'Sound', snd: u };
}
/** Records a short sound with the microphone (up to `max` seconds). Resolves with a data: URL or null. */
function recordSound(max = 6) {
  return new Promise(async done => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('Recording is not available here: choose an audio file instead');
      done(null);
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      toast('KodeX needs microphone access to record');
      done(null);
      return;
    }
    const m = openModal(
      `<div class="dk-hd"><h3>Record a sound</h3><button class="ibtn" data-close aria-label="Close">${ic('x')}</button></div><div class="rec-box"><button type="button" class="rec-btn" data-rec aria-label="Start recording"><i></i></button><b data-rect>Tap to record · up to ${max} s</b><audio data-recpv controls hidden></audio><div class="rec-acts" hidden><button class="btn" data-recagain>Record again</button><button class="btn p" data-recuse>Use this</button></div></div>`,
      '',
      'rec'
    );
    let rec = null,
      chunks = [],
      url = null,
      timer = 0,
      t0 = 0;
    const btn = m.querySelector('[data-rec]'),
      lbl = m.querySelector('[data-rect]'),
      pv = m.querySelector('[data-recpv]'),
      acts = m.querySelector('.rec-acts');
    const stopAll = () => {
      try {
        stream.getTracks().forEach(t => t.stop());
      } catch (e) {}
    };
    const start = () => {
      chunks = [];
      url = null;
      pv.hidden = true;
      acts.hidden = true;
      try {
        rec = new MediaRecorder(stream);
      } catch (e) {
        toast('Recording failed');
        return;
      }
      rec.ondataavailable = e => {
        if (e.data && e.data.size) chunks.push(e.data);
      };
      rec.onstop = async () => {
        clearInterval(timer);
        btn.classList.remove('on');
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size > SND_MAX) {
          toast('Too long: keep it under a few seconds');
          lbl.textContent = 'Tap to record again';
          return;
        }
        url = await fileToDataUrl(blob);
        pv.src = url;
        pv.hidden = false;
        acts.hidden = false;
        lbl.textContent = 'Listen, then use it or record again';
      };
      rec.start();
      t0 = Date.now();
      btn.classList.add('on');
      timer = setInterval(() => {
        const s = (Date.now() - t0) / 1000;
        lbl.textContent = `Recording… ${s.toFixed(1)} s · tap to stop`;
        if (s >= max && rec.state === 'recording') rec.stop();
      }, 100);
    };
    btn.onclick = () => {
      if (rec && rec.state === 'recording') rec.stop();
      else start();
    };
    m.querySelector('[data-recagain]').onclick = () => start();
    let used = false;
    m.querySelector('[data-recuse]').onclick = () => {
      used = true;
      stopAll();
      closeModal();
      done(url);
    };
    const obs = new MutationObserver(() => {
      if (!m.isConnected) {
        obs.disconnect();
        stopAll();
        if (!used) done(null);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  });
}
function emotesOwn() {
  return MEDIA.emotes;
}
function finaleSection() {
  return `<section class="sk-sec"><div class="sk-hd"><h4>Winning attack</h4></div><p class="note">A 3-second showdown before an attack that wins the duel. Everyone in the duel sees it.</p>${showTiles('finale', finaleStyle())}<button type="button" class="btn fin-pv" data-showpv="finale">Preview ${FINALE_T.find(x => x[0] === finaleStyle())[1]}</button>${finEmoteRow()}</section><section class="sk-sec"><div class="sk-hd"><h4>Ace cards</h4></div><p class="note">Mark up to 12 of your signature cards as Ace cards (★ below). When one is summoned or activated it fills the screen before its effect resolves.</p>${showTiles('ace', aceStyle())}<button type="button" class="btn fin-pv" data-showpv="ace">Preview ${ACE_T.find(x => x[0] === aceStyle())[1]}</button></section>`;
}
function emotesSection() {
  const a = MEDIA.emotes;
  return `<section class="sk-sec"><div class="sk-hd"><h4>Emotes</h4></div><p class="note">Up to 8 of your own pictures to send at any time in a duel. HD animated GIFs welcome (up to 6 MB). Give one a sound with 🔊.</p><div class="em-row">${a.map(x => `<span class="em-t"><img src="${x.src}" alt="${esc(x.name)}"><i data-emdel="${esc(x.id)}" role="button" aria-label="Delete">×</i><b class="em-snd${x.snd ? ' on' : ''}" data-emsnd="${esc(x.id)}" role="button" aria-label="${x.snd ? 'Change the sound' : 'Add a sound'}">🔊</b></span>`).join('')}${a.length < 8 ? `<label class="em-t em-add" aria-label="Add an emote"><span>+</span><input type="file" accept="image/*" data-emadd hidden></label>` : ''}</div></section>`;
}
function soundsSection() {
  const a = MEDIA.sounds;
  return `<section class="sk-sec"><div class="sk-hd"><h4>Sound emotes</h4></div><p class="note">Up to 8 sounds of your own (a file or a recording) next to the built-in ones. Everyone in the duel hears them, unless they mute you.</p><div class="snd-list">${a.map(x => `<span class="sig-chip"><button type="button" data-sndplay="${esc(x.id)}" aria-label="Play">▶</button>${esc(x.name)}<button type="button" data-snddel2="${esc(x.id)}" aria-label="Delete">×</button></span>`).join('')}</div>${a.length < 8 ? `<div class="snd-add"><label class="btn">${ic('plus', 16)}Audio file<input type="file" accept="audio/*" data-sndfile hidden></label><button type="button" class="btn" data-sndrec>🎙 Record</button></div>` : ''}</section>`;
}
function playData(u) {
  try {
    const a = new Audio(u);
    a.play().catch(() => {});
  } catch (e) {}
}
