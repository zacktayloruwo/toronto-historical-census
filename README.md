# Toronto Through the Census, 1851–2021

**Live site: <https://zacktayloruwo.github.io/toronto-historical-census/>**

A prototype web app for exploring the **Toronto Historical Census GIS (THCGIS)** for a high-school audience: how the census areas that cover today's City of Toronto changed (from 4 areas in 1851 to 585 census tracts in 2021), and how the city's people changed with them.

The app is patterned on the School of Cities' [How Toronto expanded, year by year](https://schoolofcities.github.io/toronto-boundary-history/).

## What it does

- **The map**: for each census year, the areas that data were published for, the city's limits that year, and a short note on what changed.
- **The people**: choropleth maps for ten topics (population, religion, ethnic origin, place of birth, mother tongue, visible minority, Indigenous identity, education, work, income), a citywide trend line, and a profile of any area you click.
- **Guided stories**: four step-by-step tours, including one based on Appendix D (Black communities in Toronto).
- A **timeline** whose bars show how many areas each census covers. Links can be shared because the URL hash records the current view.

## Stack

- [Vite](https://vite.dev/) with vanilla JavaScript.
- [MapLibre GL JS](https://maplibre.org/) v5 with no tile basemap: a paper background, Lake Ontario and its shoreline only (from the School of Cities' MIT-licensed layer, © OpenStreetMap contributors), turned 17° so Steeles Avenue runs flat.
- [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) queries `public/data/census.parquet` in the browser, using HTTP range requests so only the needed row groups are fetched.
- Static hosting on GitHub Pages: `.github/workflows/deploy.yml` builds and deploys on every push to `main`.

## Data build

The data assets in `public/data/` are generated from the THCGIS `_deliverables` folder:

```bash
pip install duckdb                       # Python 3.9+
python scripts/build_data.py "/path/to/_deliverables"         # census.parquet, citywide.parquet, meta.json
python3 scripts/build_boundaries.py "/path/to/_deliverables" /path/to/toronto-boundary-history/src/lib/data/layers.json   # simplified GeoJSON + lake (needs mapshaper)
python3 scripts/build_shore.py   # each census year's shoreline; the lake under it (needs numpy, mapshaper)
```

## Develop

```bash
npm install
npm run dev
npm run build    # outputs dist/
```

## Known data issues (hidden in the app)

A consistency check found theme-years that look like misaligned columns or wrong denominators in the source `census_data.tsv`. These are hidden through `DATA_FLAGS` in `src/config.js`:

- Mother tongue: 1996 and 2001. For example, "Armenian" is 8% citywide and 62% of one Scarborough tract, while Italian drops to 0.3%.
- Place of birth: 1996, 2001, 2006 and 2021, where the country shares are implausible. In 1981 the "immigrant population" total equals the whole population.
