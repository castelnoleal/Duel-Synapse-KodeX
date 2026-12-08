/* ---------- deck image in the MEIOCG style: placement, event, player and the date ---------- */
const PLACES = [
  ['', 'No placement'],
  ['champ', 'Champion'],
  ['p2', '2nd place'],
  ['p3', '3rd place'],
  ['p4', '4th place'],
  ['top2', 'Top 2 · Finalist'],
  ['top3', 'Top 3'],
  ['top4', 'Top 4'],
  ['top8', 'Top 8'],
  ['top16', 'Top 16'],
  ['top32', 'Top 32'],
  ['top64', 'Top 64'],
  ['play', 'Participant'],
  ['rank', 'Other rank…']
];
const PLACE_COL = {
  champ: ['#f0b429', '#ffe9a8'],
  p2: ['#cfd6ea', '#ffffff'],
  p3: ['#c27a3e', '#ffd2a8'],
  p4: ['#e09a5a', '#ffd2a8'],
  top2: ['#cfd6ea', '#ffffff'],
  top3: ['#c27a3e', '#ffd2a8'],
  top4: ['#e09a5a', '#ffd2a8'],
  top8: ['#8d99ff', '#d6dbff'],
  top16: ['#7a4fd6', '#c8b3ff'],
  top32: ['#38c9a6', '#b5f2e2'],
  top64: ['#67a8ff', '#cfe4ff'],
  play: ['#9aa4bd', '#e6eaf5'],
  rank: ['#8d99ff', '#e6e9ff']
};
/** "5" → "5th"; 1 → "1st"… */
const ordinal = n => {
  const v = n % 100;
  return n + (v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
};
/** What a deck image's placement badge says: the chosen place, or the duelist's own rank ("5" → "5th place",
 * "Top 12", "Best 16"…). Empty when there is none. */
function placeLabel(meta) {
  if (!meta || !meta.place) return '';
  if (meta.place === 'rank') {
    const r = String(meta.rank || '').trim().slice(0, 18);
    if (!r) return '';
    return /^#?\d+$/.test(r) ? ordinal(+r.replace('#', '')) + ' place' : /^\d+(st|nd|rd|th)$/i.test(r) ? r.toLowerCase() + ' place' : r;
  }
  return (PLACES.find(x => x[0] === meta.place) || ['', ''])[1];
}
