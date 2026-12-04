/* Interfaz de Bolsillo. JavaScript plano, sin dependencias ni paso de compilación. */
(function () {
  'use strict';

  const { Store, Calc, Charts } = window.Bolsillo;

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
    analisis: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    cuentas: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M16 12.5h2M3 9l12-4"/>',
    planes: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
    ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
  };
  const TABS = [['diario', 'Diario'], ['analisis', 'Análisis'], ['cuentas', 'Cuentas'], ['planes', 'Planes'], ['ajustes', 'Ajustes']];

  /* ---------- estado de la interfaz ---------- */
  const nowMonth = Store.today().slice(0, 7);
  const S = {
    tab: 'diario',
    month: nowMonth,
    stats: { preset: 'month', from: '', to: '', type: 'expense', sel: '', filters: {} }
  };
  let T = null; // borrador del movimiento en edición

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
  }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  }
  function commit() {
    if (!Store.save()) toast('No se pudo guardar. Revisa el espacio del navegador.');
    render();
  }

  /* ---------- formularios genéricos ---------- */
  function fieldHTML(f) {
    const v = f.value == null ? '' : f.value;
    const label = `<label for="f-${f.name}">${esc(f.label)}</label>`;
    if (f.type === 'select') {
      return `<div class="field">${label}<select id="f-${f.name}" name="${f.name}">${f.options.map((o) =>
        `<option value="${esc(o.v)}" ${String(o.v) === String(v) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select></div>`;
    }
    const attrs = f.type === 'number' ? 'inputmode="decimal" step="any"' : f.type === 'emoji' ? 'maxlength="4"' : '';
    const type = f.type === 'number' ? 'text' : f.type === 'date' ? 'date' : 'text';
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
    form.addEventListener('submit', (e) => {
      e.preventDefault();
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
        if (window.confirm(danger.confirm || '¿Seguro?')) { danger.run(); closeModal(); commit(); }
      });
    }
  }

  const opt = (arr, v, l) => arr.map((x) => ({ v: x[v], l: x[l] }));
  const currencyOptions = () => Object.entries(Store.CURRENCIES).map(([v, n]) => ({ v, l: `${v}, ${n}` }));
  const num = (n) => (isFinite(n) ? n : 0);

  /* ---------- vistas ---------- */
  function header(b) {
    const titles = { diario: 'Diario', analisis: 'Análisis', cuentas: 'Cuentas', planes: 'Planes', ajustes: 'Ajustes' };
    return `<header class="top">
      <button class="book-pill" data-act="books" aria-label="Cambiar de libro. Actual: ${esc(b.name)}"><span aria-hidden="true">${esc(b.emoji)}</span>${esc(b.name)}</button>
      <h1>${titles[S.tab]}</h1></header>`;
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
    const txs = Store.query(b, { from, to }).sort(byDateDesc);
    const tot = Store.totals(b, txs);
    let html = monthNav() + `<section class="summary">
      <div><span>Ingresos</span><strong class="in">${money(b, tot.income)}</strong></div>
      <div><span>Gastos</span><strong class="out">${money(b, tot.expense)}</strong></div>
      <div><span>Balance</span><strong>${money(b, tot.balance)}</strong></div></section>`;
    if (!txs.length) {
      return html + `<div class="empty"><p>No hay movimientos en este mes.</p>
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
      const type = Store.ACCOUNT_TYPES[a.type] || Store.ACCOUNT_TYPES.cash;
      return `<button class="acct" data-act="editAccount" data-id="${a.id}">
        <span class="tx-icon" aria-hidden="true">${type.icon}</span>
        <span class="tx-main"><span class="tx-title">${esc(a.name)}</span><span class="tx-sub">${esc(type.label)}, ${esc(a.currency)}</span></span>
        <span class="tx-amt ${bal < 0 ? 'out' : ''}">${money(b, bal, a.currency)}</span></button>`;
    }).join('');
    return `<section class="hero"><span>Patrimonio neto</span><strong>${money(b, nw.net)}</strong>
      <div class="two-num"><span>Activos <b class="in">${money(b, nw.assets)}</b></span><span>Pasivos <b class="out">${money(b, nw.liabilities)}</b></span></div></section>
      ${Charts.line(points, { format: (v) => money(b, v), aria: 'Evolución del patrimonio neto, últimos 6 meses' })}
      ${missing.length ? `<p class="warn">Falta la tasa de cambio de ${esc(missing.join(', '))}. Agrégala en Ajustes, Monedas, para que el patrimonio sea exacto.</p>` : ''}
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
      const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
      return `<div class="bar ${limit > 0 && used > limit ? 'over' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>`;
    };
    const catRows = b.categories.filter((c) => c.type === 'expense' && c.budget !== false).map((c) => {
      const lim = b.budgets.byCategory[c.id] || 0, used = spent.byCat[c.id] || 0;
      if (!lim && !used) return '';
      return `<button class="plan-row" data-act="budgetCat" data-id="${c.id}">
        <span>${esc(c.icon)} ${esc(c.name)}</span><small>${money(b, used)}${lim ? ' de ' + money(b, lim) : ''}</small>${lim ? bar(used, lim) : ''}</button>`;
    }).join('');
    const unset = b.categories.filter((c) => c.type === 'expense' && c.budget !== false && !b.budgets.byCategory[c.id] && !(spent.byCat[c.id] || 0));

    const goals = b.goals.map((g) => {
      const pct = g.target > 0 ? Math.min(100, (g.saved / g.target) * 100) : 0;
      let extra = '';
      if (g.deadline && g.saved < g.target) {
        const months = Math.max(1, Math.ceil(Store.daysBetween(Store.today(), g.deadline) / 30));
        extra = Store.daysBetween(Store.today(), g.deadline) < 0 ? 'Fecha vencida'
          : `Para llegar a tiempo: ${money(b, (g.target - g.saved) / months)} al mes`;
      }
      if (g.saved >= g.target && g.target > 0) extra = 'Meta cumplida';
      return `<article class="goal"><div class="goal-head"><span class="goal-emoji" aria-hidden="true">${esc(g.emoji || '🎯')}</span>
        <div><strong>${esc(g.name)}</strong><small>${money(b, g.saved)} de ${money(b, g.target)}, ${Math.round(pct)}%</small></div></div>
        <div class="bar ${g.saved >= g.target ? 'done' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>
        ${extra ? `<p class="goal-extra">${esc(extra)}</p>` : ''}
        <div class="row-actions"><button class="btn small" data-act="goalAdd" data-id="${g.id}">Aportar</button>
        <button class="btn small ghost" data-act="goalEdit" data-id="${g.id}">Editar</button></div></article>`;
    }).join('');

    return monthNav() + `<section class="card">
      <div class="section-head"><h2>Presupuesto del mes</h2><button class="btn small" data-act="budgetTotal">${total ? 'Cambiar' : 'Definir'}</button></div>
      ${total ? `<p class="big">${money(b, spent.total)} <small>de ${money(b, total)}</small></p>${bar(spent.total, total)}
        <p class="hint">${spent.total > total ? `Te pasaste ${money(b, spent.total - total)}.` :
          `Te quedan ${money(b, total - spent.total)}${isNow ? `, unos ${money(b, (total - spent.total) / daysLeft)} por día` : ''}.`}</p>`
        : '<p class="hint">Define un tope mensual de gasto para ver cuánto te queda.</p>'}
      ${catRows ? `<div class="plan-list">${catRows}</div>` : ''}
      ${unset.length ? `<button class="btn small ghost" data-act="budgetPick">Presupuesto por categoría</button>` : ''}
      </section>
      <div class="section-head"><h2>Metas de ahorro</h2><button class="btn small" data-act="goalNew">Nueva meta</button></div>
      ${goals || '<div class="empty"><p>Crea una meta, por ejemplo un viaje o un fondo de emergencia.</p></div>'}`;
  }

  /* --- ajustes --- */
  function viewAjustes(b) {
    const row = (act, id, left, right) => `<button class="set-row" data-act="${act}" data-id="${esc(id)}"><span>${left}</span><small>${esc(right || '')}</small></button>`;
    const rates = Object.entries(b.rates).map(([c, r]) => row('rateEdit', c, `1 ${esc(c)} = ${r} ${esc(b.currency)}`, 'Editar')).join('');
    const cat = (type) => b.categories.filter((c) => c.type === type).map((c) =>
      row('catEdit', c.id, `${esc(c.icon)} ${esc(c.name)}`, c.type === 'expense' && c.budget === false ? 'Fuera del presupuesto' : '')).join('');
    return `<section class="card"><div class="section-head"><h2>Libros</h2><button class="btn small" data-act="bookNew">Nuevo</button></div>
      ${Store.state.books.map((x) => row('bookEdit', x.id, `${esc(x.emoji)} ${esc(x.name)}`, x.id === b.id ? 'Activo, ' + x.currency : x.currency)).join('')}</section>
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
        <p class="hint">Tus datos viven solo en este dispositivo. Descarga una copia de vez en cuando y guárdala donde quieras.</p>
        <div class="row-actions"><button class="btn" data-act="export">Descargar copia</button>
        <button class="btn ghost" data-act="importPick">Restaurar copia</button></div>
        <input type="file" id="import-file" accept="application/json,.json" hidden data-change="importFile"></section>
      <section class="card"><div class="section-head"><h2>Zona delicada</h2></div>
        <button class="btn danger" data-act="wipe">Borrar todos los datos</button></section>
      <p class="foot">Bolsillo 1.0, sin anuncios, sin registro, sin conexión.</p>`;
  }

  /* ---------- render principal ---------- */
  function render() {
    const b = Store.book();
    const views = { diario: viewDiario, analisis: viewAnalisis, cuentas: viewCuentas, planes: viewPlanes, ajustes: viewAjustes };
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
    T = ex
      ? { ...ex, expr: String(ex.amount), toExpr: ex.toAmount != null ? String(ex.toAmount) : '', tagsText: (ex.tags || []).join(', '), note: ex.note || '', toAccountId: ex.toAccountId || '' }
      : { id: null, type: 'expense', expr: '', toExpr: '', categoryId: firstCat(b, 'expense'), accountId: S.lastAccount && Store.acc(b, S.lastAccount) ? S.lastAccount : b.accounts[0].id,
        toAccountId: '', memberId: b.members[0].id, date: Store.today(), tagsText: '', note: '' };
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
      <div class="two">
        <div class="field"><label for="t-date">Fecha</label><input id="t-date" type="date" data-bind="date" value="${esc(T.date)}"></div>
        ${isTr ? '' : `<div class="field"><label for="t-tags">Etiquetas</label><input id="t-tags" data-bind="tagsText" value="${esc(T.tagsText)}" list="tag-list" placeholder="viaje, trabajo" autocomplete="off">
          <datalist id="tag-list">${b.tags.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>`}
      </div>
      <div class="field"><label for="t-note">Nota</label><input id="t-note" data-bind="note" value="${esc(T.note)}" placeholder="Opcional" autocomplete="off"></div>
      <div class="keypad" role="group" aria-label="Teclado numérico">${keys.map((k) =>
        `<button class="key ${Calc.OPS.includes(k) ? 'op' : ''}" data-act="key" data-k="${k}" aria-label="${k === '⌫' ? 'Borrar' : k}">${k}</button>`).join('')}</div>
      <div class="row-actions">
        ${T.id ? '<button class="btn danger" data-act="txDelete">Eliminar</button>' : '<button class="btn ghost" data-act="closeModal">Cancelar</button>'}
        <button class="btn primary grow" data-act="txSave">Guardar</button></div></div>`);
    $('#modal .sheet').scrollTop = keep;
  }

  function saveTx() {
    const b = Store.book();
    const amount = Calc.evaluate(T.expr);
    if (!(amount > 0)) return toast('Escribe un monto mayor que cero.');
    if (!Store.acc(b, T.accountId)) return toast('Elige una cuenta.');
    const prev = T.id ? b.txs.find((t) => t.id === T.id) : null;
    const rec = {
      id: T.id || Store.uid(), type: T.type, amount, date: T.date || Store.today(), accountId: T.accountId,
      note: (T.note || '').trim(), createdAt: (prev && prev.createdAt) || Date.now()
    };
    if (T.type === 'transfer') {
      const to = Store.acc(b, T.toAccountId);
      if (!to) return toast('Elige la cuenta de destino.');
      if (to.id === T.accountId) return toast('Las cuentas deben ser distintas.');
      const from = Store.acc(b, T.accountId);
      rec.toAccountId = to.id;
      const typed = Calc.evaluate(T.toExpr || '');
      rec.toAmount = from.currency === to.currency ? amount
        : (typed > 0 ? typed : Store.round2(Store.convertTo(b, amount, from.currency, to.currency)));
      rec.memberId = T.memberId;
    } else {
      if (!Store.cat(b, T.categoryId)) return toast('Elige una categoría.');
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
    closeModal();
    commit();
    toast('Guardado');
  }

  /* ---------- acciones (clics) ---------- */
  const A = {
    tab: (d) => { S.tab = d.k; render(); window.scrollTo(0, 0); },
    month: (d) => { S.month = Store.shiftMonth(S.month, Number(d.n)); render(); },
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

    /* libros */
    books: () => {
      const b = Store.book();
      openModal(`<div class="sheet-form"><h2>Mis libros</h2>
        ${Store.state.books.map((x) => `<button class="set-row" data-act="bookSwitch" data-id="${x.id}"><span>${esc(x.emoji)} ${esc(x.name)}</span><small>${x.id === b.id ? 'Activo' : esc(x.currency)}</small></button>`).join('')}
        <div class="row-actions"><button class="btn ghost" data-act="closeModal">Cerrar</button><button class="btn primary" data-act="bookNew">Nuevo libro</button></div></div>`);
    },
    bookSwitch: (d) => { Store.state.activeBook = d.id; closeModal(); commit(); },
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
    goalAdd: (d) => {
      const b = Store.book(), g = b.goals.find((x) => x.id === d.id);
      askForm({ title: `Aportar a ${g.name}`, hint: 'Usa un monto negativo para retirar.',
        fields: [{ name: 'v', label: 'Monto', type: 'number', required: true }],
        onSubmit: (v) => { if (!isFinite(v.v) || v.v === 0) return 'Escribe un monto distinto de cero.'; g.saved = Math.max(0, Store.round2(g.saved + v.v)); } });
    },

    /* análisis */
    preset: (d) => { S.stats.preset = d.k; S.stats.sel = ''; render(); },
    statsType: (d) => { S.stats.type = d.k; S.stats.sel = ''; S.stats.filters.categoryId = ''; render(); },
    selCat: (d) => { S.stats.sel = S.stats.sel === d.id ? '' : d.id; render(); },

    /* copia de seguridad */
    export: () => {
      const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `bolsillo-copia-${Store.today()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast('Copia descargada');
    },
    importPick: () => $('#import-file').click(),
    wipe: () => {
      if (!window.confirm('Se borrarán todos los libros y movimientos de este dispositivo. ¿Continuar?')) return;
      if (!window.confirm('Esta acción no se puede deshacer. ¿Seguro?')) return;
      Store.reset(); S.tab = 'diario'; render(); toast('Datos borrados');
    }
  };

  const C = {
    statsDate: (v, d) => { S.stats[d.which] = v; render(); },
    statsFilter: (v, d) => { S.stats.filters[d.key] = v; S.stats.sel = ''; render(); },
    importFile: (v, d, el) => {
      const file = el.files && el.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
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
        if (!isFinite(v.initial)) v.initial = 0;
        if (a) Object.assign(a, { name: v.name, type: v.type, currency: v.currency, initial: Store.round2(v.initial) });
        else b.accounts.push({ id: Store.uid(), name: v.name, type: v.type, currency: v.currency, initial: Store.round2(v.initial) });
      },
      danger: a && b.accounts.length > 1 ? {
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
      danger: c ? { label: 'Eliminar', confirm: 'Los movimientos de esta categoría quedarán sin categoría. ¿Continuar?',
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
      onSubmit: (v) => { if (!(v.rate > 0)) return 'Escribe una tasa mayor que cero.'; b.rates[v.code] = v.rate; },
      danger: code ? { label: 'Eliminar', confirm: '¿Eliminar esta tasa?', run: () => { delete b.rates[code]; } } : null
    });
  }

  function goalForm(id) {
    const b = Store.book();
    const g = id ? b.goals.find((x) => x.id === id) : null;
    askForm({
      title: g ? 'Editar meta' : 'Nueva meta de ahorro',
      fields: [
        { name: 'name', label: 'Nombre', value: g ? g.name : '', required: true },
        { name: 'emoji', label: 'Emoji', type: 'emoji', value: g ? g.emoji : '🎯' },
        { name: 'target', label: 'Monto a alcanzar', type: 'number', value: g ? g.target : '' },
        { name: 'saved', label: 'Ahorrado hasta hoy', type: 'number', value: g ? g.saved : 0 },
        { name: 'deadline', label: 'Fecha límite (opcional)', type: 'date', value: g ? g.deadline || '' : '' }
      ],
      onSubmit: (v) => {
        if (!v.name) return 'Escribe un nombre.';
        if (!(v.target > 0)) return 'El monto a alcanzar debe ser mayor que cero.';
        const data = { name: v.name, emoji: v.emoji || '🎯', target: Store.round2(v.target), saved: Store.round2(num(v.saved)), deadline: v.deadline || '' };
        if (g) Object.assign(g, data); else b.goals.push({ id: Store.uid(), ...data });
      },
      danger: g ? { label: 'Eliminar', confirm: `¿Eliminar la meta "${g.name}"?`, run: () => { b.goals = b.goals.filter((x) => x.id !== g.id); } } : null
    });
  }

  /* ---------- eventos globales ---------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = A[el.dataset.act];
    if (fn) fn(el.dataset, el, e);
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
  Store.load();
  Store.save();
  render();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin soporte sin conexión: la app sigue funcionando */ });
  }
})();
