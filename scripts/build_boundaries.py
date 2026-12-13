"""Build simplified boundary GeoJSON for the web app (requires mapshaper on PATH).

Usage:
    python scripts/build_boundaries.py /path/to/_deliverables /path/to/reference-layers.json

For every THCGIS boundary set this writes public/data/boundaries/<set>.geojson with:
    geosid, geoname, area_km2   (from the deliverable)
    incity  1 if the unit was inside the City of Toronto that year
    muni    for census tracts: the municipality (13 before 1967, 6 from 1967) it falls in
    lx, ly  a point inside the polygon, for placing labels
and, where meaningful, <set>_city.geojson (the City of Toronto's outline that year) and
<set>_munis.geojson (municipal outlines drawn from tracts).

Base layers (Lake Ontario and its shoreline) come from the School of Cities'
toronto-boundary-history repository (MIT licence; lake from OpenStreetMap), reprojected
from UTM 17N to WGS84.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

deliv = Path(sys.argv[1])
ref_layers = Path(sys.argv[2]) if len(sys.argv) > 2 else None
root = Path(__file__).resolve().parent.parent
out = root / "public" / "data" / "boundaries"
base_out = root / "public" / "data" / "base"
out.mkdir(parents=True, exist_ok=True)
base_out.mkdir(parents=True, exist_ok=True)
shp_dir = deliv / "boundaries" / "shp_wgs84"
tmp = Path(tempfile.mkdtemp())

# 1967 reorganisation of Metro: 13 municipalities became 6
MUNI_1967 = {
    "toronto": "toronto", "foresthill": "toronto", "swansea": "toronto",
    "eastyork": "eastyork", "leaside": "eastyork",
    "york": "york", "weston": "york",
    "etobicoke": "etobicoke", "mimico": "etobicoke", "newtoronto": "etobicoke", "longbranch": "etobicoke",
    "northyork": "northyork", "scarborough": "scarborough",
}


def ms(*args):
    r = subprocess.run(["mapshaper", *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr)


def in_city(geosid):
    return geosid == "toronto" or (geosid.startswith("tor") and geosid != "torontojunction")


def write(path, fc):
    path.write_text(json.dumps(fc, separators=(",", ":")))


def dissolve(src, field, dst, filt=None):
    args = ["-i", src]
    if filt:
        args += ["-filter", filt]
    args += ["-dissolve", field, "-each", "lx=+this.innerX.toFixed(5); ly=+this.innerY.toFixed(5)", "-o", dst, "format=geojson", "precision=0.00001", "force"]
    ms(*args)


munis1951 = tmp / "m1951.geojson"
ms("-i", shp_dir / "1951_municipalities" / "1951_municipalities_wgs84.shp",
   "-filter-fields", "geosid", "-o", munis1951, "format=geojson", "force")

for shp in sorted(shp_dir.glob("*/*_wgs84.shp")):
    name = shp.stem.replace("_wgs84", "")
    set_id = f"toronto_{name}"
    year = int(name[:4])
    is_ct = name.endswith("_ct")
    is_fed = name.endswith("_fed")
    simp = tmp / f"{set_id}.geojson"
    args = ["-i", shp, "encoding=utf8",
            "-simplify", "25%" if is_ct else "50%", "keep-shapes"]
    if is_ct:
        args += ["-join", munis1951, "largest-overlap", "fields=geosid", "prefix=m_"]
    args += ["-each", "area_km2=Math.round(area_km2*1000)/1000; lx=+this.innerX.toFixed(5); ly=+this.innerY.toFixed(5)",
             "-filter-fields", "geosid,geoname,area_km2,lx,ly" + (",m_geosid" if is_ct else ""),
             "-o", simp, "format=geojson", "precision=0.00001", "force"]
    ms(*args)

    fc = json.loads(simp.read_text())
    for f in fc["features"]:
        p = f["properties"]
        if is_ct:
            # Two tracts overlap no 1951 municipality: the Toronto Islands (City of Toronto) and, from 2001,
            # the Rouge land annexed from Pickering in the 1990s, which joined Scarborough
            m51 = p.pop("m_geosid", None) or ("scarborough" if p["lx"] > -79.2 else "toronto")
            p["muni"] = m51 if year < 1967 else MUNI_1967.get(m51, m51)
            p["incity"] = 1 if year >= 1998 or p["muni"] == "toronto" else 0
        else:
            p["incity"] = 0 if is_fed else int(in_city(p["geosid"]))
    dst = out / f"{set_id}.geojson"
    write(dst, fc)

    # City of Toronto outline for this year (not meaningful for electoral districts or post-1998)
    if not is_fed and year < 1998:
        dissolve(dst, "incity", out / f"{set_id}_city.geojson", "incity == 1")
    # Municipal outlines drawn from tracts (1951-1996: members of Metro; 2001+: former municipalities)
    if is_ct:
        dissolve(dst, "muni", out / f"{set_id}_munis.geojson")
    print(set_id, len(fc["features"]))

# Today's city limits
ms("-i", shp_dir / "2021_ct" / "2021_ct_wgs84.shp", "-dissolve", "-simplify", "25%", "keep-shapes",
   "-o", out / "city_outline.geojson", "format=geojson", "precision=0.00001", "force")

# Base layers from the reference project, UTM 17N (NAD83) -> WGS84
if ref_layers:
    layers = json.loads(ref_layers.read_text())
    for key in ["lake", "shore"]:  # inputs to build_shore.py
        g = layers[key]
        feat = g if g.get("type") == "Feature" else {"type": "Feature", "properties": {}, "geometry": g}
        src = tmp / f"{key}.json"
        write(src, {"type": "FeatureCollection", "features": [feat]})
        ms("-i", src, "-proj", "from=EPSG:26917", "crs=wgs84", "-simplify", "40%",
           "-o", base_out / f"{key}.geojson", "format=geojson", "precision=0.00001", "force")
        print("base", key)
