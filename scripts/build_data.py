"""Build the tabular data assets for the web app from the THCGIS deliverables.

Usage:
    python scripts/build_data.py /path/to/_deliverables

Requires: duckdb (pip install duckdb)

Outputs (in public/data/):
    census.parquet   long-format table queried in the browser with DuckDB-WASM
    citywide.parquet citywide totals per year / geography / theme / variable
    meta.json        census years, geography sets, and themes available in each
"""
import json
import sys
from pathlib import Path

import duckdb

deliv = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "public" / "data"
out.mkdir(parents=True, exist_ok=True)

con = duckdb.connect()
con.execute(
    f"""
    CREATE TABLE raw AS
    SELECT * FROM read_csv('{deliv / "data" / "census_data.tsv"}',
        delim='\t', header=true, all_varchar=true, quote='')
    """
)

con.execute(
    """
    CREATE TABLE d AS
    SELECT
        CAST("time" AS SMALLINT)            AS yr,
        boundaries                          AS b,
        theme,
        geosid,
        var,
        t_name,
        t_code,
        CAST(TRY_CAST(t_level AS INT) AS TINYINT) AS t_level,
        t_denom,
        TRY_CAST(val_t AS DOUBLE)           AS val,
        CAST(TRY_CAST(pct AS DOUBLE) AS FLOAT)      AS pct,
        CAST(TRY_CAST(pct_city AS DOUBLE) AS FLOAT) AS pct_city
    FROM raw
    """
)

# In 1996, 2001 and 2006 this category is Statistics Canada's "All other places of birth"
# (every country not listed separately), not a part of Oceania as its standard label says.
con.execute(
    """
    UPDATE d SET t_name = 'All other places of birth'
    WHERE t_code = 'imb_ocea__ne' AND yr IN (1996, 2001, 2006)
    """
)

# Main table, sorted so that the browser can prune row groups by geography set + theme.
con.execute(
    f"""
    COPY (SELECT * FROM d ORDER BY b, theme, t_code, geosid)
    TO '{out / "census.parquet"}'
    (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 20000)
    """
)

# Citywide summary: one row per year / geography set / theme / variable.
con.execute(
    f"""
    COPY (
        WITH s AS (
            SELECT yr, b, theme, t_name, t_code, t_level, t_denom,
                   any_value(var) AS var,
                   sum(val) AS val, count(*) AS n_units
            FROM d GROUP BY ALL
        ),
        tot AS (
            SELECT yr, b, theme, sum(val) AS total
            FROM d WHERE t_level = 0 GROUP BY ALL
        )
        SELECT s.*, CASE WHEN s.t_level >= 0 THEN s.val / tot.total END AS pct
        FROM s LEFT JOIN tot USING (yr, b, theme)
        ORDER BY theme, t_name, yr
    ) TO '{out / "citywide.parquet"}' (FORMAT parquet, COMPRESSION zstd)
    """
)

KIND_LABELS = {
    "ct": "Census tracts",
    "subunit": "Wards & neighbouring places",
    "municipalities": "Municipalities",
    "fed": "Federal electoral districts",
    "city_county": "City & County of York",
}

sets = con.execute(
    """
    SELECT yr, b,
           count(DISTINCT geosid) AS n_units,
           list(DISTINCT theme ORDER BY theme) AS themes,
           sum(val) FILTER (WHERE theme = 'Population' AND t_level = 0) AS pop
    FROM d GROUP BY yr, b ORDER BY yr, b
    """
).fetchall()

years = {}
for yr, b, n_units, themes, pop in sets:
    kind = b.split("_", 2)[2]
    years.setdefault(str(yr), []).append(
        {
            "id": b,
            "kind": kind,
            "label": KIND_LABELS.get(kind, kind),
            "units": n_units,
            "themes": themes,
            "pop": pop,
        }
    )

# Unit types (ward, municipality, ...) for the pre-census-tract geography sets
unittypes = {}
for b, geosid, ut in con.execute(
    "SELECT DISTINCT boundaries, geosid, unittype FROM raw WHERE boundaries NOT LIKE '%_ct'"
).fetchall():
    unittypes.setdefault(b, {})[geosid] = ut

meta = {"years": years, "unittypes": unittypes}
(out / "meta.json").write_text(json.dumps(meta, indent=1))

for f in ["census.parquet", "citywide.parquet", "meta.json"]:
    print(f, round((out / f).stat().st_size / 1e6, 2), "MB")
