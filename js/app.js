// Tawaslo admin — customers, add, turn on/off, edit, retire, stickers.
// Static page: it talks straight to GitHub with the admin's own access token, which is stored only in
// this browser. Records are saved as records/<CODE>.json in the site repository; every save publishes
// the public site automatically (GitHub Actions → "Publish website").
import { Repo, GitHubError } from './github.js';
import { validateRecord, retiredRecord, blankRecord, generateCode, displayCode, localMobile, normalizeEgyptMobile, linkType, splitLinks, LINKS_MAX } from './rules.js';
import { stickerSvg, stickerPng, qrSvg, svgToPng, download } from './sticker.js';
import { makeZip } from './zip.js';

const DEFAULTS = { owner: 'tawaslo', repo: 'tawaslo.github.io', site: 'https://tawaslo.github.io' };
const K_CFG = 'tawaslo_admin_cfg', K_TOKEN = 'tawaslo_admin_token';

// ---------- storage (always guarded: private windows can throw) ----------
const store = {
  get(k, session = false) { try { return (session ? sessionStorage : localStorage).getItem(k); } catch (_) { return null; } },
  set(k, v, session = false) { try { (session ? sessionStorage : localStorage).setItem(k, v); } catch (_) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) { /* ignore */ } },
};
function loadCfg() { try { return { ...DEFAULTS, ...JSON.parse(store.get(K_CFG) || '{}') }; } catch (_) { return { ...DEFAULTS }; } }

const S = {
  cfg: loadCfg(),
  token: store.get(K_TOKEN) || store.get(K_TOKEN, true) || null,
  repo: null,
  user: null,
  records: new Map(), // code → { sha, data }
  loaded: false,
  loadError: null,
  publish: null,
  filter: 'all',
  q: '',
  memToken: null,
  lastBatch: [],
  busyZip: false,
};

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pageUrl = (code) => `${S.cfg.site.replace(/\/+$/, '')}/q/${code}`;
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const STATUS_AR = { active: 'شغّال', hidden: 'مقفول', retired: 'ملغي', unassigned: 'متاح' };
const BATCH_MAX = 200;
const LINK_AR = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', snapchat: 'Snapchat', telegram: 'Telegram', maps: 'خريطة', website: 'موقع' };

const I = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11"/></svg>',
  qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M20 20h-3v-3M14 20v.01"/></svg>',
};

let toastTimer;
function toast(msg, bad = false) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.toggle('bad', bad); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}
function errText(e) {
  if (e instanceof GitHubError) {
    if (e.status === 401) return 'المفتاح مش شغّال أو انتهى. ادخل بمفتاح جديد.';
    if (e.status === 403 || e.message === 'no-write') return `المفتاح مالوش صلاحية تعديل. لازم يكون Resource owner = ${S.cfg.owner} و Contents = Read and write. اعمل مفتاح جديد من الإعدادات واخرج وادخل بيه.`;
    if (e.status === 404) return 'مش لاقي الريبو. اتأكد من اسم الحساب والريبو في الإعدادات، وإن المفتاح مديله الريبو ده.';
    if (e.status === 409 || e.status === 422) return 'البيانات اتغيرت من مكان تاني. هحمّل آخر نسخة، جرّب تاني.';
  }
  if (e && /Failed to fetch|NetworkError/i.test(e.message)) return 'مفيش اتصال بالإنترنت.';
  return 'حصلت مشكلة: ' + (e && e.message ? e.message : 'غير معروفة');
}

// ---------- data ----------
async function loadAll() {
  S.loadError = null;
  try {
    const list = await S.repo.listRecords();
    S.records = new Map(list.map((r) => [r.code, { sha: r.sha, data: r.data }]));
    S.loaded = true;
  } catch (e) { S.loadError = errText(e); if (e.status === 401) return logout(true); }
  render();
  refreshPublish();
}

let pubTimer = null, pubUntil = 0;
async function refreshPublish(watch = false) {
  if (watch) pubUntil = Date.now() + 4 * 60e3;
  clearTimeout(pubTimer);
  try { S.publish = await S.repo.lastPublish(); } catch (_) { S.publish = null; }
  paintPublish();
  const busy = S.publish && S.publish.status !== 'completed';
  if (busy || Date.now() < pubUntil) pubTimer = setTimeout(() => refreshPublish(), busy ? 6000 : 8000);
}
function paintPublish() {
  const el = $('#pub'); if (!el) return;
  const r = S.publish;
  let cls = '', txt = 'حالة الموقع';
  if (r) {
    if (r.status !== 'completed') { cls = 'busy'; txt = 'الموقع بيتحدّث…'; }
    else if (r.conclusion === 'success') { cls = 'ok'; txt = 'الموقع محدّث'; }
    else { cls = 'bad'; txt = 'التحديث فشل'; }
  }
  el.className = 'pub ' + cls;
  el.href = r ? r.html_url : '#';
  el.innerHTML = `<i></i><span>${txt}</span>`;
}

async function save(code, data, message) {
  const cur = S.records.get(code);
  try {
    const sha = await S.repo.saveRecord(code, data, cur && cur.sha, message);
    S.records.set(code, { sha, data });
    refreshPublish(true);
    return true;
  } catch (e) {
    toast(errText(e), true);
    if (e.status === 409 || e.status === 422) await loadAll();
    return false;
  }
}

// ---------- auth ----------
async function login(token, remember, cfg) {
  const repo = new Repo({ owner: cfg.owner, repo: cfg.repo, token });
  await repo.check();
  S.token = token; S.repo = repo; S.cfg = cfg;
  store.set(K_CFG, JSON.stringify(cfg));
  store.del(K_TOKEN);
  if (remember) store.set(K_TOKEN, token); else store.set(K_TOKEN, token, true);
}
function logout(expired = false) {
  store.del(K_TOKEN);
  S.token = null; S.repo = null; S.records = new Map(); S.loaded = false;
  location.hash = '#/';
  render();
  if (expired) toast('المفتاح مش شغّال أو انتهى. ادخل بمفتاح جديد.', true);
}

// ---------- views ----------
function shell(active, title, body) {
  const counts = countBy();
  const nav = [
    ['#/', 'home', 'الرئيسية'],
    ['#/customers', 'users', 'العملاء', counts.total],
    ['#/new', 'plus', 'عميل جديد'],
    ['#/batch', 'qr', 'توليد أكواد', counts.unassigned || undefined],
    ['#/settings', 'gear', 'الإعدادات'],
  ];
  return `<div class="shell" id="shell">
  <aside class="sidebar">
    <a class="brand" href="#/"><img src="brand/icon-512.png" alt=""><span><b>تواصلو</b><small>لوحة التحكم</small></span></a>
    <nav class="nav">${nav.map(([h, ic, t, n]) => `<a href="${h}"${active === h ? ' aria-current="page"' : ''}>${I[ic]}<span>${t}</span>${n !== undefined ? `<span class="count">${n}</span>` : ''}</a>`).join('')}</nav>
    <div class="side-foot">
      <a href="${esc(S.cfg.site)}/" target="_blank" rel="noopener">الموقع العام ↗</a>
      <a href="https://github.com/${esc(S.cfg.owner)}/${esc(S.cfg.repo)}/actions" target="_blank" rel="noopener">GitHub Actions ↗</a>
    </div>
  </aside>
  <div class="main">
    <header class="topbar">
      <button class="btn btn-ghost btn-sm menu-btn" data-act="menu" aria-label="القائمة">${I.menu}</button>
      <h1>${esc(title)}</h1><span class="spacer"></span>
      <a id="pub" class="pub" target="_blank" rel="noopener"><i></i><span>حالة الموقع</span></a>
    </header>
    <main class="content">${body}</main>
  </div>
</div>`;
}

function countBy() {
  const c = { total: 0, active: 0, hidden: 0, retired: 0, unassigned: 0 };
  for (const { data } of S.records.values()) { c.total++; if (data && c[data.status] !== undefined) c[data.status]++; }
  return c;
}
const loadingBody = () => (S.loadError ? `<div class="alert alert-error">${esc(S.loadError)}</div><button class="btn" data-act="reload">جرّب تاني</button>` : '<div class="loading"><div class="spinner"></div><span>بحمّل العملاء…</span></div>');

function contactTags(d) {
  if (!d) return '<span class="st st-broken">الملف فيه مشكلة</span>';
  if (d.status === 'retired') return '<span class="tag">—</span>';
  if (d.status === 'unassigned') return '<span class="tag">لسه فاضي</span>';
  const t = [];
  if (d.whatsapp) t.push('<span class="tag wa">واتساب</span>');
  const links = Array.isArray(d.links) ? d.links : [];
  if (links.length) t.push(`<span class="tag ln">${links.length === 1 ? LINK_AR[linkType(links[0])] : `${links.length} لينكات`}</span>`);
  if (d.backup_label) t.push('<span class="tag">احتياطي</span>');
  if (d.away_message) t.push('<span class="tag">رسالة غياب</span>');
  return t.join('');
}
function switchHtml(code, d, label = true) {
  if (d && d.status === 'unassigned') return '<span class="st st-unassigned">متاح</span>';
  if (!d || d.status === 'retired') return `<span class="st st-${d ? 'retired' : 'broken'}">${d ? 'ملغي' : 'مشكلة'}</span>`;
  const on = d.status === 'active';
  return `<label class="switch" data-code="${code}"><input type="checkbox" data-act="toggle" data-code="${code}"${on ? ' checked' : ''} aria-label="تشغيل صفحة ${esc(d.name)}"><span class="track"></span>${label ? `<span class="sw-l">${on ? 'شغّال' : 'مقفول'}</span>` : ''}</label>`;
}
const initial = (n) => esc((String(n || '?').trim()[0] || '?').toUpperCase());

function rowHtml(code, d) {
  return `<li class="row">
    <a class="who" href="#/c/${code}"><span class="avatar">${initial(d && d.name)}</span><span><b>${esc(d && d.name ? d.name : d && d.status === 'unassigned' ? 'ملصق فاضي' : d && d.status === 'retired' ? 'ملغي' : 'بدون اسم')}</b><span class="code">${displayCode(code)}</span></span></a>
    <div class="tags">${contactTags(d)}</div>
    <div class="row-actions">${switchHtml(code, d)}<a class="btn btn-sm" href="#/c/${code}">فتح</a></div>
  </li>`;
}

function viewDashboard() {
  if (!S.loaded) return shell('#/', 'الرئيسية', loadingBody());
  const c = countBy();
  const recent = [...S.records.entries()].filter(([, r]) => r.data && r.data.status !== 'retired' && r.data.status !== 'unassigned').slice(-6).reverse();
  return shell('#/', 'الرئيسية', `
  <div class="page-head"><div><h2>أهلًا 👋</h2><p>كل عملاء تواصلو في مكان واحد. أي تغيير هنا بيظهر على الموقع في حوالي دقيقة.</p></div>
  <a class="btn btn-primary" href="#/new">${I.plus} عميل جديد</a></div>
  <div class="stats">
    <div class="stat hero"><b>${c.total}</b><span>كل الملصقات</span></div>
    <div class="stat"><b>${c.active}</b><span>شغّالة</span></div>
    <div class="stat"><b>${c.hidden}</b><span>مقفولة</span></div>
    <div class="stat"><b>${c.unassigned}</b><span>متاحة (فاضية)</span></div>
    <div class="stat"><b>${c.retired}</b><span>ملغية</span></div>
  </div>
  <div class="grid2">
    <section class="card"><div class="card-head"><h2>العملاء</h2><a class="btn btn-sm btn-ghost" href="#/customers">الكل</a></div>
      ${recent.length ? `<ul class="rows">${recent.map(([code, r]) => rowHtml(code, r.data)).join('')}</ul>` : `<div class="empty">لسه مفيش عملاء. <a href="#/new">ضيف أول عميل</a></div>`}
    </section>
    <section class="card card-pad">
      <h2 style="font-size:1rem;margin-bottom:10px">إزاي الشغل ماشي</h2>
      <ol class="steps">
        <li>تضيف العميل من <b>عميل جديد</b>، والكود بيتعمل لوحده.</li>
        <li>أو تولّد أكواد كتير مرة واحدة من <b>توليد أكواد</b>، تطبعها، وتملا بيانات كل واحد لما تبيعه.</li>
        <li>تنزّل الملصق (PNG/SVG) أو تطلب ملفات المطبعة PDF.</li>
        <li>تقدر تقفل أو تفتح صفحة أي عميل من الزرار جنب اسمه في أي وقت.</li>
        <li>لو العميل عايز يوقف نهائيًا: <b>إلغاء</b> من صفحته، وبياناته بتتمسح.</li>
      </ol>
    </section>
  </div>`);
}

function viewCustomers() {
  if (!S.loaded) return shell('#/customers', 'العملاء', loadingBody());
  const c = countBy();
  const chips = [['all', 'الكل', c.total], ['active', 'شغّال', c.active], ['hidden', 'مقفول', c.hidden], ['unassigned', 'متاح', c.unassigned], ['retired', 'ملغي', c.retired]];
  return shell('#/customers', 'العملاء', `
  <div class="page-head"><div><h2>العملاء</h2><p>${c.total} ملصق</p></div><a class="btn btn-primary" href="#/new">${I.plus} عميل جديد</a></div>
  <section class="card">
    <div class="toolbar">
      <input type="search" id="q" placeholder="دوّر بالاسم أو الكود" value="${esc(S.q)}" aria-label="بحث">
      <div class="chips">${chips.map(([k, t, n]) => `<button class="chip" data-act="filter" data-f="${k}" aria-pressed="${S.filter === k}">${t} ${n}</button>`).join('')}</div>
      ${S.filter === 'unassigned' && c.unassigned ? `<button class="btn btn-sm" data-act="zip" data-codes="${[...S.records.entries()].filter(([, r]) => r.data && r.data.status === 'unassigned').map(([k]) => k).join(',')}">${I.dl} كل الملصقات المتاحة (ZIP)</button>` : ''}
    </div>
    <ul class="rows" id="rows">${listRows()}</ul>
  </section>`);
}
function listRows() {
  const q = S.q.trim().toLowerCase().replace(/\s+/g, '');
  const rows = [...S.records.entries()].filter(([code, r]) => {
    const d = r.data;
    if (S.filter !== 'all' && (!d || d.status !== S.filter)) return false;
    if (!q) return true;
    return code.toLowerCase().includes(q) || (d && String(d.name || '').toLowerCase().replace(/\s+/g, '').includes(q));
  }).sort(([, a], [, b]) => String(a.data && a.data.name).localeCompare(String(b.data && b.data.name), 'ar'));
  return rows.length ? rows.map(([code, r]) => rowHtml(code, r.data)).join('') : '<li class="empty">مفيش نتايج.</li>';
}

function formHtml(d, { isNew, assign = false }) {
  const links = Array.isArray(d.links) ? d.links : splitLinks(d.links);
  const mode = d.whatsapp && links.length ? 'both' : links.length ? 'links' : 'wa';
  const f = (name, label, input, hint = '') => `<div class="field" data-field="${name}"><label for="f-${name}">${label}</label>${input}${hint ? `<span class="hint">${hint}</span>` : ''}<span class="field-error" hidden></span></div>`;
  return `<form id="rec-form" class="card" novalidate>
  <div class="section"><h3>بيانات العميل</h3>
    ${f('name', 'الاسم اللي هيظهر <span class="req"></span>', `<input type="text" id="f-name" name="name" value="${esc(d.name)}" maxlength="30" autocomplete="off" placeholder="أحمد م.">`, 'اسم أول، أو اسم أول + أول حرف من اسم العيلة. مش الاسم الكامل.')}
  </div>
  <div class="section"><h3>طريقة التواصل</h3>
    <div class="radio-cards" style="margin-bottom:14px">
      ${[['wa', 'واتساب بس', 'رسايل جاهزة + اكتب رسالتك'], ['links', 'لينكات بس', 'إنستجرام، فيسبوك، موقع…'], ['both', 'الاتنين', 'واتساب + لينكات']].map(([v, t, s]) => `<label class="radio-card"><input type="radio" name="mode" value="${v}"${mode === v ? ' checked' : ''}><strong>${t}</strong><span>${s}</span></label>`).join('')}
    </div>
    <div data-show="wa">${f('whatsapp', 'رقم الواتساب <span class="req"></span>', `<input type="tel" id="f-whatsapp" name="whatsapp" value="${esc(d.whatsapp ? localMobile(d.whatsapp) : '')}" inputmode="tel" placeholder="010xxxxxxxx" autocomplete="off">`, 'الرقم مش بيظهر في الصفحة، بيستخدم بس جوه زرار الواتساب.')}</div>
    <div data-show="links">${f('links', `اللينكات <span class="req"></span>`, `<textarea id="f-links" name="links" dir="ltr" rows="4" placeholder="https://instagram.com/...">${esc(links.join('\n'))}</textarea>`, `لينك في كل سطر، ${LINKS_MAX} بالكتير، لازم يبدأ بـ https://`)}</div>
  </div>
  <div class="section">
    <details class="more"${d.backup_label || d.away_message ? ' open' : ''}><summary>إضافات (اختياري): رقم احتياطي ورسالة غياب</summary>
      <div class="two">
        ${f('backup_label', 'اسم جهة الاتصال الاحتياطية', `<input type="text" id="f-backup_label" name="backup_label" value="${esc(d.backup_label)}" maxlength="20" placeholder="أخويا">`, 'بيظهر كده: "مش بيرد؟ ابعت لـ أخويا"')}
        ${f('backup_whatsapp', 'رقمه', `<input type="tel" id="f-backup_whatsapp" name="backup_whatsapp" value="${esc(d.backup_whatsapp ? localMobile(d.backup_whatsapp) : '')}" placeholder="010xxxxxxxx" autocomplete="off">`)}
      </div>
      ${f('away_message', 'رسالة غياب', `<input type="text" id="f-away_message" name="away_message" value="${esc(d.away_message)}" maxlength="120" placeholder="مسافر لحد الخميس">`, 'جملة قصيرة من غير أرقام أو لينكات.')}
    </details>
  </div>
  <div class="section"><h3>الموافقة</h3>
    <div class="field" data-field="consent_confirmed"><label class="check"><input type="checkbox" name="consent_confirmed"${d.consent_confirmed ? ' checked' : ''}><span>العميل وافق على اللي هيظهر في صفحته${''} (ولو فيه رقم احتياطي، صاحبه وافق كمان)</span></label><span class="field-error" hidden></span></div>
    ${f('consent_date', 'تاريخ الموافقة', `<input type="date" id="f-consent_date" name="consent_date" value="${esc(d.consent_date || today())}" max="${today()}" style="max-width:220px">`, 'احتفظ بالموافقة الموقّعة برّه GitHub.')}
  </div>
  <div class="form-foot"><button class="btn btn-primary" type="submit">${isNew ? `${I.plus} إضافة العميل` : assign ? 'تفعيل الملصق' : 'حفظ التعديلات'}</button><a class="btn btn-ghost" href="${isNew ? '#/customers' : '#/c/' + esc(d.__code)}">إلغاء</a></div>
</form>`;
}
function applyMode(form) {
  const mode = form.mode.value;
  form.querySelector('[data-show=wa]').hidden = mode === 'links';
  form.querySelector('[data-show=links]').hidden = mode === 'wa';
}
function readForm(form, base) {
  const mode = form.mode.value;
  return {
    status: base.status || 'active',
    name: form.name.value,
    whatsapp: mode === 'links' ? '' : form.whatsapp.value,
    links: mode === 'wa' ? [] : splitLinks(form.links.value),
    backup_label: form.backup_label.value,
    backup_whatsapp: form.backup_whatsapp.value,
    away_message: form.away_message.value,
    consent_confirmed: form.consent_confirmed.checked,
    consent_date: form.consent_date.value,
  };
}
function showErrors(form, errors, mode) {
  form.querySelectorAll('.field').forEach((f) => { f.classList.remove('has-error'); const e = f.querySelector('.field-error'); if (e) e.hidden = true; });
  const map = { ...errors };
  if (mode === 'links' && map.whatsapp === 'لازم واتساب أو لينكات أو الاتنين') { map.links = 'اكتب لينك واحد على الأقل'; delete map.whatsapp; }
  if (mode === 'wa' && map.whatsapp === 'لازم واتساب أو لينكات أو الاتنين') map.whatsapp = 'اكتب رقم الواتساب';
  if (mode === 'both' && map.whatsapp === 'لازم واتساب أو لينكات أو الاتنين') map.whatsapp = 'اكتب رقم الواتساب واللينكات';
  let first = null;
  for (const [k, msg] of Object.entries(map)) {
    const f = form.querySelector(`[data-field="${k}"]`); if (!f) continue;
    f.classList.add('has-error'); const e = f.querySelector('.field-error'); e.textContent = msg; e.hidden = false;
    if (f.closest('details')) f.closest('details').open = true;
    if (!first) first = f;
  }
  if (first) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); const inp = first.querySelector('input,textarea'); if (inp) inp.focus({ preventScroll: true }); }
}
function modeProblem(rec, mode) {
  if (mode === 'both' && rec.whatsapp && !rec.links.length) return { links: 'اكتب لينك واحد على الأقل، أو اختار "واتساب بس"' };
  if (mode === 'both' && !rec.whatsapp && rec.links.length) return { whatsapp: 'اكتب رقم الواتساب، أو اختار "لينكات بس"' };
  return null;
}
function dupWarning(code, rec) {
  if (!rec.whatsapp) return '';
  const n = normalizeEgyptMobile(rec.whatsapp);
  const others = [...S.records.entries()].filter(([c, r]) => c !== code && r.data && r.data.status !== 'retired' && r.data.whatsapp && normalizeEgyptMobile(r.data.whatsapp) === n);
  return others.length ? `ملحوظة: نفس رقم الواتساب موجود عند ${others.map(([, r]) => r.data.name).join('، ')} (ده مسموح لو نفس الشخص عنده عربيتين).` : '';
}

function viewNew() {
  if (!S.loaded) return shell('#/new', 'عميل جديد', loadingBody());
  return shell('#/new', 'عميل جديد', `<div class="page-head"><div><h2>عميل جديد</h2><p>الكود بيتعمل تلقائي، والصفحة بتشتغل على الموقع في حوالي دقيقة.</p></div></div>${formHtml({ status: 'active', links: [], consent_confirmed: false }, { isNew: true })}`);
}

function viewDetail(code) {
  if (!S.loaded) return shell('#/customers', 'عميل', loadingBody());
  const r = S.records.get(code);
  if (!r) return shell('#/customers', 'عميل', `<div class="alert alert-error">الكود ده مش موجود.</div><a class="btn" href="#/customers">رجوع للعملاء</a>`);
  const d = r.data;
  if (!d) return shell('#/customers', 'عميل', `<div class="alert alert-error">ملف العميل ${displayCode(code)} فيه مشكلة ومش بيتقري. افتحه على GitHub وصلّحه.</div><a class="btn" href="https://github.com/${esc(S.cfg.owner)}/${esc(S.cfg.repo)}/blob/main/records/${code}.json" target="_blank" rel="noopener">فتح الملف ↗</a>`);
  const retired = d.status === 'retired';
  const blank = d.status === 'unassigned';
  const url = pageUrl(code);
  return shell('#/customers', d.name || (blank ? 'ملصق فاضي' : 'عميل ملغي'), `
  <div class="crumbs"><a href="#/customers">العملاء</a> / <span class="code">${displayCode(code)}</span></div>
  <div class="grid2">
    <div>
      <section class="card" style="margin-bottom:16px">
        <div class="detail-top"><div><h2>${esc(d.name || (blank ? 'ملصق فاضي' : 'عميل ملغي'))}</h2><div class="tags" style="margin-top:6px"><span class="st st-${d.status}">${STATUS_AR[d.status]}</span>${contactTags(d)}</div></div>${switchHtml(code, d)}</div>
        <div class="linkbox"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a><button class="btn btn-sm btn-ghost" data-act="copy" data-text="${esc(url)}" aria-label="نسخ اللينك">${I.copy}</button><a class="btn btn-sm btn-ghost" href="${esc(url)}" target="_blank" rel="noopener" aria-label="فتح الصفحة">${I.ext}</a></div>
      </section>
      ${retired ? `<div class="alert alert-info">العميل ده ملغي وبياناته اتمسحت. الكود مش هيتستخدم تاني، والصفحة بتقول إن الملصق مش شغّال.</div>` : blank ? `<div class="alert alert-info"><span>الملصق ده لسه فاضي، والصفحة بتقول "الملصق ده لسه متفعّلش". لما تبيعه، املا بيانات صاحبه هنا ودوس <b>تفعيل الملصق</b>.</span></div>${formHtml({ ...blankRecord(), __code: code }, { isNew: false, assign: true })}` : formHtml({ ...d, __code: code }, { isNew: false })}
      ${retired ? '' : `<section class="card card-pad danger" style="margin-top:16px"><h2 style="font-size:1rem">إلغاء نهائي</h2><p class="muted small" style="margin:6px 0 12px">لو العميل عايز يوقف الخدمة خالص أو سحب موافقته: الصفحة بتتقفل وبياناته بتتمسح. ده مينفعش يرجع.</p><button class="btn btn-danger" data-act="retire" data-code="${code}">إلغاء العميل ومسح بياناته</button></section>`}
    </div>
    <aside class="card">
      <div class="card-head"><h2>الملصق</h2><span class="code">${displayCode(code)}</span></div>
      <div class="sticker-prev">
        <div class="art" id="art" aria-label="معاينة الملصق"></div>
        <div class="dl">
          <button class="btn btn-dark btn-block" data-act="png" data-code="${code}">${I.dl} ملصق PNG (300dpi)</button>
          <button class="btn btn-block" data-act="svg" data-code="${code}">${I.dl} ملصق SVG</button>
          <button class="btn btn-block" data-act="qrpng" data-code="${code}">${I.qr} QR بس (PNG)</button>
          <button class="btn btn-ghost btn-block" data-act="pdf" data-code="${code}">ملفات المطبعة PDF (من GitHub)</button>
        </div>
      </div>
    </aside>
  </div>`);
}

function viewBatch() {
  if (!S.loaded) return shell('#/batch', 'توليد أكواد', loadingBody());
  const c = countBy();
  const last = S.lastBatch;
  return shell('#/batch', 'توليد أكواد', `
  <div class="page-head"><div><h2>توليد أكواد مرة واحدة</h2><p>اعمل أكواد فاضية، اطبع ملصقاتها، واملا بيانات كل واحد لما تبيعه.</p></div></div>
  <div class="grid2">
    <div>
      <form id="batch-form" class="card">
        <div class="section"><h3>عدد الأكواد</h3>
          <div class="field" data-field="count"><label for="b-count">عايز كام كود؟</label>
            <input type="number" id="b-count" name="count" min="1" max="${BATCH_MAX}" value="20" style="max-width:160px" inputmode="numeric">
            <span class="hint">من 1 لـ ${BATCH_MAX} في المرة. كل الأكواد بتتحفظ في خطوة واحدة.</span><span class="field-error" hidden></span></div>
        </div>
        <div class="form-foot"><button class="btn btn-primary" type="submit">${I.qr} ولّد الأكواد</button></div>
      </form>
      ${last.length ? `<section class="card" style="margin-top:16px">
        <div class="card-head"><h2>آخر دفعة: ${last.length} كود</h2></div>
        <div class="card-pad" style="display:flex;flex-wrap:wrap;gap:8px">
          <button class="btn btn-dark" data-act="zip" data-codes="${last.join(',')}">${I.dl} كل الملصقات PNG (ZIP)</button>
          <button class="btn" data-act="pdf" data-codes="${last.join(',')}">ملفات المطبعة PDF (من GitHub)</button>
          <button class="btn btn-ghost" data-act="copy" data-text="${last.join('\n')}">${I.copy} نسخ الأكواد</button>
        </div>
        <ul class="rows">${last.map((k) => rowHtml(k, S.records.get(k) && S.records.get(k).data)).join('')}</ul>
      </section>` : ''}
    </div>
    <section class="card card-pad">
      <h2 style="font-size:1rem;margin-bottom:10px">إزاي بتشتغل</h2>
      <ol class="steps">
        <li>ولّد العدد اللي عايزه. كل كود بيبقى <b>متاح</b> وصفحته بتقول "الملصق ده لسه متفعّلش".</li>
        <li>نزّل الملصقات كلها ZIP، أو اطلب ملفات المطبعة PDF (فيها كمان صفحات A4، 4 ملصقات في الصفحة).</li>
        <li>لما تبيع ملصق: افتح <b>العملاء ← متاح</b>، دوّر بالكود المطبوع على الملصق، املا البيانات ودوس <b>تفعيل الملصق</b>.</li>
      </ol>
      <p class="muted small" style="margin-top:12px">عندك دلوقتي ${c.unassigned} ملصق متاح.</p>
    </section>
  </div>`);
}

function viewSettings() {
  return shell('#/settings', 'الإعدادات', `
  <div class="page-head"><div><h2>الإعدادات</h2></div></div>
  <div class="grid2">
  <form id="cfg-form" class="card">
    <div class="section"><h3>الريبو والموقع</h3>
      <div class="two">
        <div class="field"><label for="c-owner">حساب GitHub</label><input class="input-ltr" type="text" id="c-owner" name="owner" value="${esc(S.cfg.owner)}"></div>
        <div class="field"><label for="c-repo">الريبو</label><input class="input-ltr" type="text" id="c-repo" name="repo" value="${esc(S.cfg.repo)}"></div>
      </div>
      <div class="field"><label for="c-site">رابط الموقع العام</label><input class="input-ltr" type="text" id="c-site" name="site" value="${esc(S.cfg.site)}"><span class="hint">ده اللي بيتحط جوه الـ QR: الرابط + /q/الكود</span></div>
    </div>
    <div class="form-foot"><button class="btn btn-primary" type="submit">حفظ</button></div>
  </form>
  <section class="card card-pad">
    <h2 style="font-size:1rem;margin-bottom:8px">الدخول</h2>
    <p class="muted small">المفتاح متخزّن على الجهاز ده بس. لو الجهاز مش بتاعك اخرج بعد ما تخلص.</p>
    <button class="btn btn-danger" data-act="logout">${I.out} خروج</button>
  </section>
  </div>`);
}

function viewLogin() {
  return `<div class="login"><div class="card">
  <img class="logo" src="brand/tawaslo-logo.png" alt="تواصلو">
  <h1>لوحة التحكم</h1><p class="sub">ادخل بمفتاح GitHub الخاص بيك</p>
  <form id="login-form" novalidate>
    <div class="field"><label for="l-token">مفتاح الدخول (GitHub token)</label><input class="input-ltr" type="password" id="l-token" name="token" autocomplete="off" spellcheck="false" placeholder="github_pat_…"><span class="field-error" hidden></span></div>
    <label class="check" style="margin-bottom:14px"><input type="checkbox" name="remember" checked><span>افتكرني على الجهاز ده</span></label>
    <details class="more" style="margin-bottom:14px"><summary>إعدادات متقدمة</summary>
      <div class="two"><div class="field"><label for="l-owner">الحساب</label><input class="input-ltr" type="text" id="l-owner" name="owner" value="${esc(S.cfg.owner)}"></div>
      <div class="field"><label for="l-repo">الريبو</label><input class="input-ltr" type="text" id="l-repo" name="repo" value="${esc(S.cfg.repo)}"></div></div>
    </details>
    <button class="btn btn-dark btn-block" type="submit">دخول</button>
  </form>
  <details class="more" style="margin-top:18px"><summary>إزاي أعمل المفتاح؟ (مرة واحدة)</summary>
    <ol class="steps">
      <li>افتح <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → Fine-grained token جديد ↗</a></li>
      <li>الاسم: <code>Tawaslo admin</code>، و Resource owner: <code>${esc(S.cfg.owner)}</code>، والمدة اللي تريحك (مثلًا سنة).</li>
      <li>Repository access: <b>Only select repositories</b> واختار <code>${esc(S.cfg.repo)}</code>.</li>
      <li>Permissions: <code>Contents</code> = Read and write، و <code>Actions</code> = Read and write.</li>
      <li>دوس <b>Generate token</b> وانسخه والزقه هنا.</li>
    </ol>
  </details>
</div></div>`;
}

// ---------- router / render ----------
function route() { return (location.hash || '#/').replace(/^#/, ''); }
function render() {
  const app = $('#app');
  if (!S.token) { app.innerHTML = viewLogin(); document.title = 'دخول · لوحة تحكم تواصلو'; return; }
  const r = route();
  let html;
  if (r === '/customers') html = viewCustomers();
  else if (r === '/new') html = viewNew();
  else if (r === '/settings') html = viewSettings();
  else if (r === '/batch') html = viewBatch();
  else if (r.startsWith('/c/')) html = viewDetail(r.slice(3).toUpperCase());
  else html = viewDashboard();
  app.innerHTML = html;
  document.title = ($('.topbar h1') ? $('.topbar h1').textContent + ' · ' : '') + 'لوحة تحكم تواصلو';
  paintPublish();
  const form = $('#rec-form'); if (form) applyMode(form);
  const art = $('#art');
  if (art) { const code = r.slice(3).toUpperCase(); try { art.innerHTML = stickerSvg(pageUrl(code), code, { cutLine: false, trim: true }).replace(/^<\?xml[^>]*>\s*/, ''); } catch (_) { art.textContent = 'تعذّر رسم الملصق'; } }
}

// ---------- events ----------
document.addEventListener('submit', async (ev) => {
  const form = ev.target;
  ev.preventDefault();
  if (form.id === 'login-form') {
    const token = form.token.value.trim();
    const err = form.querySelector('.field-error');
    if (!token) { err.textContent = 'الزق المفتاح الأول'; err.hidden = false; return; }
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'بتأكد…';
    try {
      await login(token, form.remember.checked, { ...S.cfg, owner: form.owner.value.trim() || S.cfg.owner, repo: form.repo.value.trim() || S.cfg.repo });
      render(); loadAll();
    } catch (e) { err.textContent = errText(e); err.hidden = false; btn.disabled = false; btn.textContent = 'دخول'; }
    return;
  }
  if (form.id === 'cfg-form') {
    const cfg = { owner: form.owner.value.trim(), repo: form.repo.value.trim(), site: form.site.value.trim().replace(/\/+$/, '') };
    if (!/^https:\/\/\S+$/.test(cfg.site)) { toast('رابط الموقع لازم يبدأ بـ https://', true); return; }
    S.cfg = cfg; store.set(K_CFG, JSON.stringify(cfg));
    S.repo = new Repo({ owner: cfg.owner, repo: cfg.repo, token: S.token });
    S.loaded = false; render(); loadAll(); toast('اتحفظت الإعدادات');
    return;
  }
  if (form.id === 'batch-form') {
    const n = Math.floor(Number(form.count.value));
    const f = form.querySelector('[data-field=count]'); const fe = f.querySelector('.field-error');
    if (!(n >= 1 && n <= BATCH_MAX)) { f.classList.add('has-error'); fe.textContent = `اكتب رقم من 1 لـ ${BATCH_MAX}`; fe.hidden = false; return; }
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'بولّد…';
    const taken = new Set(S.records.keys()); const codes = [];
    for (let i = 0; i < n; i++) { const k = generateCode(taken); taken.add(k); codes.push(k); }
    try {
      const res = await S.repo.createRecords(codes.map((code) => ({ code, data: blankRecord() })), `Admin: generate ${n} blank code${n > 1 ? 's' : ''}`);
      for (const { code, sha } of res) S.records.set(code, { sha, data: blankRecord() });
      S.lastBatch = codes;
      refreshPublish(true);
      toast(`اتعمل ${n} كود ✓`);
      render();
    } catch (e) { toast(errText(e), true); btn.disabled = false; btn.textContent = 'ولّد الأكواد'; }
    return;
  }
  if (form.id === 'rec-form') {
    const r = route();
    const isNew = r === '/new';
    const code = isNew ? null : r.slice(3).toUpperCase();
    const cur = isNew ? null : S.records.get(code).data;
    const assigning = !!cur && cur.status === 'unassigned';
    const base = isNew || assigning ? { status: 'active' } : cur;
    const input = readForm(form, base);
    const mode = form.mode.value;
    const v = validateRecord(input);
    const extra = v.record ? modeProblem(v.record, mode) : null;
    if (!v.record || extra) return showErrors(form, extra || v.errors, mode);
    showErrors(form, {}, mode);
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'بحفظ…';
    const newCode = isNew ? generateCode(new Set(S.records.keys())) : code;
    const warn = dupWarning(newCode, v.record);
    const ok = await save(newCode, v.record, isNew ? `Admin: add record ${newCode}` : assigning ? `Admin: assign record ${newCode}` : `Admin: update record ${newCode}`);
    btn.disabled = false; btn.textContent = isNew ? 'إضافة العميل' : assigning ? 'تفعيل الملصق' : 'حفظ التعديلات';
    if (!ok) return;
    toast(isNew ? `اتضاف ✓ الكود ${displayCode(newCode)}` : assigning ? 'الملصق اتفعّل ✓ الصفحة هتشتغل في دقيقة' : 'اتحفظ ✓ الصفحة هتتحدّث في دقيقة');
    if (warn) setTimeout(() => toast(warn), 4000);
    location.hash = `#/c/${newCode}`;
    if (!isNew) render();
  }
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'q') { S.q = ev.target.value; const rows = $('#rows'); if (rows) rows.innerHTML = listRows(); }
});
document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.name === 'mode' && t.form) applyMode(t.form);
  if (t.dataset && t.dataset.act === 'toggle') {
    const code = t.dataset.code;
    const cur = S.records.get(code);
    const next = { ...cur.data, status: t.checked ? 'active' : 'hidden' };
    const v = validateRecord(next);
    if (!v.record) { t.checked = !t.checked; toast('بيانات العميل ناقصة أو فيها غلط. افتحه وصلّحها الأول.', true); return; }
    const wrap = t.closest('.switch'); wrap.classList.add('busy');
    const ok = await save(code, v.record, `Admin: turn ${t.checked ? 'on' : 'off'} ${code}`);
    wrap.classList.remove('busy');
    if (!ok) { t.checked = !t.checked; return; }
    toast(t.checked ? 'الصفحة اتفتحت ✓ (هتشتغل في دقيقة)' : 'الصفحة اتقفلت ✓ (في خلال دقيقة)');
    render();
  }
});

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  const shellEl = $('#shell');
  if (shellEl && shellEl.classList.contains('nav-open') && (!el || el.dataset.act !== 'menu') && !ev.target.closest('.sidebar')) shellEl.classList.remove('nav-open');
  if (!el) return;
  const act = el.dataset.act, code = el.dataset.code;
  if (act === 'toggle') return;
  if (act === 'menu') { shellEl.classList.toggle('nav-open'); return; }
  if (act === 'reload') { S.loadError = null; render(); loadAll(); return; }
  if (act === 'logout') { logout(); return; }
  if (act === 'filter') { S.filter = el.dataset.f; render(); return; }
  if (act === 'copy') { try { await navigator.clipboard.writeText(el.dataset.text); toast('اتنسخ ✓'); } catch (_) { toast('مقدرتش أنسخ، انسخه يدوي', true); } return; }
  if (act === 'png') { el.disabled = true; try { download(`tawaslo-sticker-${code}.png`, await stickerPng(pageUrl(code), code)); } catch (_) { toast('تعذّر عمل الصورة', true); } el.disabled = false; return; }
  if (act === 'svg') { download(`tawaslo-sticker-${code}.svg`, stickerSvg(pageUrl(code), code), 'image/svg+xml'); return; }
  if (act === 'qrpng') { el.disabled = true; try { download(`tawaslo-qr-${code}.png`, await svgToPng(qrSvg(pageUrl(code)), 1024, 1024)); } catch (_) { toast('تعذّر عمل الصورة', true); } el.disabled = false; return; }
  if (act === 'zip') {
    if (S.busyZip) return;
    const codes = el.dataset.codes.split(',').filter(Boolean);
    S.busyZip = true; el.disabled = true; const label = el.innerHTML;
    try {
      const files = [];
      for (let i = 0; i < codes.length; i++) {
        el.textContent = `بجهّز ${i + 1} من ${codes.length}…`;
        const png = await stickerPng(pageUrl(codes[i]), codes[i]);
        files.push({ name: `tawaslo-sticker-${codes[i]}.png`, data: new Uint8Array(await png.arrayBuffer()) });
      }
      files.push({ name: 'codes.txt', data: new TextEncoder().encode(codes.map((k) => `${displayCode(k)}\t${pageUrl(k)}`).join('\r\n') + '\r\n') });
      download(`tawaslo-stickers-${codes.length}.zip`, makeZip(files));
    } catch (_) { toast('تعذّر تجهيز الملصقات', true); }
    S.busyZip = false; el.disabled = false; el.innerHTML = label; return;
  }
  if (act === 'pdf') {
    el.disabled = true;
    try {
      await S.repo.makeStickerFiles(el.dataset.codes ? el.dataset.codes.split(',') : [code]);
      toast('اتطلبت ✓ الملفات هتبقى جاهزة في دقيقتين تحت Artifacts');
      setTimeout(() => window.open(`https://github.com/${S.cfg.owner}/${S.cfg.repo}/actions/workflows/stickers.yml`, '_blank', 'noopener'), 1200);
    } catch (e) { toast(e.status === 403 ? 'المفتاح محتاج صلاحية Actions: Read and write' : errText(e), true); }
    el.disabled = false; return;
  }
  if (act === 'retire') { confirmRetire(code); }
});

function confirmRetire(code) {
  const d = S.records.get(code).data;
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `<div class="card-pad"><h2 style="font-size:1.1rem;margin-bottom:8px">إلغاء ${esc(d.name)} نهائيًا؟</h2>
  <p>الصفحة هتقول إن الملصق مش شغّال، والاسم والأرقام واللينكات هيتمسحوا من الملف. الكود مش هيتستخدم تاني. <b>ده مينفعش يرجع.</b></p>
  <div style="display:flex;gap:8px;margin-top:16px"><button class="btn btn-danger" value="yes">أيوه، الغي ومسح</button><button class="btn" value="no">لأ</button></div></div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b && e.target !== dlg) return;
    if (b && b.value === 'yes') {
      b.disabled = true; b.textContent = 'بلغي…';
      const ok = await save(code, retiredRecord(d), `Admin: retire record ${code}`);
      if (ok) toast('العميل اتلغى وبياناته اتمسحت');
      render();
    }
    dlg.close(); dlg.remove();
  });
  dlg.showModal();
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// ---------- start ----------
if (S.token) { S.repo = new Repo({ owner: S.cfg.owner, repo: S.cfg.repo, token: S.token }); render(); loadAll(); }
else render();
