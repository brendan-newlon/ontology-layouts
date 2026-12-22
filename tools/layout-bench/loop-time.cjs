// What self-links (loops) cost: time per drawing and per loop, with and without loops on the same model.
//   node tools/layout-bench/loop-time.cjs <library dir> [classes=160,510,1217] [share=0.1,0.25] [reps=3]
// A random linked model (boxes 60-230 x 24-84 px, a spanning tree plus 0.6 extra links per class), loops on a share of the
// classes (a quarter of those with a second loop). Per size and share:
//   draw ms   the whole draw() call with loops and without (the same model, its self-links removed); the difference is what
//             loops cost in all: room in the layout, the clean-up and the routing
//   route ms  _ogRouteLinks alone on the drawn positions (settle off), with and without loops: the loop step's own cost
//   per loop  route difference over the number of loops, in ms
// Times are minimum of `reps` runs of this computer's wall clock (this is a measuring tool, not the library, which counts its
// work on its own work clock); the work-clock ms of the library (lib.now()) is printed beside them.
const lib = require(process.argv[2] + '/dist/ontology-layouts.js');
const SIZES = (process.argv[3] || '160,510,1217').split(',').map(Number), SHARES = (process.argv[4] || '0.1,0.25').split(',').map(Number), REPS = +(process.argv[5] || 3);
function rng(s) { return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const ms = (f) => { const t = process.hrtime.bigint(); const r = f(); return [Number(process.hrtime.bigint() - t) / 1e6, r]; };
const best = (f, reps) => { let m = Infinity, r; for (let i = 0; i < reps; i++) { const [t, x] = ms(f); if (t < m) { m = t; r = x; } } return [m, r]; };
function model(N, share, seed) {
  const r = rng(seed), boxes = [], links = [], loops = [];
  for (let i = 0; i < N; i++) boxes.push({ w: 60 + Math.floor(r() * 170), h: 24 + Math.floor(r() * 60) });
  for (let i = 1; i < N; i++) links.push([i, Math.floor(r() * i), r() < 0.5 ? 2 : 1, 40]);
  for (let k = 0; k < N * 0.6; k++) { const a = Math.floor(r() * N), b = Math.floor(r() * N); if (a !== b) links.push([a, b, 1, 40]); }
  const plain = links.slice();
  for (let i = 0; i < N; i++) if (r() < share) { loops.push([i, i, 2, 40]); if (r() < 0.25) loops.push([i, i, 1, 40]); }
  return { boxes, plain, withLoops: links.concat(loops), nLoops: loops.length };
}
const ROUTE = process.env.ROUTE ? JSON.parse(process.env.ROUTE) : {}; // e.g. ROUTE='{"loopClean":0.01}': route options for every call
const rows = [];
for (const N of SIZES) for (const share of SHARES) {
  const M = model(N, share, N * 7 + 1), o = { seed: 1, layout: 'tidyMycelium', midNames: 14, route: ROUTE };
  const [dPlain, rPlain] = best(() => lib.draw(M.boxes, M.plain, o), N > 600 ? 2 : REPS);
  const [dLoop, rLoop] = best(() => lib.draw(M.boxes, M.withLoops, o), N > 600 ? 2 : REPS);
  // the loop step alone: the same positions, routed with and without the loops (the plain drawing's positions for both)
  const pos = rPlain.pos;
  const [tPlain] = best(() => lib.routeLinks(pos, M.boxes, M.plain, { settle: false, ...ROUTE }), REPS + 2);
  const [tLoop, rr] = best(() => lib.routeLinks(pos, M.boxes, M.withLoops, { settle: false, ...ROUTE }), REPS + 2);
  const w0 = lib.now(); lib.routeLinks(pos, M.boxes, M.withLoops, { settle: false, ...ROUTE }); const wLoop = lib.now() - w0;
  const w1 = lib.now(); lib.routeLinks(pos, M.boxes, M.plain, { settle: false, ...ROUTE }); const wPlain = lib.now() - w1;
  rows.push({ classes: N, loops: M.nLoops, 'on classes': (100 * new Set(M.withLoops.filter((l) => l[0] === l[1]).map((l) => l[0])).size / N).toFixed(0) + '%',
    'draw ms plain': dPlain.toFixed(0), 'draw ms loops': dLoop.toFixed(0), 'draw +%': (100 * (dLoop / dPlain - 1)).toFixed(0),
    'route ms plain': tPlain.toFixed(1), 'route ms loops': tLoop.toFixed(1), 'ms per loop': ((tLoop - tPlain) / M.nLoops).toFixed(3),
    'work ms per loop': ((wLoop - wPlain) / M.nLoops).toFixed(3) });
}
console.table(rows);
