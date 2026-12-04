const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../js/store.js');

function setup() {
  const b = Store.newBook('Prueba', 'USD');
  const cash = b.accounts[0];
  cash.initial = 100;
  const card = { id: 'card', name: 'Tarjeta', type: 'credit', currency: 'USD', initial: 0 };
  b.accounts.push(card);
  const food = b.categories.find((c) => c.name === 'Comida');
  const salary = b.categories.find((c) => c.name === 'Salario');
  return { b, cash, card, food, salary };
}
const tx = (o) => ({ id: Store.uid(), tags: [], createdAt: 1, ...o });

test('saldos con ingresos, gastos y transferencias', () => {
  const { b, cash, card, food, salary } = setup();
  b.txs.push(tx({ type: 'income', amount: 500, date: '2026-03-01', accountId: cash.id, categoryId: salary.id }));
  b.txs.push(tx({ type: 'expense', amount: 40, date: '2026-03-02', accountId: cash.id, categoryId: food.id }));
  b.txs.push(tx({ type: 'transfer', amount: 60, date: '2026-03-03', accountId: cash.id, toAccountId: card.id }));
  assert.equal(Store.balance(b, cash), 500);
  assert.equal(Store.balance(b, card), 60);
  assert.equal(Store.balance(b, cash, '2026-03-01'), 600);
});

test('transferencia entre monedas usa toAmount', () => {
  const { b, cash } = setup();
  const eur = { id: 'eur', name: 'Euros', type: 'bank', currency: 'EUR', initial: 0 };
  b.accounts.push(eur);
  b.txs.push(tx({ type: 'transfer', amount: 100, toAmount: 92, date: '2026-03-03', accountId: cash.id, toAccountId: 'eur' }));
  assert.equal(Store.balance(b, eur), 92);
  assert.equal(Store.balance(b, cash), 0);
});

test('transferencia antigua entre monedas sin monto recibido no inventa saldo', () => {
  const { b, cash } = setup();
  const eur = { id: 'eur', name: 'Euros', type: 'bank', currency: 'EUR', initial: 0 };
  b.accounts.push(eur);
  b.txs.push(tx({ type: 'transfer', amount: 10, date: '2026-03-03', accountId: cash.id, toAccountId: eur.id }));
  assert.ok(Number.isNaN(Store.balance(b, eur)));
});

test('patrimonio: activos, pasivos y conversión', () => {
  const { b, cash, card, food } = setup();
  b.rates.EUR = 2;
  b.accounts.push({ id: 'eur', name: 'Euros', type: 'bank', currency: 'EUR', initial: 50 });
  b.txs.push(tx({ type: 'expense', amount: 30, date: '2026-03-02', accountId: card.id, categoryId: food.id }));
  const nw = Store.netWorth(b);
  assert.equal(nw.assets, 200); // 100 USD + 50 EUR * 2
  assert.equal(nw.liabilities, 30);
  assert.equal(nw.net, 170);
});

test('totales, categorías y filtros', () => {
  const { b, cash, food, salary } = setup();
  const other = b.categories.find((c) => c.name === 'Ocio');
  b.txs.push(tx({ type: 'income', amount: 1000, date: '2026-04-01', accountId: cash.id, categoryId: salary.id }));
  b.txs.push(tx({ type: 'expense', amount: 30, date: '2026-04-02', accountId: cash.id, categoryId: food.id, tags: ['viaje'] }));
  b.txs.push(tx({ type: 'expense', amount: 70, date: '2026-04-03', accountId: cash.id, categoryId: other.id }));
  const { from, to } = Store.monthRange('2026-04');
  const all = Store.query(b, { from, to });
  assert.deepEqual(Store.totals(b, all), { income: 1000, expense: 100, balance: 900 });
  assert.equal(Store.byCategory(b, all, 'expense')[0].id, other.id);
  assert.equal(Store.query(b, { from, to, tag: 'viaje' }).length, 1);
});

test('serie diaria y mensual', () => {
  const { b, cash, food } = setup();
  b.txs.push(tx({ type: 'expense', amount: 10, date: '2026-04-02', accountId: cash.id, categoryId: food.id }));
  b.txs.push(tx({ type: 'expense', amount: 5, date: '2026-06-10', accountId: cash.id, categoryId: food.id }));
  const daily = Store.series(b, b.txs, 'expense', '2026-04-01', '2026-04-05');
  assert.equal(daily.length, 5);
  assert.equal(daily[1].value, 10);
  const monthly = Store.series(b, b.txs, 'expense', '2026-04-01', '2026-06-30');
  assert.deepEqual(monthly.map((p) => p.value), [10, 0, 5]);
});

test('presupuesto excluye categorías marcadas', () => {
  const { b, cash, food } = setup();
  const loans = b.categories.find((c) => c.name === 'Otros gastos');
  loans.budget = false;
  b.txs.push(tx({ type: 'expense', amount: 20, date: '2026-04-02', accountId: cash.id, categoryId: food.id }));
  b.txs.push(tx({ type: 'expense', amount: 80, date: '2026-04-02', accountId: cash.id, categoryId: loans.id }));
  assert.equal(Store.budgetSpent(b, '2026-04').total, 20);
});

test('rangos de fechas', () => {
  assert.deepEqual(Store.monthRange('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.equal(Store.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(Store.daysBetween('2026-01-01', '2026-01-31'), 30);
});

test('calendario mensual incluye días vacíos, bisiestos y totales por fecha', () => {
  const { b, cash, card, food, salary } = setup();
  b.txs.push(tx({ type: 'income', amount: 80, date: '2024-02-01', accountId: cash.id, categoryId: salary.id }));
  b.txs.push(tx({ type: 'expense', amount: 25, date: '2024-02-01', accountId: cash.id, categoryId: food.id }));
  b.txs.push(tx({ type: 'transfer', amount: 10, date: '2024-02-29', accountId: cash.id, toAccountId: card.id }));
  b.txs.push(tx({ type: 'expense', amount: 7, date: '2024-03-01', accountId: cash.id, categoryId: food.id }));
  const calendar = Store.calendarMonth(b, '2024-02');
  assert.equal(calendar.offset, 3);
  assert.equal(calendar.days.length, 29);
  assert.deepEqual(calendar.days[0], { date: '2024-02-01', count: 2, income: 80, expense: 25, balance: 55 });
  assert.deepEqual(calendar.days[1], { date: '2024-02-02', count: 0, income: 0, expense: 0, balance: 0 });
  assert.deepEqual(calendar.days[28], { date: '2024-02-29', count: 1, income: 0, expense: 0, balance: 0 });
  assert.equal(Store.calendarMonth(b, '2024-09').offset, 6);
});

test('calendario no atribuye conversión si falta tasa histórica', () => {
  const { b, food } = setup();
  b.accounts.push({ id: 'eur', name: 'Euro', type: 'bank', currency: 'EUR', initial: 0 });
  b.txs.push(tx({ type: 'expense', amount: 5, date: '2026-03-10', accountId: 'eur', categoryId: food.id }));
  const day = Store.calendarMonth(b, '2026-03').days[9];
  assert.equal(day.count, 1);
  assert.ok(Number.isNaN(day.expense));
  assert.ok(Number.isNaN(day.balance));
});

test('importar valida la copia de seguridad', () => {
  global.localStorage = { setItem() {}, getItem() { return null; } };
  Store.load();
  assert.ok(Store.importJSON('no es json'));
  assert.ok(Store.importJSON('{"books":[]}'));
  const copy = Store.exportJSON();
  assert.equal(Store.importJSON(copy), null);
});

test('migración a GTQ preserva importes y copia original una sola vez', () => {
  const { b, cash, food } = setup();
  b.rates.EUR = 1.2;
  b.accounts.push({ id: 'eur', name: 'Euro', type: 'bank', currency: 'EUR', initial: 5 });
  b.txs.push(tx({ type: 'expense', amount: 10, date: '2026-03-01', accountId: cash.id, categoryId: food.id }));
  b.txs.push(tx({ type: 'expense', amount: 7, date: '2026-03-02', accountId: 'eur', categoryId: food.id }));
  const original = JSON.stringify({ version: 1, books: [b], activeBook: b.id });
  const storage = new Map([['bolsillo.datos.v1', original]]);
  global.localStorage = { getItem: (k) => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, v) };
  Store.load();
  assert.equal(storage.get('bolsillo.datos.antes-gtq.v1'), original);
  assert.equal(Store.book().currency, 'GTQ');
  assert.equal(Store.book().accounts[0].currency, 'GTQ');
  assert.equal(Store.book().accounts[2].currency, 'EUR');
  assert.equal(Store.book().txs[0].amount, 10);
  assert.equal(Store.book().previousRates.EUR, 1.2);
  assert.equal(Store.hasRate(Store.book(), 'EUR'), false);
  assert.equal(Store.book().txs[1].previousBaseRate, 1.2);
  assert.equal(Store.book().txs[1].rateUnverified, true);
  assert.ok(Number.isNaN(Store.txValue(Store.book(), Store.book().txs[1])));
  Store.setRate(Store.book(), 'EUR', 9, '2026-04-01');
  assert.ok(Number.isNaN(Store.txValue(Store.book(), Store.book().txs[1])));
  const book = Store.book();
  book.txs.push(tx({ type: 'expense', amount: 5, date: '2026-03-03', accountId: cash.id, categoryId: food.id, baseRate: 1 }));
  assert.ok(Number.isNaN(Store.byCategory(book, book.txs, 'expense')[0].value));
  assert.ok(Number.isNaN(Store.budgetSpent(book, '2026-03').byCat[food.id]));
  Store.load();
  assert.equal(storage.get('bolsillo.datos.antes-gtq.v1'), original);
});

test('migración v2 marca tasas extranjeras ambiguas sin perderlas ni cambiar libros nuevos', () => {
  const { b, food } = setup();
  b.currency = 'GTQ';
  b.previousCurrency = 'USD';
  b.previousRates = { EUR: 1.2 };
  b.accounts.push({ id: 'eur', name: 'Euro', type: 'bank', currency: 'EUR', initial: 5 });
  b.txs.push(tx({ type: 'expense', amount: 7, date: '2026-03-02', accountId: 'eur', categoryId: food.id, baseRate: 1.2 }));
  const other = Store.newBook('Otro', 'EUR');
  const original = JSON.stringify({ version: 2, books: [b, other], activeBook: b.id });
  const storage = new Map([['bolsillo.datos.v1', original]]);
  global.localStorage = { getItem: (k) => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, v) };
  Store.load();
  assert.equal(storage.get('bolsillo.datos.antes-tasas.v2'), original);
  assert.equal(Store.book().txs[0].baseRate, 1.2);
  assert.equal(Store.book().txs[0].rateUnverified, true);
  assert.ok(Number.isNaN(Store.txValue(Store.book(), Store.book().txs[0])));
  assert.equal(Store.state.books[1].currency, 'EUR');
  const csv = Store.exportCSV(Store.book());
  const target = { ...Store.book(), txs: [], tags: [] };
  assert.equal(Store.importCSV(target, csv), null);
  assert.equal(target.txs[0].rateUnverified, true);
  assert.equal(target.txs[0].baseRate, 1.2);
});

test('datos inválidos o fallo de copia de migración nunca se sobrescriben', () => {
  const storage = new Map([['bolsillo.datos.v1', '{roto']]);
  global.localStorage = { getItem: (k) => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, v) };
  assert.throws(() => Store.load(), /no son JSON válido/);
  assert.equal(storage.get('bolsillo.datos.v1'), '{roto');
  const { b } = setup();
  const original = JSON.stringify({ version: 1, books: [b], activeBook: b.id });
  storage.set('bolsillo.datos.v1', original);
  global.localStorage.setItem = () => { throw new Error('sin espacio'); };
  assert.throws(() => Store.load(), /sin espacio/);
  assert.equal(storage.get('bolsillo.datos.v1'), original);
});

test('tasas desconocidas no se inventan y los informes conservan tasas', () => {
  const { b, food } = setup();
  const euro = { id: 'eur', name: 'Euro', type: 'bank', currency: 'EUR', initial: 5 };
  b.accounts.push(euro);
  b.txs.push(tx({ type: 'expense', amount: 10, date: '2026-01-01', accountId: euro.id, categoryId: food.id }));
  assert.ok(Number.isNaN(Store.txValue(b, b.txs[0])));
  assert.ok(Number.isNaN(Store.netWorth(b).net));
  Store.setRate(b, 'EUR', 2, '2026-01-02');
  assert.equal(Store.txValue(b, b.txs[0]), 20);
  Store.setRate(b, 'EUR', 3, '2026-02-01');
  assert.equal(Store.txValue(b, b.txs[0]), 20);
  assert.equal(Store.netWorth(b, '2026-01-31').net, 90);
  assert.equal(Store.netWorth(b, '2026-02-01').net, 85);
  Store.setRate(b, 'EUR', null, '2026-03-01');
  assert.equal(Store.netWorth(b, '2026-02-01').net, 85);
  assert.ok(Number.isNaN(Store.netWorth(b, '2026-03-01').net));
});

test('metas reservan sin doble conteo y rechazan retiros o aportes excesivos', () => {
  const { b, cash } = setup();
  const g = { id: 'g', saved: 0, target: 200, accountId: cash.id, history: [] };
  b.goals.push(g);
  assert.equal(Store.goalContribution(b, g, 70, '2026-01-01'), null);
  assert.equal(Store.balance(b, cash), 100);
  assert.equal(Store.netWorth(b).net, 100);
  assert.ok(Store.goalContribution(b, g, 31));
  assert.ok(Store.goalContribution(b, g, -71));
  assert.equal(Store.goalContribution(b, g, -20, '2026-01-02'), null);
  assert.equal(Store.goalSaved(g), 50);
  assert.deepEqual(g.history.map((h) => h.amount), [70, -20]);
});

test('progreso de meta refleja aportes y retiros sin salir del rango visible', () => {
  const goal = { saved: 25, target: 100, history: [{ amount: 40 }, { amount: -15 }] };
  assert.equal(Store.goalProgress(goal), 50);
  goal.history.push({ amount: 100 });
  assert.equal(Store.goalProgress(goal), 100);
  goal.target = 0;
  assert.equal(Store.goalProgress(goal), 0);
});

test('recordatorios mensuales mantienen día y no se duplican antes del vencimiento', () => {
  const { b, cash, food } = setup();
  const r = { type: 'expense', amount: 5, accountId: cash.id, categoryId: food.id, nextDate: '2024-01-31', day: 31, frequency: 'monthly' };
  assert.equal(Store.applyRecurrence(b, r, '2024-01-31'), null);
  assert.equal(r.nextDate, '2024-02-29');
  assert.ok(Store.applyRecurrence(b, r, '2024-01-31'));
  assert.equal(Store.applyRecurrence(b, r, '2024-02-29'), null);
  assert.equal(r.nextDate, '2024-03-31');
  assert.equal(b.txs.length, 2);
});

test('CSV conserva notas y rechaza duplicados sin importación parcial', () => {
  const { b, cash, food } = setup();
  b.txs.push(tx({ type: 'expense', amount: 10, date: '2026-04-02', accountId: cash.id, categoryId: food.id, note: '=hola, "mundo"\nsegunda línea' }));
  const csv = Store.exportCSV(b);
  assert.ok(csv.includes("'=hola"));
  const target = { ...b, txs: [], tags: [] };
  assert.equal(Store.importCSV(target, csv), null);
  assert.equal(target.txs[0].note, b.txs[0].note);
  assert.ok(Store.importCSV(target, csv));
  assert.equal(target.txs.length, 1);
  assert.equal(Store.query(target, { search: 'mundo' }).length, 1);
  assert.equal(Store.query(target, { search: '2026-04' }).length, 1);
  assert.equal(Store.query(target, { search: '10' }).length, 1);
});
