// Route worker: owns the cost matrix and the graph, solves the route off the main thread.
//
// in : { type: 'init', base, buildId, stops }     base URL of public/generated/, the build id from
//                                                  stops.json and the stops' [{ x, y }]
//      { type: 'solve', req, active, start, seed, budgetMs }
//          active: stop indices still to visit
//          start : null (begin anywhere) | { stop: index } | { x, y } (map units)
//          seed  : previous visiting order to repair instead of solving from scratch, or null
// out: { type: 'ready' } | { type: 'error', message }
//      { type: 'route', req, final, order, legSeconds, legLength, seconds, lengths, lines, nextLeg }
//          final=false is the quick local optimum; a better final=true route may follow.
//          lengths and lines are indexed by edge kind (see router.js); lengths are in map units.
//      { type: 'settled', req }   the quick route was not improved
// Costs are travel times in seconds.
import { Graph } from './router.js';
import { createOptimiser } from './solver.js';

let graph;
let stops;
let S = 0;
let size = 0;
let M; // (S + 1) x (S + 1) seconds; row/column S is the start
let currentReq = 0;
let startSources = null; // for a start at an arbitrary point
const legCache = new Map(); // "a_b" (a < b) -> { parts, length, seconds }
const startCache = new Map(); // "x,y" -> { sources, row }

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Thrown when the files do not belong to the build the page loaded; the page asks for a reload. */
const STALE = 'STALE_DATA';

async function init({ base, buildId, stops: points }) {
  // ?v=<build id>: a file cached from an older build has a different URL, so it is never reused.
  const version = `?v=${encodeURIComponent(buildId)}`;
  const [graphJson, buffer] = await Promise.all([
    fetch(`${base}graph.json${version}`).then((r) => r.json()),
    fetch(`${base}dist.bin${version}`).then((r) => r.arrayBuffer()),
  ]);
  stops = points;
  S = stops.length;
  size = S + 1;
  const dist = new Float32Array(buffer);
  if (graphJson.build_id !== buildId || dist.length !== S * S) throw new Error(STALE);
  graph = new Graph(graphJson);
  M = new Float32Array(size * size);
  for (let i = 0; i < S; i++) M.set(dist.subarray(i * S, (i + 1) * S), i * size);
}

function setStart(start) {
  startSources = null;
  const row = S * size;
  if (!start) {
    for (let j = 0; j < S; j++) M[row + j] = M[j * size + S] = 0;
  } else if (start.stop !== undefined) {
    for (let j = 0; j < S; j++) M[row + j] = M[j * size + S] = M[start.stop * size + j];
  } else {
    const key = `${start.x},${start.y}`;
    let cached = startCache.get(key);
    if (!cached) {
      const sources = graph.attach(start.x, start.y, stops);
      const cost = graph.costsFrom(sources);
      cached = { sources, row: Float32Array.from({ length: S }, (_, j) => cost[graph.stopBase + j]) };
      startCache.clear();
      startCache.set(key, cached);
    }
    startSources = cached.sources;
    for (let j = 0; j < S; j++) M[row + j] = M[j * size + S] = cached.row[j];
  }
  M[row + S] = 0;
}

function legBetween(a, b) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const key = `${lo}_${hi}`;
  let leg = legCache.get(key);
  if (!leg) {
    const path = graph.path(graph.stopBase + lo, graph.stopBase + hi);
    leg = path ? graph.describe(path) : { parts: [], length: graph.kinds.map(() => 0), seconds: 0 };
    legCache.set(key, leg);
  }
  return leg;
}

function legFromStart(start, first) {
  if (!start) return null;
  if (start.stop !== undefined) return start.stop === first ? null : legBetween(start.stop, first);
  let best = null;
  for (const src of startSources) {
    const path = src.node === graph.stopBase + first ? { cost: 0, edges: [], nodes: [src.node] } : graph.path(src.node, graph.stopBase + first);
    if (path && (!best || src.cost + path.cost < best.cost)) best = { cost: src.cost + path.cost, src, path };
  }
  if (!best) return null;
  const rest = graph.describe(best.path);
  return {
    parts: [...best.src.parts, ...rest.parts],
    length: rest.length.map((v, k) => v + best.src.length[k]),
    seconds: best.cost,
  };
}

function report(req, start, order, final) {
  const lines = graph.kinds.map(() => []);
  const lengths = graph.kinds.map(() => 0);
  const legLength = new Float32Array(order.length);
  const legSeconds = new Float32Array(order.length);
  let seconds = 0;
  let nextLeg = null;
  for (let k = 0; k < order.length; k++) {
    const leg = k === 0 ? legFromStart(start, order[0]) : legBetween(order[k - 1], order[k]);
    if (!leg) continue;
    if (k === 0 || (k === 1 && !nextLeg)) nextLeg = leg.parts;
    let total = 0;
    for (let i = 0; i < lengths.length; i++) {
      lengths[i] += leg.length[i];
      total += leg.length[i];
    }
    legLength[k] = total;
    legSeconds[k] = leg.seconds;
    seconds += leg.seconds;
    for (const part of leg.parts) lines[part.kind].push(part.line);
  }
  // With a free start the "next leg" is the one leaving the first stop, which is not useful to highlight.
  if (!start) nextLeg = null;
  postMessage({ type: 'route', req, final, order, legSeconds, legLength, seconds, lengths, lines, nextLeg });
}

async function solve({ req, active, start, seed, budgetMs }) {
  currentReq = req;
  setStart(start);
  const optimiser = createOptimiser(M, size, S, active, { seed });
  optimiser.descend();
  const quick = optimiser.cost();
  report(req, start, optimiser.tour(), false);
  const deadline = performance.now() + budgetMs;
  while (performance.now() < deadline) {
    await tick();
    if (currentReq !== req) return;
    const until = Math.min(deadline, performance.now() + 40);
    while (performance.now() < until) optimiser.perturb(20);
  }
  if (currentReq !== req) return;
  if (optimiser.cost() < quick - 1e-6) report(req, start, optimiser.tour(), true);
  else postMessage({ type: 'settled', req });
}

onmessage = (event) => {
  const msg = event.data;
  const fail = (error) => postMessage({ type: 'error', message: String(error && error.message ? error.message : error) });
  if (msg.type === 'init') init(msg).then(() => postMessage({ type: 'ready' }), fail);
  else if (msg.type === 'solve') solve(msg).catch(fail);
};
