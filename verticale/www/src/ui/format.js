/** Numbers and times the way French timing graphics write them. */
const NB = '\u202f';     // narrow no-break space
const JOIN = '\ufeff', NBSP = '\u00a0', UNIT = 'km\\/h|km|mm|cm|m|min|h|s|g|pts|%';
const RULES = [[/(\p{L})'(?=\p{L})/gu, '$1’'], [/ (?=[;!?])/g, NB], [/ (?=:(?!\d))/g, NBSP], [/« /g, `«${NBSP}`], [/ (?=»)/g, NBSP], [/(\d) (?=\d{3}(?!\d))/g, `$1${NB}`], [new RegExp(`(\\d) (?=(?:${UNIT})(?![\\p{L}\\d]))`, 'gu'), `$1${NB}`], [/(niveau|porte|inter|encore) (?=\d)/gi, `$1${NBSP}`], [/(\p{L})-(?=(?:les?|la|vous|moi|en|y|mêmes?|coup)(?!\p{L}))/gu, `$1-${JOIN}`]];      // « gardez-le », « à-coup » stay in one piece
/** French typography of a displayed sentence: spaces that do not break before ; : ! ? and units, curly apostrophe. Applied by el() and text() (ui/dom.js), so sources are written plainly. */
export function typo(s) { if (s.length < 3) return s; for (const [a, b] of RULES) s = s.replace(a, b); return s; }
const p2 = (n) => (n < 10 ? `0${n}` : `${n}`);
/** 68.472 -> "1:08.47" ; digits 1 = tenths. Truncated, like official timing. */
export function time(t, digits = 2) {
  if (t == null || !Number.isFinite(t)) return '\u2013';
  const k = digits === 2 ? 100 : digits === 1 ? 10 : 1, n = Math.floor(Math.max(0, t) * k + 1e-6), s = Math.floor(n / k), f = n % k, m = Math.floor(s / 60);
  const tail = k === 1 ? '' : `.${digits === 2 ? p2(f) : f}`;
  return m ? `${m}:${p2(s % 60)}${tail}` : `${s % 60}${tail}`;
}
/** -0.32 -> "−0.32" with a real minus sign. */
export const delta = (d) => `${d < 0 ? '\u2212' : '+'}${time(Math.abs(d))}`;
export const int = (n) => { const s = String(Math.abs(Math.round(n ?? 0))); let o = ''; for (let i = 0; i < s.length; i++) { if (i && (s.length - i) % 3 === 0) o += NB; o += s[i]; } return (n < 0 && s !== '0' ? '\u2212' : '') + o; };
export const metres = (n) => `${int(n)}${NB}m`;
export const dec = (n, d = 1) => (n ?? 0).toFixed(d).replace('.', ',');
export const dist = (m) => (m >= 1000 ? `${dec(m / 1000, m >= 10000 || Math.round(m / 100) % 10 === 0 ? 0 : 1)}${NB}km` : metres(m));
export const kmh = (n) => `${int(n)}${NB}km/h`;
export const plural = (n, one, many = `${one}s`) => `${int(n)} ${Math.abs(n) < 2 ? one : many}`;
export const duration = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}${NB}h${NB}${p2(Math.floor((s % 3600) / 60))}` : s >= 60 ? `${Math.floor(s / 60)}${NB}min` : `${dec(s)}${NB}s`);
