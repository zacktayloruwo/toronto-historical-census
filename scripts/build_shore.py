"""Make Lake Ontario and its shoreline agree with the project's own boundaries (requires mapshaper).

Run after build_boundaries.py (needs numpy):
    python scripts/build_shore.py

The census footprints grow from 617 km² (1851) to 634 km² (2021) as the waterfront is filled in,
so each census year has its own shoreline. This writes:

  base/lake_full.geojson   the lake to draw under the census areas: the School of Cities lake, plus
                           any waterfront that some census year treats as water (later landfill), plus
                           slivers between the project's shoreline and OpenStreetMap's.
                           Each year's areas are drawn on top, so the lake meets that year's shoreline.
  base/shore_outside.geojson  the School of Cities shoreline east and west of the city only.
  boundaries/<set>_shore.geojson  the shoreline of each (non-electoral) set: the stretches of its
                           outer edge that face the lake.
"""
import json
import subprocess

import numpy as np
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parent.parent
data = root / "public" / "data"
bnd = data / "boundaries"
base = data / "base"
tmp = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
tmp.mkdir(parents=True, exist_ok=True)

# Only the waterfront between Etobicoke Creek and the Rouge can gain or lose lake. East of -79.16 lies
# the land annexed from Pickering in the 1990s, which is missing from earlier footprints but was never water.
SPAN = "-79.548,43.40,-79.16,43.90"


def ms(*args):
    r = subprocess.run(["mapshaper", *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"mapshaper {' '.join(map(str, args))}\n{r.stderr}")


sets = sorted(p.stem for p in bnd.glob("toronto_*.geojson")
              if not any(t in p.stem for t in ("_city", "_munis", "_shore", "_fed")))

# 1. footprint of every set
fps = []
for s in sets:
    fp = tmp / f"fp_{s}.json"
    ms("-i", bnd / f"{s}.geojson", "-dissolve", "-o", fp, "format=geojson", "force")
    fps.append(fp)

# 2. union (ever part of the city) and intersection (part of it in every census)
union = tmp / "union.json"
ms("-i", *fps, "combine-files", "-merge-layers", "force", "-dissolve", "-o", union, "format=geojson", "force")
inter = tmp / "inter.json"
ms("-i", fps[0], *sum([["-clip", f] for f in fps[1:]], []), "-o", inter, "format=geojson", "force")

lake = base / "lake.geojson"
lake_touch = tmp / "lake_touch.json"
ms("-i", lake, "-buffer", "120", "-o", lake_touch, "format=geojson", "force")
union_touch = tmp / "union_touch.json"
ms("-i", union, "-buffer", "120", "-o", union_touch, "format=geojson", "force")


def touching(src, dst, *masks, clip=False, extra_filter="true"):
    """Explode src into pieces and keep those that touch every mask polygon."""
    args = ["-i", src] + (["-clip", f"bbox={SPAN}"] if clip else []) + [
        "-explode", "-each", "a=this.area, cx=this.centroidX"]
    for i, m in enumerate(masks):
        args += ["-join", m, f"calc=n{i}=count()", "largest-overlap"]
    cond = " && ".join([f"n{i} > 0" for i in range(len(masks))] + [extra_filter])
    args += ["-filter", cond, "-o", dst, "format=geojson", "force"]
    ms(*args)


# 3. waterfront that some census treats as water: in the union, not in the intersection, touching the lake
diff = tmp / "diff.json"
ms("-i", union, "-erase", inter, "-o", diff, "format=geojson", "force")
landfill = tmp / "landfill.json"
touching(diff, landfill, lake_touch, clip=True)

# 4. slivers that are land in OpenStreetMap but outside the project's shoreline (and bits of Leslie
#    Spit the project leaves out): small pieces of (box - city - lake) touching the lake, along the city's waterfront
box = tmp / "box.json"
ms("-i", union, "-buffer", "3000", "-o", box, "format=geojson", "force")
rest = tmp / "rest.json"
ms("-i", box, "-erase", union, "-erase", lake, "-o", rest, "format=geojson", "force")
slivers = tmp / "slivers.json"
x0, _, x1, _ = map(float, SPAN.split(","))
touching(rest, slivers, lake_touch, extra_filter=f"a < 3e6 && cx > {x0} && cx < {x1}")

# 5. the lake to draw under the census areas
ms("-i", lake, landfill, slivers, "combine-files", "-merge-layers", "force", "-dissolve",
   "-o", base / "lake_full.geojson", "format=geojson", "precision=0.00001", "force")

# 6. each set's shoreline: the stretches of its outer edge that lie on water (mapshaper will not clip
#    lines with the lake polygon reliably, so test each edge's midpoint here)
water_zone = tmp / "water_zone.json"
ms("-i", base / "lake_full.geojson", "-buffer", "60", "-o", water_zone, "format=geojson", "force")


def geoms(fc):
    if fc["type"] == "FeatureCollection":
        return [f["geometry"] for f in fc["features"]]
    return fc.get("geometries") or [fc]


def rings(fc):
    out = []
    for g in geoms(fc):
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            out += [np.asarray(r, float) for r in poly]
    return out


zone_edges = []
for r in rings(json.loads(water_zone.read_text())):
    zone_edges.append((r[:-1], r[1:]))
za = np.concatenate([e[0] for e in zone_edges])
zb = np.concatenate([e[1] for e in zone_edges])


def inside(pts):
    """Even-odd point-in-polygon for many points against the water zone."""
    x, y = pts[:, 0:1], pts[:, 1:2]
    ax, ay, bx, by = za[:, 0], za[:, 1], zb[:, 0], zb[:, 1]
    hit = np.zeros(len(pts), bool)
    for i in range(0, len(ax), 4000):
        s_ = slice(i, i + 4000)
        crosses = (ay[s_] > y) != (by[s_] > y)
        xint = ax[s_] + (y - ay[s_]) * (bx[s_] - ax[s_]) / np.where(by[s_] == ay[s_], 1e-12, by[s_] - ay[s_])
        hit ^= (np.count_nonzero(crosses & (x < xint), axis=1) % 2).astype(bool)
    return hit


for s_id, fp in zip(sets, fps):
    lines = []
    for r in rings(json.loads(fp.read_text())):
        mid = (r[:-1] + r[1:]) / 2
        wet = inside(mid)
        run = []
        for k, w in enumerate(wet):
            if w:
                if not run:
                    run = [r[k].tolist()]
                run.append(r[k + 1].tolist())
            elif run:
                lines.append(run)
                run = []
        if run:
            lines.append(run)
    lines = [[[round(c, 5) for c in p] for p in ln] for ln in lines if len(ln) > 1]
    (bnd / f"{s_id}_shore.geojson").write_text(json.dumps(
        {"type": "Feature", "properties": {}, "geometry": {"type": "MultiLineString", "coordinates": lines}},
        separators=(",", ":")))

# 7. the School of Cities shoreline beyond the city's ends
union_wide = tmp / "union_wide.json"
ms("-i", union, landfill, slivers, "combine-files", "-merge-layers", "force", "-dissolve",
   "-buffer", "40", "-o", union_wide, "format=geojson", "force")
ms("-i", base / "shore.geojson", "-erase", f"bbox={SPAN}", "-erase", union_wide, "-explode",
   "-each", "L=this.length", "-filter", "L > 400", "-dissolve",
   "-o", base / "shore_outside.geojson", "format=geojson", "precision=0.00001", "force")
print("ok:", len(sets), "shorelines")
