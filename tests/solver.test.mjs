import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOptimiser, mulberry32, nearestNeighbourTour, tourCost } from '../public/js/solver.js';

/** Random points in the unit square; node n is the start. Returns the (n + 1)^2 matrix. */
function instance(n, seed, freeStart = false) {
  const rng = mulberry32(seed);
  const pts = Array.from({ length: n + 1 }, () => [rng(), rng()]);
  const size = n + 1;
  const D = new Float32Array(size * size);
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) {
      D[i * size + j] = freeStart && (i === n || j === n) ? 0 : Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    }
  }
  return { D, size, start: n, ids: Array.from({ length: n }, (_, i) => i) };
}

function assertPermutation(tour, ids) {
  assert.equal(tour.length, ids.length);
  assert.deepEqual(
    [...tour].sort((a, b) => a - b),
    [...ids].sort((a, b) => a - b),
  );
}

function bruteForce(D, size, start, ids) {
  let best = Infinity;
  const walk = (prev, left, cost) => {
    if (cost >= best) return;
    if (!left.length) {
      best = cost;
      return;
    }
    for (let k = 0; k < left.length; k++) {
      walk(left[k], [...left.slice(0, k), ...left.slice(k + 1)], cost + D[prev * size + left[k]]);
    }
  };
  walk(start, ids, 0);
  return best;
}

test('finds the optimal path on small instances', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const freeStart of [false, true]) {
      const { D, size, start, ids } = instance(8, seed, freeStart);
      const opt = createOptimiser(D, size, start, ids);
      opt.descend();
      opt.perturb(300);
      const tour = opt.tour();
      assertPermutation(tour, ids);
      assert.ok(Math.abs(tourCost(D, size, start, tour) - bruteForce(D, size, start, ids)) < 1e-5, `seed ${seed}`);
    }
  }
});

test('tracks its cost exactly and beats nearest neighbour', () => {
  const { D, size, start, ids } = instance(400, 7);
  const greedy = tourCost(D, size, start, nearestNeighbourTour(D, size, start, ids));
  const opt = createOptimiser(D, size, start, ids);
  opt.descend();
  const local = opt.cost();
  opt.perturb(2000);
  const tour = opt.tour();
  assertPermutation(tour, ids);
  assert.ok(Math.abs(opt.cost() - tourCost(D, size, start, tour)) < 1e-3, 'incremental cost drifted');
  assert.ok(local < greedy * 0.9, `local search ${local} vs greedy ${greedy}`);
  assert.ok(opt.cost() <= local);
});

test('repairs a seed order: drops unknown ids, inserts new ones', () => {
  const { D, size, start } = instance(60, 11);
  const first = createOptimiser(
    D,
    size,
    start,
    Array.from({ length: 50 }, (_, i) => i),
  );
  first.descend();
  const seed = first.tour();
  const ids = [...Array.from({ length: 45 }, (_, i) => i + 5), 55, 56]; // 0..4 collected, 55 and 56 new
  const opt = createOptimiser(D, size, start, ids, { seed });
  assertPermutation(opt.tour(), ids);
  const kept = opt.tour().filter((id) => id !== 55 && id !== 56);
  assert.deepEqual(
    kept,
    seed.filter((id) => id >= 5),
    'surviving stops keep their relative order before optimising',
  );
  opt.descend();
  assertPermutation(opt.tour(), ids);
});

test('handles empty and single-stop routes', () => {
  const { D, size, start } = instance(3, 5);
  for (const ids of [[], [1], [0, 2]]) {
    const opt = createOptimiser(D, size, start, ids);
    opt.descend();
    opt.perturb(10);
    assertPermutation(opt.tour(), ids);
  }
});
