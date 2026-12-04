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

test('importar valida la copia de seguridad', () => {
  global.localStorage = { setItem() {}, getItem() { return null; } };
  Store.load();
  assert.ok(Store.importJSON('no es json'));
  assert.ok(Store.importJSON('{"books":[]}'));
  const copy = Store.exportJSON();
  assert.equal(Store.importJSON(copy), null);
});
