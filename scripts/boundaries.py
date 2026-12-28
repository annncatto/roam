"""Build the optional city outlines from the OSM US Layercake boundaries extract.

python -m pip install duckdb shapely
python scripts/boundaries.py /path/to/boundaries.parquet
© OpenStreetMap contributors, Open Database License 1.0.
"""

import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

import duckdb
from shapely import Point, from_wkb

ROOT = Path(__file__).resolve().parents[1]
# Cities that share a name with a larger division, or use a special local tier.
# These IDs still have to contain the selected coordinates.
EXACT = {
    "JP东京": 1543125,
    "GB伦敦": 175342,
    "FR巴黎": 7444,
    "US纽约": 175905,
    "US旧金山": 111968,
    "SG新加坡": 536780,
    "HK香港": 913110,
    "MO澳门": 1867188,
    "RU莫斯科": 102269,
    "DE柏林": 62422,
    "AT维也纳": 109166,
    "AR布宜诺斯艾利斯": 3082668,
    "ZA开普敦": 79604,
    "IS雷克雅未克": 2580605,
    "TH曼谷": 92277,
    "IN新德里": 21180662,
    "MX墨西哥城": 1376330,
    "PE利马": 1944670,
    "TR伊斯坦布尔": 223474,
    "NZ奥克兰": 17000522,
    "MY吉隆坡": 2939672,
}
# Administrative levels are country-specific. In particular a matching state,
# province or county name is not enough to call a polygon a city.
LEVELS = {
    "CN": (5, 6),
    "JP": (7,),
    "KR": (6,),
    "TW": (4, 7),
    "RU": (8, 6),
    "AU": (6,),
    "DE": (8, 6),
    "CA": (8, 6),
    "GB": (8,),
    "NZ": (6,),
    "PT": (7,),
    "PL": (7, 8),
    "CH": (8,),
    "FR": (8,),
    "UA": (9, 8),
    "US": (8,),
    "BR": (8,),
    "IT": (8,),
    "ES": (8,),
    "NL": (8,),
    "BE": (8,),
    "AT": (8,),
    "FI": (8,),
    "SE": (7,),
    "NO": (7,),
}


def norm(s):
    s = re.sub(r"^City of | City$| Municipality$|[市町村]$", "", s)
    return "".join(
        c for c in unicodedata.normalize("NFKD", s.casefold()) if c.isalnum()
    )


def priority(row, hit):
    code, name, en = row[:3]
    _, osm, level, local, english, chinese, simplified, place, kind = hit
    if code + name in EXACT:
        return 0 if osm == EXACT[code + name] else None
    levels = LEVELS.get(code, ())
    if code == "CN" and name in ("北京", "天津", "上海", "重庆"):
        levels = (4,)
    municipal = place in ("city", "town", "municipality") or kind in (
        "city",
        "town",
        "municipality",
    )
    if level not in levels and not municipal:
        return None
    if place in ("suburb", "county", "neighbourhood", "district", "province", "state"):
        return None
    known = (local or []) + (english or []) + (chinese or []) + (simplified or [])
    if not {norm(name), norm(en)}.intersection(norm(n) for n in known):
        return None
    return levels.index(level) if level in levels else len(levels)


def match(rows, source):
    db = duckdb.connect(
        config={
            "threads": 1,
            "memory_limit": "4500MB",
            "preserve_insertion_order": False,
        }
    )
    db.execute("SET enable_geoparquet_conversion=false")
    db.read_parquet(str(source)).create_view("osm")
    db.execute("create table cities(i int, lat double, lon double, x int)")
    db.executemany(
        "insert into cities values (?,?,?,?)",
        [(i, r[3], r[4], int(r[4] // 1)) for i, r in enumerate(rows)],
    )
    hits = db.execute("""
        with admin as (
          select id, try_cast(admin_level as int) as level, name,
            names['en'] as en, names['zh'] as zh, names['zh-Hans'] as hans,
            place, border_type, bbox.xmin as x1, bbox.xmax as x2,
            bbox.ymin as y1, bbox.ymax as y2
          from osm where boundary='administrative' and type='relation'
            and try_cast(admin_level as int) between 2 and 10 and bbox.ymax-bbox.ymin < 25
        ), grid as (
          select id,x1,x2,y1,y2,unnest(range(floor(x1)::int,floor(x2)::int+1)) as x from admin
        ), pairs as (
          select i,id from grid join cities using(x)
            where lon between x1 and x2 and lat between y1 and y2
        )
        select i,id,level,name,en,zh,hans,place,border_type from pairs join admin using(id)
    """).fetchall()
    todo = defaultdict(list)
    for hit in hits:
        i, osm = hit[:2]
        rank = priority(rows[i], hit)
        if rank is not None:
            todo[osm].append((rank, i))
    db.execute("create table wanted(id bigint)")
    db.executemany("insert into wanted values (?)", [(n,) for n in todo])
    query = db.execute(
        "select id,geometry from osm join wanted using(id) where type='relation'"
    )
    candidates = defaultdict(list)
    while batch := query.fetchmany(100):
        for osm, blob in batch:
            if not blob:
                continue
            area = from_wkb(blob)
            for rank, i in todo[osm]:
                lat, lon = rows[i][3:5]
                if area.covers(Point(lon, lat)):
                    candidates[i].append((rank, osm, area))
    for i, options in sorted(candidates.items()):
        best = min(rank for rank, _, _ in options)
        unique = [(osm, area) for rank, osm, area in options if rank == best]
        if len(unique) == 1:
            yield rows[i], *unique[0]


def encode(ring):
    # Standard encoded polyline, latitude then longitude, five decimal places.
    prev = [0, 0]
    buf = []
    for lon, lat in ring.coords:
        for i, c in enumerate((lat, lon)):
            current = round(c * 100000)
            step, prev[i] = current - prev[i], current
            n = step * 2 if step >= 0 else -step * 2 - 1
            while n >= 32:
                buf.append(chr((n & 31) + 95))
                n >>= 5
            buf.append(chr(n + 63))
    return "".join(buf)


def outline(area, lat, lon):
    polys = [area] if area.geom_type == "Polygon" else list(area.geoms)
    # Keep detached islands and holes. Put the part containing the city centre first.
    polys.sort(key=lambda p: (not p.covers(Point(lon, lat)), -p.area))
    paths = []
    for p in polys:
        if paths and p.area < 0.000001:
            continue
        tolerance = min(0.001, p.area**0.5 * 0.0015)
        simple = p.simplify(tolerance)
        paths.append(encode(simple.exterior))
        paths.extend(encode(hole) for hole in simple.interiors if hole.length > 0.004)
    return paths


def main():
    rows = json.loads((ROOT / "public/cities/world.json").read_text())[1]
    data = []
    for row, osm, area in match(rows, sys.argv[1]):
        code, name, _, lat, lon = row[:5]
        paths = outline(area, lat, lon)
        data.append([code, name, lat, lon, osm, paths])
    target = ROOT / "data/boundaries.jsonl"
    target.parent.mkdir(exist_ok=True)
    with target.open("w") as f:
        for entry in data:
            print(json.dumps(entry, ensure_ascii=False, separators=(",", ":")), file=f)
    print(len(data), "cities")


if __name__ == "__main__":
    main()
