// Single-series line chart of a citywide value over census years, with hover tooltip.
// points: [{ year, v, series }] where v === undefined means "topic not asked", null means "group not listed".
// series 'alt' marks a different question (drawn dashed with open dots, never joined to the main series);
// breakAt draws a labelled rule where the question changed.
import { calm, tween } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';
let last = { key: null, year: null };

export function renderTrend(el, points, { year, format, onPick, key = '', breakAt = null, seriesLabels = {} }) {
  // a new series draws itself in; the same series with a new year glides its marker
  const fresh = key !== last.key;
  const glideFrom = !fresh && last.year !== year ? last.year : null;
  last = { key, year };
  const W = el.clientWidth || 340;
  const H = 150;
  const m = { l: 46, r: 12, t: 10, b: 22 };
  const pts = points.filter((p) => p.v != null && Number.isFinite(p.v));
  el.replaceChildren();
  if (!pts.length) {
    el.innerHTML = '<p class="muted small">No citywide numbers for this group.</p>';
    return;
  }
  const y0 = 1851, y1 = 2021;
  const x = (yr) => m.l + ((yr - y0) / (y1 - y0)) * (W - m.l - m.r);
  const maxV = Math.max(...pts.map((p) => p.v)) * 1.1 || 1;
  const y = (v) => H - m.b - (v / maxV) * (H - m.t - m.b);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('class', 'trend');
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    svg.appendChild(n);
    return n;
  };

  // gridlines + y labels (3 ticks)
  for (const f of [0, 0.5, 1]) {
    const v = (maxV / 1.1) * f;
    add('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'grid' });
    add('text', { x: m.l - 6, y: y(v) + 4, class: 'ylab' }, format(v));
  }
  for (const yr of [1851, 1901, 1951, 2001]) add('text', { x: x(yr), y: H - 6, class: 'xlab' }, yr);

  // where the question changed: a rule between the two series
  if (breakAt) {
    add('line', { x1: x(breakAt.year), x2: x(breakAt.year), y1: m.t, y2: H - m.b, class: 'qbreak' });
    add('text', { x: x(breakAt.year) - 4, y: H - m.b - 4, class: 'qbreak-lab' }, breakAt.label);
  }

  // line segments, broken where the group is missing or the question changes
  let seg = [];
  const flush = () => {
    if (seg.length > 1) add('path', { d: 'M' + seg.map((p) => `${x(p.year)},${y(p.v)}`).join('L'), class: seg[0].series === 'alt' ? 'line alt' : 'line' });
    seg = [];
  };
  for (const p of points) {
    if (p.v === undefined) continue; // topic not asked: skip, keep line going
    if (p.v === null || !Number.isFinite(p.v)) flush();
    else {
      if (seg.length && seg[0].series !== p.series) flush();
      seg.push(p);
    }
  }
  flush();

  // current-year marker
  const cur = add('line', { x1: x(year), x2: x(year), y1: m.t, y2: H - m.b, class: 'cur' });
  let on = null;
  for (const p of pts) {
    const c = add('circle', { cx: x(p.year), cy: y(p.v), r: p.year === year ? 5 : 3, class: (p.year === year ? 'dot on' : 'dot') + (p.series === 'alt' ? ' alt' : '') });
    if (p.year === year) on = c;
  }
  if (!calm() && fresh) {
    for (const path of svg.querySelectorAll('.line.alt')) path.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 300, fill: 'backwards' });
    for (const path of svg.querySelectorAll('.line:not(.alt)')) {
      const len = path.getTotalLength();
      path.animate([{ strokeDasharray: `${len}`, strokeDashoffset: `${len}` }, { strokeDasharray: `${len}`, strokeDashoffset: '0' }],
        { duration: 700, easing: 'cubic-bezier(0.3, 0.6, 0.2, 1)' });
    }
    svg.querySelectorAll('.dot:not(.hover)').forEach((d, i, all) => d.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: 200, delay: 250 + (450 * i) / all.length, fill: 'backwards' }));
  } else if (glideFrom != null) {
    const from = pts.find((p) => p.year === glideFrom);
    tween(x(glideFrom), x(year), 320, (v) => { cur.setAttribute('x1', v); cur.setAttribute('x2', v); });
    if (on && from) {
      const [fx, fy] = [x(from.year), y(from.v)];
      const [tx, ty] = [+on.getAttribute('cx'), +on.getAttribute('cy')];
      tween(0, 1, 320, (t) => { on.setAttribute('cx', fx + (tx - fx) * t); on.setAttribute('cy', fy + (ty - fy) * t); });
    }
  }

  // hover layer
  const tip = document.createElement('div');
  tip.className = 'trend-tip';
  tip.hidden = true;
  const hover = add('circle', { r: 6, class: 'dot hover', visibility: 'hidden' });
  const overlay = add('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H - m.b, fill: 'transparent' });
  const nearest = (evt) => {
    const r = svg.getBoundingClientRect();
    const mx = evt.clientX - r.left;
    return pts.reduce((a, b) => (Math.abs(x(b.year) - mx) < Math.abs(x(a.year) - mx) ? b : a));
  };
  overlay.addEventListener('mousemove', (evt) => {
    const p = nearest(evt);
    hover.setAttribute('cx', x(p.year));
    hover.setAttribute('cy', y(p.v));
    hover.setAttribute('visibility', 'visible');
    tip.hidden = false;
    const sl = seriesLabels[p.series || 'main'];
    tip.innerHTML = `<b>${p.year}</b> ${format(p.v)}${sl ? `<br><span class="muted">${sl}</span>` : ''}`;
    tip.style.left = `${Math.min(x(p.year) + 8, W - 90)}px`;
    tip.style.top = `${y(p.v) - 30}px`;
    overlay.style.cursor = 'pointer';
  });
  overlay.addEventListener('mouseleave', () => {
    hover.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
  overlay.addEventListener('click', (evt) => onPick(nearest(evt).year));

  el.appendChild(svg);
  el.appendChild(tip);
}
