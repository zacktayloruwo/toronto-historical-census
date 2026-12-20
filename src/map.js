// The map, styled after the School of Cities' "How Toronto expanded" (itself after the City Surveyor's
// 1967 annexation map): manila paper, a washed-out lake with a blue-pencil shoreline, ink boundaries,
// coloured-pencil bands, and letterspaced Oswald lettering. No present-day basemap.
import maplibregl from 'maplibre-gl';
import { calm } from './motion.js';

export const C = {
  paper: '#FEEEC9',
  ink: '#3B3328',
  red: '#D7303F',
  bluePencil: '#7FA8CF',
  greenPencil: '#5BAF8A',
  lake: '#E6DBB9',
  city: '#F8D783',
  other: 'rgba(91, 175, 138, 0.32)',
  amalg: 'rgba(127, 168, 207, 0.55)',
  fed: 'rgba(127, 168, 207, 0.30)',
  nodata: 'rgba(59, 51, 40, 0.10)',
};

// One-hue blue ramp for choropleths, from the 1967 map's blue pencil.
export const RAMP = ['#d0dfec', '#b0cae2', '#93b6d7', '#779fca', '#5b86b6', '#436ea0', '#2e5a84'];

// Turned so that Steeles Avenue (the city's top edge) runs flat, as in the reference map.
export const BEARING = -17;

const MUNI_NAMES = {
  toronto: 'City of Toronto', northyork: 'North York', scarborough: 'Scarborough', etobicoke: 'Etobicoke',
  york: 'York', eastyork: 'East York', leaside: 'Leaside', weston: 'Weston', mimico: 'Mimico',
  newtoronto: 'New Toronto', longbranch: 'Long Branch', foresthill: 'Forest Hill', swansea: 'Swansea',
};

const EMPTY = { type: 'FeatureCollection', features: [] };

export async function createMap(container, dataBase, handlers) {
  const getJSON = (p) => fetch(dataBase + p).then((r) => r.json());
  // the lake reaches each census year's own shoreline: lake_full includes the waterfront later filled in,
  // and each year's areas are drawn over it. The School of Cities shoreline is used only beyond the city.
  const [lake, shore, outline] = await Promise.all([
    getJSON('base/lake_full.geojson'), getJSON('base/shore_outside.geojson'),
    getJSON('boundaries/city_outline.geojson'),
  ]);

  const map = new maplibregl.Map({
    container,
    style: { version: 8, sources: {}, layers: [{ id: 'paper', type: 'background', paint: { 'background-color': C.paper } }] },
    center: [-79.385, 43.715],
    zoom: 9.6,
    bearing: BEARING,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxZoom: 15,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-left');
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: 'Boundaries: Toronto Historical Census GIS · Lake: © OpenStreetMap contributors, via School of Cities',
  }), 'bottom-right');
  // fold the attribution before the first paint as well as after load, so it doesn't shift the page
  container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  await new Promise((res) => map.on('load', res));
  // start with the attribution folded away (it opens on the ⓘ button)
  container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');

  const src = (id, data, extra = {}) => map.addSource(id, { type: 'geojson', data, ...extra });
  src('lake', lake);
  src('shore', shore);
  src('shoreYear', EMPTY);
  src('limits', outline);
  src('units', EMPTY, { promoteId: 'geosid' });
  src('cityYear', EMPTY);
  src('munis', EMPTY);

  const L = (spec) => map.addLayer(spec);
  L({ id: 'lake', type: 'fill', source: 'lake', paint: { 'fill-color': C.lake } });
  L({ id: 'units-fill', type: 'fill', source: 'units', paint: { 'fill-color': C.city } });
  const shorePaint = { 'line-color': C.bluePencil, 'line-width': 2, 'line-opacity': 0.7 };
  L({ id: 'shore', type: 'line', source: 'shore', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: shorePaint });
  L({ id: 'shore-year', type: 'line', source: 'shoreYear', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: shorePaint });
  L({ id: 'units-line', type: 'line', source: 'units', paint: { 'line-color': C.ink, 'line-width': 0.6, 'line-opacity': 0.45 } });
  L({ id: 'munis-line', type: 'line', source: 'munis', paint: { 'line-color': C.ink, 'line-width': 0.9, 'line-opacity': 0.6 } });
  // Metro Toronto (1954-1997): a green pencil band along its edge, as on the 1967 map
  L({ id: 'metro-band', type: 'line', source: 'limits', layout: { visibility: 'none', 'line-join': 'round' },
    paint: { 'line-color': C.greenPencil, 'line-width': 7, 'line-opacity': 0.75 } });
  // today's city limits: the 1967 map's dash-dot "boundary of city" line
  L({ id: 'limits', type: 'line', source: 'limits',
    paint: { 'line-color': C.ink, 'line-width': 1.2, 'line-dasharray': [7.5, 2.5, 1.7, 2.5] } });
  L({ id: 'city-year', type: 'line', source: 'cityYear', layout: { 'line-join': 'round' },
    paint: { 'line-color': C.ink, 'line-width': 1.4, 'line-opacity': 0.9 } });
  L({ id: 'units-hover', type: 'line', source: 'units', layout: { 'line-join': 'round' },
    paint: {
      'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], C.red, C.ink],
      'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.6, ['boolean', ['feature-state', 'hover'], false], 2, 0],
    } });

  // fit today's city, turned: project its outline at the target bearing and scale to the box
  const pts = coordsOf(outline).filter((_, i) => i % 4 === 0);
  const [[bx0, by0], [bx1, by1]] = bboxOf(outline);
  const fit = () => {
    const W = container.clientWidth, H = container.clientHeight;
    if (!W || !H) return;
    // keep the city clear of the year heading laid over the top of the map
    const head = container.parentElement.querySelector('.map-head');
    const top = head ? head.offsetTop + head.offsetHeight + 18 : 30;
    // on narrow screens the legend sits under the city, so leave room for it
    const lg = container.parentElement.querySelector('.legend');
    const lgRoom = W < 600 && lg ? lg.offsetHeight + parseFloat(getComputedStyle(lg).bottom) + 14 : 0;
    const pad = { t: top, b: Math.max(118, lgRoom), l: 36, r: 44 };
    map.jumpTo({ center: [(bx0 + bx1) / 2, (by0 + by1) / 2], zoom: 10, bearing: BEARING });
    const px = pts.map((c) => map.project(c));
    const xs = px.map((p) => p.x), ys = px.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min((W - pad.l - pad.r) / (x1 - x0), (H - pad.t - pad.b) / (y1 - y0));
    // centre the city across the padded box; when the box is taller than the city needs, hang the city just
    // under the heading and leave the spare height to the lake, where the legend sits (on phones the legend
    // sits under the city, so the city stays centred above it)
    const spare = (H - pad.t - pad.b) - (y1 - y0) * k;
    const dy = (pad.t - pad.b) / 2 - (W < 600 ? 0 : Math.max(0, spare) / 2);
    const c = map.unproject([(x0 + x1) / 2 - (pad.l - pad.r) / 2 / k, (y0 + y1) / 2 - dy / k]);
    map.setMinZoom(null);
    map.jumpTo({ center: c, zoom: 10 + Math.log2(k) });
    map.setMinZoom(map.getZoom() - 0.5);
  };
  fit();
  // re-fit when the map box or the heading changes size, unless the reader has panned or zoomed
  let userMoved = false;
  map.on('movestart', (e) => { if (e.originalEvent) userMoved = true; });
  let lastHeadH = -1, lastLegendH = -1;
  const ro = new ResizeObserver(() => {
    map.resize();
    const h = container.parentElement.querySelector('.map-head')?.offsetHeight ?? 0;
    const lh = container.parentElement.querySelector('.legend')?.offsetHeight ?? 0;
    const overlayChanged = h !== lastHeadH || lh !== lastLegendH;
    lastHeadH = h;
    lastLegendH = lh;
    if (!userMoved || !overlayChanged) fit();
  });
  ro.observe(container);
  const headEl = container.parentElement.querySelector('.map-head');
  if (headEl) ro.observe(headEl);
  const legendEl = container.parentElement.querySelector('.legend');
  if (legendEl) ro.observe(legendEl);

  // ----- crossfade: a still of the map as it was, laid over the new one and faded out -----
  // freeze() copies the canvas in MapLibre's own render event (while the frame is still in the buffer);
  // thaw() fades the copy once the new areas have drawn. One mechanism covers new years, new kinds of
  // area and new colours.
  const ghost = document.createElement('canvas');
  ghost.className = 'map-ghost';
  ghost.hidden = true;
  container.appendChild(ghost);
  const canvas = map.getCanvas();
  let ghostGen = 0;
  const hideGhost = () => { ghostGen++; ghost.hidden = true; ghost.style.transition = 'none'; ghost.style.opacity = 1; };
  map.on('movestart', (e) => { if (e.originalEvent) hideGhost(); });
  function freeze() {
    if (calm() || document.hidden || !canvas.width) return Promise.resolve();
    const gen = ++ghostGen;
    return new Promise((res) => {
      const grab = () => {
        clearTimeout(timer);
        if (gen === ghostGen) {
          ghost.width = canvas.width;
          ghost.height = canvas.height;
          ghost.getContext('2d').drawImage(canvas, 0, 0);
          ghost.style.transition = 'none';
          ghost.style.opacity = 1;
          ghost.hidden = false;
          // never leave a still behind if the new view fails to arrive
          setTimeout(() => gen === ghostGen && thaw(), 4000);
        }
        res();
      };
      // if no frame comes (a background tab), go on without a still
      const timer = setTimeout(() => { map.off('render', grab); res(); }, 120);
      map.once('render', grab);
      map.triggerRepaint();
    });
  }
  function thaw() {
    if (ghost.hidden) return;
    const gen = ghostGen;
    let gone = false;
    const fade = () => {
      if (gone || gen !== ghostGen) return;
      gone = true;
      map.off('sourcedata', onData);
      requestAnimationFrame(() => {
        ghost.style.transition = 'opacity 0.38s cubic-bezier(0.2, 0.7, 0.2, 1)';
        ghost.style.opacity = 0;
        setTimeout(() => { if (gen === ghostGen) ghost.hidden = true; }, 420);
      });
    };
    const drawn = () => { map.once('render', fade); map.triggerRepaint(); };
    const onData = (e) => { if (e.sourceId === 'units' && map.isSourceLoaded('units')) drawn(); };
    if (map.isSourceLoaded('units')) drawn();
    else map.on('sourcedata', onData);
    setTimeout(fade, 1500);
  }

  // ----- labels: HTML lettering laid over the map, with simple collision -----
  const labelHost = document.createElement('div');
  labelHost.className = 'map-labels wait';
  container.appendChild(labelHost);
  let labels = [];
  const lakeLabel = makeLabel('Lake Ontario', 'lakename', [-79.29, 43.615], -1);
  const north = document.querySelector('.north');

  function makeLabel(text, cls, lnglat, prio, km = null) {
    const el = document.createElement('div');
    el.className = `lab ${cls}`;
    el.textContent = text;
    labelHost.appendChild(el);
    return { el, lnglat, prio, km, w: 0, h: 0 };
  }
  // Labels are moved in the same frame as the map (as MapLibre's own markers are), using sizes measured
  // once when they are created, so nothing forces the browser to recalculate layout while panning.
  let W = container.clientWidth, H = container.clientHeight;
  function layout() {
    const placed = [];
    // pixels per kilometre at the map's centre, to leave unlabelled any area too small to hold its name
    const kmPx = 1000 / (40075016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180) / (512 * 2 ** map.getZoom()));
    for (const l of labels) {
      const p = map.project(l.lnglat);
      const box = { x: p.x - l.w / 2, y: p.y - l.h / 2, w: l.w, h: l.h };
      const fits = l.km == null || l.km * kmPx >= l.w * 0.6;
      const ok = fits && box.x > 2 && box.y > 2 && box.x + box.w < W - 2 && box.y + box.h < H - 2 &&
        !placed.some((o) => !(box.x + box.w + 4 < o.x || o.x + o.w + 4 < box.x || box.y + box.h + 2 < o.y || o.y + o.h + 2 < box.y));
      l.el.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y)}px)`;
      l.el.style.visibility = ok ? 'visible' : 'hidden';
      if (ok) placed.push(box);
    }
    // the lake's name goes wherever it fits along the shore
    const p = map.project(lakeLabel.lnglat);
    lakeLabel.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%) rotate(-17deg)`;
    if (north) north.style.transform = `rotate(${-map.getBearing()}deg)`;
  }
  map.on('move', layout);
  map.on('resize', () => { W = container.clientWidth; H = container.clientHeight; layout(); });

  function setLabels(list) {
    for (const l of labels) l.el.remove();
    labels = list.map((d) => makeLabel(d.text, d.cls, d.lnglat, d.prio, d.km)).sort((a, b) => a.prio - b.prio);
    for (const l of labels) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
    W = container.clientWidth; H = container.clientHeight;
    layout();
  }

  // ----- interaction -----
  let hoverId = null;
  map.on('mousemove', 'units-fill', (e) => {
    const f = e.features[0];
    if (hoverId !== null && hoverId !== f.id) map.setFeatureState({ source: 'units', id: hoverId }, { hover: false });
    hoverId = f.id;
    map.setFeatureState({ source: 'units', id: hoverId }, { hover: true });
    map.getCanvas().style.cursor = 'pointer';
    handlers.onHover(f, e.point);
  });
  map.on('mouseleave', 'units-fill', () => {
    if (hoverId !== null) map.setFeatureState({ source: 'units', id: hoverId }, { hover: false });
    hoverId = null;
    map.getCanvas().style.cursor = '';
    handlers.onLeave();
  });
  map.on('click', (e) => {
    const hit = map.queryRenderedFeatures(e.point, { layers: ['units-fill'] })[0];
    handlers.onClick(hit ? hit.id : null);
  });

  let currentKey = null;
  let selected = null;

  return {
    map,
    freeze,
    thaw,
    /** Draw a geography set and its context lines. */
    async showSet({ set, geo, year, mode, cityGeo, munisGeo, shoreGeo }) {
      const fresh = currentKey !== set.id;
      if (fresh) {
        map.removeFeatureState({ source: 'units' });
        map.getSource('units').setData(geo);
        currentKey = set.id;
        selected = null;
      }
      const isCT = set.kind === 'ct';
      const metro = year >= 1954 && year < 1998;
      const amalg = year >= 1998;
      map.getSource('shoreYear').setData(shoreGeo || EMPTY);
      map.getSource('cityYear').setData(!amalg && set.kind !== 'fed' && cityGeo ? cityGeo : EMPTY);
      map.getSource('munis').setData(isCT && munisGeo ? munisGeo : EMPTY);
      map.setLayoutProperty('metro-band', 'visibility', metro ? 'visible' : 'none');
      // after amalgamation the limits are the city's own edge: solid ink
      map.setPaintProperty('limits', 'line-dasharray', metro || amalg ? [1, 0] : [7.5, 2.5, 1.7, 2.5]);
      // after amalgamation: a heavy city edge, the former municipalities in a middle weight, tracts finest
      map.setPaintProperty('limits', 'line-width', amalg ? 2.4 : 1.2);
      map.setPaintProperty('munis-line', 'line-width', amalg ? 1.2 : 0.9);
      map.setPaintProperty('munis-line', 'line-opacity', amalg ? 0.8 : 0.6);
      map.setPaintProperty('units-line', 'line-width', isCT ? 0.5 : 0.8);
      map.setPaintProperty('units-line', 'line-opacity', isCT ? (mode === 'map' ? 0.4 : 0.22) : 0.6);

      // labels: names of areas before tracts; municipalities over tracts
      const list = [];
      if (!isCT) {
        for (const f of geo.features) {
          const p = f.properties;
          list.push({
            text: unitLabel(p),
            cls: p.incity ? 'inner' : 'member',
            lnglat: [p.lx, p.ly],
            prio: (p.incity ? 1 : 0) * 1000 - p.area_km2,
            km: p.area_km2 > 0 ? Math.sqrt(p.area_km2) : null,
          });
        }
      } else if (munisGeo) {
        for (const f of munisGeo.features) {
          const p = f.properties;
          if (!MUNI_NAMES[p.muni] || p.lx == null) continue;
          list.push({ text: MUNI_NAMES[p.muni], cls: amalg ? 'former' : 'member', lnglat: [p.lx, p.ly], prio: 0 });
        }
      }
      setLabels(list);
      // show the lettering once the areas it names have drawn, never on a blank map
      if (fresh) {
        labelHost.classList.add('wait');
        const show = () => {
          map.off('sourcedata', onData);
          clearTimeout(timer);
          map.once('render', () => labelHost.classList.remove('wait'));
          map.triggerRepaint();
        };
        const onData = (e) => { if (e.sourceId === 'units' && map.isSourceLoaded('units')) show(); };
        const timer = setTimeout(show, 2000);
        map.on('sourcedata', onData);
      }
    },
    /** Colours for "the map" mode: inside the city / other municipalities / electoral districts / amalgamated city. */
    paintGeography(set, year) {
      let fill;
      if (set.kind === 'fed') fill = C.fed;
      else if (year >= 1998) fill = C.amalg;
      else fill = ['case', ['==', ['get', 'incity'], 1], C.city, C.other];
      map.setPaintProperty('units-fill', 'fill-color', fill);
      map.setPaintProperty('units-fill', 'fill-opacity', 1);
    },
    /** Choropleth from feature-state "v". */
    paintChoropleth(values, stops) {
      map.removeFeatureState({ source: 'units' });
      for (const [id, v] of values) if (v != null && Number.isFinite(v)) map.setFeatureState({ source: 'units', id }, { v });
      if (selected) map.setFeatureState({ source: 'units', id: selected }, { selected: true });
      const color = stops.length >= 2
        ? ['interpolate', ['linear'], ['feature-state', 'v'], ...stops.flatMap((s, i) => [s, RAMP[Math.round((i / (stops.length - 1)) * (RAMP.length - 1))]])]
        : RAMP[3];
      map.setPaintProperty('units-fill', 'fill-color', ['case', ['==', ['typeof', ['feature-state', 'v']], 'number'], color, C.nodata]);
      map.setPaintProperty('units-fill', 'fill-opacity', 0.92);
    },
    clearUnits() {
      currentKey = null;
      map.getSource('units').setData(EMPTY);
      for (const s of ['cityYear', 'munis', 'shoreYear']) map.getSource(s).setData(EMPTY);
      setLabels([]);
    },
    select(id) {
      if (selected) map.setFeatureState({ source: 'units', id: selected }, { selected: false });
      selected = id;
      if (id) map.setFeatureState({ source: 'units', id }, { selected: true });
    },
  };
}

function unitLabel(p) {
  if (p.geosid === 'toronto') return 'City of Toronto';
  return p.geoname
    .replace(/^Toronto - /, '')
    .replace(/\s*\(?FED\)?$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^Toronto \(City.*\)$/, 'City of Toronto');
}

function coordsOf(fc) {
  const out = [];
  const walk = (c) => (typeof c[0] === 'number' ? out.push(c) : c.forEach(walk));
  const geoms = fc.type === 'FeatureCollection' ? fc.features.map((f) => f.geometry) : fc.geometries || [fc];
  geoms.forEach((g) => walk(g.coordinates));
  return out;
}

function bboxOf(fc) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]);
    } else c.forEach(walk);
  };
  const geoms = fc.type === 'FeatureCollection' ? fc.features.map((f) => f.geometry) : fc.geometries || [fc];
  geoms.forEach((g) => walk(g.coordinates));
  return [[x0, y0], [x1, y1]];
}
