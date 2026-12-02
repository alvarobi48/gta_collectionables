// Open-path travelling-salesman heuristics over a dense cost matrix.
//
// The route is a path that begins at a fixed `start` node, visits every node in `ids` once and ends
// wherever is cheapest. D is a flat size*size matrix (row-major); it is assumed symmetric.
// Pure functions, no DOM: used by the worker and by the Node tests.

const EPS = 1e-7;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function tourCost(D, size, start, tour) {
  let cost = 0;
  let prev = start;
  for (const id of tour) {
    cost += D[prev * size + id];
    prev = id;
  }
  return cost;
}

/** Greedy nearest-neighbour path from `start` through `ids`. */
export function nearestNeighbourTour(D, size, start, ids) {
  const left = Array.from(ids);
  const tour = [];
  let cur = start;
  while (left.length) {
    let best = 0;
    let bestD = Infinity;
    const row = cur * size;
    for (let k = 0; k < left.length; k++) {
      const d = D[row + left[k]];
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    cur = left[best];
    tour.push(cur);
    left[best] = left[left.length - 1];
    left.pop();
  }
  return tour;
}

/**
 * Creates a resumable optimiser.
 *   seed: optional previous order (any ids not in `ids` are ignored, missing ones are appended
 *         greedily); without it the starting tour is nearest-neighbour.
 * Returns { descend(), perturb(iterations), tour(), cost() }:
 *   descend()  runs 2-opt + Or-opt local search to a local optimum
 *   perturb(n) runs n rounds of iterated local search (segment swap, repair, keep if better)
 */
export function createOptimiser(D, size, start, ids, { seed = null, neighbours = 10, rng = mulberry32(1) } = {}) {
  const m = ids.length + 1;
  const t = new Int32Array(m); // t[0] = start, then the visiting order
  const pos = new Int32Array(size).fill(-1);
  const active = new Uint8Array(size);
  for (const id of ids) active[id] = 1;

  // ---- starting tour ----
  let order;
  if (seed) {
    const seen = new Uint8Array(size);
    order = [];
    for (const id of seed) {
      if (active[id] && !seen[id]) {
        seen[id] = 1;
        order.push(id);
      }
    }
    // Stops the seed does not know: cheapest insertion into the existing order.
    for (const id of ids) {
      if (seen[id]) continue;
      let bestAt = order.length;
      let bestD = D[(order.length ? order[order.length - 1] : start) * size + id];
      let prev = start;
      for (let k = 0; k < order.length; k++) {
        const next = order[k];
        const d = D[prev * size + id] + D[id * size + next] - D[prev * size + next];
        if (d < bestD) {
          bestD = d;
          bestAt = k;
        }
        prev = next;
      }
      order.splice(bestAt, 0, id);
    }
  } else {
    order = nearestNeighbourTour(D, size, start, ids);
  }
  t[0] = start;
  for (let i = 1; i < m; i++) t[i] = order[i - 1];
  for (let i = 0; i < m; i++) pos[t[i]] = i;

  // ---- neighbour lists: the K cheapest other nodes on the tour, nearest first ----
  const K = Math.min(neighbours, m - 1);
  const nb = new Int32Array(m * K);
  {
    const bestD = new Float64Array(K);
    for (let i = 0; i < m; i++) {
      const a = t[i];
      const row = a * size;
      let count = 0;
      for (let j = 0; j < m; j++) {
        if (j === i) continue;
        const c = t[j];
        const d = D[row + c];
        if (count === K && d >= bestD[K - 1]) continue;
        let k = count < K ? count++ : K - 1;
        while (k > 0 && bestD[k - 1] > d) {
          bestD[k] = bestD[k - 1];
          nb[i * K + k] = nb[i * K + k - 1];
          k--;
        }
        bestD[k] = d;
        nb[i * K + k] = c;
      }
    }
  }
  const nbRow = new Int32Array(size).fill(-1); // node id -> its row in nb (the position it had at creation)
  for (let i = 0; i < m; i++) nbRow[t[i]] = i * K;

  let cost = tourCost(D, size, start, order);

  // ---- work queue of nodes whose surroundings changed ----
  const queue = new Int32Array(m);
  const queued = new Uint8Array(size);
  let qHead = 0;
  let qLen = 0;
  const push = (id) => {
    if (id < 0 || queued[id]) return;
    queued[id] = 1;
    queue[(qHead + qLen) % m] = id;
    qLen++;
  };
  const pop = () => {
    const id = queue[qHead];
    qHead = (qHead + 1) % m;
    qLen--;
    queued[id] = 0;
    return id;
  };
  const dist = (a, b) => D[a * size + b];

  /** Reverses t[i+1..j]: replaces edges (t[i],t[i+1]) and (t[j],t[j+1]) by (t[i],t[j]) and (t[i+1],t[j+1]). */
  function reverse(i, j) {
    push(t[i]);
    push(t[i + 1]);
    push(t[j]);
    if (j + 1 < m) push(t[j + 1]);
    for (let lo = i + 1, hi = j; lo < hi; lo++, hi--) {
      const x = t[lo];
      t[lo] = t[hi];
      t[hi] = x;
      pos[t[lo]] = lo;
      pos[t[hi]] = hi;
    }
  }

  const seg = new Int32Array(3);
  /** Moves t[s..e] to just after node `anchor` (which is outside the segment), optionally reversed. */
  function moveSegment(s, e, anchor, reversed) {
    const len = e - s + 1;
    for (let k = 0; k < len; k++) seg[k] = reversed ? t[e - k] : t[s + k];
    const ia = pos[anchor];
    let from;
    let to;
    if (ia < s) {
      t.copyWithin(ia + 1 + len, ia + 1, s);
      for (let k = 0; k < len; k++) t[ia + 1 + k] = seg[k];
      from = ia + 1;
      to = e;
    } else {
      t.copyWithin(s, e + 1, ia + 1);
      for (let k = 0; k < len; k++) t[ia - len + 1 + k] = seg[k];
      from = s;
      to = ia;
    }
    for (let k = from; k <= to; k++) pos[t[k]] = k;
  }

  function tryTwoOpt(a) {
    const i = pos[a];
    const row = nbRow[a];
    const b = i + 1 < m ? t[i + 1] : -1;
    const dab = b >= 0 ? dist(a, b) : 0;
    // New edge (a, c) replacing the edge after a and the edge after c.
    for (let k = 0; k < K; k++) {
      const c = nb[row + k];
      const dac = dist(a, c);
      if (b >= 0 && dac >= dab - EPS) break;
      const j = pos[c];
      const d = j + 1 < m ? t[j + 1] : -1;
      if (c === b || d === a) continue;
      const delta = dac + (b >= 0 && d >= 0 ? dist(b, d) : 0) - dab - (d >= 0 ? dist(c, d) : 0);
      if (delta < -EPS) {
        reverse(Math.min(i, j), Math.max(i, j));
        cost += delta;
        return true;
      }
    }
    // New edge (a, c) replacing the edge before a and the edge before c.
    if (i >= 1) {
      const p = t[i - 1];
      const dpa = dist(p, a);
      for (let k = 0; k < K; k++) {
        const c = nb[row + k];
        const dac = dist(a, c);
        if (dac >= dpa - EPS) break;
        const j = pos[c];
        if (j === 0) continue;
        const q = t[j - 1];
        if (c === p || q === a) continue;
        const delta = dac + dist(p, q) - dpa - dist(q, c);
        if (delta < -EPS) {
          reverse(Math.min(i, j) - 1, Math.max(i, j) - 1);
          cost += delta;
          return true;
        }
      }
    }
    return false;
  }

  /** Or-opt: relocate the segment t[s..e] (1 to 3 nodes) somewhere cheaper, in either direction. */
  function trySegment(s, e) {
    const s1 = t[s];
    const s2 = t[e];
    const p = t[s - 1];
    const n = e + 1 < m ? t[e + 1] : -1;
    const removeGain = dist(p, s1) + (n >= 0 ? dist(s2, n) - dist(p, n) : 0);
    if (removeGain <= EPS) return false;
    for (let side = 0; side < 2; side++) {
      const x = side === 0 ? s1 : s2; // the end of the segment that will touch c
      const y = side === 0 ? s2 : s1;
      const row = nbRow[x];
      for (let k = 0; k < K; k++) {
        const c = nb[row + k];
        const dxc = dist(x, c);
        if (dxc >= removeGain - EPS) break;
        const jc = pos[c];
        if (jc >= s && jc <= e) continue;
        // ... c, x .. y, d ...
        const d = c === p ? n : jc + 1 < m ? t[jc + 1] : -1;
        let delta = dxc + (d >= 0 ? dist(y, d) - dist(c, d) : 0) - removeGain;
        if (delta < -EPS) {
          push(p);
          push(n);
          push(s1);
          push(s2);
          push(c);
          push(d);
          moveSegment(s, e, c, x !== s1);
          cost += delta;
          return true;
        }
        // ... q, y .. x, c ...
        if (jc > 0) {
          const q = c === n ? p : t[jc - 1];
          delta = dist(q, y) + dxc - dist(q, c) - removeGain;
          if (delta < -EPS) {
            push(p);
            push(n);
            push(s1);
            push(s2);
            push(c);
            push(q);
            moveSegment(s, e, q, y !== s1);
            cost += delta;
            return true;
          }
        }
      }
    }
    return false;
  }

  function tryOrOpt(a) {
    for (let len = 1; len <= 3; len++) {
      const i = pos[a];
      if (i === 0) return false;
      if (i + len - 1 < m && trySegment(i, i + len - 1)) return true;
      if (len > 1 && i - len + 1 >= 1 && trySegment(i - len + 1, i)) return true;
    }
    return false;
  }

  function drain() {
    while (qLen) {
      const a = pop();
      if (tryTwoOpt(a) || tryOrOpt(a)) push(a);
    }
  }

  function descend() {
    for (let i = 0; i < m; i++) push(t[i]);
    drain();
  }

  const backup = new Int32Array(m);
  function perturb(iterations) {
    if (m < 5) return;
    for (let it = 0; it < iterations; it++) {
      backup.set(t);
      const before = cost;
      // Swap two adjacent segments: ... a [A] [B] z ...  ->  ... a [B] [A] z ...
      const maxLen = Math.min(30, (m - 2) >> 1);
      const l1 = 1 + Math.floor(rng() * maxLen);
      const l2 = 1 + Math.floor(rng() * maxLen);
      const i = Math.floor(rng() * (m - l1 - l2)); // segment A starts at i + 1
      const a = t[i];
      const a1 = t[i + 1];
      const a2 = t[i + l1];
      const b1 = t[i + l1 + 1];
      const b2 = t[i + l1 + l2];
      const z = i + l1 + l2 + 1 < m ? t[i + l1 + l2 + 1] : -1;
      cost += dist(a, b1) + dist(b2, a1) + (z >= 0 ? dist(a2, z) - dist(b2, z) : 0) - dist(a, a1) - dist(a2, b1);
      const tmp = t.slice(i + 1, i + l1 + 1);
      t.copyWithin(i + 1, i + l1 + 1, i + l1 + l2 + 1);
      t.set(tmp, i + 1 + l2);
      for (let k = i + 1; k <= i + l1 + l2; k++) pos[t[k]] = k;
      push(a);
      push(a1);
      push(a2);
      push(b1);
      push(b2);
      push(z);
      drain();
      if (cost >= before - EPS) {
        t.set(backup);
        for (let k = 0; k < m; k++) pos[t[k]] = k;
        cost = before;
      }
    }
  }

  return {
    descend,
    perturb,
    tour: () => Array.from(t.subarray(1)),
    cost: () => cost,
  };
}
