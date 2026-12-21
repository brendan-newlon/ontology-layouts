// Random models with loops on a quarter of the classes: aim, reach, loops touching a class, time.
//   node tools/layout-bench/loop-synth.cjs <library dir> '<draw options as JSON>' <classes> <seed>
const lib = require(process.argv[2] + '/dist/ontology-layouts.js');
const opts = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const N = +(process.argv[4] || 60), seedBase = +(process.argv[5] || 1);
function rng(s) { return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
let tot = { loops: 0, worst: 0, sum: 0, minReach: 1e9, hits: 0, ms: 0, tiny: 0 };
for (let trial = 0; trial < 12; trial++) {
  const r = rng(seedBase * 100 + trial);
  const boxes = [], links = [];
  for (let i = 0; i < N; i++) boxes.push({ w: 60 + Math.floor(r() * 170), h: 24 + Math.floor(r() * 60) });
  for (let i = 1; i < N; i++) links.push([i, Math.floor(r() * i), 1, 40]);
  for (let k = 0; k < N * 0.6; k++) { const a = Math.floor(r() * N), b = Math.floor(r() * N); if (a !== b) links.push([a, b, 1, 40]); }
  for (let k = 0; k < N / 4; k++) { const a = Math.floor(r() * N); links.push([a, a, 2, 40]); if (r() < 0.3) links.push([a, a, 1, 40]); }
  const t0 = Date.now();
  const d = lib.draw(boxes, links, Object.assign({ seed: 1, layout: 'tidyMycelium', midNames: 14 }, opts));
  tot.ms += Date.now() - t0;
  links.forEach((l, k) => {
    if (l[0] !== l[1]) return;
    const p = d.paths[k]; const pts = Array.isArray(p) ? p : p.points; const c = d.pos[l[0]], n = pts.length;
    const A = pts[n - 1], B = pts[n - 2]; const tx = A.x - B.x, ty = A.y - B.y, ax = c.x - A.x, ay = c.y - A.y;
    const err = Math.acos(Math.max(-1, Math.min(1, (tx * ax + ty * ay) / (Math.hypot(tx, ty) * Math.hypot(ax, ay))))) * 180 / Math.PI;
    const hw = boxes[l[0]].w / 2, hh = boxes[l[0]].h / 2; let reach = 0;
    pts.forEach(q => { reach = Math.max(reach, Math.hypot(Math.max(Math.abs(q.x - c.x) - hw, 0), Math.max(Math.abs(q.y - c.y) - hh, 0))); });
    let hit = false;
    d.pos.forEach((q, i) => { if (i === l[0]) return; pts.forEach(z => { if (Math.abs(z.x - q.x) < boxes[i].w / 2 + 2 && Math.abs(z.y - q.y) < boxes[i].h / 2 + 2) hit = true; }); });
    tot.loops++; tot.sum += err; tot.worst = Math.max(tot.worst, err); tot.minReach = Math.min(tot.minReach, reach); if (hit) tot.hits++; if (reach < 24) tot.tiny++;
  });
}
console.log(JSON.stringify(opts), 'loops', tot.loops, 'aim error mean', (tot.sum / tot.loops).toFixed(1), 'worst', tot.worst.toFixed(1), 'minReach', tot.minReach.toFixed(0), 'reach<24', tot.tiny, 'loops touching a class', tot.hits, 'ms total', tot.ms);
