const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../js/calc.js');

test('operaciones básicas y precedencia', () => {
  assert.equal(Calc.evaluate('2+3×4'), 14);
  assert.equal(Calc.evaluate('10−4÷2'), 8);
  assert.equal(Calc.evaluate('12.5+0.25'), 12.75);
  assert.equal(Calc.evaluate('7'), 7);
});
test('expresiones inválidas devuelven null', () => {
  assert.equal(Calc.evaluate(''), null);
  assert.equal(Calc.evaluate('5+'), null);
  assert.equal(Calc.evaluate('×5'), null);
  assert.equal(Calc.evaluate('5÷0'), null);
  assert.equal(Calc.evaluate('alert(1)'), null);
});
test('redondea a 2 decimales', () => {
  assert.equal(Calc.evaluate('10÷3'), 3.33);
});
test('teclado: operadores y puntos', () => {
  assert.equal(Calc.append('5', '+'), '5+');
  assert.equal(Calc.append('5+', '×'), '5×');
  assert.equal(Calc.append('', '+'), '');
  assert.equal(Calc.append('1.5', '.'), '1.5');
  assert.equal(Calc.append('1+', '.'), '1+0.');
  assert.equal(Calc.append('12', '⌫'), '1');
});
