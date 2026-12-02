import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ENCODING, packedBytes, unpackTimes } from '../public/js/matrix.js';
import { Graph } from '../public/js/router.js';
import { createOptimiser, mulberry32, tourCost } from '../public/js/solver.js';

// A square of roads with one stop hanging off it:
//   0 === 1      0-1 is a highway, the rest are streets
//   |     |      stop (node 4) is linked to node 2 by a straight link, half of it over water
//   3 --- 2 ... 4
// Speeds are chosen so one map unit takes 1 s on a highway, 2 s on a street, 4 s off-road, 2 s by boat.
const tiny = {
  kinds: ['highway', 'main', 'street', 'minor', 'offroad', 'water'],
  speed_kmh: [36, 36, 18, 18, 9, 18],
  metres_per_unit: 10,
  stop_base: 4,
  nodes: [0, 0, 10, 0, 10, 10, 0, 10, 12, 10],
  // [a, b, kind, length, seconds, interior geometry, water share]
  edges: [
    [0, 1, 0, 10, 10, []],
    [1, 2, 2, 10, 20, []],
    [2, 3, 2, 14, 28, [5, 12]], // a detour through (5, 12)
    [3, 0, 2, 10, 20, []],
    [2, 4, 4, 2, 6, [], 0.5], // 1 unit off-road (4 s) + 1 unit by boat (2 s)
  ],
};

test('A* takes the cheapest way round and reports geometry by kind', () => {
  const g = new Graph(tiny);
  const path = g.path(3, 4);
  assert.equal(path.cost, 34); // 3-2 direct (28 s) + link (6 s), not 3-0-1-2 (50 s) + 6
  assert.deepEqual(path.nodes, [3, 2, 4]);
  const { parts, length, seconds } = g.describe(path);
  assert.deepEqual(parts, [
    { kind: 2, line: [0, 10, 5, 12, 10, 10] },
    { kind: 4, line: [10, 10, 12, 10] },
  ]);
  assert.deepEqual(length, [0, 0, 14, 0, 1, 1]); // the link's 2 units split by its water share
  assert.equal(seconds, 34);
  assert.equal(g.path(0, 0).cost, 0);
});

test('a faster road wins over a shorter one', () => {
  // 3 -> 1: by street 3-2-1 is 24 units and 48 s; by 3-0 (street) + 0-1 (highway) 20 units and 30 s
  const g = new Graph(tiny);
  assert.deepEqual(g.path(3, 1).nodes, [3, 0, 1]);
  assert.equal(g.path(3, 1).cost, 30);
});

test('costsFrom agrees with A*', () => {
  const g = new Graph(tiny);
  for (let from = 0; from < 5; from++) {
    const cost = g.costsFrom([{ node: from, cost: 0 }]);
    for (let v = 0; v < 5; v++) assert.equal(g.path(from, v).cost, cost[v], `${from} -> ${v}`);
  }
});

test('attach joins an arbitrary point to the nearest road and nearby stops', () => {
  const g = new Graph(tiny);
  const sources = g.attach(4, -1, [{ x: 12, y: 10 }], { maxStopDistance: 5 });
  assert.equal(sources.length, 2); // both ends of highway 0-1; the stop is too far
  const [a, b] = sources;
  assert.equal(a.node, 0);
  assert.equal(a.cost, 1 * 4 + 4 * 1); // 1 unit off-road to the road, then 4 units of highway
  assert.equal(b.node, 1);
  assert.equal(b.cost, 1 * 4 + 6 * 1);
  assert.deepEqual(a.parts, [
    { kind: 4, line: [4, -1, 4, 0] },
    { kind: 0, line: [4, 0, 0, 0] },
  ]);
  assert.deepEqual(a.length, [4, 0, 0, 0, 1, 0]);
});

test('dist.bin: half a matrix of 16-bit times unpacks to the full symmetric matrix', () => {
  // 4 stops: (0,1) (0,2) (0,3) (1,2) (1,3) (2,3), in tenths of a second
  const packed = new Uint16Array([10, 25, 65535, 7, 0, 300]);
  assert.equal(packed.byteLength, packedBytes(4));
  const stride = 5; // as in the worker: one extra row and column for the start
  const out = new Float32Array(stride * stride).fill(-1);
  assert.ok(unpackTimes(packed.buffer, 4, 0.1, out, stride));
  const at = (i, j) => Math.round(out[i * stride + j] * 10) / 10;
  assert.deepEqual([at(0, 1), at(0, 2), at(0, 3), at(1, 2), at(1, 3), at(2, 3)], [1, 2.5, 6553.5, 0.7, 0, 30]);
  for (let i = 0; i < 4; i++) {
    assert.equal(out[i * stride + i], 0);
    for (let j = 0; j < 4; j++) assert.equal(out[i * stride + j], out[j * stride + i]);
    assert.equal(out[i * stride + 4], -1, 'the start column is left alone');
    assert.equal(out[4 * stride + i], -1, 'the start row is left alone');
  }
  assert.equal(unpackTimes(new ArrayBuffer(10), 4, 0.1, out, stride), false, 'a buffer of the wrong size is refused');
});

const generated = new URL('../public/generated/', import.meta.url);

/** dist.bin unpacked the way the worker does it: seconds, row-major, rows `stride` long. */
function generatedTimes(S, stride) {
  const { dist } = JSON.parse(readFileSync(new URL('graph.json', generated), 'utf8'));
  assert.equal(dist.encoding, ENCODING);
  const file = readFileSync(new URL('dist.bin', generated));
  const out = new Float32Array(stride * stride);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  assert.ok(unpackTimes(buffer, S, dist.unit_seconds, out, stride), `dist.bin is ${file.byteLength} bytes, expected ${packedBytes(S)}`);
  return out;
}
test('generated data: the graph reproduces the cost matrix', { skip: !existsSync(new URL('graph.json', generated)) }, () => {
  const g = new Graph(JSON.parse(readFileSync(new URL('graph.json', generated), 'utf8')));
  const { stops } = JSON.parse(readFileSync(new URL('stops.json', generated), 'utf8'));
  const S = stops.length;
  const dist = generatedTimes(S, S);
  const rng = mulberry32(3);
  for (let k = 0; k < 300; k++) {
    const a = Math.floor(rng() * S);
    const b = Math.floor(rng() * S);
    const path = g.path(g.stopBase + a, g.stopBase + b);
    assert.ok(path, `no path ${a} -> ${b}`);
    const expected = dist[a * S + b];
    // the matrix is stored in tenths of a second, so it may be half a tenth off
    assert.ok(Math.abs(path.cost - expected) <= 0.05 + expected * 1e-3, `${a} -> ${b}: A* ${path.cost}, matrix ${expected}`);
  }
});

test('generated data: a full route is a valid order whose legs add up', { skip: !existsSync(new URL('graph.json', generated)) }, () => {
  const g = new Graph(JSON.parse(readFileSync(new URL('graph.json', generated), 'utf8')));
  const { stops } = JSON.parse(readFileSync(new URL('stops.json', generated), 'utf8'));
  const S = stops.length;
  const size = S + 1;
  const M = generatedTimes(S, size);
  const ids = Array.from({ length: S }, (_, i) => i);
  const opt = createOptimiser(M, size, S, ids);
  opt.descend();
  const tour = opt.tour();
  assert.deepEqual(
    [...tour].sort((a, b) => a - b),
    ids,
  );
  let legs = 0;
  for (let k = 1; k < tour.length; k++) legs += g.path(g.stopBase + tour[k - 1], g.stopBase + tour[k]).cost;
  const cost = tourCost(M, size, S, tour);
  // each leg may be half a tenth of a second off (see above)
  assert.ok(Math.abs(legs - cost) < cost * 1e-3 + 0.05 * tour.length, `legs ${legs} vs matrix ${cost}`);
});
