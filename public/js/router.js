// The routable network (road junction graph + off-road / water links) and path finding on it.
// Built from public/generated/graph.json. Pure code, no DOM: used by the worker and the Node tests.
//
// Node ids: 0..stopBase-1 are road vertices, stopBase + i is stop i of stops.json.
// Edge kinds: 0 highway, 1 main, 2 street, 3 minor (roads), 4 off-road, 5 water (straight links).
// An edge's cost is its travel time in seconds. No edge is faster than the fastest kind, so
// straight-line distance at that speed is an admissible A* heuristic.

const OFFROAD = 4;
const WATER = 5;

export class Graph {
  constructor(json) {
    this.kinds = json.kinds;
    this.speedKmh = json.speed_kmh;
    // seconds to travel one map unit, per kind
    this.secPerUnit = json.speed_kmh.map((v) => json.metres_per_unit / (v / 3.6));
    this.fastest = Math.min(...this.secPerUnit);
    this.stopBase = json.stop_base;
    const n = json.nodes.length / 2;
    this.n = n;
    this.xy = Float32Array.from(json.nodes);
    const edges = json.edges;
    const E = edges.length;
    this.E = E;
    this.ea = new Int32Array(E);
    this.eb = new Int32Array(E);
    this.ekind = new Uint8Array(E);
    this.elen = new Float32Array(E); // length, map units
    this.ecost = new Float32Array(E); // seconds
    this.ewater = new Float32Array(E); // share of a straight link that is over water
    this.egeom = new Array(E); // interior points [x, y, x, y, ...] between the two end nodes
    const deg = new Int32Array(n + 1);
    for (let e = 0; e < E; e++) {
      const [a, b, kind, length, seconds, geom, water] = edges[e];
      this.ea[e] = a;
      this.eb[e] = b;
      this.ekind[e] = kind;
      this.elen[e] = length;
      this.ecost[e] = seconds;
      this.ewater[e] = water || 0;
      this.egeom[e] = geom;
      deg[a + 1]++;
      deg[b + 1]++;
    }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.head = deg; // CSR: edges of node v are adj[head[v] .. head[v + 1])
    this.adj = new Int32Array(2 * E);
    const fill = this.head.slice(0, n);
    for (let e = 0; e < E; e++) {
      this.adj[fill[this.ea[e]]++] = e;
      this.adj[fill[this.eb[e]]++] = e;
    }
    // search state, reused between searches through a generation stamp
    this.g = new Float64Array(n);
    this.stamp = new Int32Array(n);
    this.done = new Int32Array(n);
    this.via = new Int32Array(n);
    this.generation = 0;
    this.heapNode = [];
    this.heapKey = [];
  }

  // ---- binary heap of (key, node) ----
  _push(key, node) {
    const hk = this.heapKey;
    const hn = this.heapNode;
    let i = hk.length;
    hk.push(key);
    hn.push(node);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hk[p] <= key) break;
      hk[i] = hk[p];
      hn[i] = hn[p];
      i = p;
    }
    hk[i] = key;
    hn[i] = node;
  }

  _pop() {
    const hk = this.heapKey;
    const hn = this.heapNode;
    const top = hn[0];
    const key = hk.pop();
    const node = hn.pop();
    const len = hk.length;
    if (len) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= len) break;
        if (c + 1 < len && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= key) break;
        hk[i] = hk[c];
        hn[i] = hn[c];
        i = c;
      }
      hk[i] = key;
      hn[i] = node;
    }
    return top;
  }

  /**
   * A* from node `from` to node `to`.
   * Returns { cost (seconds), edges: [edge ids in travel order], nodes: [from, ..., to] } or null.
   */
  path(from, to) {
    const { xy, g, stamp, done, via, head, adj, ea, eb, ecost, fastest } = this;
    const gen = ++this.generation;
    const tx = xy[2 * to];
    const ty = xy[2 * to + 1];
    this.heapKey.length = 0;
    this.heapNode.length = 0;
    g[from] = 0;
    stamp[from] = gen;
    via[from] = -1;
    this._push(fastest * Math.hypot(xy[2 * from] - tx, xy[2 * from + 1] - ty), from);
    while (this.heapKey.length) {
      const u = this._pop();
      if (done[u] === gen) continue;
      done[u] = gen;
      if (u === to) break;
      const gu = g[u];
      for (let k = head[u]; k < head[u + 1]; k++) {
        const e = adj[k];
        const v = ea[e] === u ? eb[e] : ea[e];
        if (done[v] === gen) continue;
        const gv = gu + ecost[e];
        if (stamp[v] !== gen || gv < g[v]) {
          stamp[v] = gen;
          g[v] = gv;
          via[v] = e;
          this._push(gv + fastest * Math.hypot(xy[2 * v] - tx, xy[2 * v + 1] - ty), v);
        }
      }
    }
    if (done[to] !== gen) return null;
    const edges = [];
    const nodes = [to];
    for (let v = to; via[v] >= 0;) {
      const e = via[v];
      edges.push(e);
      v = ea[e] === v ? eb[e] : ea[e];
      nodes.push(v);
    }
    edges.reverse();
    nodes.reverse();
    return { cost: g[to], edges, nodes };
  }

  /** Dijkstra from several sources [{ node, cost }]; returns the seconds to every node (Float64Array). */
  costsFrom(sources) {
    const { n, head, adj, ea, eb, ecost } = this;
    const dist = new Float64Array(n).fill(Infinity);
    this.heapKey.length = 0;
    this.heapNode.length = 0;
    for (const s of sources) {
      if (s.cost < dist[s.node]) {
        dist[s.node] = s.cost;
        this._push(s.cost, s.node);
      }
    }
    const settled = new Uint8Array(n);
    while (this.heapKey.length) {
      const u = this._pop();
      if (settled[u]) continue;
      settled[u] = 1;
      const du = dist[u];
      for (let k = head[u]; k < head[u + 1]; k++) {
        const e = adj[k];
        const v = ea[e] === u ? eb[e] : ea[e];
        const dv = du + ecost[e];
        if (dv < dist[v]) {
          dist[v] = dv;
          this._push(dv, v);
        }
      }
    }
    return dist;
  }

  /** The full polyline of edge e as [x, y, ...], travelling from node `from`. */
  edgeLine(e, from) {
    const a = this.ea[e];
    const b = this.eb[e];
    const geom = this.egeom[e];
    const line = [this.xy[2 * a], this.xy[2 * a + 1], ...geom, this.xy[2 * b], this.xy[2 * b + 1]];
    if (from === a) return line;
    const out = new Array(line.length);
    for (let i = 0; i < line.length; i += 2) {
      out[i] = line[line.length - 2 - i];
      out[i + 1] = line[line.length - 1 - i];
    }
    return out;
  }

  /**
   * Turns a path into drawable parts: consecutive edges of the same kind are merged.
   * Returns { parts: [{ kind, line: [x, y, ...] }], length: [map units per kind], seconds }.
   * A straight link's length is split between off-road and water by its water share.
   */
  describe(path) {
    const parts = [];
    const length = this.kinds.map(() => 0);
    let seconds = 0;
    let node = path.nodes[0];
    for (const e of path.edges) {
      const kind = this.ekind[e];
      const line = this.edgeLine(e, node);
      seconds += this.ecost[e];
      if (kind >= OFFROAD) {
        length[OFFROAD] += this.elen[e] * (1 - this.ewater[e]);
        length[WATER] += this.elen[e] * this.ewater[e];
      } else {
        length[kind] += this.elen[e];
      }
      const last = parts[parts.length - 1];
      if (last && last.kind === kind) {
        for (let i = 2; i < line.length; i++) last.line.push(line[i]);
      } else {
        parts.push({ kind, line });
      }
      node = this.ea[e] === node ? this.eb[e] : this.ea[e];
    }
    return { parts, length, seconds };
  }

  /**
   * Where an arbitrary map point joins the network. Returns the Dijkstra sources for it:
   * the two ends of the nearest road (reached by a straight line to the road at off-road speed,
   * then along it) and the nearest stops (reached by a straight line). Each source carries the
   * drawable parts and per-kind lengths from the point to its node; `cost` is in seconds.
   */
  attach(x, y, stops, { nearestStops = 6, maxStopDistance = 30 } = {}) {
    const walk = this.secPerUnit[OFFROAD];
    const lengths = (entries) => this.kinds.map((_, k) => entries[k] || 0);
    const sources = [];
    // nearest point on any road edge (brute force: ~100k segments)
    let best = null;
    for (let e = 0; e < this.E; e++) {
      if (this.ekind[e] >= OFFROAD) continue;
      const line = this.edgeLine(e, this.ea[e]);
      for (let i = 0; i + 3 < line.length; i += 2) {
        const ax = line[i];
        const ay = line[i + 1];
        const dx = line[i + 2] - ax;
        const dy = line[i + 3] - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + dx * t;
        const py = ay + dy * t;
        const d2 = (x - px) * (x - px) + (y - py) * (y - py);
        if (!best || d2 < best.d2) best = { d2, e, i, px, py, line };
      }
    }
    if (best) {
      const { e, i, px, py, line } = best;
      const kind = this.ekind[e];
      const reach = Math.sqrt(best.d2);
      const toA = [px, py];
      let lenA = 0;
      for (let k = i; k >= 0; k -= 2) {
        lenA += Math.hypot(toA[toA.length - 2] - line[k], toA[toA.length - 1] - line[k + 1]);
        toA.push(line[k], line[k + 1]);
      }
      const toB = [px, py];
      let lenB = 0;
      for (let k = i + 2; k < line.length; k += 2) {
        lenB += Math.hypot(toB[toB.length - 2] - line[k], toB[toB.length - 1] - line[k + 1]);
        toB.push(line[k], line[k + 1]);
      }
      // time along the part of the edge actually driven, in proportion to its drawn length
      const perUnit = lenA + lenB > 0 ? this.ecost[e] / (lenA + lenB) : 0;
      const straight = { kind: OFFROAD, line: [x, y, px, py] };
      for (const [node, len, line2] of [
        [this.ea[e], lenA, toA],
        [this.eb[e], lenB, toB],
      ]) {
        sources.push({
          node,
          cost: reach * walk + len * perUnit,
          parts: [straight, { kind, line: line2 }],
          length: lengths({ [OFFROAD]: reach, [kind]: len }),
        });
      }
    }
    const near = stops
      .map((s, i) => ({ i, d: Math.hypot(s.x - x, s.y - y) }))
      .filter((s) => s.d <= maxStopDistance)
      .sort((a, b) => a.d - b.d)
      .slice(0, nearestStops);
    for (const s of near) {
      sources.push({
        node: this.stopBase + s.i,
        cost: Math.max(s.d * walk, 1e-3),
        parts: [{ kind: OFFROAD, line: [x, y, stops[s.i].x, stops[s.i].y] }],
        length: lengths({ [OFFROAD]: s.d }),
      });
    }
    return sources;
  }
}
