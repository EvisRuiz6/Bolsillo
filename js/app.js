/* Interfaz de Bolsillo. JavaScript plano, sin dependencias ni paso de compilación. */
(function () {
  'use strict';

  const { Store, Calc, Charts, Emoji, SharedWorkspace, commitShared } = window.Bolsillo;
  const SHARED_URL = 'https://bveopckwqaviheazaefw.supabase.co';
  const SHARED_KEY = 'sb_publishable_XOiZR4MztIjMvCCU1FxuFg_8VaRDNx5';

  /* ---------- utilidades de interfaz ---------- */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (b, n, cur) => Store.fmt(b, n, cur);
  const byDateDesc = (a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return cap(new Date(y, m - 1, 1).toLocaleDateString('es', { month: 'long', year: 'numeric' })); };
  const dayLabel = (d) => cap(Store.parse(d).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }));

  const ICONS = {
    diario: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z"/><path d="M9 8h6"/>',
    calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 18h2"/>',
    analisis: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    cuentas: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M16 12.5h2M3 9l12-4"/>',
    planes: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
    ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
  };
  const TABS = [['diario', 'Diario'], ['calendario', 'Calendario'], ['analisis', 'Análisis'], ['cuentas', 'Cuentas'], ['planes', 'Planes'], ['ajustes', 'Ajustes']];

  /* ---------- estado de la interfaz ---------- */
  const nowMonth = Store.today().slice(0, 7);
  const S = {
    tab: 'diario',
    month: nowMonth,
    calendarDay: '',
    stats: { preset: 'month', from: '', to: '', type: 'expense', sel: '', filters: {} }
  };
  let T = null; // borrador del movimiento en edición
  let initialGuideOpen = false;
  let shared;

  /* ---------- modal y avisos ---------- */
  function openModal(html) {
    const m = $('#modal');
    m.querySelector('.sheet').innerHTML = html;
    m.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeModal() {
    $('#modal').hidden = true;
    document.body.classList.remove('modal-open');
    T = null;
    if (initialGuideOpen) {
      initialGuideOpen = false;
      Store.state.firstRunGuidePending = false;
      commit();
    }
  }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  }
  function reserveViolation(book, old) {
    return book.accounts.some((account) => {
      const beforeAccount = old && Store.acc(old, account.id);
      const before = beforeAccount ? Math.max(0, Store.legacyAllocated(old, account.id) - Store.balance(old, beforeAccount)) : 0;
      const after = Math.max(0, Store.legacyAllocated(book, account.id) - Store.balance(book, account));
      return (!Number.isFinite(after) && Number.isFinite(before) && Store.legacyAllocated(book, account.id) > 0) || after > before + 0.001;
    });
  }
  function validSharedBook(book) {
    const string = (v) => typeof v === 'string';
    const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    return !!(book && string(book.name) && string(book.emoji) &&
      Array.isArray(book.members) && book.members.length && book.members.every((m) => m && string(m.id) && string(m.name)) &&
      Array.isArray(book.categories) && book.categories.every((c) => c && string(c.id) && string(c.name) && string(c.icon) && ['income', 'expense'].includes(c.type)) &&
      Array.isArray(book.tags) && book.tags.every(string) && object(book.rates) &&
      Object.values(book.rates).every((rate) => Number.isFinite(rate) && rate > 0) &&
      object(book.budgets) && Number.isFinite(book.budgets.total) && object(book.budgets.byCategory) &&
      Object.values(book.budgets.byCategory).every((value) => Number.isFinite(value)) &&
      Array.isArray(book.goals) && book.goals.every((g) => g && string(g.id) && string(g.name)) &&
      Array.isArray(book.recurrences) && book.recurrences.every((r) => r && string(r.id) && string(r.nextDate) &&
        string(r.accountId) && Number.isFinite(r.amount) && ['weekly', 'monthly'].includes(r.frequency)) &&
      Array.isArray(book.txs) && book.txs.every((t) => t && (!t.tags || (Array.isArray(t.tags) && t.tags.every(string))) &&
        (!t.note || string(t.note)) && (!t.receipt || (object(t.receipt) && string(t.receipt.name) && string(t.receipt.data) &&
          /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(t.receipt.data) && t.receipt.data.length <= 205000))) &&
      Store.validate({ books: [book] }));
  }
  function commit() {
    if (Store.sharedBook) {
      commitShared({ store: Store, workspace: shared, notify: toast, render,
        validateChange: (book, old) => !validSharedBook(book) ? 'El libro compartido no es válido.'
          : reserveViolation(book, old) ? 'La operación dejaría sin respaldo el dinero reservado en metas.' : null });
      return false;
    }
    if (Store.lastSaved) {
      const previous = JSON.parse(Store.lastSaved);
      if (Store.state.books.some((book) => reserveViolation(book, previous.books.find((item) => item.id === book.id)))) {
        Store.state = previous;
        toast('La operación dejaría sin respaldo el dinero reservado en metas.');
        render();
        return false;
      }
    }
    if (!Store.save()) {
      if (Store.lastSaved) Store.state = JSON.parse(Store.lastSaved);
      toast('No se pudo guardar; se restauraron los últimos datos guardados. Revisa el espacio del navegador.');
      render();
      return false;
    }
    render();
    return true;
  }

  /* ---------- formularios genéricos ---------- */
  function fieldHTML(f) {
    const v = f.value == null ? '' : f.value;
    const label = `<label for="f-${f.name}">${esc(f.label)}</label>`;
    if (f.type === 'select') {
      return `<div class="field">${label}<select id="f-${f.name}" name="${f.name}">${f.options.map((o) =>
        `<option value="${esc(o.v)}" ${String(o.v) === String(v) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select></div>`;
    }
    if (f.type === 'emoji') {
      return `<div class="field">${label}<input id="f-${esc(f.name)}" name="${esc(f.name)}" type="text" value="${esc(v)}" autocomplete="off">
        <details class="emoji-picker"><summary>Elegir de la biblioteca de emojis</summary>
          <p class="hint">También puedes escribir o pegar tu propio emoji.</p>
          ${Emoji.groups.map((group) => `<details class="emoji-category"><summary>${esc(group.name)}</summary>
            <div class="emoji-grid">${group.items.map(([emoji, name]) =>
              `<button type="button" class="emoji-choice" data-emoji="${esc(emoji)}" data-emoji-field="${esc(f.name)}" aria-label="Elegir ${esc(name)}">${esc(emoji)}</button>`).join('')}</div></details>`).join('')}
        </details></div>`;
    }
    const attrs = f.type === 'number' ? 'inputmode="decimal" step="any"' : '';
    const type = ['date', 'email', 'password'].includes(f.type) ? f.type : 'text';
    return `<div class="field">${label}<input id="f-${f.name}" name="${f.name}" type="${type}" value="${esc(v)}" ${attrs}
      ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} autocomplete="off"></div>`;
  }

  function askForm(opts) {
    const danger = opts.danger;
    openModal(`<form class="sheet-form">
      <h2>${esc(opts.title)}</h2>
      ${opts.hint ? `<p class="hint">${esc(opts.hint)}</p>` : ''}
      ${opts.fields.map(fieldHTML).join('')}
      <div class="row-actions">
        <button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>
        ${danger ? `<button type="button" class="btn danger" id="form-danger">${esc(danger.label)}</button>` : ''}
        <button type="submit" class="btn primary">${esc(opts.submit || 'Guardar')}</button>
      </div></form>`);
    const form = $('#modal form');
    const first = form.querySelector('input,select');
    if (first && first.type !== 'date') first.focus();
    form.addEventListener('click', (e) => {
      const choice = e.target.closest('[data-emoji-field]');
      if (!choice) return;
      const field = form.elements[choice.dataset.emojiField];
      if (!field) return;
      field.value = choice.dataset.emoji;
      choice.closest('.emoji-picker').open = false;
      field.focus();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (Store.sharedBook && (!shared || !shared.canEdit())) return toast('El libro compartido está en solo lectura.');
      const data = {};
      opts.fields.forEach((f) => {
        const raw = form.elements[f.name].value;
        data[f.name] = f.type === 'number' ? parseFloat(String(raw).replace(',', '.')) : raw.trim();
      });
      const err = opts.onSubmit(data);
      if (err) { toast(err); return; }
      closeModal();
      commit();
    });
    if (danger) {
      $('#form-danger').addEventListener('click', () => {
        if (Store.sharedBook && (!shared || !shared.canEdit())) return toast('El libro compartido está en solo lectura.');
        if (window.confirm(danger.confirm || '¿Seguro?')) {
          const err = danger.run();
          if (err) { toast(err); return; }
          closeModal(); commit();
        }
      });
    }
  }

  const opt = (arr, v, l) => arr.map((x) => ({ v: x[v], l: x[l] }));
  const currencyOptions = () => Object.entries(Store.CURRENCIES).map(([v, n]) => ({ v, l: `${v}, ${n}` }));
  const num = (n) => (isFinite(n) ? n : 0);

  /* ---------- vistas ---------- */
  function header(b) {
    const titles = { diario: 'Diario', calendario: 'Calendario', analisis: 'Análisis', cuentas: 'Cuentas', planes: 'Planes', ajustes: 'Ajustes' };
    return `<header class="top ${S.tab === 'diario' ? 'top-home' : ''}">
      <button class="book-pill" data-act="books" aria-label="Cambiar de libro. Actual: ${esc(b.name)}"><span aria-hidden="true">${esc(b.emoji)}</span>${esc(b.name)}</button>
      <h1>${titles[S.tab]}</h1>${Store.sharedBook ? `<p>Libro compartido · ${shared && shared.canEdit() ? 'Edición' : 'Solo lectura'}</p>`
        : S.tab === 'diario' ? '<p>Tu dinero, a tu ritmo</p>' : ''}</header>`;
  }

  function monthNav() {
    return `<div class="month-nav">
      <button class="icon-btn" data-act="month" data-n="-1" aria-label="Mes anterior">‹</button>
      <strong>${esc(monthLabel(S.month))}</strong>
      <button class="icon-btn" data-act="month" data-n="1" aria-label="Mes siguiente">›</button></div>`;
  }

  function txRow(b, t) {
    const acc = Store.acc(b, t.accountId);
    let icon, title, cls, amount;
    if (t.type === 'transfer') {
      const to = Store.acc(b, t.toAccountId);
      icon = '🔁'; cls = 'tr';
      title = `${acc ? acc.name : '?'} a ${to ? to.name : '?'}`;
      amount = money(b, t.amount, acc && acc.currency);
    } else {
      const c = Store.cat(b, t.categoryId);
      icon = c ? c.icon : '🧾'; title = c ? c.name : 'Sin categoría';
      cls = t.type === 'income' ? 'in' : 'out';
      amount = (t.type === 'income' ? '+' : '−') + money(b, t.amount, acc && acc.currency);
    }
    const m = Store.member(b, t.memberId);
    const sub = [t.note, b.members.length > 1 && m ? m.name : '', ...(t.tags || []).map((x) => '#' + x), t.type !== 'transfer' && acc ? acc.name : '']
      .filter(Boolean).join(', ');
    return `<button class="tx" data-act="editTx" data-id="${t.id}">
      <span class="tx-icon" aria-hidden="true">${esc(icon)}</span>
      <span class="tx-main"><span class="tx-title">${esc(title)}</span>${sub ? `<span class="tx-sub">${esc(sub)}</span>` : ''}</span>
      <span class="tx-amt ${cls}">${esc(amount)}</span></button>`;
  }

  function viewDiario(b) {
    const { from, to } = Store.monthRange(S.month);
    const txs = Store.query(b, { from, to, search: S.search }).sort(byDateDesc);
    const tot = Store.totals(b, txs);
    const due = b.recurrences.filter((r) => r.nextDate <= Store.today()).length;
    const goalCards = b.goals.map((g) => {
      const saved = Store.goalSaved(g);
      const pct = Store.goalProgress(g);
      const progress = Math.round(pct);
      return `<button class="home-goal" data-act="homeGoal" data-id="${esc(g.id)}" aria-label="${esc(`Ver meta ${g.name}, ${progress}% completado`)}">
        <span class="home-goal-icon" aria-hidden="true">${esc(g.emoji || '🎯')}</span>
        <strong>${esc(g.name)}</strong><small>${esc(money(b, saved))} de ${esc(money(b, g.target))}</small>
        <span class="home-goal-progress"><span class="bar" aria-hidden="true"><i style="width:${pct}%"></i></span><b>${progress}%</b></span></button>`;
    }).join('');
    let html = `<section class="dashboard-summary" aria-label="Resumen mensual">
      <div class="dashboard-summary-label">Resumen mensual${S.search ? ' · búsqueda' : ''}</div>${monthNav()}
      <div class="dashboard-balance"><span>Balance del mes</span><strong>${esc(money(b, tot.balance))}</strong></div>
      <div class="dashboard-totals"><div><span>Ingresos</span><strong class="in">${esc(money(b, tot.income))}</strong></div>
      <div><span>Gastos</span><strong class="out">${esc(money(b, tot.expense))}</strong></div></div></section>
      <section class="home-goals"><div class="section-head"><h2>Mis metas</h2>
        <button class="home-link" data-act="tab" data-k="planes">Ver todas</button></div>
        ${goalCards ? `<div class="home-goal-list" aria-label="Metas de ahorro">${goalCards}</div>` :
          '<div class="home-goal-empty"><span>Da el primer paso hacia tu próxima meta.</span><button class="btn small" data-act="goalNew">Crear meta</button></div>'}
      </section>
      ${b.txs.some((t) => t.rateUnverified) ? '<p class="warn">Hay movimientos antiguos con tasa histórica sin confirmar. Edita cada movimiento e indica su tasa en GTQ para incluirlo en los informes.</p>' : ''}
      ${due ? `<p class="warn">Tienes ${due} recordatorio(s) pendiente(s). Revísalos en Planes.</p>` : ''}
      ${!Store.state.lastBackup || Store.daysBetween(Store.state.lastBackup, Store.today()) >= 30 ? '<p class="warn">Recuerda descargar una copia JSON en Ajustes.</p>' : ''}
      <div class="section-head"><h2>Movimientos</h2></div>
      <div class="field"><label for="search">Buscar por nota, monto o fecha</label><input id="search" data-change="search" value="${esc(S.search || '')}" placeholder="Nota, monto o AAAA-MM-DD"></div>`;
    if (!txs.length) {
      return html + `<div class="empty"><p>No hay movimientos para esta búsqueda en este mes.</p>
        <button class="btn primary" data-act="newTx">Registrar el primero</button></div>`;
    }

    let day = '';
    for (const t of txs) {
      if (t.date !== day) {
        if (day) html += '</section>';
        day = t.date;
        const dayTot = Store.totals(b, txs.filter((x) => x.date === day));
        html += `<section class="day"><h3>${esc(dayLabel(day))}<small>${dayTot.expense ? '−' + money(b, dayTot.expense) : ''}</small></h3>`;
      }
      html += txRow(b, t);
    }
    return html + '</section>';
  }

  function selectedCalendarDay() {
    if (S.calendarDay.slice(0, 7) === S.month) return S.calendarDay;
    return Store.today().slice(0, 7) === S.month ? Store.today() : Store.monthRange(S.month).from;
  }

  function viewCalendario(b) {
    const selected = selectedCalendarDay();
    const { offset, days } = Store.calendarMonth(b, S.month);
    const txs = Store.query(b, { from: selected, to: selected }).sort(byDateDesc);
    const totals = Store.totals(b, txs);
    const weekdays = [['L', 'lunes'], ['M', 'martes'], ['X', 'miércoles'], ['J', 'jueves'], ['V', 'viernes'], ['S', 'sábado'], ['D', 'domingo']];
    const compactAmount = (value) => Number.isFinite(value)
      ? new Intl.NumberFormat('es-GT', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value)
      : '?';
    const cells = days.map((day) => {
      const income = money(b, day.income), expense = money(b, day.expense);
      const label = `${dayLabel(day.date)}. Ingresos ${income}. Gastos ${expense}. ${day.count} movimientos.`;
      const amounts = [
        day.income !== 0 ? `<span class="in">I ${esc(compactAmount(day.income))}</span>` : '',
        day.expense !== 0 ? `<span class="out">G ${esc(compactAmount(day.expense))}</span>` : ''
      ].join('');
      return `<button class="calendar-day ${day.date === selected ? 'selected' : ''}" data-act="calendarDay" data-date="${esc(day.date)}"
        aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${day.date === selected}">
        <strong>${Number(day.date.slice(-2))}</strong>${amounts || '<span class="calendar-empty" aria-hidden="true">—</span>'}</button>`;
    }).join('');
    return monthNav() + `<p class="hint">I = ingresos, G = gastos (${esc(b.currency)}); — = sin ingresos ni gastos, ? = tasa no disponible. Selecciona un día para ver los importes completos. Las transferencias no se suman.</p>
      <div class="calendar-grid" role="group" aria-label="Calendario de ${esc(monthLabel(S.month))}">
        ${weekdays.map(([short, full]) => `<span class="calendar-weekday" aria-label="${full}">${short}</span>`).join('')}
        ${'<span aria-hidden="true"></span>'.repeat(offset)}${cells}</div>
      <section class="calendar-detail" aria-live="polite">
        <h2>${esc(dayLabel(selected))}</h2>
        <section class="summary compact">
          <div><span>Ingresos</span><strong class="in">${esc(money(b, totals.income))}</strong></div>
          <div><span>Gastos</span><strong class="out">${esc(money(b, totals.expense))}</strong></div>
          <div><span>Balance del día</span><strong>${esc(money(b, totals.balance))}</strong></div>
        </section>
        ${txs.length ? txs.map((t) => txRow(b, t)).join('') : '<p class="hint">No hay movimientos este día.</p>'}
      </section>`;
  }

  /* --- análisis --- */
  function statsRange() {
    const st = S.stats, cur = Store.today().slice(0, 7);
    if (st.preset === 'month') return Store.monthRange(cur);
    if (st.preset === 'last') return Store.monthRange(Store.shiftMonth(cur, -1));
    if (st.preset === '3m') return { from: Store.monthRange(Store.shiftMonth(cur, -2)).from, to: Store.monthRange(cur).to };
    if (st.preset === 'year') return { from: cur.slice(0, 4) + '-01-01', to: cur.slice(0, 4) + '-12-31' };
    return { from: st.from || Store.monthRange(cur).from, to: st.to || Store.monthRange(cur).to };
  }

  function select(attrs, options, value, allLabel) {
    return `<select ${attrs}>${allLabel ? `<option value="">${esc(allLabel)}</option>` : ''}${options.map((o) =>
      `<option value="${esc(o.v)}" ${String(o.v) === String(value) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
  }

  function viewAnalisis(b) {
    const st = S.stats, { from, to } = statsRange();
    const f = st.filters;
    const txs = Store.query(b, { from, to, type: st.type, categoryId: f.categoryId, accountId: f.accountId, memberId: f.memberId, tag: f.tag });
    const all = Store.totals(b, Store.query(b, { from, to }));
    const cats = Store.byCategory(b, txs, st.type);
    const total = cats.reduce((s, c) => s + c.value, 0);
    const presets = [['month', 'Este mes'], ['last', 'Mes pasado'], ['3m', '3 meses'], ['year', 'Este año'], ['custom', 'Fechas']];
    const catOptions = b.categories.filter((c) => c.type === st.type).map((c) => ({ v: c.id, l: `${c.icon} ${c.name}` }));
    const selected = cats.find((c) => c.id === st.sel);
    const center = selected
      ? { top: money(b, selected.value), bottom: (Store.cat(b, selected.id) || { name: 'Sin categoría' }).name }
      : { top: money(b, total), bottom: st.type === 'expense' ? 'Gastos' : 'Ingresos' };
    const series = Store.series(b, txs, st.type, from, to);

    return `<div class="chips" role="tablist">${presets.map(([k, l]) =>
      `<button class="chip ${st.preset === k ? 'on' : ''}" data-act="preset" data-k="${k}">${l}</button>`).join('')}</div>
      ${st.preset === 'custom' ? `<div class="two"><div class="field"><label for="s-from">Desde</label><input id="s-from" type="date" value="${from}" data-change="statsDate" data-which="from"></div>
        <div class="field"><label for="s-to">Hasta</label><input id="s-to" type="date" value="${to}" data-change="statsDate" data-which="to"></div></div>` : ''}
      <section class="summary compact">
        <div><span>Ingresos</span><strong class="in">${money(b, all.income)}</strong></div>
        <div><span>Gastos</span><strong class="out">${money(b, all.expense)}</strong></div>
        <div><span>Balance</span><strong>${money(b, all.balance)}</strong></div></section>
      <div class="seg" role="tablist">
        <button class="${st.type === 'expense' ? 'on' : ''}" data-act="statsType" data-k="expense">Gastos</button>
        <button class="${st.type === 'income' ? 'on' : ''}" data-act="statsType" data-k="income">Ingresos</button></div>
      <details class="filters" ${Object.values(f).some(Boolean) ? 'open' : ''}><summary>Filtros${Object.values(f).some(Boolean) ? ' activos' : ''}</summary>
        <div class="two">
          ${select('data-change="statsFilter" data-key="categoryId" aria-label="Categoría"', catOptions, f.categoryId, 'Todas las categorías')}
          ${select('data-change="statsFilter" data-key="accountId" aria-label="Cuenta"', opt(b.accounts, 'id', 'name'), f.accountId, 'Todas las cuentas')}
          ${select('data-change="statsFilter" data-key="memberId" aria-label="Miembro"', opt(b.members, 'id', 'name'), f.memberId, 'Todos los miembros')}
          ${select('data-change="statsFilter" data-key="tag" aria-label="Etiqueta"', b.tags.map((t) => ({ v: t, l: '#' + t })), f.tag, 'Todas las etiquetas')}
        </div></details>
      ${total > 0 ? `<div class="donut-wrap">${Charts.donut(cats.map((c) => ({ key: c.id, value: c.value })), st.sel, center)}</div>
        <ul class="legend">${cats.map((c, i) => {
          const cat = Store.cat(b, c.id);
          return `<li><button class="legend-row ${st.sel === c.id ? 'on' : ''}" data-act="selCat" data-id="${esc(c.id)}">
            <i style="background:${Charts.PALETTE[i % Charts.PALETTE.length]}"></i>
            <span>${esc(cat ? cat.icon + ' ' + cat.name : '🧾 Sin categoría')}</span>
            <small>${Math.round((c.value / total) * 100)}%</small><strong>${money(b, c.value)}</strong></button></li>`;
        }).join('')}</ul>
        <h3 class="sub">Tendencia</h3>${Charts.line(series, { zero: true, format: (v) => money(b, v), aria: 'Tendencia de ' + (st.type === 'expense' ? 'gastos' : 'ingresos') })}`
        : !Number.isFinite(total) ? '<p class="warn">No se puede calcular este informe: falta confirmar o configurar una tasa de cambio.</p>'
          : '<div class="empty"><p>No hay datos para este periodo y estos filtros.</p></div>'}`;
  }

  /* --- cuentas --- */
  function viewCuentas(b) {
    const nw = Store.netWorth(b);
    const points = [];
    const cur = Store.today().slice(0, 7);
    for (let i = 5; i >= 0; i--) {
      const ym = Store.shiftMonth(cur, -i);
      const end = i === 0 ? Store.today() : Store.monthRange(ym).to;
      points.push({ label: ym, value: Store.netWorth(b, end).net });
    }
    const missing = [...new Set(b.accounts.map((a) => a.currency))].filter((c) => !Store.hasRate(b, c));
    const rows = b.accounts.map((a) => {
      const bal = Store.balance(b, a);
      const allocated = Store.legacyAllocated(b, a.id);
      const type = Store.ACCOUNT_TYPES[a.type] || Store.ACCOUNT_TYPES.cash;
      return `<button class="acct" data-act="editAccount" data-id="${a.id}">
        <span class="tx-icon" aria-hidden="true">${type.icon}</span>
        <span class="tx-main"><span class="tx-title">${esc(a.name)}</span><span class="tx-sub">${esc(type.label)}, ${esc(a.currency)}${allocated ? ' · Reservado: ' + esc(money(b, allocated, a.currency)) + ' · Disponible: ' + esc(money(b, bal - allocated, a.currency)) : ''}</span></span>
        <span class="tx-amt ${bal < 0 ? 'out' : ''}">${money(b, bal, a.currency)}</span></button>`;
    }).join('');
    return `<section class="hero"><span>Patrimonio neto</span><strong>${money(b, nw.net)}</strong>
      <div class="two-num"><span>Activos <b class="in">${money(b, nw.assets)}</b></span><span>Pasivos <b class="out">${money(b, nw.liabilities)}</b></span></div></section>
      ${Charts.line(points, { format: (v) => money(b, v), aria: 'Evolución del patrimonio neto, últimos 6 meses' })}
      ${missing.length ? `<p class="warn">Falta la tasa de cambio de ${esc(missing.join(', '))}. No se calcula el patrimonio hasta definirla en Ajustes.</p>` : ''}
      ${b.accounts.some((a) => !Number.isFinite(Store.balance(b, a))) ? '<p class="warn">Hay una transferencia antigua sin monto recibido. Edita ese movimiento para recuperar el saldo.</p>' : ''}
      <div class="section-head"><h2>Mis cuentas</h2><button class="btn small" data-act="newAccount">Nueva cuenta</button></div>
      <div class="list">${rows}</div>`;
  }

  /* --- planes: presupuesto y metas --- */
  function viewPlanes(b) {
    const spent = Store.budgetSpent(b, S.month);
    const total = b.budgets.total || 0;
    const isNow = S.month === nowMonth;
    const daysLeft = isNow ? Math.max(1, Store.daysBetween(Store.today(), Store.monthRange(S.month).to) + 1) : 0;
    const bar = (used, limit) => {
      if (!Number.isFinite(used)) return '<p class="hint">No disponible: falta confirmar una tasa histórica.</p>';
      const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
      return `<div class="bar ${limit > 0 && used > limit ? 'over' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>`;
    };
    const catRows = b.categories.filter((c) => c.type === 'expense' && c.budget !== false).map((c) => {
      const lim = b.budgets.byCategory[c.id] || 0, used = Object.prototype.hasOwnProperty.call(spent.byCat, c.id) ? spent.byCat[c.id] : 0;
      if (!lim && !used && Number.isFinite(used)) return '';
      return `<button class="plan-row" data-act="budgetCat" data-id="${c.id}">
        <span>${esc(c.icon)} ${esc(c.name)}</span><small>${money(b, used)}${lim ? ' de ' + money(b, lim) : ''}</small>${lim ? bar(used, lim) : ''}</button>`;
    }).join('');
    const unset = b.categories.filter((c) => c.type === 'expense' && c.budget !== false && !b.budgets.byCategory[c.id] && (!Object.prototype.hasOwnProperty.call(spent.byCat, c.id) || spent.byCat[c.id] === 0));

    const goals = b.goals.map((g) => {
      const saved = Store.goalSaved(g);
      const account = Store.acc(b, g.accountId);
      const pct = Store.goalProgress(g);
      let extra = '';
      if (g.deadline && saved < g.target) {
        const months = Math.max(1, Math.ceil(Store.daysBetween(Store.today(), g.deadline) / 30));
        extra = Store.daysBetween(Store.today(), g.deadline) < 0 ? 'Fecha vencida'
          : `Para llegar a tiempo: ${money(b, (g.target - saved) / months)} al mes`;
      }
      if (saved >= g.target && g.target > 0) extra = 'Meta cumplida';
      return `<article class="goal" data-goal-id="${esc(g.id)}" tabindex="-1"><div class="goal-head"><span class="goal-emoji" aria-hidden="true">${esc(g.emoji || '🎯')}</span>
        <div><strong>${esc(g.name)}</strong><small>${money(b, saved)} de ${money(b, g.target)}, ${Math.round(pct)}% · ${account ? esc(account.name) : 'Sin cuenta vinculada'}</small></div></div>
        <div class="bar ${saved >= g.target ? 'done' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>
        ${extra ? `<p class="goal-extra">${esc(extra)}</p>` : ''}
        ${g.legacyPending ? '<p class="warn">Hay movimientos antiguos pendientes de confirmar. Indica su cuenta y las fechas que falten antes de convertirlos.</p><button class="btn small" data-act="goalResolve" data-id="' + esc(g.id) + '">Confirmar historial antiguo</button>' : ''}
        ${(g.history || []).length ? `<details><summary>Historial</summary>${g.history.map((h) => `<p class="hint">${esc(h.date || 'Sin fecha')}: ${h.amount > 0 ? 'Aporte' : 'Retiro'} ${money(b, Math.abs(h.amount))}${h.txId ? ` <button class="btn small ghost" data-act="editTx" data-id="${esc(h.txId)}">Editar</button>` : ''}</p>`).join('')}</details>` : ''}
        <div class="row-actions"><button class="btn small" data-act="goalAdd" data-id="${g.id}">Aportar</button>
        <button class="btn small ghost" data-act="goalEdit" data-id="${g.id}">Editar</button></div></article>`;
    }).join('');

    const recurring = b.recurrences.map((r) => `<div class="set-row"><span class="tx-main">${esc(r.note || (Store.cat(b, r.categoryId) || {}).name || 'Movimiento')}<small>${esc(r.nextDate)} · ${esc(r.frequency === 'weekly' ? 'Semanal' : 'Mensual')} · ${esc(money(b, r.amount, (Store.acc(b, r.accountId) || {}).currency))}</small></span>
      ${r.nextDate <= Store.today() ? `<button class="btn small" data-act="recurrenceApply" data-id="${esc(r.id)}">Registrar</button>` : ''}
      <button class="btn small ghost" data-act="recurrenceDelete" data-id="${esc(r.id)}">Eliminar</button></div>`).join('');
    return monthNav() + `<section class="card"><div class="section-head"><h2>Recordatorios recurrentes</h2><button class="btn small" data-act="recurrenceNew">Nuevo</button></div>
      <p class="hint">Aparecen al abrir la app. Cada vencimiento se registra solo al pulsar Registrar; repite para vencimientos pendientes. Una PWA sin conexión no garantiza notificaciones con la aplicación cerrada.</p>${recurring || '<p class="hint">No hay recordatorios.</p>'}</section><section class="card">
      <div class="section-head"><h2>Presupuesto del mes</h2><button class="btn small" data-act="budgetTotal">${total ? 'Cambiar' : 'Definir'}</button></div>
      ${total ? `<p class="big">${money(b, spent.total)} <small>de ${money(b, total)}</small></p>${bar(spent.total, total)}
        <p class="hint">${!Number.isFinite(spent.total) ? 'No disponible: falta confirmar una tasa histórica.' : spent.total > total ? `Te pasaste ${money(b, spent.total - total)}.` :
          `Te quedan ${money(b, total - spent.total)}${isNow ? `, unos ${money(b, (total - spent.total) / daysLeft)} por día` : ''}.`}</p>`
        : '<p class="hint">Define un tope mensual de gasto para ver cuánto te queda.</p>'}
      ${catRows ? `<div class="plan-list">${catRows}</div>` : ''}
      ${unset.length ? `<button class="btn small ghost" data-act="budgetPick">Presupuesto por categoría</button>` : ''}
      </section>
      <div class="section-head"><h2>Metas de ahorro</h2><button class="btn small" data-act="goalNew">Nueva meta</button></div>
      <p class="hint">Los aportes se registran como gastos y los retiros como ingresos. El ahorro de la meta se incluye una sola vez en el patrimonio.</p>
      ${goals || '<div class="empty"><p>Crea una meta, por ejemplo un viaje o un fondo de emergencia.</p></div>'}`;
  }

  /* --- ajustes --- */
  function viewAjustes(b) {
    const row = (act, id, left, right) => `<button class="set-row" data-act="${act}" data-id="${esc(id)}"><span>${left}</span><small>${esc(right || '')}</small></button>`;
    const rates = Object.entries(b.rates).map(([c, r]) => row('rateEdit', c, `1 ${esc(c)} = ${r} ${esc(b.currency)}`, 'Editar')).join('');
    const cat = (type) => b.categories.filter((c) => c.type === type).map((c) =>
      row('catEdit', c.id, `${esc(c.icon)} ${esc(c.name)}`, c.type === 'expense' && c.budget === false ? 'Fuera del presupuesto' : '')).join('');
    return `<section class="card"><div class="section-head"><h2>Compartir libros</h2></div>
      <p class="hint">Requiere una cuenta y un servicio configurado. Los libros compartidos solo se editan con conexión y permiso.</p>
      <p class="warn">Los permisos y la sincronización compartida aún no se han probado con usuarios reales. Los libros locales pertenecen al perfil del navegador, no a una cuenta; cualquier persona que use ese perfil puede verlos.</p>
      ${shared ? '' : '<p class="warn">La compartición no está disponible en este navegador.</p>'}
      ${shared && shared.userId ? `<p class="hint" data-shared-state="${shared.ready && navigator.onLine ? 'ready' : 'offline'}">${shared.ready && navigator.onLine ? 'Conexión verificada' : 'Sin conexión verificada: solo lectura'}</p>` : ''}
      ${shared ? '<button class="btn" data-act="sharedPanel">Abrir compartición</button>' : ''}</section>
      <section class="card"><div class="section-head"><h2>Libros</h2><button class="btn small" data-act="bookNew">Nuevo</button></div>
      ${Store.state.books.map((x) => row('bookEdit', x.id, `${esc(x.emoji)} ${esc(x.name)}`, !Store.sharedBook && x.id === b.id ? 'Activo, ' + x.currency : x.currency)).join('')}</section>
      <section class="card"><div class="section-head"><h2>Miembros</h2><button class="btn small" data-act="memberNew">Nuevo</button></div>
      ${b.members.map((m) => row('memberEdit', m.id, '🙂 ' + esc(m.name), '')).join('')}</section>
      <section class="card"><div class="section-head"><h2>Monedas</h2><button class="btn small" data-act="rateNew">Nueva tasa</button></div>
      <p class="hint">Moneda base de este libro: ${esc(b.currency)}. Cada tasa dice cuánto vale una unidad de otra moneda en ${esc(b.currency)}.</p>${rates}</section>
      <section class="card"><div class="section-head"><h2>Categorías de gasto</h2><button class="btn small" data-act="catNew" data-type="expense">Nueva</button></div>${cat('expense')}</section>
      <section class="card"><div class="section-head"><h2>Categorías de ingreso</h2><button class="btn small" data-act="catNew" data-type="income">Nueva</button></div>${cat('income')}</section>
      <section class="card"><div class="section-head"><h2>Etiquetas</h2></div>
        ${b.tags.length ? `<div class="chips wrap">${b.tags.map((t) => `<button class="chip" data-act="tagDel" data-id="${esc(t)}" aria-label="Eliminar etiqueta ${esc(t)}">#${esc(t)} ✕</button>`).join('')}</div>`
          : '<p class="hint">Las etiquetas se crean al registrar un movimiento.</p>'}</section>
      <section class="card"><div class="section-head"><h2>Copia de seguridad</h2></div>
        <p class="hint">La copia JSON contiene solo los libros locales de este dispositivo, no los compartidos. No está cifrada. Puedes subirla manualmente a Google Drive; no hay sincronización automática ni conexión con Drive.</p>
        ${!Store.state.lastBackup || Store.daysBetween(Store.state.lastBackup, Store.today()) >= 30 ? '<p class="warn">Recordatorio: descarga una copia de seguridad.</p>' : ''}
        <div class="row-actions"><button class="btn" data-act="export">Descargar copia</button>
        <button class="btn ghost" data-act="importPick">Restaurar copia</button></div>
        <input type="file" id="import-file" accept="application/json,.json" hidden data-change="importFile"></section>
      <section class="card"><div class="section-head"><h2>Movimientos CSV</h2></div>
        <p class="hint">El CSV incluye movimientos, sin recibos ni configuración. Los movimientos de metas se exportan para consulta, pero no se pueden importar por CSV: usa una copia JSON para conservar sus vínculos. Importa el CSV en el mismo libro; se rechazan duplicados.</p>
        <div class="row-actions"><button class="btn" data-act="csvExport">Exportar CSV</button><button class="btn ghost" data-act="csvImportPick">Importar CSV</button></div>
        <input type="file" id="csv-file" accept=".csv,text/csv" hidden data-change="csvFile"></section>
      <section class="card"><div class="section-head"><h2>Ayuda inicial</h2></div><button class="btn" data-act="guide">Ver guía opcional</button></section>
      <section class="card"><div class="section-head"><h2>Administración web</h2></div>
        <p class="hint">Las cuentas y versiones se consultan en un portal separado con su propio inicio de sesión.</p>
        <a href="https://evisruiz6.github.io/Bolsillo/admin.html" target="_blank" rel="noopener noreferrer">Abrir administración</a></section>
      ${window.BolsilloAndroid ? `<section class="card"><div class="section-head"><h2>Actualización Android</h2></div>
        <p class="hint">Consulta GitHub Releases e instala manualmente una versión verificada. Se necesita conexión a internet.</p>
        <button class="btn" data-act="androidUpdate">Buscar actualización</button></section>` : ''}
      <section class="card"><div class="section-head"><h2>Zona delicada</h2></div>
        <button class="btn danger" data-act="wipe">Borrar todos los datos</button></section>
      <p class="foot">Bolsillo, sin anuncios. Los libros locales funcionan sin conexión.</p>`;
  }

  /* ---------- render principal ---------- */
  function render() {
    const b = Store.book();
    const views = { diario: viewDiario, calendario: viewCalendario, analisis: viewAnalisis, cuentas: viewCuentas, planes: viewPlanes, ajustes: viewAjustes };
    const scroll = window.scrollY;
    $('#app').innerHTML = header(b) + `<main class="view">${views[S.tab](b)}</main>` +
      (S.tab !== 'ajustes' && S.tab !== 'planes' ? '<button class="fab" data-act="newTx" aria-label="Registrar movimiento"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>' : '') +
      `<nav class="tabbar" aria-label="Secciones">${TABS.map(([k, l]) =>
        `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-k="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>
        <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg><span>${l}</span></button>`).join('')}</nav>`;
    window.scrollTo(0, scroll);
  }

  /* ---------- registro de movimientos ---------- */
  function firstCat(b, type) { const c = b.categories.find((x) => x.type === type); return c ? c.id : ''; }

  function openTx(id) {
    const b = Store.book();
    if (!b.accounts.length) { toast('Crea una cuenta antes de registrar movimientos.'); return; }
    const ex = id ? b.txs.find((t) => t.id === id) : null;
    if (ex && ex.goalId) return goalMovementForm(b, ex);
    T = ex
      ? { ...ex, expr: String(ex.amount), toExpr: ex.toAmount != null ? String(ex.toAmount) : '', tagsText: (ex.tags || []).join(', '), note: ex.note || '', toAccountId: ex.toAccountId || '' }
      : { id: null, type: 'expense', expr: '', toExpr: '', categoryId: firstCat(b, 'expense'), accountId: S.lastAccount && Store.acc(b, S.lastAccount) ? S.lastAccount : b.accounts[0].id,
        toAccountId: '', memberId: b.members[0].id, date: S.tab === 'calendario' ? selectedCalendarDay() : Store.today(), tagsText: '', note: '' };
    renderTx();
  }

  function previewText(b) {
    const hasOp = /[+−×÷]/.test(T.expr);
    const v = Calc.evaluate(T.expr);
    return hasOp && v != null ? '= ' + v : '';
  }

  function renderTx() {
    const b = Store.book();
    const sheet = $('#modal .sheet');
    const keep = sheet ? sheet.scrollTop : 0;
    const acc = Store.acc(b, T.accountId);
    const to = Store.acc(b, T.toAccountId);
    const isTr = T.type === 'transfer';
    const crossCur = isTr && acc && to && acc.currency !== to.currency;
    const cats = b.categories.filter((c) => c.type === T.type);
    const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '.', '0', '⌫', '+'];
    openModal(`<div class="tx-form">
      <div class="seg" role="tablist">${[['expense', 'Gasto'], ['income', 'Ingreso'], ['transfer', 'Transferencia']].map(([k, l]) =>
        `<button class="${T.type === k ? 'on' : ''}" data-act="txType" data-k="${k}">${l}</button>`).join('')}</div>
      <div class="amount" aria-live="polite"><span class="amount-cur">${esc(acc ? acc.currency : '')}</span>
        <span class="amount-expr" id="amt-expr">${esc(T.expr || '0')}</span><span class="amount-prev" id="amt-prev">${esc(previewText(b))}</span></div>
      ${isTr ? '' : `<div class="cat-grid">${cats.map((c) =>
        `<button class="cat ${T.categoryId === c.id ? 'on' : ''}" data-act="txCat" data-id="${c.id}"><span aria-hidden="true">${esc(c.icon)}</span>${esc(c.name)}</button>`).join('')}</div>`}
      <div class="two">
        <div class="field"><label for="t-acc">${isTr ? 'Sale de' : 'Cuenta'}</label>${select('id="t-acc" data-bind="accountId" data-rerender="1"', opt(b.accounts, 'id', 'name'), T.accountId)}</div>
        ${isTr ? `<div class="field"><label for="t-to">Llega a</label>${select('id="t-to" data-bind="toAccountId" data-rerender="1"',
          b.accounts.filter((a) => a.id !== T.accountId).map((a) => ({ v: a.id, l: a.name })), T.toAccountId, 'Elegir cuenta')}</div>`
          : `<div class="field"><label for="t-mem">Miembro</label>${select('id="t-mem" data-bind="memberId"', opt(b.members, 'id', 'name'), T.memberId)}</div>`}
      </div>
      ${crossCur ? `<div class="field"><label for="t-toamt">Monto recibido en ${esc(to.currency)} (opcional)</label>
        <input id="t-toamt" inputmode="decimal" data-bind="toExpr" value="${esc(T.toExpr)}" placeholder="Se calcula con la tasa de cambio"></div>` : ''}
      ${T.rateUnverified && !isTr && acc && acc.currency !== b.currency ? `<div class="field"><label for="t-historical-rate">Tasa histórica: 1 ${esc(acc.currency)} en ${esc(b.currency)}</label>
        <input id="t-historical-rate" inputmode="decimal" data-bind="historicalRate" value="${esc(T.historicalRate || '')}" placeholder="Necesaria para confirmar este movimiento">
        <p class="hint">La tasa anterior correspondía a otra moneda base y no se puede usar como tasa de ${esc(b.currency)}.</p></div>` : ''}
      <div class="two">
        <div class="field"><label for="t-date">Fecha</label><input id="t-date" type="date" data-bind="date" value="${esc(T.date)}"></div>
        ${isTr ? '' : `<div class="field"><label for="t-tags">Etiquetas</label><input id="t-tags" data-bind="tagsText" value="${esc(T.tagsText)}" list="tag-list" placeholder="viaje, trabajo" autocomplete="off">
          <datalist id="tag-list">${b.tags.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>`}
      </div>
      <div class="field"><label for="t-note">Nota</label><input id="t-note" data-bind="note" value="${esc(T.note)}" placeholder="Opcional" autocomplete="off"></div>
      <div class="field"><label for="t-receipt">Recibo (imagen JPEG, PNG o WebP; máximo 150 KB)</label><input id="t-receipt" type="file" accept="image/jpeg,image/png,image/webp" data-change="receipt">
        ${T.receipt && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(T.receipt.data) ? `<a href="${esc(T.receipt.data)}" download="${esc(T.receipt.name || 'recibo')}">Descargar recibo</a> <button class="btn small ghost" data-act="receiptRemove">Quitar</button>` : ''}
        <p class="hint">Los recibos ocupan espacio local y se incluyen en la copia JSON; no se cifran.</p></div>
      <div class="keypad" role="group" aria-label="Teclado numérico">${keys.map((k) =>
        `<button class="key ${Calc.OPS.includes(k) ? 'op' : ''}" data-act="key" data-k="${k}" aria-label="${k === '⌫' ? 'Borrar' : k}">${k}</button>`).join('')}</div>
      <div class="row-actions">
        ${T.id ? '<button class="btn danger" data-act="txDelete">Eliminar</button>' : '<button class="btn ghost" data-act="closeModal">Cancelar</button>'}
        <button class="btn primary grow" data-act="txSave">Guardar</button></div></div>`);
    $('#modal .sheet').scrollTop = keep;
  }

  function saveTx() {
    if (Store.sharedBook && (!shared || !shared.canEdit())) return toast('El libro compartido está en solo lectura.');
    const b = Store.book();
    const amount = Calc.evaluate(T.expr);
    if (!(amount > 0)) return toast('Escribe un monto mayor que cero.');
    if (!Store.acc(b, T.accountId)) return toast('Elige una cuenta.');
    const prev = T.id ? b.txs.find((t) => t.id === T.id) : null;
    const rec = {
      id: T.id || Store.uid(), type: T.type, amount, date: T.date || Store.today(), accountId: T.accountId,
      note: (T.note || '').trim(), createdAt: (prev && prev.createdAt) || Date.now()
    };
    if (prev && Number.isFinite(prev.previousBaseRate)) rec.previousBaseRate = prev.previousBaseRate;
    else if (prev && prev.rateUnverified && Number.isFinite(prev.baseRate)) rec.previousBaseRate = prev.baseRate;
    if (T.receipt) rec.receipt = T.receipt;
    if (T.type === 'transfer') {
      const to = Store.acc(b, T.toAccountId);
      if (!to) return toast('Elige la cuenta de destino.');
      if (to.id === T.accountId) return toast('Las cuentas deben ser distintas.');
      const from = Store.acc(b, T.accountId);
      rec.toAccountId = to.id;
      const typed = Calc.evaluate(T.toExpr || '');
      if (from.currency !== to.currency && !(typed > 0) && (!Store.hasRate(b, from.currency) || !Store.hasRate(b, to.currency))) {
        return toast('Indica el monto recibido o configura las tasas de ambas monedas.');
      }
      rec.toAmount = from.currency === to.currency ? amount
        : (typed > 0 ? typed : Store.round2(Store.convertTo(b, amount, from.currency, to.currency)));
      rec.memberId = T.memberId;
    } else {
      if (!Store.cat(b, T.categoryId)) return toast('Elige una categoría.');
      const account = Store.acc(b, T.accountId);
      if (prev && prev.rateUnverified && prev.accountId === T.accountId && account.currency !== b.currency) {
        const rate = Number(String(T.historicalRate || '').replace(',', '.'));
        if (!Number.isFinite(rate) || rate <= 0) return toast('Indica la tasa histórica de este movimiento en la moneda del libro.');
        rec.baseRate = rate;
      } else if (prev && prev.accountId === T.accountId && Number.isFinite(prev.baseRate)) rec.baseRate = prev.baseRate;
      else if (Store.hasRate(b, account.currency)) rec.baseRate = Store.rate(b, account.currency);
      rec.categoryId = T.categoryId;
      rec.memberId = T.memberId;
      rec.tags = [...new Set((T.tagsText || '').split(/[,#]/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
      rec.tags.forEach((t) => { if (!b.tags.includes(t)) b.tags.push(t); });
    }
    const i = b.txs.findIndex((t) => t.id === rec.id);
    if (i >= 0) b.txs[i] = rec; else b.txs.push(rec);
    S.lastAccount = rec.accountId;
    // Si el movimiento cae en otro mes, se muestra ese mes para que el usuario lo vea.
    S.month = rec.date.slice(0, 7);
    if (S.tab === 'calendario') S.calendarDay = rec.date;
    closeModal();
    if (commit()) toast('Guardado');
  }

  function sharedForm(title, fields, submit) {
    openModal(`<form class="sheet-form"><h2>${esc(title)}</h2>${fields.map(fieldHTML).join('')}
      <div class="row-actions"><button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>
      <button type="submit" class="btn primary">Continuar</button></div></form>`);
    const form = $('#modal form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const values = {};
      fields.forEach((f) => { values[f.name] = form.elements[f.name].value; });
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      try {
        await submit(values);
        if (form.isConnected) closeModal();
      } catch (error) {
        if (form.isConnected) toast(error.message || 'No se pudo completar la operación.');
      } finally {
        fields.filter((f) => f.type === 'password').forEach((f) => { form.elements[f.name].value = ''; });
        button.disabled = false;
      }
    });
  }

  const sharingState = () => JSON.stringify([shared.userId, shared.auth.userId(), shared.ready,
    shared.connected, navigator.onLine, shared.lastError || '']);
  let visibleSharingState = null, loadingSharingState = null;
  function refreshSharingIfStateChanged() {
    if ($('#modal').hidden) return;
    const state = sharingState();
    if (($('#sharing-panel') && visibleSharingState !== state) ||
        ($('#shared-loading') && loadingSharingState !== state)) showSharing();
  }
  async function showSharing() {
    const state = sharingState();
    loadingSharingState = state;
    openModal('<div class="sheet-form" id="shared-loading"><h2>Libros compartidos</h2><p role="status" aria-live="polite">Consultando libros e invitaciones…</p><button class="btn ghost" data-act="closeModal">Cerrar</button></div>');
    const loading = $('#shared-loading');
    let setupError = '', bookError = '', invitationError = '', books = [], invitations = null;
    if (navigator.onLine && !shared.auth.userId()) {
      try { await shared.probe(); } catch (e) { setupError = e.message; }
    }
    if (shared.userId) {
      try { books = await shared.listBooks(); } catch (e) { bookError = e.message; }
    }
    if (shared.auth.userId() && shared.ready && navigator.onLine) {
      try { invitations = await shared.transport.listInvitations(); } catch (e) { invitationError = e.message; }
    }
    if ($('#modal').hidden || $('#shared-loading') !== loading) return;
    if (state !== sharingState()) return showSharing();
    visibleSharingState = state;
    const active = shared.book && shared.book.snapshot();
    const canManage = active && shared.canEdit() && active.role === 'owner';
    const login = !shared.auth.userId() && !setupError && navigator.onLine;
    const invitationStatus = invitationError ? `<p class="warn">No se pudieron consultar las invitaciones: ${esc(invitationError)}</p>` :
      invitations ? (invitations.map((i) => `<button class="set-row" data-act="sharedAccept" data-id="${esc(i.id)}"><span>${esc(i.book_name || 'Libro compartido')} · ${esc(i.owner_email)}</span><small>${i.role === 'editor' ? 'Edición' : 'Lectura'} · Aceptar</small></button>`).join('') ||
        '<p class="hint">No hay invitaciones pendientes para esta cuenta. El propietario debe compartir una copia del libro y enviarte una invitación a tu correo verificado.</p>') :
      !shared.auth.userId() ? '<p class="hint">Inicia sesión con la cuenta invitada para consultar sus invitaciones.</p>' :
      !navigator.onLine ? '<p class="hint">Sin conexión: no se pueden consultar invitaciones.</p>' :
      '<p class="hint">Aún no se han consultado las invitaciones. Espera la conexión o pulsa Actualizar para reintentar.</p>';
    openModal(`<div class="sheet-form" id="sharing-panel"><h2>Libros compartidos</h2>
      <p class="hint">Las copias de este dispositivo no están cifradas. Sin conexión son de solo lectura; una revocación se comprueba al reconectar.</p>
      ${setupError ? `<p class="warn">${esc(setupError)}</p>` : ''}
      ${shared.lastError ? `<p class="warn">${esc(shared.lastError)}</p>` : ''}
      ${shared.userId ? `<p class="hint">Cuenta ${esc(shared.userId.slice(0, 8))} · ${!shared.auth.userId() ? 'Sesión no iniciada' : shared.ready ? 'Conectada' : 'Solo lectura / verificando conexión'}</p>` : ''}
      ${login ? '<div class="row-actions"><button class="btn" data-act="sharedLogin">Iniciar sesión</button><button class="btn ghost" data-act="sharedSignup">Crear cuenta</button></div>' : ''}
      ${shared.userId ? `<h3>Libros</h3>${bookError ? `<p class="warn">No se pudieron consultar los libros: ${esc(bookError)}</p>` : books.map((book) => `<button class="set-row" data-act="sharedOpen" data-id="${esc(book.id)}"><span>${esc(book.emoji || '📒')} ${esc(book.name || 'Libro compartido')}</span><small>Abrir</small></button>`).join('') || '<p class="hint">No hay libros accesibles o copias locales.</p>'}
        ${shared.ready && !Store.sharedBook ? '<button class="btn" data-act="sharedCreate">Compartir copia del libro local</button>' : ''}
        ${active ? `<p class="hint">Libro abierto: ${esc(active.role)}${shared.book.pendingDraft() ? ' · borrador pendiente' : ''}</p>
          ${shared.book.pendingDraft() ? '<button class="btn" data-act="sharedDraft">Descargar borrador</button>' : ''}
          ${shared.ready ? '<button class="btn ghost" data-act="sharedReload">Recargar libro</button>' : ''}
          ${canManage ? '<button class="btn" data-act="sharedMembers">Administrar permisos</button>' : ''}` : ''}
        <button class="btn ghost" data-act="sharedLogout">Cerrar sesión y borrar copias compartidas</button>` : ''}
      <h3>Invitaciones</h3><div role="status" aria-live="polite">${invitationStatus}</div>
      <div class="row-actions"><button class="btn ghost" data-act="closeModal">Cerrar</button><button class="btn ghost" data-act="sharedRefresh">Actualizar</button></div></div>`);
  }

  async function showSharedMembers() {
    shared.requireOwner();
    const bookId = shared.book.bookId;
    openModal('<div class="sheet-form" id="shared-members-loading"><h2>Permisos</h2><p>Cargando…</p></div>');
    const members = await shared.transport.memberDirectory(bookId);
    if (!$('#shared-members-loading') || !shared.book || shared.book.bookId !== bookId) return;
    shared.requireOwner();
    const actions = (m, pending) => m.role === 'owner' ? '<small>Propietario</small>' :
      `<small>${pending ? 'Invitación pendiente · ' : ''}${esc(m.role)}</small>
       ${pending ? '' : `<button class="btn small" data-act="sharedRole" data-id="${esc(m.user_id)}" data-role="${m.role === 'editor' ? 'reader' : 'editor'}">Cambiar a ${m.role === 'editor' ? 'lectura' : 'edición'}</button>`}
       <button class="btn small danger" data-act="sharedRevoke" data-id="${esc(m.user_id)}">Revocar</button>`;
    openModal(`<div class="sheet-form"><h2>Permisos</h2>
      <p class="hint">Cada usuario debe tener una cuenta con correo verificado.</p>
      ${members.map((m) => `<div class="set-row"><span>${esc(m.email)}</span>${actions(m, m.pending)}</div>`).join('')}
      <div class="row-actions"><button class="btn ghost" data-act="sharedPanel">Volver</button><button class="btn" data-act="sharedInvite">Invitar</button></div></div>`);
  }

  /* ---------- acciones (clics) ---------- */
  const A = {
    tab: (d) => { S.tab = d.k; render(); window.scrollTo(0, 0); },
    month: (d) => { S.month = Store.shiftMonth(S.month, Number(d.n)); S.calendarDay = ''; render(); $(`[data-act="month"][data-n="${d.n}"]`).focus(); },
    calendarDay: (d) => { S.calendarDay = d.date; render(); $(`[data-act="calendarDay"][data-date="${d.date}"]`).focus(); },
    homeGoal: (d) => {
      S.tab = 'planes'; render();
      const goal = [...document.querySelectorAll('[data-goal-id]')].find((item) => item.dataset.goalId === d.id);
      if (goal) { goal.scrollIntoView({ block: 'center' }); goal.focus({ preventScroll: true }); }
    },
    closeModal,
    newTx: () => openTx(null),
    editTx: (d) => openTx(d.id),
    txType: (d) => {
      const b = Store.book();
      T.type = d.k;
      if (d.k !== 'transfer') {
        const c = Store.cat(b, T.categoryId);
        if (!c || c.type !== d.k) T.categoryId = firstCat(b, d.k);
      }
      renderTx();
    },
    txCat: (d) => { T.categoryId = d.id; renderTx(); },
    receiptRemove: () => { T.receipt = null; renderTx(); },
    key: (d) => {
      if (d.k === '=') return;
      T.expr = Calc.append(T.expr, d.k);
      $('#amt-expr').textContent = T.expr || '0';
      $('#amt-prev').textContent = previewText(Store.book());
    },
    txSave: saveTx,
    txDelete: () => {
      if (!window.confirm('¿Eliminar este movimiento?')) return;
      const b = Store.book();
      b.txs = b.txs.filter((t) => t.id !== T.id);
      closeModal(); commit();
    },

    sharedPanel: showSharing,
    sharedRefresh: () => {
      if (shared.auth.userId() && navigator.onLine && !shared.connected) shared.startRealtime();
      return showSharing();
    },
    sharedLogin: () => sharedForm('Iniciar sesión para compartir', [
      { name: 'email', label: 'Correo', type: 'email', required: true },
      { name: 'password', label: 'Contraseña', type: 'password', required: true }
    ], async (v) => {
      if (shared.book && shared.book.pending) throw new Error('Espera a que termine el guardado.');
      Store.sharedBook = null;
      await shared.signIn(v.email, v.password);
      render();
      toast('Sesión iniciada. Se están verificando los permisos.');
    }),
    sharedSignup: () => sharedForm('Crear cuenta para compartir', [
      { name: 'email', label: 'Correo', type: 'email', required: true },
      { name: 'password', label: 'Contraseña', type: 'password', required: true }
    ], async (v) => {
      await shared.probe();
      await shared.auth.signUp(v.email, v.password);
      toast('Si se requiere confirmación, revisa tu correo y después inicia sesión.');
    }),
    sharedOpen: async (d) => {
      const snapshot = await shared.open(d.id);
      Store.sharedBook = JSON.parse(JSON.stringify(snapshot.document));
      closeModal();
      S.tab = 'diario';
      render();
      if (shared.book.pendingDraft()) toast('Hay un borrador pendiente en Compartir libros.');
    },
    sharedCreate: async () => {
      if (Store.sharedBook) return toast('Selecciona el libro local que deseas compartir.');
      if (!window.confirm('Se enviará una copia completa de este libro, incluidos los recibos, al proyecto Supabase. El libro local permanecerá separado. ¿Continuar?')) return;
      const document = JSON.parse(JSON.stringify(Store.book()));
      if (new TextEncoder().encode(JSON.stringify(document)).length > 1900000) return toast('El libro es demasiado grande para compartir; revisa sus recibos.');
      const id = await shared.create(document);
      if (typeof id !== 'string') throw new Error('No se pudo confirmar la creación del libro.');
      toast('Copia compartida creada. Actualiza la lista.');
      await showSharing();
    },
    sharedAccept: async (d) => {
      if (!shared.ready || !navigator.onLine) throw new Error('Se necesita conexión para aceptar la invitación.');
      await shared.transport.accept(d.id);
      toast('Invitación aceptada.');
      await showSharing();
    },
    sharedInvite: () => {
      shared.requireOwner();
      const bookId = shared.book.bookId;
      sharedForm('Invitar a un usuario', [
        { name: 'email', label: 'Correo verificado', type: 'email', required: true },
        { name: 'role', label: 'Permiso', type: 'select', options: [{ v: 'reader', l: 'Solo lectura' }, { v: 'editor', l: 'Edición' }] }
      ], async (v) => {
        shared.requireOwner();
        if (shared.book.bookId !== bookId) throw new Error('El libro activo cambió.');
        await shared.transport.invite(bookId, v.email, v.role);
        toast('Invitación enviada a la cuenta indicada.');
      });
    },
    sharedMembers: showSharedMembers,
    sharedRole: async (d) => {
      shared.requireOwner();
      if (!window.confirm('¿Cambiar el permiso de esta cuenta?')) return;
      await shared.transport.setRole(shared.book.bookId, d.id, d.role);
      toast('Permiso actualizado.');
      await showSharedMembers();
    },
    sharedRevoke: async (d) => {
      shared.requireOwner();
      if (!window.confirm('¿Revocar el acceso o la invitación? Las copias desconectadas no pueden borrarse inmediatamente.')) return;
      await shared.transport.revoke(shared.book.bookId, d.id);
      toast('Acceso revocado.');
      await showSharedMembers();
    },
    sharedReload: async () => {
      if (!shared.book || !shared.ready) throw new Error('Se necesita conexión para recargar.');
      const draft = shared.book.pendingDraft();
      if (draft && !window.confirm('Hay un borrador pendiente. Descárgalo antes si quieres conservarlo. ¿Descartarlo y recargar?')) return;
      const book = shared.book;
      const snapshot = await book.reload(!!draft);
      if (shared.book !== book) return;
      Store.sharedBook = JSON.parse(JSON.stringify(snapshot.document));
      closeModal(); render(); toast('Libro actualizado.');
    },
    sharedDraft: () => {
      const draft = shared.book && shared.book.pendingDraft();
      if (!draft) return toast('No hay borrador pendiente.');
      const text = JSON.stringify(draft, null, 2), name = `bolsillo-borrador-${Store.today()}.json`;
      if (window.BolsilloAndroid) return window.BolsilloAndroid.saveFile(name, text, 'draft');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast('Borrador descargado; no es una copia completa.');
    },
    sharedLogout: async () => {
      if (!window.confirm('Se borrarán las copias compartidas de este dispositivo. Los libros locales no se modifican. ¿Continuar?')) return;
      await shared.signOut();
      Store.sharedBook = null;
      closeModal(); render(); toast('Sesión cerrada.');
    },

    /* libros */
    books: () => {
      const b = Store.book();
      openModal(`<div class="sheet-form"><h2>Mis libros</h2>
        ${Store.state.books.map((x) => `<button class="set-row" data-act="bookSwitch" data-id="${x.id}"><span>${esc(x.emoji)} ${esc(x.name)}</span><small>${!Store.sharedBook && x.id === b.id ? 'Activo' : esc(x.currency)}</small></button>`).join('')}
        ${shared ? `<button class="set-row" data-act="sharedPanel"><span>Libros compartidos</span><small>${Store.sharedBook ? 'Activo' : 'Abrir'}</small></button>` : ''}
        <div class="row-actions"><button class="btn ghost" data-act="closeModal">Cerrar</button><button class="btn primary" data-act="bookNew">Nuevo libro</button></div></div>`);
    },
    bookSwitch: (d) => {
      if (shared && shared.book && shared.book.pending) return toast('Espera a que termine el guardado.');
      if (!Store.state.books.some((book) => book.id === d.id)) return;
      if (shared) shared.closeBook();
      Store.sharedBook = null;
      Store.state.activeBook = d.id; closeModal(); commit();
    },
    bookNew: () => askForm({
      title: 'Nuevo libro', hint: 'Un libro separa tus finanzas por tema: vida diaria, trabajo, viajes, fondo de los niños.',
      fields: [{ name: 'name', label: 'Nombre', required: true }, { name: 'emoji', label: 'Emoji', type: 'emoji', value: '📒' },
        { name: 'currency', label: 'Moneda base', type: 'select', options: currencyOptions(), value: Store.book().currency }],
      onSubmit: (v) => {
        if (!v.name) return 'Escribe un nombre.';
        const nb = Store.newBook(v.name, v.currency, v.emoji || '📒');
        Store.state.books.push(nb); Store.state.activeBook = nb.id;
      }
    }),
    bookEdit: (d) => {
      const x = Store.state.books.find((k) => k.id === d.id);
      askForm({
        title: 'Editar libro', hint: `La moneda base (${x.currency}) no se puede cambiar una vez creado el libro.`,
        fields: [{ name: 'name', label: 'Nombre', value: x.name, required: true }, { name: 'emoji', label: 'Emoji', type: 'emoji', value: x.emoji }],
        onSubmit: (v) => { if (!v.name) return 'Escribe un nombre.'; x.name = v.name; x.emoji = v.emoji || '📒'; },
        danger: Store.state.books.length > 1 ? {
          label: 'Eliminar', confirm: `¿Eliminar el libro "${x.name}" y todos sus movimientos?`,
          run: () => { Store.state.books = Store.state.books.filter((k) => k.id !== x.id); Store.normalize(); }
        } : null
      });
    },

    /* cuentas */
    newAccount: () => accountForm(null),
    editAccount: (d) => accountForm(d.id),

    /* miembros */
    memberNew: () => askForm({ title: 'Nuevo miembro', fields: [{ name: 'name', label: 'Nombre', required: true }],
      onSubmit: (v) => { if (!v.name) return 'Escribe un nombre.'; Store.book().members.push({ id: Store.uid(), name: v.name }); } }),
    memberEdit: (d) => {
      const b = Store.book(), m = Store.member(b, d.id);
      askForm({ title: 'Editar miembro', fields: [{ name: 'name', label: 'Nombre', value: m.name, required: true }],
        onSubmit: (v) => { if (!v.name) return 'Escribe un nombre.'; m.name = v.name; },
        danger: b.members.length > 1 ? { label: 'Eliminar', confirm: 'Los movimientos de este miembro quedarán sin miembro. ¿Continuar?',
          run: () => { b.members = b.members.filter((x) => x.id !== m.id); b.txs.forEach((t) => { if (t.memberId === m.id) t.memberId = ''; }); } } : null });
    },

    /* categorías y etiquetas */
    catNew: (d) => catForm(null, d.type),
    catEdit: (d) => catForm(d.id),
    tagDel: (d) => {
      if (!window.confirm(`¿Quitar la etiqueta #${d.id} de todos los movimientos?`)) return;
      const b = Store.book();
      b.tags = b.tags.filter((t) => t !== d.id);
      b.txs.forEach((t) => { if (t.tags) t.tags = t.tags.filter((x) => x !== d.id); });
      commit();
    },

    /* tasas de cambio */
    rateNew: () => rateForm(null),
    rateEdit: (d) => rateForm(d.id),

    /* presupuesto */
    budgetTotal: () => askForm({ title: 'Presupuesto mensual', hint: 'Escribe 0 para quitarlo.',
      fields: [{ name: 'v', label: 'Tope de gasto al mes', type: 'number', value: Store.book().budgets.total || '' }],
      onSubmit: (v) => { if (!(v.v >= 0)) return 'Escribe un monto válido.'; Store.book().budgets.total = Store.round2(v.v); } }),
    budgetCat: (d) => {
      const b = Store.book(), c = Store.cat(b, d.id);
      askForm({ title: `Presupuesto de ${c.name}`, hint: 'Escribe 0 para quitarlo.',
        fields: [{ name: 'v', label: 'Tope al mes', type: 'number', value: b.budgets.byCategory[c.id] || '' }],
        onSubmit: (v) => { if (!(v.v >= 0)) return 'Escribe un monto válido.'; if (v.v) b.budgets.byCategory[c.id] = Store.round2(v.v); else delete b.budgets.byCategory[c.id]; } });
    },
    budgetPick: () => {
      const b = Store.book();
      askForm({ title: 'Presupuesto por categoría', fields: [
        { name: 'c', label: 'Categoría', type: 'select', options: b.categories.filter((c) => c.type === 'expense' && c.budget !== false).map((c) => ({ v: c.id, l: `${c.icon} ${c.name}` })) },
        { name: 'v', label: 'Tope al mes', type: 'number' }],
        onSubmit: (v) => { if (!(v.v > 0)) return 'Escribe un monto mayor que cero.'; b.budgets.byCategory[v.c] = Store.round2(v.v); } });
    },

    /* metas */
    goalNew: () => goalForm(null),
    goalEdit: (d) => goalForm(d.id),
    goalResolve: (d) => resolveGoalForm(d.id),
    goalAdd: (d) => {
      const b = Store.book(), g = b.goals.find((x) => x.id === d.id);
      if (!g) return;
      const account = Store.acc(b, g.accountId);
      const balance = account ? Store.balance(b, account) : NaN;
      const reserved = account ? Store.legacyAllocated(b, account.id) : NaN;
      const summary = account
        ? `Cuenta: ${account.name}. Saldo: ${money(b, balance, account.currency)}. Reservado en metas: ${money(b, reserved, account.currency)}. Disponible: ${money(b, balance - reserved, account.currency)}.`
        : 'La cuenta vinculada ya no existe.';
      askForm({ title: `Aportar a ${g.name}`, hint: `${summary} Un aporte es un gasto; un monto negativo es un retiro registrado como ingreso. Para aumentar el saldo, registra un ingreso o configura el saldo inicial en Cuentas.`,
        fields: [{ name: 'v', label: 'Monto', type: 'number', required: true }, { name: 'date', label: 'Fecha', type: 'date', value: Store.today(), required: true }],
        onSubmit: (v) => Store.goalContribution(b, g, v.v, v.date) });
    },
    recurrenceNew: () => {
      const b = Store.book();
      askForm({ title: 'Recordatorio recurrente', hint: 'Los vencimientos requieren confirmación dentro de la aplicación.',
        fields: [{ name: 'categoryId', label: 'Categoría', type: 'select', options: b.categories.map((c) => ({ v: c.id, l: `${c.type === 'income' ? 'Ingreso' : 'Gasto'} · ${c.name}` })) },
          { name: 'accountId', label: 'Cuenta', type: 'select', options: opt(b.accounts, 'id', 'name') },
          { name: 'amount', label: 'Monto', type: 'number', required: true },
          { name: 'date', label: 'Primer vencimiento', type: 'date', value: Store.today(), required: true },
          { name: 'frequency', label: 'Frecuencia', type: 'select', options: [{ v: 'weekly', l: 'Semanal' }, { v: 'monthly', l: 'Mensual' }] },
          { name: 'note', label: 'Nota' }],
        onSubmit: (v) => {
          const c = Store.cat(b, v.categoryId);
          if (!c || !Store.acc(b, v.accountId) || !Number.isFinite(v.amount) || v.amount <= 0 || !v.date) return 'Completa los datos del recordatorio.';
          b.recurrences.push({ id: Store.uid(), type: c.type, categoryId: c.id, accountId: v.accountId, amount: Store.round2(v.amount),
            nextDate: v.date, day: Number(v.date.slice(-2)), frequency: v.frequency, memberId: b.members[0].id, note: v.note });
        } });
    },
    recurrenceApply: (d) => {
      const b = Store.book(), rule = b.recurrences.find((r) => r.id === d.id);
      if (!rule) return;
      const err = Store.applyRecurrence(b, rule);
      if (err) return toast(err);
      if (commit()) toast('Movimiento registrado');
    },
    recurrenceDelete: (d) => {
      if (!window.confirm('¿Eliminar este recordatorio? Los movimientos ya registrados se conservan.')) return;
      const b = Store.book(); b.recurrences = b.recurrences.filter((r) => r.id !== d.id); commit();
    },

    /* análisis */
    preset: (d) => { S.stats.preset = d.k; S.stats.sel = ''; render(); },
    statsType: (d) => { S.stats.type = d.k; S.stats.sel = ''; S.stats.filters.categoryId = ''; render(); },
    selCat: (d) => { S.stats.sel = S.stats.sel === d.id ? '' : d.id; render(); },

    /* copia de seguridad */
    export: () => {
      if (window.BolsilloAndroid) {
        window.BolsilloAndroid.saveFile(`bolsillo-copia-${Store.today()}.json`, Store.exportJSON(), 'json');
        return;
      }
      Store.state.lastBackup = Store.today();
      if (!commit()) return;
      const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `bolsillo-copia-${Store.today()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast('Copia descargada');
    },
    importPick: () => $('#import-file').click(),
    csvExport: () => {
      if (window.BolsilloAndroid) {
        window.BolsilloAndroid.saveFile(`bolsillo-movimientos-${Store.today()}.csv`, '\uFEFF' + Store.exportCSV(Store.book()), 'csv');
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + Store.exportCSV(Store.book())], { type: 'text/csv;charset=utf-8' }));
      a.download = `bolsillo-movimientos-${Store.today()}.csv`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    },
    csvImportPick: () => $('#csv-file').click(),
    androidUpdate: () => window.BolsilloAndroid.checkForUpdates(),
    guide: () => openModal(`<div class="sheet-form"><h2>Bienvenido a Bolsillo</h2>
      <p>1. En Cuentas, configura tu saldo inicial.</p><p>2. En Diario, usa + para registrar ingresos, gastos o transferencias.</p>
      <p>3. En Planes, configura presupuestos, metas y recordatorios.</p><p>4. En Ajustes, descarga regularmente una copia JSON y guárdala en un lugar seguro.</p>
      <p>Los datos se guardan en este dispositivo. Las notificaciones no están garantizadas con la app cerrada.</p>
      <button class="btn primary" data-act="closeModal">Cerrar</button></div>`),
    wipe: () => {
      if (!window.confirm('Se borrarán todos los libros y movimientos de este dispositivo. ¿Continuar?')) return;
      if (!window.confirm('Esta acción no se puede deshacer. ¿Seguro?')) return;
      Store.reset(); S.tab = 'diario'; if (commit()) toast('Datos borrados');
    }
  };

  const C = {
    statsDate: (v, d) => { S.stats[d.which] = v; render(); },
    statsFilter: (v, d) => { S.stats.filters[d.key] = v; S.stats.sel = ''; render(); },
    search: (v) => { S.search = v.trim(); render(); },
    receipt: (v, d, el) => {
      const file = el.files && el.files[0], draft = T;
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 150 * 1024) return toast('El recibo debe ser JPEG, PNG o WebP y no superar 150 KB.');
      const reader = new FileReader();
      reader.onload = () => {
        if (T !== draft) return;
        if (typeof reader.result !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/i.test(reader.result)) return toast('No se pudo leer el recibo.');
        T.receipt = { name: file.name, data: reader.result };
        renderTx();
      };
      reader.onerror = () => toast('No se pudo leer el recibo.');
      reader.readAsDataURL(file);
    },
    csvFile: (v, d, el) => {
      const file = el.files && el.files[0];
      if (!file) return;
      const target = Store.book();
      const reader = new FileReader();
      reader.onload = () => {
        if (Store.book() !== target || (Store.sharedBook && !shared.canEdit())) return toast('El libro cambió o está en solo lectura; no se importó el CSV.');
        if (!window.confirm('Se agregarán los movimientos de este archivo al libro activo. ¿Continuar?')) return;
        const err = Store.importCSV(Store.book(), String(reader.result));
        if (err) toast(err);
        else if (commit()) toast('Movimientos importados');
        el.value = '';
      };
      reader.onerror = () => toast('No se pudo leer el CSV.');
      reader.readAsText(file);
    },
    importFile: (v, d, el) => {
      if (Store.sharedBook) return toast('Cambia a un libro local para restaurar una copia.');
      const file = el.files && el.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (Store.sharedBook) return toast('Cambia a un libro local para restaurar una copia.');
        if (!window.confirm('Restaurar reemplazará los datos actuales de este dispositivo. ¿Continuar?')) return;
        const err = Store.importJSON(String(reader.result));
        if (err) toast(err); else { S.tab = 'diario'; render(); toast('Copia restaurada'); }
      };
      reader.readAsText(file);
    }
  };

  /* ---------- formularios específicos ---------- */
  function accountForm(id) {
    const b = Store.book();
    const a = id ? Store.acc(b, id) : null;
    askForm({
      title: a ? 'Editar cuenta' : 'Nueva cuenta',
      fields: [
        { name: 'name', label: 'Nombre', value: a ? a.name : '', required: true },
        { name: 'type', label: 'Tipo', type: 'select', value: a ? a.type : 'cash', options: Object.entries(Store.ACCOUNT_TYPES).map(([v, t]) => ({ v, l: `${t.icon} ${t.label}` })) },
        { name: 'currency', label: 'Moneda', type: 'select', options: currencyOptions(), value: a ? a.currency : b.currency },
        { name: 'initial', label: 'Saldo inicial (negativo si es deuda)', type: 'number', value: a ? a.initial : 0 }
      ],
      onSubmit: (v) => {
        if (!v.name) return 'Escribe un nombre.';
        if (!Number.isFinite(v.initial)) return 'Escribe un saldo inicial válido.';
        if (a && v.currency !== a.currency && (b.txs.some((t) => t.accountId === a.id || t.toAccountId === a.id) || b.goals.some((g) => g.accountId === a.id))) return 'No se puede cambiar la moneda de una cuenta con movimientos o metas.';
        if (a) Object.assign(a, { name: v.name, type: v.type, currency: v.currency, initial: Store.round2(v.initial) });
        else b.accounts.push({ id: Store.uid(), name: v.name, type: v.type, currency: v.currency, initial: Store.round2(v.initial) });
      },
      danger: a && b.accounts.length > 1 && !b.goals.some((g) => g.accountId === a.id) && !b.txs.some((t) => t.goalId && t.accountId === a.id) ? {
        label: 'Eliminar', confirm: `Se eliminará "${a.name}" junto con sus movimientos y transferencias. ¿Continuar?`,
        run: () => { b.accounts = b.accounts.filter((x) => x.id !== a.id); b.txs = b.txs.filter((t) => t.accountId !== a.id && t.toAccountId !== a.id); }
      } : null
    });
  }

  function catForm(id, type) {
    const b = Store.book();
    const c = id ? Store.cat(b, id) : null;
    const kind = c ? c.type : type;
    const fields = [{ name: 'name', label: 'Nombre', value: c ? c.name : '', required: true },
      { name: 'icon', label: 'Emoji', type: 'emoji', value: c ? c.icon : '🏷️' }];
    if (kind === 'expense') fields.push({ name: 'budget', label: 'Cuenta para el presupuesto', type: 'select', value: c && c.budget === false ? 'no' : 'si',
      options: [{ v: 'si', l: 'Sí, cuenta' }, { v: 'no', l: 'No, excluir (por ejemplo préstamos)' }] });
    askForm({
      title: c ? 'Editar categoría' : 'Nueva categoría', fields,
      onSubmit: (v) => {
        if (!v.name) return 'Escribe un nombre.';
        const data = { name: v.name, icon: v.icon || '🏷️', budget: v.budget !== 'no' };
        if (c) Object.assign(c, data); else b.categories.push({ id: Store.uid(), type: kind, ...data });
      },
      danger: c && !b.txs.some((t) => t.goalId && t.categoryId === c.id) ? { label: 'Eliminar', confirm: 'Los movimientos de esta categoría quedarán sin categoría. ¿Continuar?',
        run: () => { b.categories = b.categories.filter((x) => x.id !== c.id); b.txs.forEach((t) => { if (t.categoryId === c.id) t.categoryId = ''; }); delete b.budgets.byCategory[c.id]; } } : null
    });
  }

  function rateForm(code) {
    const b = Store.book();
    const options = Object.entries(Store.CURRENCIES).filter(([c]) => c !== b.currency).map(([v, n]) => ({ v, l: `${v}, ${n}` }));
    askForm({
      title: code ? `Tasa de ${code}` : 'Nueva tasa de cambio', hint: `Cuántos ${b.currency} vale una unidad de la otra moneda.`,
      fields: [code ? { name: 'code', label: 'Moneda', type: 'select', options: options.filter((o) => o.v === code), value: code }
        : { name: 'code', label: 'Moneda', type: 'select', options },
        { name: 'rate', label: `1 unidad = ? ${b.currency}`, type: 'number', value: code ? b.rates[code] : '' }],
      onSubmit: (v) => { if (!(Number.isFinite(v.rate) && v.rate > 0)) return 'Escribe una tasa mayor que cero.'; Store.setRate(b, v.code, v.rate); },
      danger: code ? { label: 'Eliminar', confirm: '¿Eliminar esta tasa?', run: () => { Store.setRate(b, code, null); } } : null
    });
  }

  function goalForm(id) {
    const b = Store.book();
    const g = id ? b.goals.find((x) => x.id === id) : null;
    const accounts = b.accounts.filter((a) => a.currency === b.currency);
    if (!accounts.length) return toast('Crea una cuenta en la moneda del libro para vincular una meta.');
    askForm({
      title: g ? 'Editar meta' : 'Nueva meta de ahorro',
      hint: 'Los aportes reducen la cuenta como gastos; los retiros regresan a la cuenta como ingresos.',
      fields: [
        { name: 'name', label: 'Nombre', value: g ? g.name : '', required: true },
        { name: 'emoji', label: 'Emoji', type: 'emoji', value: g ? g.emoji : '🎯' },
        { name: 'target', label: 'Monto a alcanzar', type: 'number', value: g ? g.target : '' },
        { name: 'accountId', label: 'Cuenta vinculada', type: 'select', options: opt(accounts, 'id', 'name'), value: g && g.accountId || accounts[0].id },
        { name: 'deadline', label: 'Fecha límite (opcional)', type: 'date', value: g ? g.deadline || '' : '' }
      ],
      onSubmit: (v) => {
        if (!v.name) return 'Escribe un nombre.';
        if (!(Number.isFinite(v.target) && v.target > 0)) return 'El monto a alcanzar debe ser mayor que cero.';
        if (g && g.legacyPending && g.accountId !== v.accountId) return 'Confirma primero los movimientos antiguos antes de cambiar la cuenta.';
        const data = { name: v.name, emoji: v.emoji || '🎯', target: Store.round2(v.target), accountId: v.accountId, deadline: v.deadline || '' };
        if (g) Object.assign(g, data); else b.goals.push({ id: Store.uid(), saved: 0, history: [], ...data });
      },
      danger: g && !g.legacyPending && !Store.goalSaved(g) && !(g.history || []).length
        ? { label: 'Eliminar', confirm: `¿Eliminar la meta "${g.name}"?`, run: () => { b.goals = b.goals.filter((x) => x.id !== g.id); } } : null
    });
  }

  function goalMovementForm(b, tx) {
    const goal = b.goals.find((g) => g.id === tx.goalId);
    if (!goal) return toast('El movimiento no tiene una meta válida.');
    const accounts = b.accounts.filter((a) => a.currency === b.currency);
    askForm({
      title: `${tx.type === 'expense' ? 'Aporte' : 'Retiro'}: ${goal.name}`,
      hint: 'Al cambiar o eliminar este movimiento también se actualiza el historial de la meta.',
      fields: [
        { name: 'amount', label: 'Monto', type: 'number', value: tx.amount, required: true },
        { name: 'date', label: 'Fecha', type: 'date', value: tx.date, required: true },
        { name: 'accountId', label: 'Cuenta', type: 'select', options: opt(accounts, 'id', 'name'), value: tx.accountId }
      ],
      onSubmit: (v) => Store.changeGoalMovement(b, tx.id, v.amount, v.date, v.accountId),
      danger: { label: 'Eliminar', confirm: '¿Eliminar también esta operación del historial de la meta?',
        run: () => Store.changeGoalMovement(b, tx.id, null) }
    });
  }

  function resolveGoalForm(id) {
    const b = Store.book(), goal = b.goals.find((g) => g.id === id);
    if (!goal || !goal.legacyPending) return;
    const history = (goal.history || []).slice();
    if (goal.saved !== 0) history.push({ amount: goal.saved });
    const accounts = [{ v: '', l: 'Selecciona la cuenta real' }, ...opt(b.accounts.filter((a) => a.currency === b.currency), 'id', 'name')];
    const fields = [];
    history.forEach((h, i) => {
      const label = `${h.amount > 0 ? 'Aporte' : 'Retiro'} ${money(b, Math.abs(h.amount))}`;
      fields.push({ name: `account${i}`, label: `${label}: cuenta`, type: 'select', options: accounts, value: '' });
      if (!Store.validGoalDate(h.date)) fields.push({ name: `date${i}`, label: `${label}: fecha`, type: 'date', required: true });
    });
    askForm({
      title: `Confirmar historial: ${goal.name}`,
      hint: 'El historial antiguo no guardaba la cuenta de cada operación. Confirma la cuenta real y las fechas faltantes; no se inventarán datos.',
      fields,
      onSubmit: (v) => Store.resolveGoalHistory(b, goal, history.map((h, i) => ({ accountId: v[`account${i}`], date: v[`date${i}`] })))
    });
  }

  /* ---------- eventos globales ---------- */
  const localOnlyActions = new Set(['bookNew', 'bookEdit', 'export', 'importPick', 'wipe']);
  const sharedEditActions = new Set(['newTx', 'editTx', 'txSave', 'txDelete', 'newAccount', 'editAccount',
    'memberNew', 'memberEdit', 'catNew', 'catEdit', 'tagDel', 'rateNew', 'rateEdit', 'budgetTotal',
    'budgetCat', 'budgetPick', 'goalNew', 'goalEdit', 'goalResolve', 'goalAdd', 'recurrenceNew',
    'recurrenceApply', 'recurrenceDelete', 'csvImportPick']);
  document.addEventListener('click', (e) => {
    const receipt = e.target.closest('a[download][href^="data:image/"]');
    if (receipt && window.BolsilloAndroid) {
      e.preventDefault();
      window.BolsilloAndroid.saveReceipt(receipt.download, receipt.href);
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (Store.sharedBook && localOnlyActions.has(el.dataset.act)) return toast('Cambia a un libro local para esta operación.');
    if (Store.sharedBook && sharedEditActions.has(el.dataset.act) && !shared.canEdit())
      return toast('El libro compartido está en solo lectura o pendiente de sincronización.');
    const fn = A[el.dataset.act];
    if (fn) {
      try {
        const result = fn(el.dataset, el, e);
        if (result && typeof result.catch === 'function') result.catch((error) => toast(error.message || 'No se pudo completar la operación.'));
      } catch (error) { toast(error.message || 'No se pudo completar la operación.'); }
    }
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.bind && T) {
      T[el.dataset.bind] = el.value;
      if (el.dataset.rerender) renderTx();
      return;
    }
    const fn = el.dataset.change && C[el.dataset.change];
    if (fn) fn(el.value, el.dataset, el);
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.bind && T && !el.dataset.rerender) T[el.dataset.bind] = el.value;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    if (T && !$('#modal').hidden && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
      if (/^[0-9.]$/.test(e.key)) { A.key({ k: e.key }); e.preventDefault(); }
      else if (e.key === 'Backspace') { A.key({ k: '⌫' }); e.preventDefault(); }
      else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        A.key({ k: { '+': '+', '-': '−', '*': '×', '/': '÷' }[e.key] }); e.preventDefault();
      } else if (e.key === 'Enter') { saveTx(); e.preventDefault(); }
    }
  });

  /* ---------- arranque ---------- */
  window.bolsilloAndroidSaved = (kind) => {
    if (kind === 'json') {
      Store.state.lastBackup = Store.today();
      commit();
    }
  };
  try {
    Store.load();
    if (!Store.save()) throw new Error('No se pueden guardar datos en el navegador. Revisa el espacio o los permisos.');
    if (typeof window.fetch === 'function' && typeof window.WebSocket === 'function') shared = new SharedWorkspace({
      url: SHARED_URL, publicKey: SHARED_KEY, fetch: window.fetch.bind(window), storage: localStorage,
      online: () => navigator.onLine, WebSocket: window.WebSocket, validate: validSharedBook,
      allowReload: () => $('#modal').hidden,
      onChange: () => {
        if (Store.sharedBook) {
          if (!shared.book || !shared.book.snapshot()) {
            Store.sharedBook = null;
            closeModal();
            toast('El libro compartido ya no está disponible.');
          } else if ($('#modal').hidden && shared.book.snapshot() && !shared.book.pending) {
            Store.sharedBook = JSON.parse(JSON.stringify(shared.book.snapshot().document));
          }
        }
        render();
        refreshSharingIfStateChanged();
      }
    });
    render();
    if (Store.state.firstRunGuidePending) { A.guide(); initialGuideOpen = true; }
  } catch (e) {
    $('#app').textContent = e.message + ' Conserva los datos del navegador y restaura una copia antes de continuar.';
    return;
  }
  ['online', 'offline'].forEach((event) => window.addEventListener(event, () => {
    if (!shared) return;
    if (shared.auth.userId()) shared.startRealtime();
    else if (shared.book) { shared.book.changed(); render(); }
    refreshSharingIfStateChanged();
  }));
  window.addEventListener('storage', (event) => {
    if (!shared) return;
    if (event.key !== shared.accountKey || event.newValue === shared.userId) return;
    shared.stopRealtime();
    shared.closeBook();
    shared.transport = null;
    shared.userId = null;
    Store.sharedBook = null;
    shared.auth.signOut().catch(() => toast('Se cerró la sesión local; no se pudo cerrar remotamente.'));
    closeModal(); render();
    toast('La cuenta compartida cambió en otra ventana.');
  });
  if (!window.BolsilloAndroid && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin soporte sin conexión: la app sigue funcionando */ });
  }
})();
