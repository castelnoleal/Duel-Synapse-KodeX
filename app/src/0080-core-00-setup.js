'use strict';
const P = 'https://kodex.meiocg.org',
  IDX = P + '/indexes/search.json',
  NAMEIX = P + '/data/rulings/card-name-index.json',
  RUL = P + '/data/rulings/cards/',
  TTL = 6 * 36e5;
const $ = i => document.getElementById(i);
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]
  );
const DEFAULT_IMG_PROXY = ''; /* optional override of the art host */
const IMG_BASE = 'https://kodex.meiocg.org';
const S = {
  g(k, d) {
    try {
      const v = localStorage.getItem('kx_' + k);
      if (v === null) return d;
      const j = JSON.parse(v);
      return j === null || (d !== null && typeof j !== typeof d) || Array.isArray(j) !== Array.isArray(d) ? d : j;
    } catch (e) {
      return d;
    }
  },
  s(k, v) {
    try {
      localStorage.setItem('kx_' + k, JSON.stringify(v));
    } catch (e) {}
  }
};
let dbp;
const db = () =>
  dbp ||
  (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('kodex', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
const kv = async (m, k, v) => {
  try {
    const d = await db();
    return await new Promise((ok, no) => {
      const t = d.transaction('kv', m === 'get' ? 'readonly' : 'readwrite'),
        o = t.objectStore('kv'),
        r = m === 'get' ? o.get(k) : o.put(v, k);
      t.oncomplete = () => ok(m === 'get' ? r.result : true);
      t.onerror = () => no(t.error);
    });
  } catch (e) {
    return undefined;
  }
};
const fj = async (u, ms = 25000) => {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(u, { signal: c.signal });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
};
/** Resolves when the phone is online again (true), or after ms with no connection (false; 0 = wait as long as it takes). */
const waitOnline = (ms = 0) =>
  new Promise(r => {
    if (navigator.onLine) return r(true);
    let t = 0;
    const on = () => {
      removeEventListener('online', on);
      clearTimeout(t);
      setTimeout(() => r(true), 800);
    };
    addEventListener('online', on);
    if (ms) t = setTimeout(() => (removeEventListener('online', on), r(false)), ms);
  });
/**
 * Downloads one file without giving up on a slow connection: it stops only when no data has arrived for `idle` ms,
 * checks the size against Content-Length (a cut connection can end a download early without an error), and
 * reports progress. as: 'json' | 'text' | 'blob'.
 */
async function fetchSure(u, { idle = 20000, as = 'json', onProgress, total = 0 } = {}) {
  const c = new AbortController();
  let t = setTimeout(() => c.abort(), idle);
  const poke = () => {
    clearTimeout(t);
    t = setTimeout(() => c.abort(), idle);
  };
  try {
    const r = await fetch(u, { signal: c.signal, cache: 'no-cache' });
    if (!r.ok) throw Object.assign(Error('HTTP ' + r.status), { status: r.status });
    const len = +r.headers.get('content-length') || 0,
      enc = r.headers.get('content-encoding');
    let parts = [],
      got = 0;
    if (r.body && r.body.getReader) {
      const rd = r.body.getReader();
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        poke();
        if (onProgress) onProgress(got, len || total);
      }
      // Content-Length counts the compressed bytes when the server compressed the file, so only compare plain ones
      if (len && !enc && got !== len) throw Error('incomplete');
    } else {
      const b = await r.arrayBuffer();
      parts = [new Uint8Array(b)];
      got = b.byteLength;
    }
    const blob = new Blob(parts, { type: r.headers.get('content-type') || '' });
    if (!got) throw Error('empty');
    if (as === 'blob') return blob;
    const text = await blob.text();
    return as === 'text' ? text : JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}
/** True for a whole JPEG, PNG or WebP picture (a cut download misses the end of the file). */
async function wholePicture(b) {
  if (!b || b.size < 200) return false;
  const h = new Uint8Array(await b.slice(0, 12).arrayBuffer()),
    e = new Uint8Array(await b.slice(-16).arrayBuffer());
  if (h[0] === 0xff && h[1] === 0xd8) {
    for (let i = e.length - 2; i >= 0; i--) if (e[i] === 0xff && e[i + 1] === 0xd9) return true;
    return false;
  }
  if (h[0] === 0x89 && h[1] === 0x50) return true;
  if (h[0] === 0x52 && h[8] === 0x57) return true;
  return false;
}
const nt = s =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const nz = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/* alternate-art passcodes -> the card they show (the art passcode is kept for the picture) */ const ALT_IDS = {
  64866: 64865,
  423706: 423705,
  759394: 759393,
  759395: 759393,
  1186448: 1186447,
  1264320: 1264319,
  1498450: 1498449,
  1546124: 1546123,
  1861630: 1861629,
  1861631: 1861629,
  2263870: 2263869,
  2295441: 2295440,
  2347658: 2347656,
  2419597: 2419596,
  3606729: 3606728,
  3635139: 3635138,
  4280259: 4280258,
  4731784: 4731783,
  5043011: 5043010,
  5043012: 5043010,
  5043013: 5043010,
  6007214: 6007213,
  6150045: 6150044,
  6327735: 6327734,
  6368039: 6368038,
  6498707: 6498706,
  7852510: 7852509,
  7894707: 7894706,
  8491309: 8491308,
  9205574: 9205573,
  9603253: 9603252,
  9995767: 9995766,
  10000001: 10000000,
  10000002: 10000000,
  10000011: 10000010,
  10000012: 10000010,
  10000021: 10000020,
  10000022: 10000020,
  10802916: 10802915,
  11050417: 11050416,
  11050418: 11050416,
  11050419: 11050416,
  12580478: 12580477,
  12908095: 12908094,
  13021683: 13021682,
  13048473: 13048472,
  13243125: 13243124,
  14391626: 14391625,
  14532164: 14532163,
  14558128: 14558127,
  14878872: 14878871,
  14898067: 14898066,
  14965713: 14965712,
  15259704: 15259703,
  15341823: 15341822,
  15845915: 15845914,
  15845916: 15845914,
  15845917: 15845914,
  16195943: 16195942,
  17548457: 17548456,
  19327349: 19327348,
  19899074: 19899073,
  20721929: 20721928,
  21143941: 21143940,
  21522602: 21522601,
  21522603: 21522601,
  21844577: 21844576,
  21887176: 21887175,
  22819093: 22819092,
  23153228: 23153227,
  23171611: 23171610,
  23401840: 23401839,
  23923759: 23923758,
  24094654: 24094653,
  24094655: 24094653,
  24224831: 24224830,
  24269962: 24269961,
  24433921: 24433920,
  25542643: 25542642,
  26077388: 26077387,
  26077389: 26077387,
  26096329: 26096328,
  27096834: 27096833,
  27118422: 27118421,
  27204313: 27204311,
  27420824: 27420823,
  28331070: 28331069,
  29053657: 29053656,
  29301451: 29301450,
  29479266: 29479265,
  29843095: 29843091,
  30275299: 30275298,
  30397787: 30397786,
  30581602: 30581601,
  30752325: 30752324,
  31122091: 31122090,
  31305912: 31305911,
  31444250: 31444249,
  31833039: 31833038,
  31887906: 31887905,
  32003339: 32003338,
  32012842: 32012841,
  32274491: 32274490,
  32448766: 32448765,
  32491823: 32491822,
  32807847: 32807846,
  32807848: 32807846,
  33396949: 33396948,
  33396950: 33396948,
  33396951: 33396948,
  34755995: 34755994,
  35269905: 35269904,
  35809263: 35809262,
  36354008: 36354007,
  36609519: 36609518,
  37351134: 37351133,
  37390590: 37390589,
  37458565: 37458564,
  37495767: 37495766,
  37742479: 37742478,
  37744403: 37744402,
  37744404: 37744402,
  37970941: 37970940,
  37970942: 37970940,
  38033120: 38033121,
  38033122: 38033121,
  38033123: 38033121,
  38033124: 38033121,
  38033125: 38033121,
  38033126: 38033121,
  38033127: 38033121,
  38033128: 38033121,
  38033129: 38033121,
  38033130: 38033121,
  38342336: 38342335,
  38817296: 38817295,
  39030884: 39030883,
  40044919: 40044918,
  40237840: 40237839,
  40542826: 40542825,
  40640058: 40640057,
  40640059: 40640057,
  41209828: 41209827,
  41232648: 41232647,
  41350418: 41350417,
  41356846: 41356845,
  41462084: 41462083,
  41463182: 41463181,
  42035045: 42035044,
  42741438: 42741437,
  43316239: 43316238,
  44001994: 44001993,
  44330100: 44330098,
  44508095: 44508094,
  44508096: 44508094,
  45627619: 45627618,
  46173681: 46173680,
  47222537: 47222536,
  47852925: 47852924,
  48063986: 48063985,
  48171152: 48171151,
  48393694: 48393693,
  48770334: 48770333,
  49238329: 49238328,
  49415282: 49415281,
  49791928: 49791927,
  52038442: 52038441,
  52068433: 52068432,
  53183601: 53183600,
  53325668: 53325667,
  53481939: 53481938,
  53765053: 53765052,
  53855411: 53855410,
  54577951: 54577949,
  54603526: 54603525,
  54693927: 54693926,
  54725178: 54725177,
  55273561: 55273560,
  55273562: 55273560,
  55410872: 55410871,
  55878039: 55878038,
  56993277: 56993276,
  57103970: 57103969,
  57116034: 57116033,
  57728571: 57728570,
  58481573: 58481572,
  58932616: 58932615,
  59242459: 59242457,
  59438931: 59438930,
  59514117: 59514116,
  60303689: 60303688,
  60643554: 60643553,
  60764583: 60764582,
  60800382: 60800381,
  60800383: 60800381,
  60800384: 60800381,
  61257790: 61257789,
  61307543: 61307542,
  62962631: 62962630,
  63166096: 63166095,
  63166097: 63166095,
  63288574: 63288573,
  64034256: 64034255,
  64382841: 64382840,
  65302904: 65302903,
  65305469: 65305468,
  65424482: 65424481,
  65541656: 65541655,
  65741787: 65741786,
  65741789: 65741786,
  66247040: 66247039,
  66664204: 66664203,
  67284109: 67284108,
  67284110: 67284108,
  67284111: 67284108,
  67886896: 67886895,
  68337210: 68337209,
  68468460: 68468459,
  68468461: 68468459,
  68881650: 68881649,
  69140099: 69140098,
  69680032: 69680031,
  70095155: 70095154,
  70405002: 70405001,
  70781053: 70781052,
  70781054: 70781052,
  70781055: 70781052,
  70781057: 70781052,
  71413902: 71413901,
  71564253: 71564252,
  71625223: 71625222,
  72270340: 72270339,
  72270341: 72270339,
  72443569: 72443568,
  72989440: 72989439,
  73318864: 73318863,
  73580472: 73580471,
  73642297: 73642296,
  73915053: 73915052,
  73915054: 73915052,
  73915055: 73915052,
  74063035: 74063034,
  74364660: 74364659,
  74364661: 74364659,
  74665151: 74665150,
  75286622: 75286621,
  75787709: 75787708,
  76504387: 76504386,
  76636979: 76636978,
  77585514: 77585513,
  77754945: 77754944,
  78193832: 78193831,
  78193833: 78193831,
  78231356: 78231355,
  78437365: 78437364,
  78661339: 78661338,
  80101900: 80101899,
  81172177: 81172176,
  81260680: 81260679,
  81439174: 81439173,
  81497286: 81497285,
  82344138: 82344137,
  83555667: 83555666,
  83965311: 83965310,
  84013238: 84013237,
  84013239: 84013237,
  84013240: 84013237,
  84206436: 84206435,
  85138717: 85138716,
  85289966: 85289965,
  86066373: 86066372,
  87322378: 87322377,
  87758526: 87758525,
  88177325: 88177324,
  88264979: 88264978,
  88570004: 88570003,
  88875133: 88875132,
  89631133: 89631139,
  89631134: 89631139,
  89631135: 89631139,
  89631136: 89631139,
  89631137: 89631139,
  89631138: 89631139,
  89631140: 89631139,
  89631141: 89631139,
  89631142: 89631139,
  89631143: 89631139,
  89631144: 89631139,
  89631145: 89631139,
  89631146: 89631139,
  89631147: 89631139,
  89631148: 89631139,
  89875647: 89875646,
  89943724: 89943723,
  89943725: 89943723,
  89943726: 89943723,
  90091225: 90091224,
  90330454: 90330453,
  90448280: 90448279,
  90448282: 90448279,
  90590304: 90590303,
  90673289: 90673288,
  90740330: 90740329,
  90960359: 90960358,
  91073014: 91073013,
  91152257: 91152256,
  91152258: 91152256,
  91714773: 91714772,
  91998120: 91998119,
  91998121: 91998119,
  91998122: 91998119,
  92058903: 92058902,
  92936365: 92936364,
  93039340: 93039339,
  93717134: 93717133,
  93717135: 93717133,
  93854894: 93854893,
  93871600: 93871599,
  94145022: 94145021,
  94677446: 94677445,
  94977270: 94977269,
  95440947: 95440946,
  95515790: 95515789,
  96363154: 96363153,
  97077564: 97077563,
  97268403: 97268402,
  97268404: 97268402,
  97489702: 97489701,
  97590748: 97590747,
  97651499: 97651498,
  98502114: 98502113,
  98502115: 98502113,
  98502116: 98502113,
  98502117: 98502113,
  99267151: 99267150,
  57160137: 57160136,
  85106526: 85106525,
  17242023: 17242022,
  24203750: 24203749,
  50208445: 50208444,
  79791696: 79791695,
  149694342: 149694341,
  149694343: 149694341,
  149694344: 149694341,
  149694345: 149694341,
  149694346: 149694341,
  149694347: 149694341,
  149694348: 149694341,
  149694349: 149694341,
  86120751: 86120752,
  81480460: 81480461,
  23995346: 23995348,
  23995347: 23995348,
  82044279: 82044280,
  10443957: 10443958,
  36996508: 46986420,
  46986414: 46986420,
  46986415: 46986420,
  46986416: 46986420,
  46986417: 46986420,
  46986418: 46986420,
  46986419: 46986420,
  46986421: 46986420,
  43892408: 43892409,
  84257639: 84257640,
  80193355: 80193356,
  20366274: 20366275,
  4376658: 4376659,
  31764353: 31764354,
  73134081: 73134082,
  45231177: 45231178,
  62015408: 62015409,
  18144506: 18144507,
  22984000: 101303084,
  68540058: 68540059,
  83764718: 83764719,
  83011277: 83011278,
  16178681: 16178683,
  16178682: 16178683,
  19230407: 19230408,
  39751093: 39751094,
  27911549: 27911550,
  27847700: 24094653,
  74677422: 74677427,
  74677423: 74677427,
  74677424: 74677427,
  74677425: 74677427,
  74677426: 74677427,
  64335804: 64335805,
  20250830: 95658967,
  18807108: 18807109,
  84080938: 84080939,
  35686187: 35686188,
  80604091: 80604092,
  56043446: 56043447
};
const altMain = c => {
  const m = ALT_IDS[String(c || '')];
  return m ? String(m) : '';
};
let cards = [],
  M = new Map(),
  K = [],
  KN = new Map(),
  src = 'Local',
  cur = null,
  ccache = null;
const q = $('q'),
  list = $('list'),
  detail = $('detail');
const set = (t, off) => {
  $('st').textContent = t;
  $('dot').className = 'dot' + (off ? ' off' : '');
};
const norm = x => ({
  id: x.id,
  name: x.name || '',
  kid: x.konami_id || x.konamiId || null,
  type: x.type || '',
  desc: x.desc || x.description || '',
  race: x.race || '',
  attr: x.attribute || '',
  lv: x.level,
  rk: x.rank,
  atk: x.atk ?? x.attack ?? null,
  def: x.def ?? x.defense ?? null,
  sc: x.scale ?? x.pendulum_scale ?? null,
  lk: x.linkval ?? x.linkValue ?? null,
  ban: x.ban_ocg || '',
  banO: x.ban_ocg || '',
  banT: x.ban_tcg || '',
  banA: x.ban_ae || '',
  arch: x.archetype || '',
  img: x.image || x.image_url || x.card_images?.[0]?.image_url || '',
  sm: x.image_small || x.image_url_small || x.card_images?.[0]?.image_url_small || '',
  // the newest of its OCG and TCG dates (a card revealed for one region first still counts as new)
  date: [x.ocg_date, x.tcg_date, x.release_date, x.releaseDate, x.misc_info?.[0]?.ocg_date, x.misc_info?.[0]?.tcg_date]
    .map(v => (String(v || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0])
    .sort()
    .pop()
});
/* ---------- banlists: OCG (default), TCG or Asian-English; c.ban is the status on the list you chose ----------
   Asian-English (AE): Konami Asia's list for English cards in Asia (the index carries it as ban_ae, by Konami id).
   It took the place of Goat format (v81): a saved Goat choice becomes AE. */
const KX_BAN_NAME = { ocg: 'OCG', tcg: 'TCG', ae: 'Asian-English' };
const kxBanList = () => {
  if (S.g('banlist', 'ocg') === 'goat') S.s('banlist', 'ae');
  return KX_BAN_NAME[S.g('banlist', 'ocg')] ? S.g('banlist', 'ocg') : 'ocg';
};
/* Each deck can follow its own list (d.banlist: ocg, tcg, ae, or "none" for no limits); without one it follows the
   list chosen in Banlist. Choosing a list never takes cards out of a deck: it only changes what is marked. */
const KX_BAN_ALL = { ...KX_BAN_NAME, none: 'No limits' };
const KX_BAN_FIELD = { ocg: 'banO', tcg: 'banT', ae: 'banA' };
const kxDeckBan = d => (d && KX_BAN_ALL[d.banlist] ? d.banlist : kxBanList());
/** A card's status on a list ('' for none, or with No limits). */
function kxBanIn(c, list) {
  if (!c || list === 'none') return '';
  const f = KX_BAN_FIELD[list];
  return (f && f in c ? c[f] : list === 'ocg' ? c.ban : '') || '';
}
/** The deck being shown or edited, so its cards are marked with its list. */
let kxDeckBanNow = null;
function kxApplyBanlist() {
  const k = kxBanList(),
    f = { ocg: 'banO', tcg: 'banT', ae: 'banA' }[k];
  for (const c of cards) c.ban = (f in c ? c[f] : k === 'ocg' ? c.ban : '') || '';
}
function index() {
  kxApplyBanlist();
  M = new Map();
  KN = new Map();
  K = cards.map(c => {
    M.set(String(c.id), c);
    if (c.kid) KN.set(String(c.kid), c.name);
    const n = nt(c.name),
      a = nt(c.arch),
      d = nt(c.desc);
    return {
      c,
      n,
      a,
      d,
      i: String(c.id),
      k: String(c.kid ?? ''),
      all: n + ' ' + a + ' ' + d + ' ' + c.id + ' ' + (c.kid ?? '')
    };
  });
}
function score(k, s, w) {
  if (k.n === s) return 1e5;
  if (k.i === s || k.k === s) return 98e3;
  if (k.n.startsWith(s)) return 9e4;
  if (k.n.includes(s)) return 8e4;
  if (k.a && k.a.includes(s)) return 65e3;
  if (k.d.includes(s)) return 5e4;
  return w.every(x => k.all.includes(x)) ? 3e4 : 0;
}

/**
 * The card database: from kodex.meiocg.org, else from the two public copies of the repository. A slow connection
 * is fine (only a stalled one is retried), and a connection that drops part-way is retried when it comes back.
 * Nothing replaces the saved database unless the new one arrived whole.
 */
const IDX_MIRRORS = [
  IDX,
  'https://cdn.jsdelivr.net/gh/castelnoleal/Duel-Synapse-KodeX@main/indexes/search.json',
  'https://raw.githubusercontent.com/castelnoleal/Duel-Synapse-KodeX/main/indexes/search.json'
];
async function loadCardIndex(show) {
  let last;
  for (let round = 0; round < 4; round++) {
    if (!navigator.onLine) {
      if (show) set('Waiting for a connection to load the card database…', true);
      await waitOnline();
    }
    for (const u of IDX_MIRRORS) {
      try {
        return await fetchSure(u, {
          idle: 25000,
          total: 11.6e6,
          onProgress: show
            ? (got, all) =>
                set(`Loading card database… ${all ? Math.min(99, Math.round((got / all) * 100)) + '%' : (got / 1e6).toFixed(1) + ' MB'}`)
            : null
        });
      } catch (e) {
        last = e;
        if (!navigator.onLine) break;
      }
    }
    await new Promise(r => setTimeout(r, 1500 * (round + 1)));
  }
  throw last || Error('unavailable');
}
async function boot() {
  if (boot.busy) return;
  boot.busy = true;
  try {
    await boot0();
  } finally {
    boot.busy = false;
  }
}
async function boot0() {
  const c = await kv('get', 'cards');
  if (c && Array.isArray(c.data) && c.data.length) {
    cards = c.data;
    index();
    set(`Offline data • ${cards.length.toLocaleString()} cards`, true);
    home();
  } else {
    set('Loading card database…');
    list.innerHTML = '<div class="sk"></div>'.repeat(6);
  }
  if (!navigator.onLine && !cards.length) {
    set('No connection and no saved data yet. Connect once to load the database.', true);
    list.innerHTML = '<div class="empty">Connect to the internet once to load the card database.</div>';
    return;
  }
  try {
    const j = await loadCardIndex(!cards.length),
      a = Array.isArray(j) ? j : j.data || j.cards || [];
    if (a.length < 1000) throw Error('empty');
    cards = a.map(norm);
    index();
    kv('put', 'cards', { t: Date.now(), data: cards });
    src = 'MEIOCG';
    set(`${src} • ${cards.length.toLocaleString()} cards`);
  } catch (e) {
    set(
      cards.length
        ? `Offline mode • ${cards.length.toLocaleString()} cards saved on this device`
        : 'Card database unavailable. Check your connection and reopen the app.',
      true
    );
    if (!cards.length) {
      list.innerHTML =
        '<div class="empty">Could not load the card database.<br><br><button class="btn p" id="rt">Try again</button></div>';
      $('rt').onclick = boot;
      return;
    }
  }
  run();
}
