/* Gráficos SVG sin dependencias. */
(function (root) {
  'use strict';

  const PALETTE = ['#F4B83D', '#17806A', '#7B6CF6', '#E0594B', '#2E9BD6', '#E67BB0', '#8AB84A', '#F08A3C', '#5C7C8A', '#B07CE0'];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** segments: [{key, value}]; selected: key resaltada; center: {top, bottom} */
  function donut(segments, selected, center) {
    const R = 70, C = 2 * Math.PI * R;
    const total = segments.reduce((s, x) => s + x.value, 0);
    let offset = 0;
    let rings = `<circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--line)" stroke-width="26"/>`;
    if (total > 0) {
      rings += segments.map((seg, i) => {
        const len = (seg.value / total) * C;
        const dim = selected && selected !== seg.key;
        const el = `<circle cx="100" cy="100" r="${R}" fill="none" stroke="${PALETTE[i % PALETTE.length]}"
          stroke-width="${selected === seg.key ? 34 : 26}" stroke-dasharray="${len} ${C - len}"
          stroke-dashoffset="${-offset}" transform="rotate(-90 100 100)" opacity="${dim ? 0.35 : 1}"/>`;
        offset += len;
        return el;
      }).join('');
    }
    return `<svg class="donut" viewBox="0 0 200 200" role="img" aria-label="Gráfico circular por categoría">
      ${rings}
      <text x="100" y="94" text-anchor="middle" class="donut-top">${esc(center.top || '')}</text>
      <text x="100" y="116" text-anchor="middle" class="donut-bottom">${esc(center.bottom || '')}</text>
    </svg>`;
  }

  /** points: [{label, value}]. opts: {zero: incluir línea base en cero, format: fn, aria} */
  function line(points, opts) {
    opts = opts || {};
    const W = 320, H = 130, P = { l: 8, r: 8, t: 14, b: 22 };
    if (!points.length) return '';
    if (points.some((p) => !Number.isFinite(p.value))) return '<p class="warn">No se puede mostrar la gráfica: falta una tasa de cambio.</p>';
    const vals = points.map((p) => p.value);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (opts.zero) { min = Math.min(min, 0); max = Math.max(max, 0); }
    if (min === max) { max = min + 1; }
    const x = (i) => P.l + (points.length === 1 ? (W - P.l - P.r) / 2 : (i / (points.length - 1)) * (W - P.l - P.r));
    const y = (v) => P.t + (1 - (v - min) / (max - min)) * (H - P.t - P.b);
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
    const area = `${path} L${x(points.length - 1).toFixed(1)} ${H - P.b} L${x(0).toFixed(1)} ${H - P.b} Z`;
    const fmt = opts.format || ((v) => String(v));
    const last = points[points.length - 1];
    const peakIdx = vals.indexOf(Math.max(...vals));
    return `<svg class="line" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.aria || 'Tendencia')}">
      <line x1="${P.l}" x2="${W - P.r}" y1="${H - P.b}" y2="${H - P.b}" stroke="var(--line)"/>
      ${opts.zero || (min < 0 && max > 0) ? `<line x1="${P.l}" x2="${W - P.r}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" stroke-dasharray="3 4"/>` : ''}
      <path d="${area}" fill="var(--accent)" opacity="0.18"/>
      <path d="${path}" fill="none" stroke="var(--accent-strong)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(points.length - 1)}" cy="${y(last.value)}" r="4" fill="var(--accent-strong)"/>
      <text x="${x(peakIdx)}" y="${Math.max(10, y(vals[peakIdx]) - 6)}" text-anchor="${peakIdx > points.length * 0.7 ? 'end' : 'start'}" class="chart-note">${esc(fmt(vals[peakIdx]))}</text>
      <text x="${P.l}" y="${H - 6}" class="chart-axis">${esc(points[0].label)}</text>
      <text x="${W - P.r}" y="${H - 6}" text-anchor="end" class="chart-axis">${esc(last.label)}</text>
    </svg>`;
  }

  const Charts = { PALETTE, donut, line };
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.Charts = Charts;
  if (typeof module !== 'undefined' && module.exports) module.exports = Charts;
})(typeof window !== 'undefined' ? window : globalThis);
