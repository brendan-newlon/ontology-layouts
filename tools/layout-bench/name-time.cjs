// What placing link names costs, and what the drawing looks like for them: time per drawing and for the name step.
//   node tools/layout-bench/name-time.cjs <library dir> [classes=160,510,1217] [reps=3]
// A random linked model (boxes 110-230 x 24-84 px, a spanning tree plus 0.6 extra links per class) whose links carry names 40 to 130 px wide.
// Per size: draw() with names and without (the same links with nameWidth 0), and _ogRouteLinks alone on the drawn positions (settle off)
// with and without names, so the difference is the name step. Times are minimum of `reps` runs of this computer's wall clock (a
// measuring tool: the library counts its own work on its work clock); the work-clock ms of the name step is printed beside them.
const lib = require(process.argv[2] + '/dist/ontology-layouts.js');
const SIZES = (process.argv[3] || '160,510,1217').split(',').map(Number), REPS = +(process.argv[4] || 3);
const rng = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const ms = (f) => { const t = process.hrtime.bigint(); const r = f(); return [Number(process.hrtime.bigint() - t) / 1e6, r]; };
const best = (f, reps) => { let m = Infinity, r; for (let i = 0; i < reps; i++) { const [t, x] = ms(f); if (t < m) { m = t; r = x; } } return [m, r]; };
const ROUTE = process.env.ROUTE ? JSON.parse(process.env.ROUTE) : {};
const rows = [];
for (const N of SIZES) {
  const r = rng(N * 13 + 5), boxes = [], links = [];
  for (let i = 0; i < N; i++) boxes.push({ w: 110 + Math.floor(r() * 120), h: 24 + Math.floor(r() * 60) });
  for (let i = 1; i < N; i++) links.push([i, Math.floor(r() * i), r() < 0.3 ? 2 : 1, 40 + Math.floor(r() * 90)]);
  for (let k = 0; k < N * 0.6; k++) { const a = Math.floor(r() * N), b = Math.floor(r() * N); if (a !== b) links.push([a, b, 1, 40 + Math.floor(r() * 90)]); }
  const bare = links.map((l) => [l[0], l[1], l[2], 0]), o = { seed: 1, layout: 'tidyMycelium', midNames: 14, route: ROUTE, ...(process.env.DRAWOPT ? JSON.parse(process.env.DRAWOPT) : {}) };
  const reps = N > 600 ? 2 : REPS, [dBare] = best(() => lib.draw(boxes, bare, o), reps), [dNames, d] = best(() => lib.draw(boxes, links, o), reps);
  const [tBare] = best(() => lib.routeLinks(d.pos, boxes, bare, { settle: false, ...ROUTE }), reps + 2), [tNames] = best(() => lib.routeLinks(d.pos, boxes, links, { settle: false, ...ROUTE }), reps + 2);
  const w0 = lib.now(); lib.routeLinks(d.pos, boxes, links, { settle: false, ...ROUTE }); const wN = lib.now() - w0, w1 = lib.now(); lib.routeLinks(d.pos, boxes, bare, { settle: false, ...ROUTE }); const wB = lib.now() - w1;
  rows.push({ classes: N, links: links.length, 'draw ms, no names': dBare.toFixed(0), 'draw ms, names': dNames.toFixed(0), 'route ms, no names': tBare.toFixed(1), 'route ms, names': tNames.toFixed(1), 'name step ms': (tNames - tBare).toFixed(1), 'name step work ms': (wN - wB).toFixed(1), 'us per name': (1000 * (tNames - tBare) / links.length).toFixed(0) });
}
console.table(rows);
