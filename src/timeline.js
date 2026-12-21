// The year rail, after the reference app: every census on a true time scale, past years filled in,
// the current one in red. Faint ticks above the rail show how many areas each census covers.
import { tween } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';

let last = null;
let observer = null;
let more = null;
let centred = null;
let drawnYear = null;
let stopLine = () => {};

// when the rail scrolls (on phones), fade the cut edge and offer a jump to the far end
function edges(el) {
  const max = el.scrollWidth - el.clientWidth;
  const left = el.scrollLeft > 4, right = max > 4 && el.scrollLeft < max - 4;
  el.classList.toggle('more-l', left);
  el.classList.toggle('more-r', right);
  if (more) {
    // no room taken when the rail fits; when it scrolls, keep the room so hiding the cue can't resize the rail
    more.hidden = max <= 4;
    more.style.visibility = right ? 'visible' : 'hidden';
  }
}

export function renderTimeline(el, items, current, onPick) {
  last = { el, items, current, onPick };
  if (!observer) {
    observer = new ResizeObserver(() => last && draw(last));
    observer.observe(el);
    el.addEventListener('scroll', () => edges(el), { passive: true });
    more = document.createElement('button');
    more.type = 'button';
    more.className = 'tl-more';
    more.tabIndex = -1;
    more.setAttribute('aria-hidden', 'true');
    more.textContent = '2021 →';
    more.addEventListener('click', () => el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' }));
    el.after(more);
  }
  draw(last);
}

function draw({ el, items, current, onPick }) {
  // on phones the rail is drawn 760 px wide and scrolls sideways, so tract-era years (five years apart) stay tappable
  const cw = el.clientWidth || 600;
  const W = cw < 600 ? 760 : cw;
  const H = 70;
  const padL = 18, padR = 22, axis = 38;
  const y0 = 1851, y1 = 2021;
  const x = (y) => padL + ((y - y0) / (y1 - y0)) * (W - padL - padR);
  const maxU = Math.max(...items.map((d) => d.units));
  const tick = (u) => 2 + Math.sqrt(u / maxU) * 20;

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  const add = (parent, tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    parent.appendChild(n);
    return n;
  };

  add(svg, 'line', { x1: x(y0), x2: x(y1), y1: axis, y2: axis, class: 'axis' });
  // the inked "done" line runs on to the new year (only when the year changes, not on a resize)
  const moved = drawnYear != null && drawnYear !== current;
  const done = add(svg, 'line', { x1: x(y0), x2: x(moved ? drawnYear : current), y1: axis, y2: axis, class: 'done' });
  stopLine();
  stopLine = moved ? tween(x(drawnYear), x(current), 320, (v) => done.setAttribute('x2', v)) : () => {};
  add(svg, 'text', { x: x(1951) - 4, y: 9, class: 'era' }, 'Census tracts');

  // year labels: the current one, plus every 20 years where they do not crowd it
  const labelYears = items.map((d) => d.year).filter((y) => y === current || ((y - y0) % 40 === 0 && Math.abs(x(y) - x(current)) > 34));
  if (!labelYears.includes(y1) && Math.abs(x(y1) - x(current)) > 34) labelYears.push(y1);
  // on narrow screens drop any label that would crowd the one after it (keeping the current year and 2021)
  labelYears.sort((a, b) => a - b);
  for (let i = labelYears.length - 2; i >= 0; i--) {
    const y = labelYears[i];
    if (y !== current && x(labelYears[i + 1]) - x(y) < 34) labelYears.splice(i, 1);
  }

  for (const d of items) {
    const g = add(svg, 'g', {
      class: `yr${d.year === current ? ' now' : d.year < current ? ' past' : ''}${d.available ? '' : ' off'}`,
    });
    const cx = x(d.year);
    // each year's hit area reaches halfway to its neighbours, so the whole rail is clickable
    const i = items.indexOf(d);
    const left = i > 0 ? (x(items[i - 1].year) + cx) / 2 : cx - 14;
    const right = i < items.length - 1 ? (x(items[i + 1].year) + cx) / 2 : cx + 14;
    add(g, 'rect', { x: left, y: 0, width: right - left, height: H, class: 'hit' });
    add(g, 'line', { x1: cx, x2: cx, y1: axis - 7, y2: axis - 7 - tick(d.units), class: 'count' });
    add(g, 'circle', { cx, cy: axis, r: d.year === current ? 6 : 4.2, class: `tick${d.year === current && moved ? ' pop' : ''}` });
    if (labelYears.includes(d.year)) add(g, 'text', { x: cx, y: axis + 24, class: 'yl' }, d.year);
    add(g, 'title', {}, `${d.year}: ${d.units} areas${d.available ? '' : ' (no data for this topic)'}`);
    if (d.available) g.addEventListener('click', () => onPick(d.year));
  }
  el.replaceChildren(svg);
  // the rail is a slider: say where it is, and keep the current year in view when it scrolls
  const cur = items.find((d) => d.year === current);
  el.setAttribute('aria-valuemin', y0);
  el.setAttribute('aria-valuemax', y1);
  el.setAttribute('aria-valuenow', current);
  el.setAttribute('aria-valuetext', cur ? `${current}: ${cur.units} areas${cur.available ? '' : ', no data for this topic'}` : String(current));
  // recentre only when the year changes, so a reader's own scroll survives a redraw
  if (el.scrollWidth > el.clientWidth && centred !== current) el.scrollLeft = x(current) - el.clientWidth / 2;
  centred = current;
  drawnYear = current;
  edges(el);
}
