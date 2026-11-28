// Same record rules as the Tawaslo site (tools/lib/data.js + tools/lib/codes.js), for the browser.
// The site's "Publish website" action checks every record again before publishing.

export const STATUSES = ['active', 'hidden', 'retired', 'unassigned'];
export const PERSONAL_FIELDS = ['name', 'whatsapp', 'links', 'backup_label', 'backup_whatsapp', 'away_message'];
export const NAME_MAX = 30, LINKS_MAX = 5, LINK_LEN_MAX = 300, AWAY_MAX = 120, LABEL_MAX = 20;

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_RE = /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{10}$/;
export function generateCode(existing = new Set()) {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    const s = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
    if (!existing.has(s)) return s;
  }
}
export const displayCode = (c) => `${c.slice(0, 4)} ${c.slice(4, 8)} ${c.slice(8)}`;

const empty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const str = (v) => (empty(v) ? '' : String(v).trim());
const westernDigits = (s) => String(s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));

export function normalizeEgyptMobile(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  let s = westernDigits(String(v)).trim().replace(/[\s\-().‎‏‪-‮⁦-⁩]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  else if (s.startsWith('00')) s = s.slice(2);
  if (!/^\d+$/.test(s)) return null;
  if (/^2001[0125]\d{8}$/.test(s)) s = '20' + s.slice(3);
  else if (/^01[0125]\d{8}$/.test(s)) s = '2' + s;
  else if (/^1[0125]\d{8}$/.test(s)) s = '20' + s;
  return /^201[0125]\d{8}$/.test(s) ? '+' + s : null;
}
/** "+201001234567" → "01001234567" (for showing in the edit form). */
export const localMobile = (v) => { const n = normalizeEgyptMobile(v); return n ? '0' + n.slice(3) : String(v ?? '').trim(); };

const LETTER = '[\\p{L}\\p{M}]';
const WORD = `${LETTER}(?:${LETTER}|['’\\-])*`;
const COMPOUND = '(?:عبد|ابو|أبو|abd|abdel|abdul|abdal|abdou|abou|abu)';
const NAME_RE = new RegExp(`^(?:${COMPOUND}\\s+${WORD}|${WORD})(?:\\s+${LETTER}\\.?)?$`, 'iu');
export const cleanName = (v) => str(v).replace(/\s+/g, ' ');
const isDisplayName = (n) => n.length >= 2 && n.length <= NAME_MAX && NAME_RE.test(n);
const LABEL_RE = new RegExp(`^${LETTER}(?:${LETTER}|[\\s'’\\-.])*$`, 'u');
const isLabel = (s) => s.length >= 2 && s.length <= LABEL_MAX && LABEL_RE.test(s);

const LINK_TYPES = [
  ['instagram', /(^|\.)instagram\.com$/],
  ['facebook', /(^|\.)(facebook\.com|fb\.com|fb\.me)$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['x', /(^|\.)(x\.com|twitter\.com)$/],
  ['linkedin', /(^|\.)linkedin\.com$/],
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['snapchat', /(^|\.)snapchat\.com$/],
  ['telegram', /^(t\.me|telegram\.me)$/],
  ['maps', /^(maps\.app\.goo\.gl|maps\.google\.[a-z.]+|goo\.gl)$/],
];
export function parseLink(raw) {
  const s = str(raw);
  if (!s || s.length > LINK_LEN_MAX) return null;
  let u; try { u = new URL(s); } catch (_) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
  const host = u.hostname.toLowerCase();
  if (/(^|\.)(wa\.me|whatsapp\.com)$/.test(host)) return null;
  let type = 'website';
  for (const [t, re] of LINK_TYPES) if (re.test(host)) { type = t; break; }
  if (host === 'goo.gl' && !u.pathname.startsWith('/maps')) type = 'website';
  if (/^(www\.)?google\.[a-z.]+$/.test(host) && u.pathname.startsWith('/maps')) type = 'maps';
  return { type, url: u.toString() };
}
export const splitLinks = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\s,،]+/)).map(str).filter(Boolean);

function awayProblem(s) {
  if (s.length > AWAY_MAX) return `لازم تبقى ${AWAY_MAX} حرف بالكتير`;
  if (/https?:|www\.|\.[a-z]{2,}\b|@/i.test(s)) return 'ممنوع يبقى فيها لينكات أو إيميلات';
  if (/\d[\d\s\-]{5,}\d/.test(westernDigits(s))) return 'ممنوع يبقى فيها أرقام تليفونات (استخدم جهة الاتصال الاحتياطية)';
  if (/[<>{}]/.test(s)) return 'لازم تبقى كلام عادي';
  return null;
}
export function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z');
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/**
 * Validates a record object as stored in records/<CODE>.json.
 * Returns { errors: {field: message}, record } — record = the clean object to save (only when valid).
 */
export function validateRecord(d) {
  const errors = {};
  const E = (f, m) => { if (!errors[f]) errors[f] = m; };
  const status = str(d.status);
  if (!STATUSES.includes(status)) E('status', 'الحالة لازم تبقى شغّال أو مقفول أو ملغي');
  const out = {
    status,
    name: cleanName(d.name),
    whatsapp: '',
    links: [],
    backup_label: cleanName(d.backup_label),
    backup_whatsapp: '',
    away_message: str(d.away_message).replace(/\s+/g, ' '),
    consent_confirmed: d.consent_confirmed === true,
    consent_date: str(d.consent_date),
  };
  if (status === 'unassigned') return { errors, record: blankRecord() };
  if (status === 'retired') {
    return { errors, record: { ...out, name: '', links: [], backup_label: '', away_message: '' } };
  }
  if (!out.name) E('name', 'الاسم مطلوب (اسم أول، أو اسم أول + أول حرف من اسم العيلة)');
  else if (!isDisplayName(out.name)) E('name', `اكتب اسم للعرض بس: اسم أول أو اسم + حرف (زي "أحمد م.")، حروف بس، ${NAME_MAX} حرف بالكتير. ممنوع الاسم الكامل أو أرقام أو لينكات.`);
  if (!empty(d.whatsapp)) {
    const n = normalizeEgyptMobile(d.whatsapp);
    if (!n) E('whatsapp', 'رقم موبايل مصري 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015');
    else out.whatsapp = n;
  }
  const raw = splitLinks(d.links);
  if (raw.length > LINKS_MAX) E('links', `${LINKS_MAX} لينكات بالكتير`);
  raw.slice(0, LINKS_MAX).forEach((v, i) => {
    const l = parseLink(v);
    if (!l) E('links', `اللينك رقم ${i + 1} مش مقبول: لازم يبدأ بـ https:// (إنستجرام، فيسبوك، تيك توك، موقع، خرايط جوجل…). ممنوع لينكات واتساب.`);
    else if (out.links.includes(l.url)) E('links', `اللينك رقم ${i + 1} متكرر`);
    else out.links.push(l.url);
  });
  if (!out.whatsapp && !raw.length && !errors.whatsapp) E('whatsapp', 'لازم واتساب أو لينكات أو الاتنين');
  const hasLabel = !!out.backup_label, hasBackup = !empty(d.backup_whatsapp);
  if (hasLabel !== hasBackup) E(hasLabel ? 'backup_whatsapp' : 'backup_label', 'جهة الاتصال الاحتياطية محتاجة الاسم والرقم مع بعض، أو سيبهم فاضيين');
  if (hasLabel && !isLabel(out.backup_label)) E('backup_label', `كلمة قصيرة بالحروف بس (زي "أخويا")، ${LABEL_MAX} حرف بالكتير`);
  if (hasBackup) {
    const n = normalizeEgyptMobile(d.backup_whatsapp);
    if (!n) E('backup_whatsapp', 'رقم موبايل مصري (010 / 011 / 012 / 015)');
    else if (out.whatsapp && n === normalizeEgyptMobile(out.whatsapp)) E('backup_whatsapp', 'لازم يبقى رقم مختلف عن رقم الواتساب الأساسي');
    else out.backup_whatsapp = n;
  }
  if (out.away_message) { const p = awayProblem(out.away_message); if (p) E('away_message', p); }
  if (d.consent_confirmed !== true) E('consent_confirmed', 'لازم العميل يكون وافق على اللي هيظهر في صفحته');
  if (!validDate(out.consent_date)) E('consent_date', 'تاريخ الموافقة مطلوب');
  else if (Date.parse(out.consent_date + 'T00:00:00Z') > Date.now() + 864e5) E('consent_date', 'التاريخ مينفعش يبقى في المستقبل');
  return { errors, record: Object.keys(errors).length ? undefined : out };
}

/** A blank code made in advance: printed and handed out later, details filled in when it is given to someone. */
export const blankRecord = () => ({ status: 'unassigned', name: '', whatsapp: '', links: [], backup_label: '', backup_whatsapp: '', away_message: '', consent_confirmed: false, consent_date: '' });

/** Retire = stop for good and erase the personal data from the current record. */
export const retiredRecord = (r) => ({ status: 'retired', name: '', whatsapp: '', links: [], backup_label: '', backup_whatsapp: '', away_message: '', consent_confirmed: r.consent_confirmed === true, consent_date: r.consent_date || '' });

export function linkType(url) { const l = parseLink(url); return l ? l.type : 'website'; }
