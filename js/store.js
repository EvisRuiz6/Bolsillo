/* Datos y lógica financiera. Todo se guarda en localStorage del dispositivo. */
(function (root) {
  'use strict';

  const KEY = 'bolsillo.datos.v1';
  const VERSION = 4;
  const MIGRATION_BACKUP_KEY = 'bolsillo.datos.antes-gtq.v1';
  const RATE_MIGRATION_BACKUP_KEY = 'bolsillo.datos.antes-tasas.v2';
  const GOAL_MIGRATION_BACKUP_KEY = 'bolsillo.datos.antes-metas.v3';

  const CURRENCIES = {
    USD: 'Dólar estadounidense', EUR: 'Euro', GBP: 'Libra esterlina', JPY: 'Yen japonés',
    CAD: 'Dólar canadiense', MXN: 'Peso mexicano', GTQ: 'Quetzal guatemalteco',
    HNL: 'Lempira hondureño', CRC: 'Colón costarricense', COP: 'Peso colombiano',
    ARS: 'Peso argentino', CLP: 'Peso chileno', PEN: 'Sol peruano', BRL: 'Real brasileño',
    UYU: 'Peso uruguayo', CNY: 'Yuan chino', INR: 'Rupia india'
  };
  const ACCOUNT_TYPES = {
    cash: { label: 'Efectivo', icon: '💵' },
    bank: { label: 'Cuenta bancaria', icon: '🏦' },
    credit: { label: 'Tarjeta de crédito', icon: '💳' },
    virtual: { label: 'Cuenta virtual', icon: '📱' }
  };

  /* ---------- utilidades ---------- */
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const monthRange = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return { from: `${y}-${pad(m)}-01`, to: iso(new Date(y, m, 0)) };
  };
  const shiftMonth = (ym, n) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  };
  const OLD_CSV_COLUMNS = ['id', 'type', 'amount', 'date', 'accountId', 'toAccountId', 'toAmount', 'categoryId', 'memberId', 'note', 'tags', 'baseRate', 'createdAt'];
  const V3_CSV_COLUMNS = [...OLD_CSV_COLUMNS, 'rateUnverified', 'previousBaseRate'];
  const CSV_COLUMNS = [...V3_CSV_COLUMNS, 'goalId', 'goalHistoryId'];
  function csvRows(text) {
    const rows = [], row = [];
    let value = '', quoted = false, closed = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { value += '"'; i++; }
        else if (c === '"') { quoted = false; closed = true; }
        else value += c;
      } else if (c === '"' && !value && !closed) quoted = true;
      else if (c === ',' || c === '\n' || c === '\r') {
        row.push(value); value = ''; closed = false;
        if (c !== ',') { rows.push(row.splice(0)); if (c === '\r' && text[i + 1] === '\n') i++; }
      } else if (closed || c === '"') throw new Error('CSV mal formado.');
      else value += c;
    }
    if (quoted) throw new Error('CSV mal formado.');
    if (value || row.length || closed) { row.push(value); rows.push(row); }
    return rows;
  }

  function guessCurrency() { return 'GTQ'; }

  /* ---------- fábricas ---------- */
  function defaultCategories() {
    const mk = (type, name, icon) => ({ id: uid(), type, name, icon, budget: true });
    return [
      mk('expense', 'Comida', '🍜'), mk('expense', 'Transporte', '🚌'), mk('expense', 'Compras', '🛍️'),
      mk('expense', 'Hogar', '🏠'), mk('expense', 'Salud', '💊'), mk('expense', 'Ocio', '🎮'),
      mk('expense', 'Educación', '📚'), mk('expense', 'Regalos', '🎁'), mk('expense', 'Otros gastos', '🧾'),
      mk('income', 'Salario', '💼'), mk('income', 'Extra', '✨'), mk('income', 'Inversiones', '📈'),
      mk('income', 'Otros ingresos', '💰')
    ];
  }

  function newBook(name, currency, emoji) {
    return {
      id: uid(),
      name: name || 'Mi libro',
      emoji: emoji || '📒',
      currency: currency || guessCurrency(),
      accounts: [{ id: uid(), name: 'Efectivo', type: 'cash', currency: currency || guessCurrency(), initial: 0 }],
      members: [{ id: uid(), name: 'Yo' }],
      categories: defaultCategories(),
      tags: [],
      rates: {},
      txs: [],
      budgets: { total: 0, byCategory: {} },
      goals: [],
      recurrences: []
    };
  }

  function freshState() {
    const book = newBook('Vida', guessCurrency(), '🌱');
    return { version: VERSION, activeBook: book.id, books: [book], firstRunGuidePending: true };
  }

  /* ---------- persistencia ---------- */
  const Store = {
    state: null,
    CURRENCIES, ACCOUNT_TYPES,
    uid, round2, iso, parse, today, addDays, daysBetween, monthRange, shiftMonth, newBook,

    load() {
      const raw = localStorage.getItem(KEY);
      if (raw === null) {
        this.state = freshState();
      } else {
        let data;
        try { data = JSON.parse(raw); } catch (e) { throw new Error('Los datos guardados no son JSON válido. No se han sobrescrito.'); }
        if (!this.validate(data)) throw new Error('Los datos guardados no son válidos. No se han sobrescrito.');
        if (data.version > VERSION) throw new Error('Los datos pertenecen a una versión más reciente. No se han sobrescrito.');
        if (!data.version || data.version < VERSION) {
          const backupKey = data.version === 3 ? GOAL_MIGRATION_BACKUP_KEY : data.version === 2 ? RATE_MIGRATION_BACKUP_KEY : MIGRATION_BACKUP_KEY;
          if (localStorage.getItem(backupKey) === null) localStorage.setItem(backupKey, raw);
          this.migrate(data);
          localStorage.setItem(KEY, JSON.stringify(data));
        }
        this.state = data;
      }
      this.normalize();
      this.lastSaved = raw === null ? null : JSON.stringify(this.state);
      return this.state;
    },
    migrate(data) {
      const version = data.version || 1;
      data.books.forEach((b) => {
        const old = b.currency;
        b.rates = b.rates || {};
        b.rateHistory = b.rateHistory || {};
        if (version < 2) b.txs.forEach((t) => {
          const a = b.accounts.find((x) => x.id === t.accountId);
          const rate = a && (a.currency === old ? 1 : b.rates[a.currency]);
          if (a && old !== 'GTQ' && a.currency !== old) {
            if (t.type !== 'transfer') {
              if (Number.isFinite(rate) && rate > 0) t.previousBaseRate = rate;
              t.rateUnverified = true;
            }
          } else if (Number.isFinite(rate) && rate > 0) t.baseRate = rate;
        });
        if (version < 2 && old !== 'GTQ') {
          b.previousCurrency = old;
          b.previousRates = { ...b.rates };
          b.currency = 'GTQ';
          b.accounts.forEach((a) => { if (a.currency === old) a.currency = 'GTQ'; });
          b.rates = {};
          b.rateHistory = {};
        }
        if (version === 2 && b.previousCurrency && b.previousCurrency !== 'GTQ') {
          b.txs.forEach((t) => {
            const a = b.accounts.find((x) => x.id === t.accountId);
            if (a && a.currency !== 'GTQ' && t.type !== 'transfer') t.rateUnverified = true;
          });
        }
        if (version < 4) (b.goals || []).forEach((g) => {
          if (g.saved || (g.history || []).length) g.legacyPending = true;
        });
      });
      data.version = VERSION;
    },
    save() {
      try {
        const serialized = JSON.stringify(this.state);
        localStorage.setItem(KEY, serialized);
        this.lastSaved = serialized;
        return true;
      }
      catch (e) { return false; }
    },
    validate(d) {
      return !!(d && typeof d === 'object' && Array.isArray(d.books) && d.books.length &&
        d.books.every((b) => b && typeof b.id === 'string' && typeof b.currency === 'string' &&
          Array.isArray(b.accounts) && b.accounts.every((a) => a && typeof a.id === 'string' && typeof a.currency === 'string' && Number.isFinite(a.initial)) &&
          Array.isArray(b.txs) && b.txs.every((t) => t && typeof t.id === 'string' && typeof t.date === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(t.date) && iso(parse(t.date)) === t.date && Number.isFinite(t.amount) && t.amount > 0 &&
            ['income', 'expense', 'transfer'].includes(t.type) && typeof t.accountId === 'string') &&
          (!b.goals || (Array.isArray(b.goals) && b.goals.every((g) => g && Number.isFinite(g.target) && Number.isFinite(g.saved) &&
            (!g.history || (Array.isArray(g.history) && g.history.every((h) => h && Number.isFinite(h.amount))))))) &&
          (!b.recurrences || Array.isArray(b.recurrences))));
    },
    normalize() {
      const s = this.state;
      s.version = VERSION;
      s.books.forEach((b) => {
        b.members = b.members && b.members.length ? b.members : [{ id: uid(), name: 'Yo' }];
        b.categories = Array.isArray(b.categories) ? b.categories : defaultCategories();
        b.tags = b.tags || [];
        b.rates = b.rates || {};
        b.budgets = b.budgets || { total: 0, byCategory: {} };
        b.budgets.byCategory = b.budgets.byCategory || {};
        b.goals = b.goals || [];
        b.recurrences = b.recurrences || [];
        b.emoji = b.emoji || '📒';
      });
      if (!s.books.some((b) => b.id === s.activeBook)) s.activeBook = s.books[0].id;
    },
    book() { return this.sharedBook || this.state.books.find((b) => b.id === this.state.activeBook); },
    exportJSON() { return JSON.stringify(this.state, null, 2); },
    exportCSV(book) {
      const escape = (v) => {
        let text = String(v == null ? '' : v);
        if (/^['=+\-@\t\r]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
      };
      return [CSV_COLUMNS.join(','), ...book.txs.map((t) => CSV_COLUMNS.map((key) => {
        let value = key === 'tags' ? JSON.stringify(t.tags || []) : t[key];
        if (key === 'toAmount' && t.type === 'transfer' && value == null) {
          const from = this.acc(book, t.accountId), to = this.acc(book, t.toAccountId);
          if (from && to && from.currency === to.currency) value = t.amount;
        }
        return escape(value);
      }).join(','))].join('\r\n');
    },
    importCSV(book, text) {
      let rows;
      try { rows = csvRows(text.replace(/^\uFEFF/, '')); } catch (e) { return e.message; }
      if (!rows.length) return 'El CSV está vacío.';
      const oldFormat = rows[0].join(',') === OLD_CSV_COLUMNS.join(',');
      const v3Format = rows[0].join(',') === V3_CSV_COLUMNS.join(',');
      const columns = oldFormat ? OLD_CSV_COLUMNS : v3Format ? V3_CSV_COLUMNS : CSV_COLUMNS;
      if (rows[0].join(',') !== columns.join(',')) return 'Las columnas del CSV no coinciden con el formato de Bolsillo.';
      const ids = new Set(book.txs.map((t) => t.id)), records = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (row.length !== columns.length) return `La fila ${i + 1} tiene columnas incorrectas.`;
        const t = {};
        columns.forEach((key, j) => { t[key] = row[j].replace(/^'(?=['=+\-@\t\r])/, ''); });
        if (t.goalId || t.goalHistoryId) return 'El CSV contiene movimientos de metas. Para conservar sus vínculos, restaura una copia JSON.';
        const account = this.acc(book, t.accountId), category = this.cat(book, t.categoryId);
        const amount = Number(t.amount), toAmount = t.toAmount ? Number(t.toAmount) : null, rate = t.baseRate ? Number(t.baseRate) : null;
        const previousRate = t.previousBaseRate ? Number(t.previousBaseRate) : null;
        let tags;
        try { tags = JSON.parse(t.tags); } catch (e) { return `Etiquetas inválidas en la fila ${i + 1}.`; }
        if (!t.id || ids.has(t.id) || !account || !['expense', 'income', 'transfer'].includes(t.type) ||
            !Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || iso(parse(t.date)) !== t.date ||
            !Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string') ||
            (rate !== null && (!Number.isFinite(rate) || rate <= 0)) ||
            (previousRate !== null && (!Number.isFinite(previousRate) || previousRate <= 0)) ||
            (!oldFormat && !['', 'true', 'false'].includes(t.rateUnverified)) ||
            (t.type === 'transfer' ? (!this.acc(book, t.toAccountId) || t.accountId === t.toAccountId || !Number.isFinite(toAmount) || toAmount <= 0)
              : (!category || category.type !== t.type))) return `Datos inválidos o identificador duplicado en la fila ${i + 1}.`;
        ids.add(t.id);
        const record = { id: t.id, type: t.type, amount, date: t.date, accountId: t.accountId, note: t.note, tags,
          createdAt: Number(t.createdAt) || Date.now() };
        if (rate !== null) record.baseRate = rate;
        if (previousRate !== null) record.previousBaseRate = previousRate;
        if (t.rateUnverified === 'true' || (oldFormat && book.previousCurrency && account.currency !== book.currency && t.type !== 'transfer')) record.rateUnverified = true;
        if (t.memberId) record.memberId = t.memberId;
        if (t.type === 'transfer') { record.toAccountId = t.toAccountId; record.toAmount = toAmount; }
        else record.categoryId = t.categoryId;
        records.push(record);
      }
      book.txs.push(...records);
      records.forEach((t) => t.tags.forEach((tag) => { if (!book.tags.includes(tag)) book.tags.push(tag); }));
      return null;
    },
    importJSON(text) {
      let data;
      try { data = JSON.parse(text); } catch (e) { return 'El archivo no es un JSON válido.'; }
      if (!this.validate(data)) return 'El archivo no parece una copia de seguridad de Bolsillo.';
      if (data.version > VERSION) return 'La copia pertenece a una versión más reciente.';
      if (!data.version || data.version < VERSION) this.migrate(data);
      const previous = this.state;
      this.state = data;
      this.normalize();
      if (!this.save()) { this.state = previous; return 'No se pudo guardar la copia. Los datos anteriores permanecen intactos.'; }
      return null;
    },
    reset() { this.state = freshState(); },

    /* ---------- búsquedas ---------- */
    acc(book, id) { return book.accounts.find((a) => a.id === id); },
    cat(book, id) { return book.categories.find((c) => c.id === id); },
    member(book, id) { return book.members.find((m) => m.id === id); },

    /* ---------- monedas ---------- */
    rate(book, code) { return code === book.currency ? 1 : (Number.isFinite(book.rates[code]) && book.rates[code] > 0 ? book.rates[code] : NaN); },
    hasRate(book, code) { return Number.isFinite(this.rate(book, code)); },
    rateAt(book, code, date) {
      if (code === book.currency) return 1;
      const history = book.rateHistory && book.rateHistory[code];
      if (!date || !history || !history.length) return this.rate(book, code);
      const entries = history.filter((entry) => entry.date <= date);
      return entries.length && entries[entries.length - 1].rate > 0 ? entries[entries.length - 1].rate : NaN;
    },
    setRate(book, code, rate, date) {
      this.freezeRates(book);
      book.rateHistory = book.rateHistory || {};
      if (!book.rateHistory[code]) {
        book.rateHistory[code] = [];
        if (this.hasRate(book, code)) book.rateHistory[code].push({ date: '0000-01-01', rate: book.rates[code] });
      }
      book.rateHistory[code].push({ date: date || today(), rate: rate || null });
      book.rateHistory[code].sort((a, b) => a.date.localeCompare(b.date));
      if (rate) book.rates[code] = rate; else delete book.rates[code];
      this.freezeRates(book);
    },
    convert(book, amount, from) { return amount * this.rate(book, from); },
    convertTo(book, amount, from, to) { return this.convert(book, amount, from) / this.rate(book, to); },
    fmt(book, amount, currency) {
      const c = currency || book.currency;
      if (!Number.isFinite(amount)) return 'No disponible';
      if (c === 'GTQ') return 'Q' + new Intl.NumberFormat('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
      try {
        return new Intl.NumberFormat('es', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol', useGrouping: 'always' }).format(amount);
      } catch (e) { return round2(amount).toFixed(2) + ' ' + c; }
    },

    /* ---------- saldos ---------- */
    balance(book, acc, upTo) {
      let bal = Number(acc.initial) || 0;
      for (const t of book.txs) {
        if (upTo && t.date > upTo) continue;
        if (t.type === 'income' && t.accountId === acc.id) bal += t.amount;
        else if (t.type === 'expense' && t.accountId === acc.id) bal -= t.amount;
        else if (t.type === 'transfer') {
          if (t.accountId === acc.id) bal -= t.amount;
          if (t.toAccountId === acc.id) {
            const from = this.acc(book, t.accountId);
            bal += t.toAmount != null ? t.toAmount : (from && from.currency === acc.currency ? t.amount : NaN);
          }
        }
      }
      return round2(bal);
    },
    goalSaved(goal) {
      return round2((Number(goal.saved) || 0) + (goal.history || []).reduce((sum, item) => sum + item.amount, 0));
    },
    goalProgress(goal) {
      const saved = this.goalSaved(goal);
      return Number.isFinite(saved) && Number.isFinite(goal.target) && goal.target > 0
        ? Math.max(0, Math.min(100, (saved / goal.target) * 100)) : 0;
    },
    allocated(book, accountId) {
      return round2(book.goals.filter((g) => g.accountId === accountId).reduce((sum, g) => sum + this.goalSaved(g), 0));
    },
    legacyAllocated(book, accountId) {
      return round2(book.goals.filter((g) => g.legacyPending && g.accountId === accountId)
        .reduce((sum, g) => sum + this.goalSaved(g), 0));
    },
    goalCategory(book, type) {
      let category = book.categories.find((c) => c.goalType === type);
      if (!category) {
        category = { id: uid(), type, goalType: type, name: type === 'expense' ? 'Aportes a metas' : 'Retiros de metas', icon: '🎯', budget: true };
        book.categories.push(category);
      }
      return category;
    },
    validGoalDate(date) {
      return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && iso(parse(date)) === date;
    },
    validGoalTimeline(entries) {
      const byDay = new Map();
      for (const entry of entries) {
        if (!this.validGoalDate(entry.date) || !Number.isFinite(entry.amount)) return false;
        byDay.set(entry.date, (byDay.get(entry.date) || 0) + entry.amount);
      }
      let total = 0;
      for (const date of [...byDay.keys()].sort()) {
        total = round2(total + byDay.get(date));
        if (total < -0.001) return false;
      }
      return true;
    },
    goalRecord(book, goal, history, account) {
      const type = history.amount > 0 ? 'expense' : 'income';
      const category = this.goalCategory(book, type);
      const tx = { id: uid(), type, amount: Math.abs(history.amount), date: history.date, accountId: account.id,
        categoryId: category.id, memberId: book.members[0].id, tags: [], note: `Meta: ${goal.name}`,
        baseRate: 1, goalId: goal.id, goalHistoryId: history.id, createdAt: Date.now() };
      history.txId = tx.id;
      history.accountId = account.id;
      book.txs.push(tx);
    },
    goalContribution(book, goal, amount, date) {
      const account = this.acc(book, goal.accountId);
      if (goal.legacyPending) return 'Completa primero los datos pendientes de los aportes antiguos.';
      if (!account || account.currency !== book.currency) return 'Elige una cuenta en la moneda del libro.';
      if (!Number.isFinite(this.balance(book, account))) return 'El saldo es desconocido; revisa las transferencias antiguas de esta cuenta.';
      if (date && !this.validGoalDate(date)) return 'Indica una fecha válida.';
      if (!Number.isFinite(amount) || !amount) return 'Escribe un monto distinto de cero.';
      amount = round2(amount);
      if (!amount) return 'El monto debe ser al menos un centavo.';
      if (this.goalSaved(goal) + amount < -0.001) return 'El retiro supera lo ahorrado en esta meta.';
      if (!this.validGoalTimeline([...(goal.history || []), { amount, date: date || today() }]))
        return 'El cambio dejaría la meta con saldo negativo en alguna fecha.';
      if (amount > 0 && this.legacyAllocated(book, account.id) + amount > this.balance(book, account) + 0.001) return 'El aporte supera el saldo disponible de la cuenta. Registra un ingreso o configura el saldo inicial en Cuentas.';
      goal.history = goal.history || [];
      const entry = { id: uid(), date: date || today(), amount };
      this.goalRecord(book, goal, entry, account);
      goal.history.push(entry);
      return null;
    },
    resolveGoalHistory(book, goal, entries) {
      if (!goal.legacyPending) return 'Esta meta no tiene movimientos pendientes.';
      const old = goal.history || [];
      if (old.some((h) => h.txId || (h.id && book.txs.some((t) => t.goalId === goal.id && t.goalHistoryId === h.id))))
        return 'El historial contiene vínculos existentes y necesita revisión antes de convertirlo.';
      const hasInitial = goal.saved !== 0;
      if (entries.length !== old.length + (hasInitial ? 1 : 0)) return 'Faltan datos de movimientos antiguos.';
      const rows = entries.map((entry, i) => {
        const amount = i < old.length ? old[i].amount : goal.saved;
        const account = this.acc(book, entry.accountId);
        const date = i < old.length && this.validGoalDate(old[i].date) ? old[i].date : entry.date;
        return { amount, account, date };
      });
      if (rows.some((r) => !r.account || r.account.currency !== book.currency || !this.validGoalDate(r.date) || !Number.isFinite(r.amount) || !r.amount))
        return 'Indica una cuenta y fecha válidas para cada movimiento antiguo.';
      if (!this.validGoalTimeline(rows)) return 'Las fechas indicadas dejarían la meta con saldo negativo; revísalas.';
      const changes = new Map();
      rows.forEach((r) => changes.set(r.account.id, (changes.get(r.account.id) || 0) - r.amount));
      for (const [id, delta] of changes) {
        const account = this.acc(book, id), current = this.balance(book, account);
        const before = this.legacyAllocated(book, id);
        const after = before - (goal.accountId === id ? this.goalSaved(goal) : 0);
        if (!Number.isFinite(current) || current + delta + 0.001 < after)
          return `La conversión dejaría sin fondos la cuenta ${account.name}; revisa las cuentas y fechas indicadas.`;
      }
      rows.forEach((r, i) => {
        const history = i < old.length ? old[i] : { amount: r.amount };
        if (!history.id) history.id = uid();
        history.date = r.date;
        this.goalRecord(book, goal, history, r.account);
        if (i >= old.length) old.push(history);
      });
      goal.history = old;
      goal.saved = 0;
      goal.legacyPending = false;
      return null;
    },
    changeGoalMovement(book, txId, amount, date, accountId) {
      const tx = book.txs.find((t) => t.id === txId);
      const goal = tx && book.goals.find((g) => g.id === tx.goalId);
      const history = goal && (goal.history || []).find((h) => h.id === tx.goalHistoryId && h.txId === tx.id);
      if (!tx || !goal || !history || goal.legacyPending || !['expense', 'income'].includes(tx.type) ||
          history.amount !== (tx.type === 'expense' ? tx.amount : -tx.amount) || history.accountId !== tx.accountId || history.date !== tx.date)
        return 'El movimiento de la meta no está vinculado correctamente.';
      const deleting = amount === null;
      const account = deleting ? null : this.acc(book, accountId);
      if (!deleting && (!account || account.currency !== book.currency || !Number.isFinite(amount) || amount <= 0 || !this.validGoalDate(date)))
        return 'Indica un monto, cuenta y fecha válidos.';
      const newAmount = deleting ? 0 : round2(amount) * (tx.type === 'expense' ? 1 : -1);
      if (!deleting && !newAmount) return 'El monto debe ser al menos un centavo.';
      if (this.goalSaved(goal) - history.amount + newAmount < -0.001) return 'El cambio dejaría la meta con saldo negativo.';
      const entries = goal.history.filter((h) => h !== history);
      if (!deleting) entries.push({ amount: newAmount, date });
      if (!this.validGoalTimeline(entries)) return 'El cambio dejaría la meta con saldo negativo en alguna fecha.';
      const deltas = new Map([[tx.accountId, history.amount]]);
      if (!deleting) deltas.set(account.id, (deltas.get(account.id) || 0) - newAmount);
      for (const [id, delta] of deltas) {
        const a = this.acc(book, id);
        if (!a) return 'La cuenta original ya no existe.';
        const balance = this.balance(book, a), reserved = this.legacyAllocated(book, id);
        if (!Number.isFinite(balance) || Math.max(0, reserved - balance - delta) > Math.max(0, reserved - balance) + 0.001)
          return 'El cambio dejaría sin fondos disponibles la cuenta.';
      }
      if (deleting) {
        book.txs = book.txs.filter((t) => t.id !== txId);
        goal.history = goal.history.filter((h) => h !== history);
      } else {
        Object.assign(tx, { amount: round2(amount), date, accountId: account.id });
        Object.assign(history, { amount: newAmount, date, accountId: account.id });
      }
      return null;
    },
    applyRecurrence(book, rule, asOf) {
      if (rule.nextDate > (asOf || today())) return 'Este recordatorio todavía no está pendiente.';
      const account = this.acc(book, rule.accountId), category = this.cat(book, rule.categoryId);
      if (!account || !category || category.type !== rule.type) return 'La cuenta o categoría del recordatorio ya no existe.';
      if (!Number.isFinite(rule.amount) || rule.amount <= 0) return 'El monto del recordatorio no es válido.';
      if (!['weekly', 'monthly'].includes(rule.frequency) || !/^\d{4}-\d{2}-\d{2}$/.test(rule.nextDate) || !(rule.day >= 1 && rule.day <= 31)) return 'La frecuencia o fecha del recordatorio no es válida.';
      if (!this.hasRate(book, account.currency)) return 'Configura la tasa de la cuenta antes de registrar el movimiento.';
      book.txs.push({ id: uid(), type: rule.type, amount: rule.amount, accountId: account.id, categoryId: category.id,
        memberId: rule.memberId, date: rule.nextDate, note: rule.note || '', tags: [], baseRate: this.rate(book, account.currency), createdAt: Date.now() });
      if (rule.frequency === 'weekly') rule.nextDate = addDays(rule.nextDate, 7);
      else if (rule.frequency === 'monthly') {
        const ym = shiftMonth(rule.nextDate.slice(0, 7), 1);
        const last = Number(monthRange(ym).to.slice(-2));
        rule.nextDate = `${ym}-${pad(Math.min(rule.day, last))}`;
      }
      return null;
    },
    /** Patrimonio en la moneda del libro: activos (saldos positivos), pasivos (saldos negativos) y neto. */
    netWorth(book, upTo) {
      let assets = 0, liabilities = 0;
      for (const a of book.accounts) {
        const v = this.balance(book, a, upTo) * this.rateAt(book, a.currency, upTo);
        if (v >= 0) assets += v; else liabilities += -v;
      }
      for (const goal of book.goals) {
        if (goal.legacyPending) continue;
        const saved = (goal.history || []).filter((h) => !upTo || h.date <= upTo).reduce((sum, h) => sum + h.amount, Number(goal.saved) || 0);
        if (saved >= 0) assets += saved; else liabilities -= saved;
      }
      return { assets: round2(assets), liabilities: round2(liabilities), net: round2(assets - liabilities) };
    },

    /* ---------- análisis ---------- */
    txValue(book, tx) {
      if (tx.rateUnverified) return NaN;
      const a = this.acc(book, tx.accountId);
      if (Number.isFinite(tx.baseRate) && tx.baseRate > 0) return tx.amount * tx.baseRate;
      if (!a) return NaN;
      return this.convert(book, tx.amount, a.currency);
    },
    freezeRates(book) {
      book.txs.forEach((tx) => {
        if (tx.rateUnverified || tx.baseRate != null) return;
        const a = this.acc(book, tx.accountId);
        const rate = a && this.rate(book, a.currency);
        if (Number.isFinite(rate)) tx.baseRate = rate;
      });
    },
    query(book, f) {
      f = f || {};
      return book.txs.filter((t) =>
        (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) &&
        (!f.type || t.type === f.type) &&
        (!f.categoryId || t.categoryId === f.categoryId) &&
        (!f.accountId || t.accountId === f.accountId || t.toAccountId === f.accountId) &&
        (!f.memberId || t.memberId === f.memberId) &&
        (!f.tag || (t.tags || []).includes(f.tag)) &&
        (!f.search || [t.note || '', String(t.amount), t.date].some((v) => v.toLowerCase().includes(f.search.toLowerCase()))));
    },
    totals(book, txs) {
      let income = 0, expense = 0;
      for (const t of txs) {
        if (t.type === 'income') income += this.txValue(book, t);
        else if (t.type === 'expense') expense += this.txValue(book, t);
      }
      return { income: round2(income), expense: round2(expense), balance: round2(income - expense) };
    },
    calendarMonth(book, ym) {
      const { from, to } = monthRange(ym);
      const groups = new Map();
      this.query(book, { from, to }).forEach((tx) => {
        if (!groups.has(tx.date)) groups.set(tx.date, []);
        groups.get(tx.date).push(tx);
      });
      const days = [];
      for (let date = from; date <= to; date = addDays(date, 1)) {
        const txs = groups.get(date) || [];
        days.push({ date, count: txs.length, ...this.totals(book, txs) });
      }
      return { offset: (parse(from).getDay() + 6) % 7, days };
    },
    byCategory(book, txs, type) {
      const map = new Map();
      for (const t of txs) {
        if (t.type !== type) continue;
        const k = t.categoryId || '';
        map.set(k, (map.has(k) ? map.get(k) : 0) + this.txValue(book, t));
      }
      return [...map].map(([id, value]) => ({ id, value: round2(value) })).sort((a, b) => b.value - a.value);
    },
    /** Serie por día (rangos de hasta 62 días) o por mes. */
    series(book, txs, type, from, to) {
      if (from > to) return [];
      const monthly = this.daysBetween(from, to) > 62;
      const map = new Map();
      if (monthly) {
        for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = shiftMonth(ym, 1)) map.set(ym, 0);
      } else {
        for (let d = from; d <= to; d = addDays(d, 1)) map.set(d, 0);
      }
      for (const t of txs) {
        if (t.type !== type) continue;
        const k = monthly ? t.date.slice(0, 7) : t.date;
        if (map.has(k)) map.set(k, map.get(k) + this.txValue(book, t));
      }
      return [...map].map(([label, value]) => ({ label, value: round2(value) }));
    },
    /** Gasto por categoría dentro de un mes (solo categorías incluidas en el presupuesto). */
    budgetSpent(book, ym) {
      const { from, to } = monthRange(ym);
      const txs = this.query(book, { from, to, type: 'expense' });
      const byCat = {};
      let total = 0;
      for (const t of txs) {
        const c = this.cat(book, t.categoryId);
        if (c && c.budget === false) continue;
        const v = this.txValue(book, t);
        total += v;
        const key = t.categoryId || '';
        byCat[key] = (Object.prototype.hasOwnProperty.call(byCat, key) ? byCat[key] : 0) + v;
      }
      return { total: round2(total), byCat };
    }
  };

  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.Store = Store;
  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
