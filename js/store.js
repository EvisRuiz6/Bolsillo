/* Datos y lógica financiera. Todo se guarda en localStorage del dispositivo. */
(function (root) {
  'use strict';

  const KEY = 'bolsillo.datos.v1';
  const VERSION = 1;

  const CURRENCIES = {
    USD: 'Dólar estadounidense', EUR: 'Euro', GBP: 'Libra esterlina', JPY: 'Yen japonés',
    CAD: 'Dólar canadiense', MXN: 'Peso mexicano', GTQ: 'Quetzal guatemalteco',
    HNL: 'Lempira hondureño', CRC: 'Colón costarricense', COP: 'Peso colombiano',
    ARS: 'Peso argentino', CLP: 'Peso chileno', PEN: 'Sol peruano', BRL: 'Real brasileño',
    UYU: 'Peso uruguayo', CNY: 'Yuan chino', INR: 'Rupia india'
  };
  const REGION_CURRENCY = {
    GT: 'GTQ', MX: 'MXN', ES: 'EUR', US: 'USD', AR: 'ARS', CO: 'COP', CL: 'CLP', PE: 'PEN',
    BR: 'BRL', HN: 'HNL', CR: 'CRC', UY: 'UYU', CA: 'CAD', GB: 'GBP', JP: 'JPY', CN: 'CNY', IN: 'INR'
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

  function guessCurrency() {
    try {
      const region = (navigator.language || '').split('-')[1];
      return REGION_CURRENCY[(region || '').toUpperCase()] || 'USD';
    } catch (e) { return 'USD'; }
  }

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
      goals: []
    };
  }

  function freshState() {
    const book = newBook('Vida', guessCurrency(), '🌱');
    return { version: VERSION, activeBook: book.id, books: [book] };
  }

  /* ---------- persistencia ---------- */
  const Store = {
    state: null,
    CURRENCIES, ACCOUNT_TYPES,
    uid, round2, iso, parse, today, addDays, daysBetween, monthRange, shiftMonth, newBook,

    load() {
      let data = null;
      try { data = JSON.parse(localStorage.getItem(KEY)); } catch (e) { data = null; }
      this.state = this.validate(data) ? data : freshState();
      this.normalize();
      return this.state;
    },
    save() {
      try { localStorage.setItem(KEY, JSON.stringify(this.state)); return true; }
      catch (e) { return false; }
    },
    validate(d) {
      return !!(d && typeof d === 'object' && Array.isArray(d.books) && d.books.length &&
        d.books.every((b) => b && Array.isArray(b.accounts) && Array.isArray(b.txs) && b.currency));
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
        b.emoji = b.emoji || '📒';
      });
      if (!s.books.some((b) => b.id === s.activeBook)) s.activeBook = s.books[0].id;
    },
    book() { return this.state.books.find((b) => b.id === this.state.activeBook); },
    exportJSON() { return JSON.stringify(this.state, null, 2); },
    importJSON(text) {
      let data;
      try { data = JSON.parse(text); } catch (e) { return 'El archivo no es un JSON válido.'; }
      if (!this.validate(data)) return 'El archivo no parece una copia de seguridad de Bolsillo.';
      this.state = data;
      this.normalize();
      this.save();
      return null;
    },
    reset() { this.state = freshState(); this.save(); },

    /* ---------- búsquedas ---------- */
    acc(book, id) { return book.accounts.find((a) => a.id === id); },
    cat(book, id) { return book.categories.find((c) => c.id === id); },
    member(book, id) { return book.members.find((m) => m.id === id); },

    /* ---------- monedas ---------- */
    rate(book, code) { return code === book.currency ? 1 : (book.rates[code] > 0 ? book.rates[code] : 1); },
    hasRate(book, code) { return code === book.currency || book.rates[code] > 0; },
    convert(book, amount, from) { return amount * this.rate(book, from); },
    convertTo(book, amount, from, to) { return this.convert(book, amount, from) / this.rate(book, to); },
    fmt(book, amount, currency) {
      const c = currency || book.currency;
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
          if (t.toAccountId === acc.id) bal += (t.toAmount != null ? t.toAmount : t.amount);
        }
      }
      return round2(bal);
    },
    /** Patrimonio en la moneda del libro: activos (saldos positivos), pasivos (saldos negativos) y neto. */
    netWorth(book, upTo) {
      let assets = 0, liabilities = 0;
      for (const a of book.accounts) {
        const v = this.convert(book, this.balance(book, a, upTo), a.currency);
        if (v >= 0) assets += v; else liabilities += -v;
      }
      return { assets: round2(assets), liabilities: round2(liabilities), net: round2(assets - liabilities) };
    },

    /* ---------- análisis ---------- */
    txValue(book, tx) {
      const a = this.acc(book, tx.accountId);
      return this.convert(book, tx.amount, a ? a.currency : book.currency);
    },
    query(book, f) {
      f = f || {};
      return book.txs.filter((t) =>
        (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) &&
        (!f.type || t.type === f.type) &&
        (!f.categoryId || t.categoryId === f.categoryId) &&
        (!f.accountId || t.accountId === f.accountId || t.toAccountId === f.accountId) &&
        (!f.memberId || t.memberId === f.memberId) &&
        (!f.tag || (t.tags || []).includes(f.tag)));
    },
    totals(book, txs) {
      let income = 0, expense = 0;
      for (const t of txs) {
        if (t.type === 'income') income += this.txValue(book, t);
        else if (t.type === 'expense') expense += this.txValue(book, t);
      }
      return { income: round2(income), expense: round2(expense), balance: round2(income - expense) };
    },
    byCategory(book, txs, type) {
      const map = new Map();
      for (const t of txs) {
        if (t.type !== type) continue;
        const k = t.categoryId || '';
        map.set(k, (map.get(k) || 0) + this.txValue(book, t));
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
        byCat[t.categoryId || ''] = (byCat[t.categoryId || ''] || 0) + v;
      }
      return { total: round2(total), byCat };
    }
  };

  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.Store = Store;
  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
