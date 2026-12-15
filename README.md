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

## Data notes

- No theme-years are hidden. Mother tongue (1996, 2001) and place of birth (1981, 1996, 2001, 2006, 2021) were hidden until the THCGIS tables were rebuilt from corrected census tables in December 2026. To hide a theme-year again, add it to `DATA_FLAGS` in `src/config.js`.
- "All other places of birth" (1996, 2001, 2006) is the census category for every country not listed separately. The THCGIS tables label it "Oceania and Other Places of Birth - Other"; `scripts/build_data.py` renames it.
- Percentages are out of different groups by topic (`shareBase` in `src/config.js`): immigrants for place of birth from 1961, people aged 15 and over for education (20 and over in 2001), the labour force for work. The 1961 work table gives the whole population as its labour force total, so its shares are of everyone and look too low next to other years.
