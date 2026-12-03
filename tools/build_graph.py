#!/usr/bin/env python3
"""Builds the routing data the web page loads, from the Open GTA 6 Map data in public/upstream/.

Writes to public/generated/ (or $OUT_DIR):
  stops.json  the points on the route: collectibles, heists, gangs... (order = row/column order of dist.bin)
              + their categories, each with the section of the menu it goes under + build info
              (build.id ties the three files together; graph.json repeats it)
  graph.json  the routable network: road junction graph plus off-road / water links
  dist.bin    travel time between every pair of stops: the half of the S x S matrix above the diagonal,
              row by row, as unsigned 16-bit little-endian integers in tenths of a second
              (read by public/js/matrix.js)

Run with `python3 -I tools/build_graph.py` (the input JSON is third-party data; -I keeps the
interpreter from importing anything from the working directory).

Why this is more than "load roads.json": the published road lines are traced from images and do not
form a connected network (as published, 2/3 of line ends touch nothing). The steps below repair it:
  1. densify every road line, link lines that cross or touch (MERGE_R) and snap loose ends (END_SNAP)
  2. join the remaining disconnected pieces with the shortest possible straight links (a gap up to
     GAP_AS_ROAD is taken to be road the tracing missed; longer ones are off-road / water)
  3. attach every stop to its nearest road point, and to its nearest stops, with straight links
  4. contract chains of degree-2 vertices so the browser gets a small junction graph

Cost is travel time: each road keeps its upstream kind and is driven at SPEED_KMH for that kind.
A straight link is costed by how much of it lies over land (off-road speed) and over water (boat speed).
"""
import json
import math
import os
import re
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.sparse import coo_matrix, csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import Delaunay, cKDTree

ROOT = Path(__file__).resolve().parent.parent
UPSTREAM = ROOT / "public" / "upstream"
OUT = Path(os.environ["OUT_DIR"]) if os.environ.get("OUT_DIR") else ROOT / "public" / "generated"

# ---- speeds ----
# Edge kinds. 0-3 are the upstream road kinds, 4 and 5 are straight links.
KIND_NAMES = ["highway", "main", "street", "minor", "offroad", "water"]
HIGHWAY, MAIN, STREET, MINOR, OFFROAD, WATER = range(6)
# Average achievable speed per kind, km/h, in an ordinary car / on an ordinary boat.
#   highway  measured: a reviewer drove the southernmost road to the northernmost one on highways at
#            top speed in 10 min 53 s (Kotaku, 2026-11-18); that path is 23.0 km on this graph = 127 km/h
#   offroad  assumption: a mix of driving over open ground and sprinting (the same review's sprint
#            across the map works out at 10-12 km/h)
#   water    assumption: fan-site estimates put most boats at 75-120 km/h top speed
#   main, street, minor: assumptions (no measurements exist yet)
# Only the ratios change the route; METRES_PER_UNIT only scales the displayed times.
# SPEEDS="125,90,60,50,20,75" in the environment overrides the table (used to test sensitivity).
SPEED_KMH = [125.0, 90.0, 60.0, 50.0, 20.0, 75.0]
if os.environ.get("SPEEDS"):
    SPEED_KMH = [float(v) for v in os.environ["SPEEDS"].split(",")]
    assert len(SPEED_KMH) == len(KIND_NAMES)
METRES_PER_UNIT = 32.0  # 1 map unit = 32 game units, taken as metres
DIST_UNIT_SECONDS = 0.1  # resolution of the times stored in dist.bin (16 bits: up to 6553.5 s)
SEC_PER_UNIT = [METRES_PER_UNIT / (v / 3.6) for v in SPEED_KMH]  # seconds to travel one map unit

# ---- parameters (map units; the map is 1024 units square) ----
# What goes on the map: the sections of the page's menu, in order, and the upstream categories each
# one holds. Only locations of these categories become stops. "*Group" stands for every category that
# categories.json puts in that group.
SECTIONS = {
    "collectibles": ["*Collectibles"],
    "heists": ["bank", "payday", "safe", "smash", "store", "towatm", "fence"],
    "gangs": ["gang"],
    "drugs": ["lab"],
}
# Types of the upstream catch-all category "other" that get a category of their own here.
OWN_KINDS = {"Kitty Litter Lab": {"key": "lab", "name": "Kitty Litter labs", "colour": "#b388ff"}}
STEP = 0.1          # spacing of the densified road vertices
MERGE_R = 0.2       # road lines closer than this are linked (crossings, touching lanes)
RUNG_EVERY = 10     # ...but only once per this many vertices along a pair of parallel lines
END_SNAP = 0.8      # a line end this close to another line is joined to it
TINY_LOOP = 1.0     # closed lines shorter than this are tracing noise
GAP_AS_ROAD = 4.0   # a gap this short between two road pieces is a road the tracing missed, not open ground
STOP_NEIGHBOURS = 6     # direct straight links from each stop to its nearest stops...
STOP_NEIGHBOUR_MAX = 30.0  # ...when closer than this
SIMPLIFY = 0.015    # Douglas-Peucker tolerance for the exported road geometry
LAND_PX = 4         # resolution of the land mask, pixels per map unit
MIN_SECONDS = 1e-3  # cost of a zero-length link (scipy drops explicit zeros)


def load(name):
    return json.loads((UPSTREAM / "data" / name).read_text(encoding="utf-8"))


def screenshot_path(location):
    """The location's screenshot as a path under public/upstream/, or '' if it has none on disk."""
    path = location.get("screenshot") or ""
    # the value comes from third-party data and ends up in an <img src>: accept only plain file names
    if not re.fullmatch(r"screenshots/[A-Za-z0-9._-]+\.(webp|jpg|jpeg|png)", path):
        return ""
    return path if (UPSTREAM / path).is_file() else ""


def land_mask():
    """Land as a bitmap: outer rings filled, holes (lakes) cleared."""
    size = 1024 * LAND_PX
    img = Image.new("1", (size, size), 0)
    draw = ImageDraw.Draw(img)
    for poly in load("land.json"):
        for i, ring in enumerate(poly):
            if len(ring) >= 3:
                draw.polygon([(x * LAND_PX, y * LAND_PX) for x, y in ring], fill=1 if i == 0 else 0)
    return np.array(img, dtype=bool)


def district_names(points):
    """Name of the (approximate) district outline each point falls in, or ''."""
    districts = load("districts.json")
    size = 1024 * LAND_PX
    img = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(img)
    for i, d in enumerate(districts):
        for ring in d["rings"]:
            if len(ring) >= 3:
                draw.polygon([(x * LAND_PX, y * LAND_PX) for x, y in ring], fill=i + 1)
    grid = np.array(img)
    px = np.clip((points[:, 0] * LAND_PX).astype(int), 0, size - 1)
    py = np.clip((points[:, 1] * LAND_PX).astype(int), 0, size - 1)
    return [districts[v - 1]["name"] if v else "" for v in grid[py, px]]


def water_share(mask, a, b):
    """Fraction (0..1) of the straight line a-b that lies over water."""
    n = max(2, int(math.dist(a, b) / 0.25) + 1)
    t = np.linspace(0.0, 1.0, n)
    px = np.clip(((a[0] + (b[0] - a[0]) * t) * LAND_PX).astype(int), 0, mask.shape[1] - 1)
    py = np.clip(((a[1] + (b[1] - a[1]) * t) * LAND_PX).astype(int), 0, mask.shape[0] - 1)
    return round(1.0 - float(mask[py, px].mean()), 2)


def link_seconds(length, water):
    return length * ((1.0 - water) * SEC_PER_UNIT[OFFROAD] + water * SEC_PER_UNIT[WATER])


def simplify(pts, tol):
    """Douglas-Peucker on an (n, 2) array; returns the kept points."""
    n = len(pts)
    if n <= 2:
        return pts
    keep = np.zeros(n, bool)
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        a, b = pts[i], pts[j]
        seg = b - a
        length = math.hypot(seg[0], seg[1])
        rel = pts[i + 1 : j] - a
        if length == 0:
            d = np.hypot(rel[:, 0], rel[:, 1])
        else:
            d = np.abs(seg[0] * rel[:, 1] - seg[1] * rel[:, 0]) / length
        k = int(np.argmax(d))
        if d[k] > tol:
            m = i + 1 + k
            keep[m] = True
            stack.append((i, m))
            stack.append((m, j))
    return pts[keep]


def main():
    t0 = time.time()
    report = {}
    categories = load("categories.json")
    all_kinds = list(categories["kinds"]) + list(OWN_KINDS.values())
    section_of = {}  # category key -> section of the menu
    for section, members in SECTIONS.items():
        for member in members:
            keys = [k["key"] for k in categories["kinds"] if k.get("group") == member[1:]] if member.startswith("*") else [member]
            for key in keys:
                section_of.setdefault(key, section)
    locations = [
        {**l, "kind": OWN_KINDS[l.get("type")]["key"]} if l["kind"] == "other" and l.get("type") in OWN_KINDS else l
        for l in load("locations.json")
    ]
    stops = [l for l in locations if l["kind"] in section_of]
    S = len(stops)
    stop_xy = np.array([[l["x"], l["y"]] for l in stops], float)
    slower = lambda a, b: a if SPEED_KMH[a] <= SPEED_KMH[b] else b  # noqa: E731

    # ---- 1. densified road vertices and the edges along each line ----
    P, L, pos, ends, eu, ev, ek, line_kind = [], [], [], [], [], [], [], []
    dropped = 0
    for f in load("roads.json")["features"]:
        c = np.array(f["geometry"]["coordinates"], float)
        seg = np.hypot(*np.diff(c, axis=0).T)
        if (c[0] == c[-1]).all() and seg.sum() < TINY_LOOP:
            dropped += 1
            continue
        c = c[np.r_[True, seg > 0]]
        if len(c) < 2:
            continue
        seg = np.hypot(*np.diff(c, axis=0).T)
        out = [c[0]]
        for i, d in enumerate(seg):
            n = max(1, math.ceil(d / STEP))
            out.extend(c[i] + (c[i + 1] - c[i]) * (t / n) for t in range(1, n + 1))
        kind = KIND_NAMES.index(f["properties"].get("kind")) if f["properties"].get("kind") in KIND_NAMES[:4] else MINOR
        base = len(P)
        P.extend(out)
        L.extend([len(line_kind)] * len(out))
        pos.extend(range(len(out)))
        ends += [base, base + len(out) - 1]
        eu.extend(range(base, base + len(out) - 1))
        ev.extend(range(base + 1, base + len(out)))
        ek.extend([kind] * (len(out) - 1))
        line_kind.append(kind)
    P = np.array(P)
    L = np.array(L)
    pos = np.array(pos)
    line_kind = np.array(line_kind)
    N = len(P)
    eu, ev, ek = np.array(eu), np.array(ev), np.array(ek)
    el = np.hypot(*(P[eu] - P[ev]).T)  # edge length, map units
    ewater = np.zeros(len(eu))
    report["road_lines"] = len(line_kind)
    report["road_lines_dropped_as_noise"] = dropped
    report["road_km_by_kind"] = {
        KIND_NAMES[k]: round(float(el[ek == k].sum()) * METRES_PER_UNIT / 1000, 1) for k in range(4)
    }

    tree = cKDTree(P)

    # ---- 1b. link lines that cross or touch, one rung per RUNG_EVERY vertices ----
    pr = tree.query_pairs(MERGE_R, output_type="ndarray")
    pr = pr[L[pr[:, 0]] != L[pr[:, 1]]]
    swap = L[pr[:, 0]] > L[pr[:, 1]]
    pr[swap] = pr[swap][:, ::-1]
    d = np.hypot(*(P[pr[:, 0]] - P[pr[:, 1]]).T)
    key = np.stack([L[pr[:, 0]], L[pr[:, 1]], pos[pr[:, 0]] // RUNG_EVERY], axis=1)
    order = np.lexsort((d, key[:, 2], key[:, 1], key[:, 0]))
    key, pr, d = key[order], pr[order], d[order]
    first = np.r_[True, (np.diff(key, axis=0) != 0).any(axis=1)]
    joins, join_d = pr[first], d[first]

    # ---- 1c. snap loose line ends onto the nearest other line ----
    snaps, snap_d = [], []
    dd, ii = tree.query(P[ends], k=32, distance_upper_bound=END_SNAP)
    for r, v in enumerate(ends):
        for dist, u in zip(dd[r], ii[r]):
            if u < N and L[u] != L[v]:
                snaps.append((v, u))
                snap_d.append(dist)
                break
    joins = np.vstack([joins, np.array(snaps).reshape(-1, 2)])
    join_d = np.r_[join_d, snap_d]
    # a junction link is driven at the speed of the slower of the two roads it joins
    join_kind = [slower(a, b) for a, b in zip(line_kind[L[joins[:, 0]]], line_kind[L[joins[:, 1]]])]
    eu = np.r_[eu, joins[:, 0]]
    ev = np.r_[ev, joins[:, 1]]
    el = np.r_[el, join_d]
    ek = np.r_[ek, join_kind]
    ewater = np.r_[ewater, np.zeros(len(joins))]
    report["junction_links"] = int(len(joins))

    # ---- 2. bridge the disconnected pieces (Kruskal over Delaunay edges = shortest gaps) ----
    mask = land_mask()
    ncomp, lab = connected_components(coo_matrix((np.ones(len(eu)), (eu, ev)), shape=(N, N)), directed=False)
    sizes = np.bincount(lab[eu], weights=el, minlength=ncomp)
    report["road_pieces_before_bridging"] = int(ncomp)
    report["largest_piece_share_of_length"] = round(float(sizes.max() / sizes.sum()), 3)
    uniq, uidx = np.unique(P, axis=0, return_index=True)
    tri = Delaunay(uniq)
    s = tri.simplices
    cand = np.vstack([s[:, [0, 1]], s[:, [1, 2]], s[:, [0, 2]]])
    cand = uidx[cand]
    cand = cand[lab[cand[:, 0]] != lab[cand[:, 1]]]
    cd = np.hypot(*(P[cand[:, 0]] - P[cand[:, 1]]).T)
    parent = list(range(ncomp))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    links = []  # straight links: (node a, node b, length, water share)
    gaps = []  # short gaps, driven as road: (node a, node b, length, kind)
    for i in np.argsort(cd):
        a, b = cand[i]
        ra, rb = find(lab[a]), find(lab[b])
        if ra != rb:
            parent[ra] = rb
            if cd[i] <= GAP_AS_ROAD:
                gaps.append((a, b, cd[i], slower(line_kind[L[a]], line_kind[L[b]])))
            else:
                links.append((a, b, cd[i], water_share(mask, P[a], P[b])))
    if len(links) + len(gaps) != ncomp - 1:
        raise SystemExit(f"bridging left the road network in {ncomp - len(links) - len(gaps)} pieces")
    report["gaps_closed_as_road"] = len(gaps)
    report["gaps_closed_as_road_length"] = round(float(sum(g[2] for g in gaps)), 1)
    report["bridges"] = len(links)
    report["bridges_mostly_over_water"] = sum(1 for b in links if b[3] >= 0.5)
    report["bridge_length"] = round(float(sum(b[2] for b in links)), 1)
    report["longest_bridge"] = round(float(max((b[2] for b in links), default=0)), 1)
    eu = np.r_[eu, [g[0] for g in gaps]]
    ev = np.r_[ev, [g[1] for g in gaps]]
    el = np.r_[el, [g[2] for g in gaps]]
    ek = np.r_[ek, [g[3] for g in gaps]]
    ewater = np.r_[ewater, np.zeros(len(gaps))]

    # ---- 3. stops: node ids N..N+S-1, linked to the nearest road vertex and to nearby stops ----
    road_d, road_i = tree.query(stop_xy)
    for i in range(S):
        links.append((N + i, road_i[i], road_d[i], water_share(mask, stop_xy[i], P[road_i[i]])))
    stop_tree = cKDTree(stop_xy)
    nd, ni = stop_tree.query(stop_xy, k=STOP_NEIGHBOURS + 1, distance_upper_bound=STOP_NEIGHBOUR_MAX)
    seen = set()
    for i in range(S):
        for dist, j in zip(nd[i], ni[i]):
            if j >= S or j == i or (min(i, j), max(i, j)) in seen:
                continue
            seen.add((min(i, j), max(i, j)))
            links.append((N + i, N + j, dist, water_share(mask, stop_xy[i], stop_xy[j])))
    report["stop_to_road_distance_percentiles_50_90_99_max"] = [
        round(float(x), 2) for x in np.percentile(road_d, [50, 90, 99, 100])
    ]
    report["stops_further_than_5_units_from_a_road"] = int((road_d > 5).sum())

    eu = np.r_[eu, [l[0] for l in links]].astype(int)
    ev = np.r_[ev, [l[1] for l in links]].astype(int)
    el = np.r_[el, [l[2] for l in links]]
    ek = np.r_[ek, [WATER if l[3] >= 0.5 else OFFROAD for l in links]].astype(int)
    ewater = np.r_[ewater, [l[3] for l in links]]
    es = np.where(ek < OFFROAD, el * np.array(SEC_PER_UNIT)[ek], link_seconds(el, ewater))  # seconds
    T = N + S
    XY = np.vstack([P, stop_xy])

    # ---- 4. contract chains of degree-2 vertices between two road edges of the same kind ----
    adj = [[] for _ in range(T)]
    for e, (a, b) in enumerate(zip(eu.tolist(), ev.tolist())):
        adj[a].append(e)
        adj[b].append(e)
    kinds = ek.tolist()
    contractible = [
        v < N and len(adj[v]) == 2 and kinds[adj[v][0]] < OFFROAD and kinds[adj[v][0]] == kinds[adj[v][1]]
        for v in range(T)
    ]
    eul, evl, ell, esl, ewl = eu.tolist(), ev.tolist(), el.tolist(), es.tolist(), ewater.tolist()
    visited = [False] * len(eul)
    out_edges = []  # (a, b, kind, length, seconds, water share, [vertex ids])
    for a in range(T):
        if contractible[a]:
            continue
        for e in adj[a]:
            if visited[e]:
                continue
            visited[e] = True
            length, seconds = ell[e], esl[e]
            path = [a]
            cur = evl[e] if eul[e] == a else eul[e]
            while contractible[cur]:
                path.append(cur)
                e2 = adj[cur][0] if adj[cur][1] == e else adj[cur][1]
                if visited[e2]:
                    break
                visited[e2] = True
                length += ell[e2]
                seconds += esl[e2]
                e = e2
                cur = evl[e] if eul[e] == cur else eul[e]
            path.append(cur)
            if cur != a and not contractible[cur]:
                out_edges.append((a, cur, kinds[e], length, seconds, ewl[e], path))

    kept = sorted({e[0] for e in out_edges} | {e[1] for e in out_edges} | set(range(N, T)))
    new_id = {v: i for i, v in enumerate(kept)}
    K = len(kept)
    stop_base = new_id[N]
    assert all(new_id[N + i] == stop_base + i for i in range(S))

    edges_json = []
    gu, gv, gw = [], [], []
    geom_points = 0
    for a, b, kind, length, seconds, water, path in out_edges:
        seconds = max(round(seconds, 3), MIN_SECONDS)
        geom = simplify(XY[path], SIMPLIFY)[1:-1]
        geom_points += len(geom)
        edge = [new_id[a], new_id[b], kind, round(length, 3), seconds, [round(float(v), 2) for v in geom.ravel()]]
        if kind >= OFFROAD:
            edge.append(water)
        edges_json.append(edge)
        gu.append(new_id[a])
        gv.append(new_id[b])
        gw.append(seconds)
    report["graph_nodes"] = K
    report["graph_edges"] = len(edges_json)

    # ---- 5. stop-to-stop travel time matrix ----
    gu, gv, gw = np.array(gu), np.array(gv), np.array(gw)
    lo, hi = np.minimum(gu, gv), np.maximum(gu, gv)
    order = np.lexsort((gw, hi, lo))
    lo, hi, gw2 = lo[order], hi[order], gw[order]
    first = np.r_[True, (np.diff(lo) != 0) | (np.diff(hi) != 0)]  # quickest of parallel edges
    g = csr_matrix((gw2[first], (lo[first], hi[first])), shape=(K, K))
    M = np.empty((S, S), np.float32)
    for start in range(0, S, 128):
        idx = np.arange(start, min(S, start + 128)) + stop_base
        M[start : start + len(idx)] = dijkstra(g, directed=False, indices=idx)[:, stop_base : stop_base + S]
    if not np.isfinite(M).all():
        raise SystemExit("some stops cannot reach each other")
    M = np.minimum(M, M.T)

    # ---- write ----
    OUT.mkdir(parents=True, exist_ok=True)
    source = json.loads((UPSTREAM / "SOURCE.json").read_text(encoding="utf-8"))
    used = {l["kind"] for l in stops}
    district = district_names(stop_xy)
    # dist.bin. The times are symmetric, so half the matrix is enough, and tenths of a second in 16 bits
    # cover up to 1 h 49 min between two stops. Both are checked: a build that breaks either must fail
    # here rather than publish wrong times.
    if not np.isfinite(M).all():
        raise SystemExit("some stops cannot reach each other: the network is not connected")
    if float(np.abs(M - M.T).max()) > 1e-3:
        raise SystemExit("the travel-time matrix is not symmetric: dist.bin stores only half of it")
    packed = np.rint(M[np.triu_indices(S, 1)] / DIST_UNIT_SECONDS)
    if packed.size and float(packed.max()) > 65535:
        raise SystemExit(f"a travel time of {float(M.max()):.0f} s does not fit in dist.bin; raise DIST_UNIT_SECONDS")
    report["longest_time_between_two_stops_s"] = round(float(M.max()), 1)
    model = {"kinds": KIND_NAMES, "speed_kmh": SPEED_KMH, "metres_per_unit": METRES_PER_UNIT}
    # The three output files only make sense together. The page reads this id from stops.json and asks
    # for the other two with ?v=<id>, so a cached file from an older build can never be mixed in.
    build_id = time.strftime("%Y%m%d%H%M%S", time.gmtime()) + "-" + str(source.get("commit", ""))[:7]
    stops_json = {
        "source": source,
        "build": {"id": build_id, "sections": list(SECTIONS), **model, "report": report},
        "categories": [
            {"key": k["key"], "name": k["name"], "colour": k["colour"], "section": section_of[k["key"]]}
            for k in all_kinds
            if k["key"] in used
        ],
        "stops": [
            {
                "id": l["id"],
                "kind": l["kind"],
                "type": l.get("type") or "",
                "name": l.get("name") or l["id"],
                "x": l["x"],
                "y": l["y"],
                "area": l.get("area") or district[i],
                "description": l.get("description") or "",
                "screenshot": screenshot_path(l),
            }
            for i, l in enumerate(stops)
        ],
    }
    graph_json = {
        "build_id": build_id,
        **model,
        "dist": {"encoding": "u16-upper", "unit_seconds": DIST_UNIT_SECONDS},
        "stop_base": stop_base,
        "nodes": [round(float(v), 3) for v in XY[kept].ravel()],
        # [node a, node b, kind, length (map units), seconds, interior geometry, water share (links only)]
        "edges": edges_json,
    }
    graph_bytes = json.dumps(graph_json, separators=(",", ":")).encode("utf-8")
    # sizes of the two files the page downloads when a start is set, so it can show progress
    stops_json["build"]["bytes"] = {"graph": len(graph_bytes), "dist": int(packed.size) * 2}
    (OUT / "stops.json").write_text(json.dumps(stops_json, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "graph.json").write_bytes(graph_bytes)
    packed.astype("<u2").tofile(OUT / "dist.bin")

    report["stops"] = S
    report["stops_with_screenshot"] = sum(1 for s in stops_json["stops"] if s["screenshot"])
    report["geometry_points"] = geom_points
    print("speeds km/h", dict(zip(KIND_NAMES, SPEED_KMH)))
    for k, v in report.items():
        print(f"{k:50s} {v}")
    for name in ("stops.json", "graph.json", "dist.bin"):
        print(f"{name:12s} {(OUT / name).stat().st_size / 1e6:6.2f} MB")
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
