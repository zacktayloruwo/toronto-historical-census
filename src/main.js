import '@fontsource-variable/oswald/wght.css';
import '@fontsource-variable/source-serif-4/wght.css';
import '@fontsource-variable/source-serif-4/wght-italic.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { initDB, q } from './db.js';
import { KIND_ORDER, KIND_INFO, UNIT_TYPE_LABELS, UNIT_TYPE_PLURALS, DATA_FLAGS, shareBase, TOPICS, YEAR_NOTES, STORIES } from './config.js';
import { renderTimeline } from './timeline.js';
import { createMap, C, RAMP } from './map.js';
import { renderTrend } from './trend.js';
import { calm, tween, replay } from './motion.js';
import { fmtNum, fmtPct, fmtMoney, escapeHtml } from './format.js';

const DATA = import.meta.env.BASE_URL + 'data/';

const $ = (id) => document.getElementById(id);
const topicById = Object.fromEntries(TOPICS.map((t) => [t.id, t]));

const state = {
  year: 1851,
  mode: 'map', // 'map' | 'people'
  kind: null, // preferred geography kind; null = finest available
  topic: 'population',
  cat: null, // { theme, t_name } for the chosen group
  metric: 'pct', // 'pct' | 'pct_city' | 'density' | 'count' | 'value'
  selected: null,
  story: null,
  storyStep: 0,
};

let meta, YEARS, mapApi;
const geoCache = new Map();
let currentSet = null;
let currentValues = new Map();
let renderToken = 0;
let lastHash = '';

// ---------- helpers ----------
const flagged = (theme, year) => (DATA_FLAGS[theme] || []).includes(+year);
const setsFor = (year) => meta.years[year] || [];

function topicThemesIn(set, topic) {
  return topic.themes.filter((th) => set.themes.includes(th) && !flagged(th, set.id.slice(8, 12)));
}

/** Choose the geography set for the year, honouring the user's preferred kind. */
function chooseSet(year) {
  let sets = setsFor(year);
  if (state.mode === 'people') {
    const t = topicById[state.topic];
    sets = sets.filter((s) => topicThemesIn(s, t).length);
  }
  if (!sets.length) return null;
  const rank = (s) => KIND_ORDER.indexOf(s.kind);
  sets = [...sets].sort((a, b) => rank(a) - rank(b));
  return sets.find((s) => s.kind === state.kind) || sets[0];
}

function finestSet(year) {
  const sets = [...setsFor(year)].sort((a, b) => b.units - a.units);
  return sets[0];
}

/** One set per year used for citywide numbers (avoids double counting). */
function citySetFor(year, themes) {
  const pref = ['ct', 'municipalities', 'subunit', 'fed'];
  const sets = setsFor(year).filter((s) => !themes || themes.some((th) => s.themes.includes(th) && !flagged(th, year)));
  return sets.sort((a, b) => pref.indexOf(a.kind) - pref.indexOf(b.kind))[0];
}

async function loadGeo(id) {
  if (!geoCache.has(id)) {
    geoCache.set(id, fetch(`${DATA}boundaries/${id}.geojson`).then((r) => r.json()));
  }
  return geoCache.get(id);
}

function prevYear(year) {
  const i = YEARS.indexOf(+year);
  return i > 0 ? YEARS[i - 1] : null;
}

// ---------- URL hash ----------
function writeHash() {
  if (state.story) return;
  const p = new URLSearchParams({ year: state.year, mode: state.mode });
  if (state.mode === 'people') {
    p.set('topic', state.topic);
    if (state.cat) p.set('group', state.cat.t_name);
    p.set('show', state.metric);
  }
  if (state.kind) p.set('areas', state.kind);
  lastHash = p.toString();
  history.replaceState(null, '', '#' + lastHash);
}

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('year') && YEARS.includes(+p.get('year'))) state.year = +p.get('year');
  state.mode = p.get('mode') === 'people' ? 'people' : 'map';
  if (topicById[p.get('topic')]) state.topic = p.get('topic');
  if (p.get('group')) state.cat = { t_name: p.get('group') };
  if (p.get('show')) state.metric = p.get('show');
  if (KIND_INFO[p.get('areas')]) state.kind = p.get('areas');
}

// ---------- map ----------
async function initMap() {
  mapApi = await createMap($('map'), DATA, {
    onHover: (f, pt) => showTooltip(pt, f),
    onLeave: () => { $('tooltip').hidden = true; },
    onClick: (id) => selectUnit(id),
  });
}

function displayName(set, props) {
  return set.kind === 'ct' ? `Census tract ${props.geosid.slice(3)}` : props.geoname;
}

function valueText(v) {
  if (v == null || Number.isNaN(v)) return 'no data';
  switch (state.metric) {
    case 'density': return `${fmtNum(v)} people / km²`;
    case 'count': return `${fmtNum(v)} people`;
    case 'value': return fmtMoney(v);
    default: return fmtPct(v);
  }
}

function showTooltip(pt, f) {
  const tip = $('tooltip');
  const name = displayName(currentSet, f.properties);
  let html = `<strong>${escapeHtml(name)}</strong>`;
  if (state.mode === 'people') {
    html += `<br>${escapeHtml(metricLabel())}: <b>${valueText(currentValues.get(f.id))}</b>`;
  } else {
    const ut = meta.unittypes[currentSet.id]?.[f.id];
    html += `<br><span class="muted">${UNIT_TYPE_LABELS[ut] || 'census tract'} · ${fmtNum(f.properties.area_km2, 1)} km²</span>`;
  }
  tip.innerHTML = html;
  tip.hidden = false;
  const r = $('map').getBoundingClientRect();
  const x = Math.min(pt.x + 14, r.width - tip.offsetWidth - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${pt.y + 14}px`;
}

function selectUnit(id) {
  state.selected = id;
  mapApi.select(id);
  renderUnitCard();
}

// ---------- rendering ----------
let lastMode = null;
const factCancels = [];
async function render() {
  const token = ++renderToken;
  // a topic without data this year moves to the nearest year that has it
  if (!hasData(state.year)) {
    const ok = YEARS.filter(hasData);
    if (ok.length) state.year = ok.reduce((a, b) => (Math.abs(b - state.year) < Math.abs(a - state.year) ? b : a));
  }
  const year = state.year;
  const set = chooseSet(year);

  renderTabs();
  renderTopicButtons();
  const yb = $('year-big');
  const shownYear = +yb.textContent;
  if (shownYear !== year) {
    yb.textContent = year;
    yb.classList.remove('yr-fwd', 'yr-back');
    if (shownYear) replay(yb, year > shownYear ? 'yr-fwd' : 'yr-back');
  }
  renderTimelineNow();

  const showPeople = state.mode === 'people';
  $('map-mode').hidden = showPeople;
  $('people-mode').hidden = !showPeople;
  if (lastMode && lastMode !== state.mode) replay($(showPeople ? 'people-mode' : 'map-mode'), 'fade-in');
  lastMode = state.mode;
  $('terms-note').hidden = !showPeople;

  if (!set) {
    // Topic not available this year
    currentSet = null;
    await mapApi.freeze();
    mapApi.clearUnits();
    $('kind-pills').hidden = true;
    $('year-facts').innerHTML = '';
    const t = topicById[state.topic];
    const reasons = t.themes.some((th) => flagged(th, year))
      ? 'This year’s numbers for this topic are being double-checked, so they are hidden for now.'
      : 'This question was not asked (or not published) in this census year.';
    showUnavailable(`<strong>No ${t.label.toLowerCase()} data for ${year}.</strong> ${reasons} Pick a highlighted year on the timeline.`);
    renderLegend(null);
    mapApi.thaw();
    await renderTrendNow();
    selectUnit(null);
    writeHash();
    return;
  }
  showUnavailable(null);

  // the set, the city's outline that year, municipal outlines (tracts), and that year's shoreline
  // (electoral districts reach beyond the city, so they borrow the same year's municipal shoreline)
  const shoreSet = set.kind === 'fed' ? `toronto_${year}_municipalities` : set.id;
  const [geo, cityGeo, munisGeo, shoreGeo] = await Promise.all([
    loadGeo(set.id),
    set.kind !== 'fed' && year < 1998 ? loadGeo(`${set.id}_city`) : null,
    set.kind === 'ct' ? loadGeo(`${set.id}_munis`) : null,
    loadGeo(`${shoreSet}_shore`).catch(() => null),
  ]);
  if (token !== renderToken) return;
  if (currentSet?.id !== set.id) state.selected = null;
  currentSet = set;
  await mapApi.freeze();
  if (token !== renderToken) return;
  await mapApi.showSet({ set, geo, year, mode: state.mode, cityGeo, munisGeo, shoreGeo });
  renderKindPills(year, set);
  renderYearFacts(year, set);

  if (state.mode === 'map') {
    renderMapMode(year, set);
  } else {
    await renderPeopleMode(year, set, geo, token);
  }
  if (token !== renderToken) return;
  mapApi.thaw();
  renderUnitCard();
  writeHash();
}

function renderTabs() {
  for (const b of document.querySelectorAll('.mode-tabs button')) {
    b.setAttribute('aria-selected', b.dataset.mode === state.mode);
  }
}

function showUnavailable(html) {
  const el = $('topic-unavailable');
  el.hidden = !html;
  el.innerHTML = html || '';
  $('topic-controls').hidden = !!html;
}

/** Pill buttons to switch between the kinds of area published this year (only when there is a choice). */
function renderKindPills(year, set) {
  let sets = setsFor(year);
  if (state.mode === 'people') sets = sets.filter((s) => topicThemesIn(s, topicById[state.topic]).length);
  sets = [...sets].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const el = $('kind-pills');
  el.hidden = sets.length < 2;
  el.innerHTML = sets.length < 2 ? '' : sets
    .map((s) => `<button type="button" class="pill${s.id === set.id ? ' on' : ''}" data-kind="${s.kind}" aria-pressed="${s.id === set.id}" title="${escapeHtml(KIND_INFO[s.kind].blurb)}">${KIND_INFO[s.kind].label} <span class="n">${s.units}</span></button>`)
    .join('');
}

function renderYearFacts(year, set) {
  const cs = citySetFor(year, ['Population']);
  const pop = cs?.pop;
  const el = $('year-facts');
  // the counts run from their old values to the new ones
  // start from the number on screen, so an interrupted count carries on from where it is
  const old = [...el.querySelectorAll('.fact-num')].map((n) => +n.textContent.replace(/[^\d.]/g, ''));
  el.innerHTML = `
    <div><span class="fact-num" data-v="${pop ?? ''}">${fmtNum(pop)}</span><span class="fact-lbl">people</span></div>
    <div><span class="fact-num" data-v="${set.units}">${set.units}</span><span class="fact-lbl">${KIND_INFO[set.kind].label.toLowerCase()}</span></div>`;
  factCancels.splice(0).forEach((c) => c());
  el.querySelectorAll('.fact-num').forEach((n, i) => {
    const to = +n.dataset.v;
    if (!n.dataset.v || !old[i] || !Number.isFinite(to) || calm()) return;
    n.textContent = fmtNum(old[i]);
    factCancels.push(tween(old[i], to, 450, (v) => { n.textContent = fmtNum(Math.round(v)); }));
  });
}

function renderMapMode(year, set) {
  mapApi.paintGeography(set, year);
  $('year-note').textContent = YEAR_NOTES[year] || '';

  const types = meta.unittypes[set.id];
  let html = '';
  if (types) {
    const counts = {};
    for (const t of Object.values(types)) counts[t] = (counts[t] || 0) + 1;
    html = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([t, n]) => `<li><b>${n}</b> ${escapeHtml(n > 1 ? UNIT_TYPE_PLURALS[t] || t : UNIT_TYPE_LABELS[t] || t)}</li>`)
      .join('');
    html = `<ul class="type-list">${html}</ul>`;
  }
  const py = prevYear(year);
  if (py) {
    const prev = finestSet(py).units;
    const now = finestSet(year).units;
    const d = now - prev;
    html += `<p class="small">Most detailed areas: <b>${now}</b> in ${year}, ${d === 0 ? 'the same as' : d > 0 ? `<b>${d} more</b> than` : `<b>${-d} fewer</b> than`} in ${py}.</p>`;
  }
  $('unit-breakdown').innerHTML = html;
  renderLegend({ type: 'map', set });
}

// ----- people mode -----
async function categoriesFor(set, topic) {
  const themes = topicThemesIn(set, topic);
  const ph = themes.map(() => '?').join(',');
  if (topic.special === 'income') {
    return q(
      `SELECT theme, t_name, t_code, t_denom, t_level, var, val, pct FROM cw
       WHERE b = ? AND theme IN (${ph}) AND t_level = -1
         AND t_name NOT LIKE '%(%' AND t_name NOT LIKE '%Error%' ORDER BY theme, t_name`,
      set.id, ...themes,
    );
  }
  // only the first available theme for this year (e.g. single vs multiple response)
  return q(
    `SELECT theme, t_name, t_code, t_denom, t_level, var, val, pct FROM cw
     WHERE b = ? AND theme = ? AND t_level >= 1 ORDER BY val DESC`,
    set.id, themes[0],
  );
}

function incomeLabel(c) {
  const who = c.theme.includes('Households') ? 'Household income' : c.theme.includes('Employment') ? 'Employment income (people)' : 'Total income (people)';
  return `${who} – ${c.t_name.toLowerCase()}`;
}

/** Order categories as a tree (children after their parent), largest first. */
function treeOrder(cats) {
  const byParent = new Map();
  const codes = new Set(cats.map((c) => c.t_code));
  for (const c of cats) {
    const parent = codes.has(c.t_denom) ? c.t_denom : '__root';
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(c);
  }
  const out = [];
  const walk = (key, depth) => {
    for (const c of (byParent.get(key) || []).sort((a, b) => (b.val ?? 0) - (a.val ?? 0))) {
      out.push({ ...c, depth });
      walk(c.t_code, depth + 1);
    }
  };
  walk('__root', 0);
  return out;
}

function pickCategory(cats, topic) {
  const key = (c) => (topic.special === 'income' ? `${c.theme}|${c.t_name}` : c.t_name);
  if (state.cat) {
    const want = topic.special === 'income' ? `${state.cat.theme}|${state.cat.t_name}` : state.cat.t_name;
    const hit = cats.find((c) => key(c) === want);
    if (hit) return hit;
    if (topic.special === 'income') {
      const same = cats.find((c) => c.t_name === state.cat.t_name);
      if (same) return same;
    }
  }
  for (const p of topic.pick || []) {
    const hit = cats.find((c) => c.t_name === p);
    if (hit) return hit;
  }
  const skip = /total|not a visible|non-indigenous|none|not given|not stated|unspecified|other/i;
  return cats.find((c) => c.depth === 0 && !skip.test(c.t_name)) || cats[0];
}

/** How the census built a group in this year, if it was added up from parts. */
function groupParts(theme, name, year) {
  return meta.groupParts?.[theme]?.[name]?.[year] || null;
}

/** Notes for groups whose meaning shifts between censuses. */
function renderCatNote(cat, year, parts) {
  const el = $('cat-note');
  const lines = [];
  const resid = meta.groupNotes?.[cat.theme]?.[cat.t_name];
  if (resid?.note) lines.push(escapeHtml(resid.note));
  if (parts) lines.push(`In ${year} the census did not report this group as one number, so it is added up from: ${escapeHtml(parts.split(' + ').join(', ').replace(/\.$/, ''))}.`);
  el.innerHTML = lines.join('<br>');
  el.hidden = !lines.length;
}

function metricLabel() {
  const t = topicById[state.topic];
  const g = state.cat?.t_name || '';
  switch (state.metric) {
    case 'density': return 'People per km²';
    case 'count': return 'Number of people';
    case 'value': return t.special === 'income' ? incomeLabel(state.cat) : g;
    case 'pct_city': return `Share of the city’s ${g} population living here`;
    default: return `${g} as % of ${shareBase(state.cat?.theme || '', +state.year)} in the area`;
  }
}

async function renderPeopleMode(year, set, geo, token) {
  const topic = topicById[state.topic];
  $('topic-intro').textContent = topic.intro;

  // metric choices
  let metrics;
  if (topic.special === 'population') metrics = [['density', 'People per km²'], ['count', 'Number of people']];
  else if (topic.special === 'income') metrics = [['value', 'Dollars']];
  else metrics = [['pct', '% of the area'], ['pct_city', '% of the city’s group']];
  if (!metrics.some(([m]) => m === state.metric)) state.metric = metrics[0][0];
  $('metric-toggle').innerHTML = metrics.length > 1
    ? `<span class="field-lbl">Colour the map by</span>` + metrics.map(([m, l]) => `<button type="button" class="seg${m === state.metric ? ' on' : ''}" data-metric="${m}" aria-pressed="${m === state.metric}">${l}</button>`).join('')
    : '';

  let rows;
  if (topic.special === 'population') {
    $('cat-field').hidden = true;
    $('cat-original').textContent = '';
    $('cat-note').hidden = true;
    state.cat = { theme: 'Population', t_name: 'Population' };
    rows = await q(`SELECT geosid, val FROM census WHERE b = ? AND theme = 'Population' AND t_level = 0`, set.id);
    const area = new Map(geo.features.map((f) => [f.properties.geosid, f.properties.area_km2]));
    rows = rows.map((r) => ({ geosid: r.geosid, v: state.metric === 'density' ? (area.get(r.geosid) ? r.val / area.get(r.geosid) : null) : r.val }));
  } else {
    $('cat-field').hidden = false;
    const cats = treeOrder(await categoriesFor(set, topic));
    if (token !== renderToken) return;
    if (!cats.length) { showUnavailable('No groups available.'); return; }
    const cat = pickCategory(cats, topic);
    state.cat = { theme: cat.theme, t_name: cat.t_name };
    const label = (c) => (topic.special === 'income' ? incomeLabel(c) : c.t_name);
    $('cat-select').innerHTML = cats
      .map((c, i) => {
        const share = topic.special === 'income' || c.pct == null ? '' : ` (${fmtPct(c.pct)})`;
        return `<option value="${i}"${c === cat ? ' selected' : ''}>${' '.repeat(c.depth)}${escapeHtml(label(c))}${share}</option>`;
      })
      .join('');
    $('cat-select').onchange = (e) => {
      const c = cats[+e.target.value];
      state.cat = { theme: c.theme, t_name: c.t_name };
      exitStoryIfActive();
      render();
    };
    const parts = groupParts(cat.theme, cat.t_name, year);
    $('cat-original').innerHTML = !parts && cat.var && cat.var.toLowerCase() !== cat.t_name.toLowerCase() && year <= 1951
      ? `In the original ${year} census table this was written as “<em>${escapeHtml(cat.var)}</em>”.`
      : '';
    renderCatNote(cat, year, parts);
    const col = state.metric === 'pct_city' ? 'pct_city' : state.metric === 'value' ? 'val' : 'pct';
    rows = await q(
      `SELECT geosid, ${col} AS v FROM census WHERE b = ? AND theme = ? AND t_name = ? AND t_code = ?`,
      set.id, cat.theme, cat.t_name, cat.t_code,
    );
  }
  if (token !== renderToken) return;

  currentValues = new Map(rows.map((r) => [r.geosid, r.v]));
  const vals = [...currentValues.values()].filter((v) => v != null && Number.isFinite(v)).sort((a, b) => a - b);
  const stops = quantileStops(vals);
  mapApi.paintChoropleth(currentValues, stops);
  renderLegend({ type: 'scale', set, stops, hasNoData: vals.length < geo.features.length });
  await renderTrendNow();
}

function quantileStops(vals) {
  if (!vals.length) return [];
  const qs = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const raw = qs.map((p) => vals[Math.min(vals.length - 1, Math.round(p * (vals.length - 1)))]);
  const out = [];
  for (const v of raw) if (!out.length || v > out[out.length - 1]) out.push(v);
  return out;
}

/** Legend items for the lines and washes that sit under or over the data. */
function contextItems(set) {
  const y = state.year;
  const items = [];
  if (y >= 1954 && y < 1998) items.push(['pencil', 'Boundary of Metro Toronto']);
  else if (y < 1998) items.push(['limit', 'Today’s city limits']);
  else items.push(['edge', 'City limits']);
  if (set && set.kind === 'ct' && y >= 1998) items.push(['former', 'Former municipalities (before 1998)']);
  if (set && set.kind !== 'fed' && y < 1998 && state.mode === 'people') items.push(['line', `City of Toronto, ${y}`]);
  return items;
}

function swatch([kind, label]) {
  const style = kind.startsWith('#') || kind.startsWith('rgba') ? ` style="background:${kind}"` : '';
  const cls = style ? 'fill' : kind;
  return `<span class="lg-item"><i class="sw ${cls}"${style}></i>${escapeHtml(label)}</span>`;
}

function renderLegend(spec) {
  const el = $('legend');
  const set = spec?.set || currentSet;
  if (!spec) { el.innerHTML = contextItems(null).map(swatch).join(''); return; }
  if (spec.type === 'map') {
    const y = state.year;
    const items = [];
    if (set.kind === 'fed') items.push([C.fed, 'Federal electoral district']);
    else if (y >= 1998) items.push([C.amalg, 'City of Toronto, amalgamated']);
    else {
      items.push([C.city, `City of Toronto in ${y}`]);
      items.push([C.other, 'Other towns, villages & townships']);
    }
    items.push(...contextItems(set));
    el.innerHTML = `<span class="lg-h">${y} census areas</span>` + items.map(swatch).join('');
    return;
  }
  const { stops, hasNoData } = spec;
  const fmt = (v) => (state.metric === 'density' || state.metric === 'count' ? fmtNum(v) : state.metric === 'value' ? fmtMoney(v) : fmtPct(v));
  const grad = `linear-gradient(to right, ${RAMP.join(',')})`;
  el.innerHTML = `<span class="lg-h">${escapeHtml(metricLabel())}</span>
    <span class="lg-ramp"><i class="lg-bar" style="background:${grad}"></i>
    <span class="lg-scale"><span>${stops.length ? fmt(stops[0]) : ''}</span><span>${stops.length > 2 ? fmt(stops[Math.floor(stops.length / 2)]) : ''}</span><span>${stops.length ? fmt(stops[stops.length - 1]) : ''}</span></span></span>
    ${hasNoData ? swatch([C.nodata, 'No data']) : ''}
    ${contextItems(set).map(swatch).join('')}
    <span class="lg-note">Colours re-scale each year</span>`;
}

// ----- trend chart -----
async function renderTrendNow() {
  const topic = topicById[state.topic];
  const el = $('trend-chart');
  if (state.mode !== 'people') return;
  let points = [];
  let fmt = fmtPct;
  let title = 'Across the whole city, over time';
  let note = '';
  if (topic.special === 'population') {
    points = YEARS.map((y) => ({ year: y, v: citySetFor(y, ['Population'])?.pop ?? null }));
    fmt = fmtNum;
    title = 'Total population over time';
    note = 'Population of the area that is now the City of Toronto.';
  } else if (topic.special === 'income') {
    el.innerHTML = '';
    $('chart-title').textContent = 'Across the whole city, over time';
    $('chart-note').textContent = 'Incomes are in dollars of the day, so they can’t be compared across years without adjusting for inflation.';
    return;
  } else if (state.cat) {
    // Ethnic origin: both questions are plotted, one-answer counts to 1991 and
    // all-answer counts from 1996, as two series that are never joined.
    const originTrend = topic.id === 'origin';
    const trendThemes = originTrend
      ? ['Ethnic origin (Single Response)', 'Ethnic origin (Multiple Response)']
      : state.cat.theme && topic.themes.includes(state.cat.theme) ? [state.cat.theme] : topic.themes;
    const rows = await q(
      `SELECT yr, b, theme, pct FROM cw WHERE t_name = ? AND t_level >= 1 AND theme IN (${trendThemes.map(() => '?').join(',')})`,
      state.cat.t_name, ...trendThemes,
    );
    const asked = new Set();
    points = YEARS.map((y) => {
      const cs = citySetFor(y, trendThemes);
      if (!cs) return { year: y, v: undefined };
      asked.add(y);
      const r = rows.find((r) => r.yr === y && r.b === cs.id && !flagged(r.theme, y));
      const series = originTrend && cs.themes.includes('Ethnic origin (Multiple Response)') ? 'alt' : 'main';
      return { year: y, v: r ? r.pct : null, series, base: r?.pct != null ? shareBase(r.theme, y) : null };
    });
    const base = shareBase(state.cat.theme, +state.year);
    title = `${state.cat.t_name}: share of ${base === 'everyone' ? 'the whole city' : `${base}, citywide`}`;
    const missing = points.filter((p) => p.v === null).map((p) => p.year);
    note = missing.length
      ? `Breaks in the line: “${state.cat.t_name}” wasn’t a listed group in ${missing.length} census${missing.length > 1 ? 'es' : ''} that asked about this topic.`
      : '';
    // years whose shares are out of a different group than the one in the title
    const otherBases = new Map();
    for (const p of points) if (p.base && p.base !== base) otherBases.set(p.base, [...(otherBases.get(p.base) || []), p.year]);
    for (const [b, ys] of otherBases) note += ` Shares are of ${b} in ${ys.join(', ')}.`;
    if (topic.id === 'birthplace') {
      const regionOnly = [1981, 1991].filter((y) => missing.includes(y));
      if (regionOnly.length) note += ` The ${regionOnly.join(' and ')} census${regionOnly.length > 1 ? 'es' : ''} list only regions of birth (such as “Europe - Southern”), not single countries.`;
    }
    if (originTrend) {
      note += ' Blue, to 1991: people giving this as their only origin. Green, from 1996: everyone giving it, alone or with others. The question changed, so the lines are not joined.';
    }
    const summed = Object.keys(meta.groupParts?.[state.cat.theme]?.[state.cat.t_name] || {});
    if (summed.length) note += ` In ${summed.join(', ')} this group is added up from the categories the census listed.`;
  }
  $('chart-title').textContent = title;
  $('chart-note').textContent = note.trim();
  renderTrend(el, points, {
    key: `${state.topic}|${state.cat?.t_name ?? ''}`,
    year: state.year,
    format: fmt,
    onPick: (y) => setYear(y),
    ...(topic.id === 'origin'
      ? { breakAt: { year: 1993.5, label: 'new question' }, seriesLabels: { main: 'one origin only', alt: 'all answers' } }
      : {}),
  });
}

// ----- unit card -----
// With an area picked: that area's facts and its largest groups. With none picked (people
// mode): the largest groups in the whole city. Each bar picks its group for the map.
async function renderUnitCard() {
  const card = $('unit-card');
  const id = state.selected;
  const topic = topicById[state.topic];
  const showGroups = state.mode === 'people' && !topic.special && state.cat;
  if (!currentSet || (!id && !showGroups)) { card.hidden = true; return; }
  let html, top;
  const base = showGroups ? shareBase(state.cat.theme, +state.year) : null;
  const of = base && base !== 'everyone' ? `, % of ${base}` : '';
  if (id) {
    const geo = await loadGeo(currentSet.id);
    const f = geo.features.find((x) => x.properties.geosid === id);
    if (!f) { card.hidden = true; return; }
    const name = displayName(currentSet, f.properties);
    const ut = meta.unittypes[currentSet.id]?.[id];
    const pop = (await q(`SELECT val FROM census WHERE b = ? AND geosid = ? AND theme = 'Population' AND t_level = 0`, currentSet.id, id))[0]?.val;
    html = `<div class="unit-head"><h3>${escapeHtml(name)}</h3><button class="icon-btn" id="unit-close" aria-label="Close">×</button></div>
    <p class="muted small">${UNIT_TYPE_LABELS[ut] || 'census tract'} · ${fmtNum(f.properties.area_km2, 1)} km² · ${pop != null ? fmtNum(pop) + ' people' : 'population not reported'}</p>`;
    if (showGroups) {
      top = await q(
        `SELECT t_name, val, pct FROM census WHERE b = ? AND theme = ? AND geosid = ? AND (leaf OR (leaf IS NULL AND t_level = 1)) AND val > 0 ORDER BY val DESC LIMIT 8`,
        currentSet.id, state.cat.theme, id,
      );
      html += `<h4 class="eyebrow">Largest groups here (${topic.label.toLowerCase()}${of})</h4>`;
    }
  } else {
    top = await q(
      `SELECT t_name, val, pct FROM cw WHERE b = ? AND theme = ? AND (leaf OR (leaf IS NULL AND t_level = 1)) AND val > 0 ORDER BY val DESC LIMIT 8`,
      currentSet.id, state.cat.theme,
    );
    html = `<div class="unit-head"><h3>Whole city, ${state.year}</h3></div>
    <p class="muted small">Pick an area on the map to see its own groups.</p>
    <h4 class="eyebrow">Largest groups (${topic.label.toLowerCase()}${of})</h4>`;
  }
  if (top?.length) {
    const max = Math.max(...top.map((r) => r.pct || 0));
    html += `<ul class="bars">` +
      top.map((r) => {
        const on = r.t_name === state.cat.t_name;
        return `<li class="${on ? 'hl' : ''}"><button type="button" class="bar-row" data-name="${escapeHtml(r.t_name)}" aria-pressed="${on}" title="Show ${escapeHtml(r.t_name)} on the map"><span class="bar-lbl">${escapeHtml(r.t_name)}</span><span class="bar-track"><span class="bar" style="width:${max ? (100 * (r.pct || 0)) / max : 0}%"></span></span><span class="bar-val">${fmtPct(r.pct)}</span></button></li>`;
      }).join('') + `</ul>`;
  } else if (showGroups) html += `<p class="muted small">No groups reported.</p>`;
  const opening = card.hidden;
  card.innerHTML = html;
  card.hidden = false;
  if ($('unit-close')) $('unit-close').onclick = () => selectUnit(null);
  for (const btn of card.querySelectorAll('.bar-row')) {
    btn.onclick = () => {
      if (btn.dataset.name === state.cat?.t_name) return;
      state.cat = { theme: state.cat.theme, t_name: btn.dataset.name };
      exitStoryIfActive();
      render();
    };
  }
  if (calm()) return;
  if (opening) {
    card.animate(
      [{ height: '0px', opacity: 0, overflow: 'hidden' }, { height: `${card.offsetHeight}px`, opacity: 1, overflow: 'hidden' }],
      { duration: 300, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
    );
  } else replay(card, 'fade-in');
}

// ----- timeline -----
/** Whether the year has data for what is on screen (in people mode, the chosen topic). */
function hasData(y) {
  const topic = state.mode === 'people' ? topicById[state.topic] : null;
  return !topic || setsFor(y).some((s) => topicThemesIn(s, topic).length);
}

function renderTimelineNow() {
  const items = YEARS.map((y) => ({
    year: y,
    units: finestSet(y).units,
    available: hasData(y),
  }));
  renderTimeline($('timeline'), items, state.year, (y) => { exitStoryIfActive(); setYear(y); });
}

function setYear(y) {
  state.year = +y;
  render();
}

// ---------- stories ----------
function renderStoryList() {
  $('story-list').innerHTML = STORIES.map((s, i) => `<button type="button" class="story-btn" data-story="${s.id}" style="--i:${i}"><span class="no">${i + 1}</span>${escapeHtml(s.title)}</button>`).join('');
  document.querySelector('.stories-count').textContent = STORIES.length;
}

// The stories list folds away under its heading. The reader's choice is remembered; a running story keeps it open.
const STORIES_KEY = 'thc-stories-open';
function setStoriesOpen(open, remember = false) {
  const body = $('stories-body');
  if (body.classList.contains('open') === open) return;
  body.classList.toggle('open', open);
  body.inert = !open;
  // the stories drop in one by one only when the reader opens the list
  if (open && remember) {
    body.classList.add('opening');
    clearTimeout(setStoriesOpen.t);
    setStoriesOpen.t = setTimeout(() => body.classList.remove('opening'), 700);
  }
  $('stories-toggle').setAttribute('aria-expanded', String(open));
  if (remember) { try { localStorage.setItem(STORIES_KEY, open ? '1' : '0'); } catch {} }
}
function initStoriesToggle() {
  let saved = null;
  try { saved = localStorage.getItem(STORIES_KEY); } catch {}
  // start without animating: the stagger plays only when the reader opens the list
  const body = $('stories-body');
  body.classList.add('instant');
  setStoriesOpen(saved !== '0');
  requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove('instant')));
  $('stories-toggle').addEventListener('click', () => setStoriesOpen(!body.classList.contains('open'), true));
}

function applyStoryStep() {
  const story = STORIES.find((s) => s.id === state.story);
  const step = story.steps[state.storyStep];
  state.mode = step.mode;
  state.year = step.year;
  state.kind = null;
  if (step.topic) state.topic = step.topic;
  state.cat = step.t_name ? { t_name: step.t_name } : null;
  if (step.metric) state.metric = step.metric;
  else if (step.mode === 'people' && !topicById[state.topic].special) state.metric = 'pct';
  $('story-title').textContent = story.title;
  $('story-text').textContent = step.text;
  if (!$('story-card').hidden) replay($('story-text'), 'fade-in');
  $('story-progress').textContent = `${state.storyStep + 1} / ${story.steps.length}`;
  $('story-prev').disabled = state.storyStep === 0;
  $('story-next').textContent = state.storyStep === story.steps.length - 1 ? 'Finish ✓' : 'Next →';
  $('story-card').hidden = false;
  $('story-list').hidden = true;
  setStoriesOpen(true);
  render();
}

function exitStoryIfActive() {
  if (!state.story) return;
  state.story = null;
  $('story-card').hidden = true;
  $('story-list').hidden = false;
}

// ---------- events ----------
function wireEvents() {
  document.querySelector('.mode-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    exitStoryIfActive();
    state.mode = b.dataset.mode;
    render();
  });
  $('kind-pills').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-kind]');
    if (!b) return;
    exitStoryIfActive();
    state.kind = b.dataset.kind;
    render();
  });
  $('topic-buttons').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-topic]');
    if (!b) return;
    exitStoryIfActive();
    if (state.topic !== b.dataset.topic) { state.topic = b.dataset.topic; state.cat = null; }
    render();
  });
  $('metric-toggle').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-metric]');
    if (!b) return;
    state.metric = b.dataset.metric;
    render();
  });
  $('story-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-story]');
    if (!b) return;
    stopPlay();
    state.story = b.dataset.story;
    state.storyStep = 0;
    applyStoryStep();
  });
  $('story-next').onclick = () => {
    const story = STORIES.find((s) => s.id === state.story);
    if (state.storyStep < story.steps.length - 1) { state.storyStep++; applyStoryStep(); } else { exitStoryIfActive(); writeHash(); }
  };
  $('story-prev').onclick = () => { if (state.storyStep > 0) { state.storyStep--; applyStoryStep(); } };
  $('story-close').onclick = () => { exitStoryIfActive(); writeHash(); };
  $('about-btn').onclick = () => $('about').showModal();
  $('play-btn').onclick = () => (playTimer ? stopPlay() : startPlay());
  $('timeline').addEventListener('keydown', (e) => {
    // only years with data for what is shown can be picked
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const ok = YEARS.filter(hasData);
    const go = {
      ArrowRight: ok.find((y) => y > state.year),
      ArrowLeft: ok.findLast((y) => y < state.year),
      Home: ok[0],
      End: ok[ok.length - 1],
    }[e.key];
    if (go == null || go === state.year) return;
    exitStoryIfActive();
    setYear(go);
  });
}

function renderTopicButtons() {
  $('topic-buttons').innerHTML = TOPICS.map(
    (t) => `<button type="button" class="topic-btn${t.id === state.topic ? ' on' : ''}" data-topic="${t.id}" aria-pressed="${t.id === state.topic}">${t.label}</button>`,
  ).join('');
}

let playTimer = null;
function startPlay() {
  exitStoryIfActive();
  $('play-btn').textContent = '❚❚';
  $('play-btn').setAttribute('aria-label', 'Pause');
  const step = () => {
    // the next year with data for what is shown, going back to the start after the last
    const i = YEARS.indexOf(state.year);
    const order = [...YEARS.slice(i + 1), ...YEARS.slice(0, i + 1)];
    const next = order.find(hasData);
    if (next == null) return stopPlay();
    setYear(next);
  };
  step();
  playTimer = setInterval(step, 1800);
}
function stopPlay() {
  clearInterval(playTimer);
  playTimer = null;
  $('play-btn').textContent = '▶';
  $('play-btn').setAttribute('aria-label', 'Play through the years');
}

// ---------- boot ----------
async function boot() {
  meta = await fetch(`${DATA}meta.json`).then((r) => r.json());
  YEARS = Object.keys(meta.years).map(Number).sort((a, b) => a - b);
  readHash();
  renderStoryList();
  initStoriesToggle();
  wireEvents();
  // The map draws as soon as it and the fonts are ready; the census database loads alongside
  // and only the people view (and area details) wait for it.
  const db = initDB(DATA);
  db.catch((err) => console.error('Census database failed to load', err));
  try {
    await Promise.all([initMap(), document.fonts.ready, state.mode === 'people' ? db : null]);
  } catch (err) {
    $('loading').textContent = 'Sorry, the map could not load. ' + err.message;
    throw err;
  }
  $('loading').hidden = true;
  window.addEventListener('hashchange', () => {
    if (location.hash.slice(1) === lastHash) return;
    exitStoryIfActive();
    state.cat = null;
    state.kind = null;
    readHash();
    render();
  });
  await render();
}

boot();
