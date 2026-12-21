"""Build the tabular data assets for the web app from the THCGIS deliverables.

Usage:
    python scripts/build_data.py /path/to/_deliverables

Needs _deliverables/data/concordance/ (toronto_heritage _code/08) for the cross-year
groups of religion, ethnic origin and mother tongue.

Requires: duckdb (pip install duckdb)

Outputs (in public/data/):
    census.parquet   long-format table queried in the browser with DuckDB-WASM
    citywide.parquet citywide totals per year / geography / theme / variable
    meta.json        census years, geography sets, and themes available in each
"""
import json
import re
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

# Place of birth: some censuses prefix a country with its continent ("Europe - Italy")
# and others don't ("Italy"). The code is the same, so give every code one name: drop
# the continent prefix (except on residuals such as "Europe - Other"), and settle the
# few codes whose wording changed. The trend links a place across years by name.
BIRTH = "Immigration - Selected Places of Birth"
birth_prefix = re.compile(
    r"^(Europe|Asia|Americas|Africa|Oceania and Other Places of Birth|Oceania|"
    r"British Possessions|United Kingdom) - "
)
# residuals and bare regions keep their continent: "Europe - Other", "Europe - Southern"
birth_residual = re.compile(r"^(other|total|all other|unknown)\b|^(eastern|western|northern|southern|central|east|west|north|south)( and [\w ]+)?$", re.I)
birth_names = {
    "imb_amerusa_": "United States",
    "imb_amercari": "Caribbean (West Indies)",
    "imb_afrcrosa": "South Africa",
    "imb_asia": "Asia",
    "imb_asia_tot": "Asia",
    "imb_euro_tot": "Europe",
    "imb_brit_tot": "British possessions",
    "imb_brit__ne": "Other British possessions",
    "imb_brit__ns": "British, place not given",
    "imb_cananl__": "Newfoundland",
    "imb_cana__ns": "Canada, province not given",
    "imb_eurosppo": "Spain or Portugal",
    "imb_oceaaust": "Australia",
    "imb_euro__ne": "Europe - Other",
    "imb_asia__ne": "Asia - Other",
}


def birth_name(code, name):
    if code in birth_names:
        return birth_names[code]
    m = birth_prefix.match(name)
    if m and not birth_residual.search(name[m.end():]):
        return name[m.end():]
    return name


renames = [
    (birth_name(c, n), c, n)
    for c, n in con.execute("SELECT DISTINCT t_code, t_name FROM d WHERE theme = ?", [BIRTH]).fetchall()
    if birth_name(c, n) != n
]
con.executemany(f"UPDATE d SET t_name = ? WHERE theme = '{BIRTH}' AND t_code = ? AND t_name = ?", renames)
print(f"place of birth: {len(renames)} names made consistent")

# Religion, ethnic origin and mother tongue: replace census categories with the
# cross-year groups of the concordance (toronto_heritage _code/08), so that a group
# keeps one name and code in every census. A group is either a category the census
# reported or the sum of its parts (Catholic = Roman + Ukrainian Catholic in 1961).
cdir = deliv / "data" / "concordance"
con.execute(
    f"""
    CREATE TABLE conc AS
    SELECT theme, CAST("time" AS SMALLINT) AS yr, t_code, "group" AS g
    FROM read_csv('{cdir / "concordance.tsv"}', delim='\t', header=true, all_varchar=true, quote='')
    WHERE links = 'TRUE'
    """
)
con.execute(
    f"""
    CREATE TABLE gy AS
    SELECT theme, CAST("time" AS SMALLINT) AS yr, "group" AS g, group_name,
           NULLIF(parent_group, '') AS parent, detail = 'TRUE' AS leaf, NULLIF(parts, '') AS parts
    FROM read_csv('{cdir / "group_years.tsv"}', delim='\t', header=true, all_varchar=true, quote='')
    """
)
# Depth of each group in its year's tree (1 = top).
con.execute(
    """
    CREATE TABLE gdepth AS
    WITH RECURSIVE r(theme, yr, g, parent, depth) AS (
        SELECT theme, yr, g, parent, 1 FROM gy WHERE parent IS NULL
        UNION ALL
        SELECT c.theme, c.yr, c.g, c.parent, r.depth + 1
        FROM gy c JOIN r ON c.theme = r.theme AND c.yr = r.yr AND c.parent = r.g
    )
    SELECT theme, yr, g, min(depth) AS depth FROM r GROUP BY ALL
    """
)
grouped_themes = [t for (t,) in con.execute("SELECT DISTINCT theme FROM conc").fetchall()]
con.execute("ALTER TABLE d ADD COLUMN leaf BOOLEAN")
con.execute(
    """
    CREATE TABLE grouped AS
    WITH v AS (
        SELECT d.yr, d.b, d.theme, d.geosid, c.g,
               string_agg(DISTINCT d.var, ' / ') AS var,
               sum(d.val) AS val
        FROM d JOIN conc c ON d.theme = c.theme AND d.yr = c.yr AND d.t_code = c.t_code
        GROUP BY ALL
    ),
    tot AS (
        SELECT yr, b, theme, geosid, any_value(t_code) AS tot_code, sum(val) AS total
        FROM d WHERE t_level = 0 GROUP BY ALL
    )
    SELECT v.yr, v.b, v.theme, v.geosid, v.var,
           gy.group_name AS t_name, v.g AS t_code,
           CAST(coalesce(gdepth.depth, 1) AS TINYINT) AS t_level,
           coalesce(gy.parent, tot.tot_code) AS t_denom,
           v.val,
           CAST(v.val / NULLIF(tot.total, 0) AS FLOAT) AS pct,
           CAST(v.val / NULLIF(sum(v.val) OVER (PARTITION BY v.yr, v.b, v.theme, v.g), 0) AS FLOAT) AS pct_city,
           gy.leaf
    FROM v
    JOIN gy ON gy.theme = v.theme AND gy.yr = v.yr AND gy.g = v.g
    LEFT JOIN gdepth ON gdepth.theme = v.theme AND gdepth.yr = v.yr AND gdepth.g = v.g
    LEFT JOIN tot ON tot.yr = v.yr AND tot.b = v.b AND tot.theme = v.theme AND tot.geosid = v.geosid
    """
)
ph = ",".join("?" * len(grouped_themes))
con.execute(f"DELETE FROM d WHERE theme IN ({ph}) AND t_level >= 1", grouped_themes)
con.execute(
    """
    INSERT INTO d (yr, b, theme, geosid, var, t_name, t_code, t_level, t_denom, val, pct, pct_city, leaf)
    SELECT yr, b, theme, geosid, var, t_name, t_code, t_level, t_denom, val, pct, pct_city, leaf FROM grouped
    """
)

# Reader notes: what "Other" and "not specified" hold, and how summed groups are built.
group_notes = {}
for theme, name, rtype, note in con.execute(
    f"""
    SELECT theme, group_name, NULLIF(residual_type, ''), NULLIF(reader_note, '')
    FROM read_csv('{cdir / "groups.tsv"}', delim='\t', header=true, all_varchar=true, quote='')
    WHERE residual_type <> ''
    """
).fetchall():
    group_notes.setdefault(theme, {})[name] = {"type": rtype, "note": note}
group_parts = {}
for theme, yr, name, parts in con.execute(
    "SELECT theme, yr, group_name, parts FROM gy WHERE parts IS NOT NULL"
).fetchall():
    group_parts.setdefault(theme, {}).setdefault(name, {})[str(yr)] = parts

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
                   any_value(var) AS var, bool_or(leaf) AS leaf,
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

meta = {"years": years, "unittypes": unittypes, "groupNotes": group_notes, "groupParts": group_parts}
(out / "meta.json").write_text(json.dumps(meta, indent=1))

for f in ["census.parquet", "citywide.parquet", "meta.json"]:
    print(f, round((out / f).stat().st_size / 1e6, 2), "MB")
