// How far the latest library has drifted from the version the benchmarks were recorded with, on the development graphs.
//   node tools/layout-bench/drift.cjs <older library file> <newer library file> [options JSON for both] [names=0|1]
// Draws each of the 15 development graphs (boxes 110+ px wide by 36 px, seed 1) with both libraries and compares what the benchmarks
// measure: the positions of the classes (placement and clean-up), then the routed links (bends, ports). With names=1 every link
// also carries a name width (6 to 23 letters), which the newer library answers with room in the layout (nameRoom) and a place
// for each name; the older one does not. Prints one row per graph and a total; `same positions` is the number of graphs whose
// positions agree to 0.01 px.
const fs = require('fs'), path = require('path');
const A = require(path.resolve(process.argv[2])), B = require(path.resolve(process.argv[3]));
const opts = process.argv[4] ? JSON.parse(process.argv[4]) : {}, NAMES = process.argv[5] === '1';
const bench = path.join(__dirname, '/');
const src = ['models.js', 'models2.js', 'models3.js', 'models4.js'].map((f) => fs.readFileSync(bench + f, 'utf8')).join('\n');
const MODELS = new Function('document', 'window', src + '\nreturn MODELS;')({ getElementById: () => null }, {});
const rng = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const t = (f) => { const t0 = process.hrtime.bigint(); const r = f(); return [Number(process.hrtime.bigint() - t0) / 1e6, r]; };
(async () => {
  const rows = []; let same = 0, n = 0, msA = 0, msB = 0, routeSame = 0;
  for (const key of Object.keys(MODELS)) {
    if (/^(hx_|pb_)/.test(key) || key === 'models5' || key === 'models6') continue; // development graphs only: the held-out ones are never looked at
    const M = await MODELS[key].load(), r = rng(key.length * 31 + M.labels.length);
    const boxes = M.labels.map((l) => ({ w: Math.max(110, String(l).length * 6.6 + 10), h: 36 }));
    const links = M.edges.filter((e) => e.s !== e.t).map((e) => [e.s, e.t, e.kind === 'sub' ? 2 : 1, ...(NAMES ? [(6 + Math.floor(r() * 18)) * 5.3 + 4] : [])]);
    const o = { seed: 1, midNames: NAMES ? 14 : 0, ...opts };
    const [ta, a] = t(() => A.draw(boxes, links, o)), [tb, b] = t(() => B.draw(boxes, links, o));
    let dm = 0; a.pos.forEach((p, i) => { dm = Math.max(dm, Math.hypot(p.x - b.pos[i].x, p.y - b.pos[i].y)); });
    const rs = a.routes.every((q, k) => JSON.stringify([q.bends, q.ports]) === JSON.stringify([b.routes[k].bends, b.routes[k].ports]));
    n++; msA += ta; msB += tb; if (dm < 0.01) same++; if (rs) routeSame++;
    rows.push({ graph: key, classes: boxes.length, links: links.length, 'max position diff (px)': +dm.toFixed(2), 'same bends and ports': rs, 'older ms': Math.round(ta), 'newer ms': Math.round(tb) });
  }
  console.table(rows);
  console.log(JSON.stringify({ graphs: n, 'same positions': same, 'same bends and ports': routeSame, 'older ms total': Math.round(msA), 'newer ms total': Math.round(msB) }));
})();
