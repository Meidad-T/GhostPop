/* GhostPop UI. Runs inside WebView2; talks to the C# host via chrome.webview messages.
   When opened in a normal browser (for development) it uses localStorage instead. */
'use strict';
(function () {
  // ---------------------------------------------------------------- constants
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_SHORT = MONTHS.map(m => m.slice(0, 3));
  // Must match PopupForm.cs
  const SIZES = { s: { w: 560, f: 30, name: 'S' }, m: { w: 640, f: 40, name: 'M' }, l: { w: 720, f: 54, name: 'L' }, xl: { w: 860, f: 72, name: 'XL' } };
  const BG_SWATCHES = ['#6D5EF5', '#0090FF', '#12A594', '#30A46C', '#FFC53D', '#FF7A1A', '#E5484D', '#E93D82', '#1F2937', '#FFFFFF'];
  const FG_SWATCHES = ['#FFFFFF', '#111827', '#FFE066'];
  const DEFAULT_STYLE = { bg: '#6D5EF5', fg: '#FFFFFF', size: 'l' };
  const REPEATS = [['once', 'Just once'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']];
  const HOUR_H = 56;          // px per hour in the week grid (matches CSS background)
  const ITEM_SPAN = 43;       // minutes a 40px item covers visually
  const IS_HOST = !!(window.chrome && window.chrome.webview);
  const USE_12H = (() => {
    try {
      const o = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
      if (o.hourCycle) return o.hourCycle === 'h11' || o.hourCycle === 'h12';
      return o.hour12 !== false;
    } catch (e) { return true; }
  })();
  const GHOST_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="23" fill="#7262F7"/>' +
    '<path fill="#fff" d="M22 45 A28 28 0 0 1 78 45 V78 A9.33 9.33 0 0 1 59.33 78 A9.33 9.33 0 0 1 40.67 78 A9.33 9.33 0 0 1 22 78 Z"/>' +
    '<ellipse cx="40.7" cy="47" rx="3.3" ry="4.6" fill="#2B2350"/><ellipse cx="59.3" cy="47" rx="3.3" ry="4.6" fill="#2B2350"/>' +
    '<ellipse cx="50" cy="59" rx="2.6" ry="2.9" fill="#2B2350"/></svg>';
  const ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>'
  };

  // ---------------------------------------------------------------- helpers
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const pad2 = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const parseYmd = s => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const todayYmd = () => ymd(new Date());
  const validTime = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parseYmd(s).getTime());
  const validHex = c => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
  const minutesOf = t => { const p = t.split(':').map(Number); return p[0] * 60 + p[1]; };
  const timeFromMinutes = m => `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  const clone = o => JSON.parse(JSON.stringify(o));
  const numSort = (a, b) => a - b;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtTime(t) {
    const p = t.split(':').map(Number);
    if (!USE_12H) return `${pad2(p[0])}:${pad2(p[1])}`;
    return `${(p[0] % 12) || 12}:${pad2(p[1])} ${p[0] < 12 ? 'AM' : 'PM'}`;
  }
  function fmtHour(h) {
    if (!USE_12H) return `${pad2(h)}:00`;
    return `${(h % 12) || 12} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function fmtDateMed(d) {
    const y = d.getFullYear() !== new Date().getFullYear() ? `, ${d.getFullYear()}` : '';
    return `${DAY_SHORT[d.getDay()]}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}${y}`;
  }
  function fmtDateLong(d) {
    const y = d.getFullYear() !== new Date().getFullYear() ? `, ${d.getFullYear()}` : '';
    return `${DAY_NAMES[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}${y}`;
  }
  function dayLabel(d) {
    const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    return fmtDateLong(d);
  }
  function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function listJoin(a) { return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' & ' + a[a.length - 1]; }
  function luminance(hex) {
    const c = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  const contrastText = bg => (luminance(bg) > 0.5 ? '#111827' : '#FFFFFF');
  function relTime(at) {
    const mins = Math.ceil((at - Date.now()) / 60000);
    if (mins <= 1) return 'in 1 min';
    if (mins < 60) return `in ${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h < 24) return m ? `in ${h} h ${m} min` : `in ${h} h`;
    const days = Math.round(h / 24);
    return `in ${days} day${days > 1 ? 's' : ''}`;
  }

  // ---------------------------------------------------------------- state
  let state = { reminders: [], templates: [], settings: {} };
  const ui = { view: 'week', calYear: new Date().getFullYear(), calMonth: new Date().getMonth(), selectedDay: null, weekScroll: null, version: '', loaded: false, lastDay: todayYmd() };

  function normStyle(s) {
    s = s || {};
    return { bg: validHex(s.bg) ? s.bg : DEFAULT_STYLE.bg, fg: validHex(s.fg) ? s.fg : DEFAULT_STYLE.fg, size: SIZES[s.size] ? s.size : DEFAULT_STYLE.size };
  }
  function normalize(s) {
    s = s || {};
    const settings = Object.assign({ sound: true, allScreens: true, autoCloseMinutes: 60, welcomeDismissed: false }, s.settings || {});
    const reminders = (Array.isArray(s.reminders) ? s.reminders : []).filter(r => r && r.id).map(r => {
      const repeat = REPEATS.some(x => x[0] === r.repeat) ? r.repeat : 'once';
      const date = validDate(r.date) ? r.date : todayYmd();
      return {
        id: String(r.id), message: String(r.message || ''), time: validTime(r.time) ? r.time : '09:00', repeat, date,
        days: (Array.isArray(r.days) ? r.days : []).map(Number).filter(d => d >= 0 && d <= 6),
        dayOfMonth: r.dayOfMonth >= 1 && r.dayOfMonth <= 31 ? Number(r.dayOfMonth) : parseYmd(date).getDate(),
        style: normStyle(r.style), createdAt: Number(r.createdAt) || Date.now()
      };
    });
    const templates = (Array.isArray(s.templates) ? s.templates : []).filter(t => t && t.id).map(t => ({
      id: String(t.id), name: String(t.name || 'Template'), message: String(t.message || ''), style: normStyle(t.style)
    }));
    return { reminders, templates, settings };
  }

  // ---------------------------------------------------------------- recurrence (keep in sync with Scheduler.cs)
  function occursOn(r, d) {
    const ds = ymd(d);
    if (r.repeat === 'once') return r.date === ds;
    if (r.date && ds < r.date) return false;
    if (r.repeat === 'daily') return true;
    if (r.repeat === 'weekly') return r.days.indexOf(d.getDay()) >= 0;
    if (r.repeat === 'monthly') return d.getDate() === Math.min(r.dayOfMonth, daysInMonth(d.getFullYear(), d.getMonth()));
    return false;
  }
  function atTime(d, t) { const m = minutesOf(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60); }
  function nextOccurrence(r, after) {
    after = after || new Date();
    let d = new Date(after.getFullYear(), after.getMonth(), after.getDate());
    for (let i = 0; i < 400; i++) {
      if (occursOn(r, d)) { const t = atTime(d, r.time); if (t > after) return t; }
      d = addDays(d, 1);
    }
    return null;
  }
  function upcoming(limit, days) {
    const now = new Date(); const out = [];
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    for (let i = 0; i < days; i++) {
      const d = addDays(start, i);
      for (const r of state.reminders) if (occursOn(r, d)) { const t = atTime(d, r.time); if (t > now) out.push({ r, at: t }); }
    }
    out.sort((a, b) => a.at - b.at);
    return out.slice(0, limit);
  }
  function onDay(d) {
    return state.reminders.filter(r => occursOn(r, d)).sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
  }
  function daysText(days) {
    const ds = days.slice().sort(numSort);
    if (ds.length === 7) return 'Every day';
    if (ds.join() === '1,2,3,4,5') return 'Weekdays';
    if (ds.join() === '0,6') return 'Weekends';
    return listJoin(ds.map(d => DAY_SHORT[d]));
  }
  function repeatBadge(r) {
    switch (r.repeat) {
      case 'once': return 'One time';
      case 'daily': return 'Every day';
      case 'weekly': return 'Every week · ' + daysText(r.days);
      case 'monthly': return 'Monthly · ' + ordinal(r.dayOfMonth);
    }
    return '';
  }
  function describe(r) {
    const t = `<b>${fmtTime(r.time)}</b>`;
    switch (r.repeat) {
      case 'once': return `Pops up once, on <b>${fmtDateMed(parseYmd(r.date))}</b> at ${t}`;
      case 'daily': return `Pops up <b>every day</b> at ${t}`;
      case 'weekly': {
        const ds = r.days.slice().sort(numSort);
        if (!ds.length) return 'Pick at least one day';
        if (ds.length === 7) return `Pops up <b>every day</b> at ${t}`;
        if (ds.join() === '1,2,3,4,5') return `Pops up <b>every weekday</b> (Mon–Fri) at ${t}`;
        return `Pops up every <b>${listJoin(ds.map(d => DAY_NAMES[d]))}</b> at ${t}`;
      }
      case 'monthly': return `Pops up on the <b>${ordinal(r.dayOfMonth)} of every month</b> at ${t}`;
    }
    return '';
  }
  const plain = html => html.replace(/<[^>]+>/g, '');

  // ---------------------------------------------------------------- bridge
  function send(msg) {
    if (IS_HOST) { window.chrome.webview.postMessage(JSON.stringify(msg)); return; }
    devHost(msg);
  }
  function receive(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'state') {
      state = normalize(msg.state);
      ui.version = msg.version || '';
      ui.loaded = true;
      render();
      send({ type: 'rendered' });
    } else if (msg.type === 'toast') {
      toast(msg.text);
    }
  }
  if (IS_HOST) {
    window.chrome.webview.addEventListener('message', e => {
      let m = e.data;
      if (typeof m === 'string') { try { m = JSON.parse(m); } catch (err) { return; } }
      receive(m);
    });
  }
  function save() { send({ type: 'save', state }); }

  // Development stand-in for the Windows host (only used in a normal browser).
  function devHost(msg) {
    if (msg.type === 'ready') {
      let saved = window.__GP_DEV_STATE__ || null;
      try { saved = saved || JSON.parse(localStorage.getItem('ghostpop-dev') || 'null'); } catch (e) { /* ignore */ }
      setTimeout(() => receive({ type: 'state', state: saved || devSeed(), version: 'dev' }), 0);
    } else if (msg.type === 'save') {
      window.__GP_LAST_SAVE__ = msg.state;
      try { localStorage.setItem('ghostpop-dev', JSON.stringify(msg.state)); } catch (e) { /* ignore */ }
    } else if (msg.type === 'test') {
      const el = document.createElement('div');
      el.className = 'fake-pop';
      el.innerHTML = popupHtml(msg.reminder, { time: fmtTime(timeFromMinutes(new Date().getHours() * 60 + new Date().getMinutes())), test: true });
      el.querySelector('.pp-btn').addEventListener('click', () => el.remove());
      document.body.appendChild(el);
    }
  }
  function devSeed() {
    return {
      reminders: [],
      templates: [
        { id: 't1', name: 'Wrap up', message: 'Time to wrap up!', style: { bg: '#FF7A1A', fg: '#FFFFFF', size: 'l' } },
        { id: 't2', name: 'Take a break', message: 'Stand up, stretch and drink some water', style: { bg: '#12A594', fg: '#FFFFFF', size: 'm' } },
        { id: 't3', name: 'Chores', message: 'Take out the trash', style: { bg: '#1F2937', fg: '#FFE066', size: 'l' } }
      ],
      settings: { sound: true, allScreens: true, autoCloseMinutes: 60, welcomeDismissed: false }
    };
  }

  // ---------------------------------------------------------------- shared pieces
  function popupHtml(p, opts) {
    opts = opts || {};
    const st = normStyle(p.style);
    const sz = SIZES[st.size];
    const msg = (p.message || '').trim();
    const close = opts.closeAt || '';
    return `<div class="pp" data-w="${sz.w}" style="width:${sz.w}px;background:${st.bg};color:${st.fg}">` +
      `<div class="pp-head">${GHOST_SVG}<b>GhostPop</b><span>·</span><span>${esc(opts.time || fmtTime('16:00'))}</span>${opts.test ? '<span class="pp-test">TEST</span>' : ''}</div>` +
      `<div class="pp-msg" style="font-size:${sz.f}px">${msg ? esc(msg) : '<span class="pp-ph">Your message goes here</span>'}</div>` +
      `<div class="pp-btn" style="background:${st.fg};color:${st.bg}">OK, got it</div>` +
      `<div class="pp-foot">${close ? 'Closes on its own at ' + esc(close) : 'Closes on its own after a while if you don’t click'}</div></div>`;
  }
  // Scale real-size pop-up previews down to fit their container.
  function fitPreviews(root) {
    $$('.fit', root || document).forEach(box => {
      const pp = box.querySelector('.pp');
      if (!pp) return;
      const avail = box.clientWidth;
      const w = Number(pp.dataset.w) || 720;
      pp.style.zoom = Math.min(1, avail / w).toFixed(4);
    });
  }
  // Small, readable thumbnail of a template (used in lists instead of a scaled-down pop-up).
  const MINI_SCALE = { s: 0.8, m: 0.9, l: 1, xl: 1.15 };
  function miniHtml(t, big) {
    const st = normStyle(t.style);
    const fs = ((big ? 19 : 12.5) * MINI_SCALE[st.size]).toFixed(1);
    return `<div class="mini${big ? ' big' : ''}" style="background:${st.bg};color:${st.fg}">` +
      `<div class="mini-msg" style="font-size:${fs}px">${t.message ? esc(t.message) : '<span class="pp-ph">No message</span>'}</div>` +
      `<div class="mini-btn" style="background:${st.fg}"></div></div>`;
  }
  function swatchBox(st) {
    st = normStyle(st);
    return `<span class="sw" style="background:${st.bg};color:${st.fg}">Aa</span>`;
  }

  // ---------------------------------------------------------------- render
  function render() {
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === ui.view));
    if (!ui.loaded) { $('#main').innerHTML = ''; $('#side').innerHTML = ''; return; }
    if (ui.view === 'week') renderWeek();
    else if (ui.view === 'calendar') renderCalendar();
    else renderTemplates();
    renderSide();
  }

  function welcomeHtml() {
    if (state.settings.welcomeDismissed) return '';
    return `<div class="card welcome"><div class="w-ghost">${GHOST_SVG}</div><div><h3>Welcome to GhostPop!</h3>` +
      `<p>Add a reminder and at that exact minute a pop-up appears <b>on top of everything</b> on your screen, even when this window is closed. ` +
      `Click any spot in your week below, or press <b>New reminder</b>.</p></div>` +
      `<button class="icon-btn" data-action="dismiss-welcome" title="Hide this">${ICON.close}</button></div>`;
  }

  // ----- week
  function layoutDay(list) {
    const items = list.map(r => ({ r, m: minutesOf(r.time) })).sort((a, b) => a.m - b.m);
    const clusters = [];
    let cur = null;
    for (const it of items) {
      if (!cur || it.m >= cur.end) { cur = { items: [], end: it.m + ITEM_SPAN }; clusters.push(cur); }
      cur.end = Math.max(cur.end, it.m + ITEM_SPAN);
      cur.items.push(it);
    }
    for (const c of clusters) {
      const laneEnds = [];
      for (const it of c.items) {
        let lane = laneEnds.findIndex(e => e <= it.m);
        if (lane < 0) { lane = laneEnds.length; laneEnds.push(0); }
        laneEnds[lane] = it.m + ITEM_SPAN;
        it.lane = lane;
      }
      c.items.forEach(it => { it.lanes = laneEnds.length; });
    }
    return items;
  }
  const nowTop = () => { const n = new Date(); return (n.getHours() * 60 + n.getMinutes()) / 60 * HOUR_H; };

  function renderWeek() {
    const todayDow = new Date().getDay();
    const perDay = DAY_NAMES.map(() => []);
    for (const r of state.reminders) {
      if (r.repeat === 'daily') perDay.forEach(a => a.push(r));
      else if (r.repeat === 'weekly') r.days.forEach(d => perDay[d].push(r));
    }
    const others = state.reminders.filter(r => r.repeat === 'once' || r.repeat === 'monthly').length;
    let cols = '';
    for (let d = 0; d < 7; d++) {
      const items = layoutDay(perDay[d]).map(it => {
        const r = it.r, w = 100 / it.lanes;
        return `<button class="wk-item" data-action="edit" data-id="${esc(r.id)}" title="${esc(fmtTime(r.time) + '  ' + r.message)}" ` +
          `style="top:${(it.m / 60 * HOUR_H + 1).toFixed(1)}px;left:calc(${(it.lane * w).toFixed(3)}% + 3px);width:calc(${w.toFixed(3)}% - 6px);background:${r.style.bg};color:${r.style.fg}">` +
          `<b>${fmtTime(r.time)}${r.repeat === 'daily' ? ' · daily' : ''}</b><span>${esc(r.message) || '(no message)'}</span></button>`;
      }).join('');
      cols += `<div class="col${d === todayDow ? ' today' : ''}" data-dow="${d}">${items}` +
        (d === todayDow ? `<div class="now-line" id="nowLine" style="top:${nowTop().toFixed(1)}px"></div>` : '') +
        `<div class="slot-hint"></div></div>`;
    }
    let hours = '';
    for (let h = 0; h < 24; h++) hours += `<div class="hr${h === 0 ? ' first' : ''}" style="top:${h * HOUR_H}px">${fmtHour(h)}</div>`;

    $('#main').innerHTML = welcomeHtml() +
      `<div class="view-head"><div><h1>My Week</h1><p class="sub">Everything here repeats every week. <b>Click any empty spot</b> to add a reminder at that time.</p></div>` +
      (others ? `<button class="link-btn" data-action="view" data-view="calendar" title="One-time and monthly reminders are shown in the Calendar">+${others} more in Calendar &rarr;</button>` : '') +
      `</div><div class="card week"><div class="week-scroll" id="weekScroll">` +
      `<div class="week-head"><div></div>${DAY_NAMES.map((n, i) => `<div class="wd${i === todayDow ? ' today' : ''}"><span>${n}</span>${i === todayDow ? '<em>TODAY</em>' : ''}</div>`).join('')}</div>` +
      `<div class="week-grid" style="height:${24 * HOUR_H}px"><div class="gutter">${hours}</div>${cols}</div></div></div>`;

    const sc = $('#weekScroll');
    if (ui.weekScroll == null) {
      let first = 8;
      perDay.forEach(a => a.forEach(r => { first = Math.min(first, Math.floor(minutesOf(r.time) / 60)); }));
      ui.weekScroll = Math.max(0, first - 0.5) * HOUR_H;
    }
    sc.scrollTop = ui.weekScroll;
    sc.addEventListener('scroll', () => { ui.weekScroll = sc.scrollTop; }, { passive: true });
  }
  function slotMinutes(col, e) {
    const y = e.clientY - col.getBoundingClientRect().top;
    return Math.min(23 * 60 + 30, Math.max(0, Math.floor(y / HOUR_H * 2) * 30));
  }

  // ----- calendar
  function renderCalendar() {
    const y = ui.calYear, mo = ui.calMonth;
    const first = new Date(y, mo, 1);
    const start = addDays(first, -first.getDay());
    const today = todayYmd();
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i), ds = ymd(d);
      const past = ds < today;
      const list = onDay(d);
      const now = new Date();
      const chips = list.slice(0, 3).map(r => {
        const isPast = atTime(d, r.time) < now;
        return `<div class="chip${isPast ? ' past' : ''}" data-action="edit" data-id="${esc(r.id)}" style="--c:${r.style.bg}" title="${esc(fmtTime(r.time) + '  ' + r.message)}"><i></i><b>${fmtTime(r.time)}</b><span>${esc(r.message)}</span></div>`;
      }).join('');
      const more = list.length > 3 ? `<div class="more">+${list.length - 3} more</div>` : '';
      cells += `<div class="cal-cell${d.getMonth() !== mo ? ' other' : ''}${past ? ' past' : ''}${ds === today ? ' today' : ''}${ui.selectedDay === ds ? ' selected' : ''}" data-action="cal-select" data-date="${ds}">` +
        `<div class="cal-top"><span class="num">${d.getDate()}</span>${past ? '' : `<button class="cal-add" data-action="cal-add" data-date="${ds}" title="Add a reminder on this day">${ICON.plus}</button>`}</div>${chips}${more}</div>`;
    }
    const nowY = new Date().getFullYear();
    let years = '';
    for (let yy = Math.min(nowY, 2026, y); yy <= Math.max(nowY + 12, y, 2040); yy++) years += `<option value="${yy}"${yy === y ? ' selected' : ''}>${yy}</option>`;
    const months = MONTHS.map((m, i) => `<option value="${i}"${i === mo ? ' selected' : ''}>${m}</option>`).join('');

    $('#main').innerHTML =
      `<div class="view-head"><div class="cal-nav"><button class="icon-btn" data-action="cal-prev" title="Previous month">${ICON.left}</button>` +
      `<h1>${MONTHS[mo]} ${y}</h1><button class="icon-btn" data-action="cal-next" title="Next month">${ICON.right}</button></div>` +
      `<div class="cal-jump">Jump to <select id="calMonth" aria-label="Month">${months}</select><select id="calYear" aria-label="Year">${years}</select>` +
      `<button class="btn" data-action="cal-today">Today</button></div></div>` +
      `<div class="card cal"><div class="cal-wd">${DAY_SHORT.map(d => `<div>${d}</div>`).join('')}</div><div class="cal-grid">${cells}</div></div>`;
  }

  // ----- templates
  function renderTemplates() {
    const cards = state.templates.map(t =>
      `<div class="tpl-card"><div class="tpl-thumb" data-action="tpl-use" data-id="${esc(t.id)}" title="Use this template">${miniHtml(t, true)}</div>` +
      `<div class="tpl-meta"><b>${esc(t.name)}</b><div class="tpl-actions">` +
      `<button class="btn small primary" data-action="tpl-use" data-id="${esc(t.id)}">Use it</button>` +
      `<button class="btn small" data-action="tpl-edit" data-id="${esc(t.id)}">Edit</button>` +
      `<button class="icon-btn small" data-action="tpl-delete" data-id="${esc(t.id)}" title="Delete template">${ICON.trash}</button></div></div></div>`
    ).join('');
    $('#main').innerHTML =
      `<div class="view-head"><div><h1>Templates</h1><p class="sub">Save a message and a look once, then reuse it whenever you add a reminder. Click one to use it.</p></div></div>` +
      `<div class="tpl-scroll"><div class="tpl-grid">${cards}<button class="tpl-card add" data-action="tpl-new"><span>+</span>New template</button></div></div>`;
  }

  // ----- sidebar
  function upItem(r, at, rel) {
    const past = at < new Date();
    return `<button class="up-item${past ? ' past' : ''}" data-action="edit" data-id="${esc(r.id)}">${swatchBox(r.style)}` +
      `<span class="up-main"><b>${fmtTime(r.time)}</b><span class="up-msg">${esc(r.message) || '(no message)'}</span><span class="up-rep">${esc(repeatBadge(r))}</span></span>` +
      (rel && !past ? `<span class="up-rel">${relTime(at)}</span>` : '') + `</button>`;
  }
  function renderSide() {
    let html;
    if (ui.view === 'calendar' && ui.selectedDay) {
      const d = parseYmd(ui.selectedDay);
      const list = onDay(d);
      const past = ui.selectedDay < todayYmd();
      html = `<div class="side-head"><div><h2>${esc(fmtDateLong(d))}</h2><p class="sub">${list.length ? list.length + ' reminder' + (list.length > 1 ? 's' : '') : 'No reminders on this day'}</p></div>` +
        `<button class="icon-btn small" data-action="cal-deselect" title="Close">${ICON.close}</button></div>` +
        (past ? '' : `<div class="side-add"><button class="btn primary wide" data-action="cal-add" data-date="${ui.selectedDay}">${ICON.plus} Add a reminder on this day</button></div>`) +
        `<div class="side-list">${list.map(r => upItem(r, atTime(d, r.time), true)).join('')}</div>`;
    } else {
      const up = upcoming(14, 15);
      let body = '';
      if (!up.length) {
        body = `<div class="side-empty">${GHOST_SVG}<b>Nothing coming up yet</b>Press <b style="display:inline;font-size:inherit">New reminder</b> or click a spot in your week to make your first one.</div>`;
      } else {
        let last = '';
        for (const u of up) {
          const lbl = dayLabel(u.at);
          if (lbl !== last) { body += `<div class="grp">${esc(lbl)}</div>`; last = lbl; }
          body += upItem(u.r, u.at, true);
        }
      }
      html = `<div class="side-head"><div><h2>Coming up</h2><p class="sub">Your next pop-ups</p></div></div><div class="side-list">${body}</div>`;
    }
    html += `<div class="status"><span class="dot"></span><div><b>GhostPop is on.</b> Pop-ups appear at the exact time, even when this window is closed.</div></div>`;
    $('#side').innerHTML = html;
  }

  // ---------------------------------------------------------------- modals
  const modals = [];
  function openModal(html, cls) {
    const wrap = document.createElement('div');
    wrap.className = 'overlay';
    wrap.innerHTML = `<div class="modal ${cls || ''}" role="dialog" aria-modal="true">${html}</div>`;
    $('#modalRoot').appendChild(wrap);
    modals.push(wrap);
    void wrap.offsetWidth; // flush styles so the fade-in transition runs
    wrap.classList.add('show');
    return wrap;
  }
  function closeModal(wrap) {
    wrap = wrap || modals[modals.length - 1];
    if (!wrap) return;
    const i = modals.indexOf(wrap);
    if (i >= 0) modals.splice(i, 1);
    wrap.remove();
    if (wrap === (ed && ed.wrap)) ed = null;
  }
  function confirmBox(title, text, okLabel) {
    return new Promise(resolve => {
      const w = openModal(`<div class="m-head"><h2>${esc(title)}</h2></div><div class="m-body"><p class="confirm-text">${esc(text)}</p></div>` +
        `<div class="m-foot"><span class="spacer"></span><button class="btn" data-c="no">Cancel</button><button class="btn danger" data-c="yes">${esc(okLabel || 'Delete')}</button></div>`, 'narrow');
      w.addEventListener('click', e => {
        const b = e.target.closest('[data-c]');
        if (!b && e.target !== w) return;
        closeModal(w);
        resolve(!!b && b.dataset.c === 'yes');
      });
      w.querySelector('[data-c="yes"]').focus();
    });
  }
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ---------------------------------------------------------------- editor (reminders + templates)
  let ed = null; // { mode, isNew, d, wrap, fgTouched, tplId }

  function newReminderDraft(preset) {
    preset = preset || {};
    let date = preset.date || todayYmd();
    let time = preset.time;
    if (!time) {
      // Default to the next full hour (which is tomorrow after 11 PM).
      const n = new Date();
      const next = new Date(n.getFullYear(), n.getMonth(), n.getDate(), n.getHours() + 1, 0);
      time = `${pad2(next.getHours())}:00`;
      if (!preset.date) date = ymd(next);
    }
    const dd = parseYmd(date);
    return {
      id: null, message: '', time, repeat: preset.repeat || (ui.view === 'calendar' ? 'once' : 'weekly'), date,
      days: preset.days || [dd.getDay()], dayOfMonth: dd.getDate(), style: clone(DEFAULT_STYLE), createdAt: null
    };
  }
  function openReminderEditor(r, preset) {
    ed = { mode: 'reminder', isNew: !r, d: r ? clone(r) : newReminderDraft(preset), fgTouched: !!r, tplId: null };
    showEditor();
  }
  function openTemplateEditor(t) {
    ed = { mode: 'template', isNew: !t, d: t ? clone(t) : { id: null, name: '', message: '', style: clone(DEFAULT_STYLE) }, fgTouched: !!t };
    showEditor();
  }

  function timePickerHtml(t) {
    const p = t.split(':').map(Number);
    let hours = '';
    if (USE_12H) {
      const h12 = (p[0] % 12) || 12;
      for (let h = 1; h <= 12; h++) hours += `<option value="${h}"${h === h12 ? ' selected' : ''}>${h}</option>`;
    } else {
      for (let h = 0; h < 24; h++) hours += `<option value="${h}"${h === p[0] ? ' selected' : ''}>${pad2(h)}</option>`;
    }
    let mins = '';
    for (let m = 0; m < 60; m++) mins += `<option value="${m}"${m === p[1] ? ' selected' : ''}>${pad2(m)}</option>`;
    const ampm = USE_12H ? `<div class="seg" id="edAmPm"><button type="button" data-v="am"${p[0] < 12 ? ' class="on"' : ''}>AM</button><button type="button" data-v="pm"${p[0] >= 12 ? ' class="on"' : ''}>PM</button></div>` : '';
    return `<div class="time-pick"><select id="edHour" aria-label="Hour">${hours}</select><span class="colon">:</span><select id="edMin" aria-label="Minutes">${mins}</select>${ampm}</div>`;
  }
  function readTime() {
    let h = Number($('#edHour').value);
    const m = Number($('#edMin').value);
    if (USE_12H) {
      const pm = $('#edAmPm .on').dataset.v === 'pm';
      h = (h % 12) + (pm ? 12 : 0);
    }
    return `${pad2(h)}:${pad2(m)}`;
  }

  function templateStripHtml() {
    if (!state.templates.length) return '';
    return `<section class="ed-sec"><div class="ed-label">Start from a template <span class="hint">(optional, click one)</span></div><div class="tpl-strip" id="edTplStrip">` +
      state.templates.map(t => `<button type="button" class="tpl-pick${ed.tplId === t.id ? ' on' : ''}" data-tpl="${esc(t.id)}" title="${esc(t.message)}">${miniHtml(t, false)}<span>${esc(t.name)}</span></button>`).join('') +
      `</div></section>`;
  }

  function showEditor() {
    const isT = ed.mode === 'template';
    const d = ed.d;
    const title = isT ? (ed.isNew ? 'New template' : 'Edit template') : (ed.isNew ? 'New reminder' : 'Edit reminder');
    let left = '';
    if (isT) {
      left += `<section class="ed-sec"><label class="ed-label" for="edName"><span class="step">1</span> Template name</label>` +
        `<input id="edName" class="text-in" maxlength="40" placeholder="e.g. Wrap up" value="${esc(d.name)}"><div class="err" id="errName"></div></section>` +
        `<section class="ed-sec"><label class="ed-label" for="edMsg"><span class="step">2</span> Message <span class="hint">(you can still change it on each reminder)</span></label>` +
        `<textarea id="edMsg" maxlength="200" rows="3" placeholder="e.g. Time to wrap up!">${esc(d.message)}</textarea><div class="err" id="errMsg"></div></section>`;
    } else {
      left += `<div id="edTplWrap">${templateStripHtml()}</div>` +
        `<section class="ed-sec"><label class="ed-label" for="edMsg"><span class="step">1</span> What should the pop-up say?</label>` +
        `<textarea id="edMsg" maxlength="200" rows="2" placeholder="e.g. Time to wrap up!">${esc(d.message)}</textarea><div class="err" id="errMsg"></div></section>` +
        `<section class="ed-sec"><div class="ed-label"><span class="step">2</span> At what time?</div>${timePickerHtml(d.time)}</section>` +
        `<section class="ed-sec"><div class="ed-label"><span class="step">3</span> How often?</div>` +
        `<div class="seg" id="edRepeat">${REPEATS.map(r => `<button type="button" data-v="${r[0]}"${d.repeat === r[0] ? ' class="on"' : ''}>${r[1]}</button>`).join('')}</div>` +
        `<div class="repeat-detail" id="edRepeatDetail"></div><div class="err" id="errWhen"></div></section>`;
    }
    const right = `<div class="ed-label">Preview <span class="hint">(this is how it will look)</span></div>` +
      `<div class="pv-frame"><div class="fit" id="edPreview"></div></div>` +
      `<button type="button" class="btn soft wide" id="edTest">${ICON.play} Show me a test pop-up</button>` +
      `<section class="ed-sec look"><div class="ed-label" style="margin-bottom:0"><span class="step">${isT ? 3 : 4}</span> Colors &amp; size <span class="hint">(optional)</span></div>` +
      `<div class="look-row"><span>Background</span><div class="swatches" id="edBg"></div></div>` +
      `<div class="look-row"><span>Text color</span><div class="swatches" id="edFg"></div></div>` +
      `<div class="look-row"><span>Text size</span><div class="seg small" id="edSize">${Object.keys(SIZES).map(k => `<button type="button" data-v="${k}">${SIZES[k].name}</button>`).join('')}</div></div></section>` +
      (isT ? '' : `<div class="save-tpl" id="edSaveTpl"></div>`);
    const foot = (ed.isNew ? '' : `<button type="button" class="btn danger-text" id="edDelete">${ICON.trash} Delete</button>`) +
      `<div class="summary" id="edSummary"></div><button type="button" class="btn" id="edCancel">Cancel</button>` +
      `<button type="button" class="btn primary" id="edSave">${isT ? 'Save template' : 'Save reminder'}</button>`;

    const wrap = openModal(`<div class="m-head"><h2>${title}</h2><button class="icon-btn" id="edClose" title="Close">${ICON.close}</button></div>` +
      `<div class="m-body"><div class="ed-left">${left}</div><div class="ed-right">${right}</div></div><div class="m-foot">${foot}</div>`, 'editor');
    ed.wrap = wrap;
    wireEditor(wrap);
    refreshRepeat();
    refreshLook();
    refreshSaveTpl(false);
    refreshSummary();
    fitPreviews(wrap);
    const first = isT ? $('#edName', wrap) : $('#edMsg', wrap);
    first.focus();
    first.setSelectionRange(first.value.length, first.value.length);
  }

  function wireEditor(w) {
    const isT = ed.mode === 'template';
    $('#edClose', w).onclick = () => closeModal(w);
    $('#edCancel', w).onclick = () => closeModal(w);
    $('#edSave', w).onclick = commitEditor;
    if ($('#edDelete', w)) $('#edDelete', w).onclick = deleteFromEditor;
    $('#edTest', w).onclick = () => send({ type: 'test', reminder: { message: ed.d.message.trim() || (isT ? ed.d.name : '') || 'This is what your reminder will look like', style: ed.d.style } });
    $('#edMsg', w).addEventListener('input', e => {
      ed.d.message = e.target.value;
      clearErr('errMsg', e.target);
      if (ed.tplId) { ed.tplId = null; $$('.tpl-pick.on', w).forEach(b => b.classList.remove('on')); }
      refreshPreview(); refreshSaveTpl(false);
    });
    if (isT) {
      $('#edName', w).addEventListener('input', e => { ed.d.name = e.target.value; clearErr('errName', e.target); });
    } else {
      const onTime = () => { ed.d.time = readTime(); clearErr('errWhen'); refreshPreview(); refreshSummary(); };
      $('#edHour', w).addEventListener('change', onTime);
      $('#edMin', w).addEventListener('change', onTime);
      if ($('#edAmPm', w)) $('#edAmPm', w).addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        $$('#edAmPm button', w).forEach(x => x.classList.toggle('on', x === b));
        onTime();
      });
      $('#edRepeat', w).addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        ed.d.repeat = b.dataset.v;
        if (ed.d.repeat === 'weekly' && !ed.d.days.length) ed.d.days = [parseYmd(ed.d.date).getDay()];
        $$('#edRepeat button', w).forEach(x => x.classList.toggle('on', x === b));
        clearErr('errWhen');
        refreshRepeat(); refreshSummary();
      });
      $('#edRepeatDetail', w).addEventListener('click', e => {
        const day = e.target.closest('[data-day]');
        if (day) {
          const n = Number(day.dataset.day), i = ed.d.days.indexOf(n);
          if (i >= 0) ed.d.days.splice(i, 1); else ed.d.days.push(n);
          clearErr('errWhen'); refreshRepeat(); refreshSummary();
          return;
        }
        const q = e.target.closest('[data-quick]');
        if (q) {
          ed.d.days = q.dataset.quick === 'weekdays' ? [1, 2, 3, 4, 5] : q.dataset.quick === 'weekends' ? [0, 6] : [0, 1, 2, 3, 4, 5, 6];
          clearErr('errWhen'); refreshRepeat(); refreshSummary();
        }
      });
      $('#edRepeatDetail', w).addEventListener('change', e => {
        if (e.target.id === 'edDate' && validDate(e.target.value)) {
          ed.d.date = e.target.value;
          ed.d.dayOfMonth = parseYmd(ed.d.date).getDate();
          clearErr('errWhen'); refreshSummary();
        } else if (e.target.id === 'edDom') {
          ed.d.dayOfMonth = Number(e.target.value);
          refreshRepeat(); refreshSummary();
        }
      });
      $('#edTplWrap', w).addEventListener('click', e => {
        const b = e.target.closest('[data-tpl]'); if (!b) return;
        const t = state.templates.find(x => x.id === b.dataset.tpl); if (t) applyTemplate(t);
      });
      $('#edSaveTpl', w).addEventListener('click', e => {
        if (e.target.closest('[data-st="open"]')) { refreshSaveTpl(true); return; }
        if (e.target.closest('[data-st="cancel"]')) { refreshSaveTpl(false); return; }
        if (e.target.closest('[data-st="save"]')) saveLookAsTemplate();
      });
      $('#edSaveTpl', w).addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'edTplName') saveLookAsTemplate(); });
    }
    $('#edBg', w).addEventListener('click', e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      setBg(b.dataset.c);
    });
    $('#edBg', w).addEventListener('input', e => { if (e.target.type === 'color') setBg(e.target.value.toUpperCase()); });
    $('#edFg', w).addEventListener('click', e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      ed.d.style.fg = b.dataset.c; ed.fgTouched = true; markTplDirty(); refreshLook();
    });
    $('#edFg', w).addEventListener('input', e => { if (e.target.type === 'color') { ed.d.style.fg = e.target.value.toUpperCase(); ed.fgTouched = true; markTplDirty(); refreshLook(); } });
    $('#edSize', w).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      ed.d.style.size = b.dataset.v; markTplDirty(); refreshLook();
    });
  }
  function setBg(c) {
    ed.d.style.bg = c;
    if (!ed.fgTouched) ed.d.style.fg = contrastText(c);
    markTplDirty();
    refreshLook();
  }
  function markTplDirty() {
    if (ed.mode === 'reminder' && ed.tplId) { ed.tplId = null; $$('.tpl-pick.on', ed.wrap).forEach(b => b.classList.remove('on')); }
  }
  function applyTemplate(t) {
    if (t.message) { ed.d.message = t.message; $('#edMsg', ed.wrap).value = t.message; clearErr('errMsg', $('#edMsg', ed.wrap)); }
    ed.d.style = clone(t.style);
    ed.fgTouched = true;
    ed.tplId = t.id;
    $$('.tpl-pick', ed.wrap).forEach(b => b.classList.toggle('on', b.dataset.tpl === t.id));
    refreshLook();
    refreshSaveTpl(false);
  }
  function clearErr(id, input) {
    const el = $('#' + id, ed && ed.wrap);
    if (el) el.classList.remove('show');
    if (input) input.classList.remove('invalid');
  }
  function showErr(id, text, input) {
    const el = $('#' + id, ed.wrap);
    el.textContent = text;
    el.classList.add('show');
    if (input) { input.classList.add('invalid'); input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); }
  }

  function refreshRepeat() {
    const box = $('#edRepeatDetail', ed.wrap);
    if (!box) return;
    const d = ed.d;
    const startNote = d.date > todayYmd() ? `<div class="note">Starts on ${esc(fmtDateMed(parseYmd(d.date)))}</div>` : '';
    if (d.repeat === 'once') {
      box.innerHTML = `<div class="row">On <input type="date" class="date-in" id="edDate" value="${d.date}" min="${todayYmd()}" max="2099-12-31"></div>`;
    } else if (d.repeat === 'daily') {
      box.innerHTML = `<div class="note">It will pop up every single day at this time.</div>${startNote}`;
    } else if (d.repeat === 'weekly') {
      box.innerHTML = `<div class="days">${DAY_SHORT.map((n, i) => `<button type="button" class="day${d.days.indexOf(i) >= 0 ? ' on' : ''}" data-day="${i}" title="${DAY_NAMES[i]}">${n}</button>`).join('')}</div>` +
        `<div class="quick"><button type="button" class="link-btn" data-quick="weekdays">Weekdays</button><button type="button" class="link-btn" data-quick="weekends">Weekends</button><button type="button" class="link-btn" data-quick="all">All 7 days</button></div>${startNote}`;
    } else {
      let opts = '';
      for (let i = 1; i <= 31; i++) opts += `<option value="${i}"${i === d.dayOfMonth ? ' selected' : ''}>${ordinal(i)}</option>`;
      box.innerHTML = `<div class="row">On the <select id="edDom">${opts}</select> day of every month</div>` +
        (d.dayOfMonth > 28 ? `<div class="note">In shorter months it pops up on the last day of the month.</div>` : '') + startNote;
    }
  }
  function refreshLook() {
    const st = ed.d.style;
    const bgCustom = BG_SWATCHES.indexOf(st.bg.toUpperCase()) < 0;
    const fgCustom = FG_SWATCHES.indexOf(st.fg.toUpperCase()) < 0;
    $('#edBg', ed.wrap).innerHTML = BG_SWATCHES.map(c => `<button type="button" class="swatch${c === st.bg.toUpperCase() ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('') +
      `<label class="swatch custom${bgCustom ? ' on' : ''}" title="Pick any color"${bgCustom ? ` style="background:${st.bg}"` : ''}><input type="color" value="${st.bg.toLowerCase()}"></label>`;
    $('#edFg', ed.wrap).innerHTML = FG_SWATCHES.map(c => `<button type="button" class="swatch${c === st.fg.toUpperCase() ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('') +
      `<label class="swatch custom${fgCustom ? ' on' : ''}" title="Pick any color"${fgCustom ? ` style="background:${st.fg}"` : ''}><input type="color" value="${st.fg.toLowerCase()}"></label>`;
    $$('#edSize button', ed.wrap).forEach(b => b.classList.toggle('on', b.dataset.v === st.size));
    refreshPreview();
  }
  function refreshPreview() {
    const box = $('#edPreview', ed.wrap);
    if (!box) return;
    const t = ed.mode === 'reminder' ? ed.d.time : '16:00';
    const mins = (minutesOf(t) + (Number(state.settings.autoCloseMinutes) || 60)) % 1440;
    box.innerHTML = popupHtml({ message: ed.d.message || (ed.mode === 'template' ? '' : ''), style: ed.d.style }, { time: fmtTime(t), closeAt: fmtTime(timeFromMinutes(mins)) });
    fitPreviews(ed.wrap);
  }
  function refreshSummary() {
    const s = $('#edSummary', ed.wrap);
    if (!s) return;
    if (ed.mode !== 'reminder') { s.innerHTML = ''; return; }
    s.innerHTML = describe(ed.d);
  }
  function refreshSaveTpl(open) {
    const box = $('#edSaveTpl', ed && ed.wrap);
    if (!box) return;
    if (open) {
      const name = (ed.d.message || '').trim().slice(0, 40);
      box.innerHTML = `<input class="text-in" id="edTplName" maxlength="40" placeholder="Name this template" value="${esc(name)}">` +
        `<button type="button" class="btn primary small" data-st="save">Save</button><button type="button" class="btn small" data-st="cancel">Cancel</button>`;
      const inp = $('#edTplName', box); inp.focus(); inp.select();
    } else {
      box.innerHTML = `<button type="button" class="link-btn" data-st="open" style="display:flex;align-items:center;gap:6px">${ICON.star.replace('<svg', '<svg width="16" height="16"')} Save this look as a template</button>`;
    }
  }
  function saveLookAsTemplate() {
    const inp = $('#edTplName', ed.wrap);
    const name = (inp.value || '').trim();
    if (!name) { inp.classList.add('invalid'); inp.focus(); return; }
    const t = { id: uid(), name, message: (ed.d.message || '').trim(), style: clone(ed.d.style) };
    state.templates.push(t);
    save();
    ed.tplId = t.id;
    $('#edTplWrap', ed.wrap).innerHTML = templateStripHtml();
    fitPreviews(ed.wrap);
    refreshSaveTpl(false);
    toast(`Template "${name}" saved. You'll find it in Templates.`);
  }

  function commitEditor() {
    const d = ed.d;
    if (ed.mode === 'template') {
      d.name = (d.name || '').trim();
      d.message = (d.message || '').trim();
      if (!d.name) { showErr('errName', 'Please give your template a name.', $('#edName', ed.wrap)); return; }
      if (ed.isNew) { d.id = uid(); state.templates.push(d); }
      else { const i = state.templates.findIndex(x => x.id === d.id); if (i >= 0) state.templates[i] = d; else state.templates.push(d); }
      save(); closeModal(ed.wrap); render();
      toast('Template saved.');
      return;
    }
    d.message = (d.message || '').trim();
    let bad = false;
    if (!d.message) { showErr('errMsg', 'Please type what the pop-up should say.', $('#edMsg', ed.wrap)); bad = true; }
    if (d.repeat === 'weekly' && !d.days.length) { showErr('errWhen', 'Pick at least one day of the week.'); bad = true; }
    if (d.repeat === 'once' && atTime(parseYmd(d.date), d.time) <= new Date()) { showErr('errWhen', 'That time has already passed. Pick a later time or date.'); bad = true; }
    if (bad) return;
    d.days = Array.from(new Set(d.days)).sort(numSort);
    if (d.repeat !== 'once' && ed.isNew && d.date < todayYmd()) d.date = todayYmd();
    if (ed.isNew) { d.id = uid(); d.createdAt = Date.now(); state.reminders.push(d); }
    else { const i = state.reminders.findIndex(x => x.id === d.id); if (i >= 0) state.reminders[i] = d; else state.reminders.push(d); }
    save(); closeModal(ed.wrap); render();
    const next = nextOccurrence(d);
    toast(`Saved! ${plain(describe(d))}.` + (next ? ` Next one: ${dayLabel(next).toLowerCase() === 'today' ? 'today' : dayLabel(next)} at ${fmtTime(d.time)}.` : ''));
  }
  async function deleteFromEditor() {
    const isT = ed.mode === 'template';
    const w = ed.wrap, id = ed.d.id;
    const ok = await confirmBox(isT ? 'Delete this template?' : 'Delete this reminder?',
      isT ? 'Reminders you already made with it will keep their look.' : 'It will not pop up anymore. This cannot be undone.');
    if (!ok) return;
    if (isT) state.templates = state.templates.filter(x => x.id !== id);
    else state.reminders = state.reminders.filter(x => x.id !== id);
    save(); closeModal(w); render();
    toast(isT ? 'Template deleted.' : 'Reminder deleted.');
  }

  // ---------------------------------------------------------------- settings
  function openSettings() {
    const s = state.settings;
    const ac = Number(s.autoCloseMinutes) || 60;
    const opts = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']]
      .map(o => `<option value="${o[0]}"${o[0] === ac ? ' selected' : ''}>${o[1]}</option>`).join('');
    const w = openModal(`<div class="m-head"><h2>Settings</h2><button class="icon-btn" data-s="close" title="Close">${ICON.close}</button></div><div class="m-body">` +
      `<label class="set-row"><div><b>Play a sound</b><span>A soft chime when a pop-up appears.</span></div><input type="checkbox" class="switch" data-set="sound"${s.sound ? ' checked' : ''}></label>` +
      `<label class="set-row"><div><b>Show on every screen</b><span>With more than one monitor, the pop-up appears on all of them.</span></div><input type="checkbox" class="switch" data-set="allScreens"${s.allScreens ? ' checked' : ''}></label>` +
      `<div class="set-row"><div><b>Close pop-ups by themselves after</b><span>If nobody clicks “OK, got it”, the pop-up goes away after this long.</span></div><select data-set="autoCloseMinutes">${opts}</select></div>` +
      `<div class="set-row"><div><b>Try it</b><span>See a pop-up right now.</span></div><button class="btn soft" data-s="test">${ICON.play} Test pop-up</button></div>` +
      `<div class="set-info">GhostPop starts by itself when Windows starts and waits quietly next to the clock (look for the little ghost in the system tray). ` +
      `You never need to keep this window open.${ui.version ? '<br>Version ' + esc(ui.version) : ''}</div></div>`, 'medium');
    w.addEventListener('click', e => {
      if (e.target === w || e.target.closest('[data-s="close"]')) { closeModal(w); return; }
      if (e.target.closest('[data-s="test"]')) send({ type: 'test', reminder: { message: 'This is a test pop-up. Looking good!', style: DEFAULT_STYLE } });
    });
    w.addEventListener('change', e => {
      const k = e.target.dataset.set; if (!k) return;
      state.settings[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
      save();
      toast('Settings saved.');
    });
  }

  // ---------------------------------------------------------------- actions
  function setView(v) {
    ui.view = v;
    if (v !== 'calendar') ui.selectedDay = null;
    render();
  }
  async function handleAction(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case 'view': setView(el.dataset.view); break;
      case 'new-reminder': openReminderEditor(null, ui.view === 'calendar' && ui.selectedDay && ui.selectedDay >= todayYmd() ? { date: ui.selectedDay, repeat: 'once' } : null); break;
      case 'settings': openSettings(); break;
      case 'dismiss-welcome': state.settings.welcomeDismissed = true; save(); render(); break;
      case 'edit': {
        const r = state.reminders.find(x => x.id === id);
        if (r) openReminderEditor(r);
        break;
      }
      case 'cal-prev': case 'cal-next': {
        const dir = action === 'cal-prev' ? -1 : 1;
        const d = new Date(ui.calYear, ui.calMonth + dir, 1);
        ui.calYear = d.getFullYear(); ui.calMonth = d.getMonth();
        render(); break;
      }
      case 'cal-today': { const n = new Date(); ui.calYear = n.getFullYear(); ui.calMonth = n.getMonth(); ui.selectedDay = todayYmd(); render(); break; }
      case 'cal-select': {
        const ds = el.dataset.date, d = parseYmd(ds);
        ui.selectedDay = ds;
        if (d.getMonth() !== ui.calMonth || d.getFullYear() !== ui.calYear) { ui.calYear = d.getFullYear(); ui.calMonth = d.getMonth(); }
        render(); break;
      }
      case 'cal-deselect': ui.selectedDay = null; render(); break;
      case 'cal-add': {
        const ds = el.dataset.date;
        ui.selectedDay = ds; render();
        openReminderEditor(null, { date: ds, repeat: 'once' });
        break;
      }
      case 'tpl-new': openTemplateEditor(null); break;
      case 'tpl-edit': { const t = state.templates.find(x => x.id === id); if (t) openTemplateEditor(t); break; }
      case 'tpl-use': {
        const t = state.templates.find(x => x.id === id);
        if (!t) break;
        openReminderEditor(null, { repeat: 'weekly' });
        applyTemplate(t);
        break;
      }
      case 'tpl-delete': {
        const t = state.templates.find(x => x.id === id);
        if (!t) break;
        if (await confirmBox('Delete this template?', `"${t.name}" will be removed. Reminders you already made with it keep their look.`)) {
          state.templates = state.templates.filter(x => x.id !== id);
          save(); render(); toast('Template deleted.');
        }
        break;
      }
    }
  }

  function bind() {
    document.addEventListener('click', e => {
      if (modals.length && !e.target.closest('#modalRoot')) return;
      const a = e.target.closest('[data-action]');
      if (a && !a.closest('#modalRoot')) { handleAction(a.dataset.action, a); return; }
      const col = e.target.closest('.col');
      if (col && !e.target.closest('.wk-item')) {
        const dow = Number(col.dataset.dow);
        openReminderEditor(null, { repeat: 'weekly', days: [dow], time: timeFromMinutes(slotMinutes(col, e)) });
      }
    });
    document.addEventListener('change', e => {
      if (e.target.id === 'calMonth') { ui.calMonth = Number(e.target.value); render(); }
      else if (e.target.id === 'calYear') { ui.calYear = Number(e.target.value); render(); }
    });
    const main = $('#main');
    main.addEventListener('mousemove', e => {
      const col = e.target.closest('.col');
      $$('.col.hovering').forEach(c => { if (c !== col) c.classList.remove('hovering'); });
      if (!col) return;
      if (e.target.closest('.wk-item')) { col.classList.remove('hovering'); return; }
      const mins = slotMinutes(col, e);
      const hint = col.querySelector('.slot-hint');
      hint.style.top = (mins / 60 * HOUR_H + 1) + 'px';
      hint.textContent = '+ ' + fmtTime(timeFromMinutes(mins));
      col.classList.add('hovering');
    });
    main.addEventListener('mouseleave', () => $$('.col.hovering').forEach(c => c.classList.remove('hovering')));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modals.length) { e.preventDefault(); closeModal(); }
    });
    window.addEventListener('resize', () => fitPreviews());
    document.addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  }

  function tick() {
    if (!ui.loaded) return;
    if (todayYmd() !== ui.lastDay) { ui.lastDay = todayYmd(); render(); return; }
    const nl = $('#nowLine');
    if (nl) nl.style.top = nowTop().toFixed(1) + 'px';
    if (!$('#side:hover')) renderSide(); // don't redraw under the user's mouse
  }

  // ---------------------------------------------------------------- start
  window.addEventListener('error', e => send({ type: 'jsError', message: String(e.message), source: String(e.filename || ''), line: e.lineno || 0 }));
  window.addEventListener('unhandledrejection', e => send({ type: 'jsError', message: 'Unhandled promise: ' + String(e.reason), source: '', line: 0 }));

  // Hooks used by GhostPop's automated self-test (screenshots in CI).
  window.__ghost = {
    view: v => { while (modals.length) closeModal(); setView(v); },
    newReminder: () => openReminderEditor(null, null),
    editFirst: () => { if (state.reminders[0]) openReminderEditor(state.reminders[0]); },
    selectDay: ds => { ui.view = 'calendar'; ui.selectedDay = ds; const d = parseYmd(ds); ui.calYear = d.getFullYear(); ui.calMonth = d.getMonth(); render(); },
    settings: () => openSettings(),
    closeAll: () => { while (modals.length) closeModal(); },
    count: () => state.reminders.length
  };

  function start() {
    bind();
    render();
    send({ type: 'ready' });
    setInterval(tick, 20000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
