/* Calculadora de montos: suma, resta, multiplicación y división sin usar eval. */
(function (root) {
  'use strict';

  const OPS = '+−×÷';

  /** Evalúa una expresión como "12.5+3×2". Devuelve un número (2 decimales) o null si es inválida. */
  function evaluate(input) {
    if (typeof input !== 'string') return null;
    const s = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
    if (!s) return null;
    const tokens = s.match(/\d+\.?\d*|\.\d+|[+\-*/]/g);
    if (!tokens || tokens.join('') !== s) return null;

    let i = 0;
    let bad = false;

    function factor() {
      const t = tokens[i++];
      if (t === '-') return -factor();
      if (t === '+') return factor();
      if (t === undefined || t === '*' || t === '/') { bad = true; return 0; }
      return parseFloat(t);
    }
    function term() {
      let v = factor();
      while (tokens[i] === '*' || tokens[i] === '/') {
        const op = tokens[i++];
        const r = factor();
        if (op === '*') v *= r;
        else if (r === 0) { bad = true; return 0; }
        else v /= r;
      }
      return v;
    }
    function expr() {
      let v = term();
      while (tokens[i] === '+' || tokens[i] === '-') {
        const op = tokens[i++];
        const r = term();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }

    const v = expr();
    if (bad || i !== tokens.length || !isFinite(v)) return null;
    return Math.round((v + Number.EPSILON) * 100) / 100;
  }

  /** Aplica una tecla del teclado numérico a la expresión actual. */
  function append(expr, key) {
    if (key === '⌫') return expr.slice(0, -1);
    if (key === 'C') return '';
    if (OPS.includes(key)) {
      if (!expr) return expr;
      const last = expr.slice(-1);
      if (OPS.includes(last)) return expr.slice(0, -1) + key;
      return expr + key;
    }
    if (key === '.') {
      const current = expr.split(/[+−×÷]/).pop();
      if (current.includes('.')) return expr;
      return expr + (current === '' ? '0.' : '.');
    }
    if (/^\d$/.test(key)) return expr.length >= 16 ? expr : expr + key;
    return expr;
  }

  const Calc = { evaluate, append, OPS };
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.Calc = Calc;
  if (typeof module !== 'undefined' && module.exports) module.exports = Calc;
})(typeof window !== 'undefined' ? window : globalThis);
