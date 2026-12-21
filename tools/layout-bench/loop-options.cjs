// Compares ways of drawing self-links (loops) on the same drawings: one column per option, measured and drawn.
//   node tools/layout-bench/loop-options.cjs <library dir> <fixture.json> <out.html>
//   (ONLY=A,B limits the options; HELD=1 runs the held-out graphs of models5.js and models6.js and prints numbers only:
//    never draw or look at those, never tune on them.)
// The cases are the fixture, the bench models of models.js to models4.js with loops added on about 13% of their classes and
// three loops on the busiest one, drawn with Tidy Mycelium at seed 1. Metrics per loop: crossings with other links, other links
// within 8 px, classes touched, reach out of the class, how far the arrowhead points from the class center, roundness, size.
const fs = require('fs'), path = require('path');
const lib = require(process.argv[2] + '/dist/ontology-layouts.js');
const fixture = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const OUT = process.argv[4];
const bench = process.argv[2] + '/tools/layout-bench/';
const src = (process.env.HELD ? ['models.js', 'models2.js', 'models3.js', 'models4.js', 'models5.js', 'models6.js'] : ['models.js', 'models2.js', 'models3.js', 'models4.js']).map((f) => fs.readFileSync(bench + f, 'utf8')).join('\n');
const MODELS = new Function('document', 'window', src + '\nreturn MODELS;')({ getElementById: () => null }, {});

const SHAPES = [{ pen: 0 }, { r: 0.75, w: 3, pen: 0.8 }, { a0: 0.4, pen: 1 }, { a1: 0.4, pen: 1 }, { r: 0.75, a0: 0.4, a1: 0.4, w: 3, pen: 1.5 }];
const SMART = [{ r: 0.7, w: 4, b: 0.35, pen: 0 }, { r: 0.7, w: 4, b: 0.3, a0: 0.3, pen: 0.4 }, { r: 0.7, w: 4, b: 0.3, a1: 0.3, pen: 0.4 }, { r: 1, w: 0, b: 0, pen: 0.8 }, { r: 0.75, w: 0, b: 0.1, pen: 0.6 }, { r: 0.85, w: 2, b: 0.2, pen: 0.3 }];
const OPTIONS = [
  { key: 'A', name: 'As you saw it', route: { loopReach: 30, loopShapes: null, loopNear: 0, W: { aim: 0 } } },
  { key: 'B', name: 'Smaller, rounder, fixed', route: { loopShapes: null, loopReach: 20, loopTilt: 40, loopSplay: 18, loopBulge: 0.35, loopMouth: 20, loopNear: 0, W: { aim: 0 } } },
  { key: 'C', name: 'Adaptive, may lean', route: { loopReach: 24, loopBulge: 0.25, loopMouth: 20, loopShapes: SHAPES, W: { aim: 0 } } },
  { key: 'E', name: 'Smart: round first, narrow if crowded', route: { loopReach: 30, loopMouth: 16, loopShapes: SMART } },
  { key: 'F', name: 'Smart, a size smaller', route: { loopReach: 25, loopMouth: 16, loopShapes: SMART } },
  { key: 'G', name: 'Library default', route: {} },
];
if (process.env.ONLY) { const keep = process.env.ONLY.split(','); OPTIONS.splice(0, OPTIONS.length, ...OPTIONS.filter((o) => keep.includes(o.key))); }
function rng(s) { return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

async function cases() {
  const out = [];
  if (process.env.HELD) {
    const benchKeys = new Set(Object.keys(new Function('document', 'window', ['models.js', 'models2.js', 'models3.js', 'models4.js'].map((f) => fs.readFileSync(bench + f, 'utf8')).join('\n') + '\nreturn MODELS;')({ getElementById: () => null }, {})));
    for (const key of Object.keys(MODELS).filter((k) => !benchKeys.has(k))) {
      let M; try { M = await MODELS[key].load(); } catch (e) { continue; } if (!M || !M.labels || M.labels.length > 160 || M.labels.length < 8) continue;
      const boxes = M.labels.map((l) => ({ w: String(l).length * 6.6 + 10, h: 20 })), links = M.edges.filter((e) => e.s !== e.t).map((e) => [e.s, e.t, e.kind === 'sub' ? 2 : 1, 50]);
      const r = rng(key.length * 977 + M.labels.length), deg = M.labels.map(() => 0); links.forEach((l) => { deg[l[0]]++; deg[l[1]]++; });
      const order = deg.map((d, i) => i).sort((a, b) => deg[b] - deg[a]); const loops = new Set([order[0], order[1], order[2]]); for (let i = 0; i < boxes.length; i++) if (r() < 0.13) loops.add(i);
      loops.forEach((v) => links.push([v, v, r() < 0.5 ? 2 : 1, 40])); links.push([order[0], order[0], 1, 40], [order[0], order[0], 2, 40]);
      out.push({ name: key, labels: M.labels, boxes, links });
    }
    return out;
  }
  // the captured model as it is, and with extra loops
  const idx = new Map(fixture.nodes.map((n, i) => [n.id, i]));
  const fb = fixture.nodes.map((n) => ({ w: n.w, h: n.h }));
  const fl = fixture.edges.map((e) => [idx.get(e.s), idx.get(e.t), e.type === 'subclass' ? 2 : 1, e.nw]);
  out.push({ name: 'captured', labels: fixture.nodes.map((n) => n.label), boxes: fb, links: fl });
  const more = fl.slice(); const r0 = rng(5); for (let i = 0; i < fb.length; i++) if (r0() < 0.25) more.push([i, i, r0() < 0.5 ? 2 : 1, 40]);
  out.push({ name: 'captured+loops', labels: fixture.nodes.map((n) => n.label), boxes: fb, links: more });
  const keys = ['uni', 'hr', 'trial', 'grid', 'health', 'supply', 'telecom', 'retail', 'prov', 'sosa', 'crm', 'schema', 'fibo', 'sf60', 'sf120', 'mesh', 'pizza', 'org'];
  for (const key of keys) {
    if (!MODELS[key]) continue;
    const M = await MODELS[key].load(), boxes = M.labels.map((l) => ({ w: String(l).length * 6.6 + 10, h: 20 }));
    const links = M.edges.filter((e) => e.s !== e.t).map((e) => [e.s, e.t, e.kind === 'sub' ? 2 : 1, 50]);
    const r = rng(key.length * 977 + M.labels.length), deg = M.labels.map(() => 0); links.forEach((l) => { deg[l[0]]++; deg[l[1]]++; });
    const order = deg.map((d, i) => i).sort((a, b) => deg[b] - deg[a]);
    const loops = new Set([order[0], order[1], order[2]]); for (let i = 0; i < boxes.length; i++) if (r() < 0.13) loops.add(i);
    loops.forEach((v) => { links.push([v, v, r() < 0.5 ? 2 : 1, 40]); });
    links.push([order[0], order[0], 1, 40], [order[0], order[0], 2, 40]); // one hub with three loops
    out.push({ name: key, labels: M.labels, boxes, links });
  }
  return out;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segX(a, b, c, d) { const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; }
function ptSeg(a, b, c) { const dx = c.x - b.x, dy = c.y - b.y, l2 = dx * dx + dy * dy; let t = l2 ? ((a.x - b.x) * dx + (a.y - b.y) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(a.x - b.x - t * dx, a.y - b.y - t * dy); }
const ptsOf = (p) => (Array.isArray(p) ? p : p && p.points);

function measure(cs, d) {
  const res = [];
  cs.links.forEach((l, k) => {
    if (l[0] !== l[1]) return;
    const pts = ptsOf(d.paths[k]); if (!pts) return;
    const v = l[0], c = d.pos[v], hw = cs.boxes[v].w / 2, hh = cs.boxes[v].h / 2;
    let cross = 0, close = 0, minClear = 99, thru = 0;
    cs.links.forEach((m, f) => {
      if (f === k) return; const q = ptsOf(d.paths[f]); if (!q) return;
      let x = 0, near = 99;
      for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < q.length - 1; j++) if (segX(pts[i], pts[i + 1], q[j], q[j + 1])) x++;
      for (let i = 2; i < pts.length - 2; i++) for (let j = 0; j < q.length - 1; j++) near = Math.min(near, ptSeg(pts[i], q[j], q[j + 1]));
      cross += x; if (near < 8) close++; minClear = Math.min(minClear, near);
    });
    d.pos.forEach((q, w) => { if (w !== v && pts.some((z) => Math.abs(z.x - q.x) < cs.boxes[w].w / 2 + 2 && Math.abs(z.y - q.y) < cs.boxes[w].h / 2 + 2)) thru++; });
    const out = (q) => Math.hypot(Math.max(Math.abs(q.x - c.x) - hw, 0), Math.max(Math.abs(q.y - c.y) - hh, 0));
    const reach = Math.max(...pts.map(out));
    const A = pts[pts.length - 1], B = pts[pts.length - 2], tx = A.x - B.x, ty = A.y - B.y, ax = c.x - A.x, ay = c.y - A.y;
    const aim = Math.acos(Math.max(-1, Math.min(1, (tx * ax + ty * ay) / ((Math.hypot(tx, ty) * Math.hypot(ax, ay)) || 1)))) * 180 / Math.PI;
    // roundness: width across the loop over its length out
    const mx = (pts[0].x + A.x) / 2, my = (pts[0].y + A.y) / 2, tip = pts.reduce((a, q) => (dist(q, { x: mx, y: my }) > dist(a, { x: mx, y: my }) ? q : a), pts[0]);
    const ux = (tip.x - mx) / (dist(tip, { x: mx, y: my }) || 1), uy = (tip.y - my) / (dist(tip, { x: mx, y: my }) || 1);
    let wmax = 0, lmax = 0; pts.forEach((q) => { lmax = Math.max(lmax, (q.x - mx) * ux + (q.y - my) * uy); wmax = Math.max(wmax, Math.abs(-(q.x - mx) * uy + (q.y - my) * ux)); });
    res.push({ k, v, cross, close, minClear, thru, reach, aim, round: Math.min(1, (2 * wmax) / (lmax || 1)), len: lmax, wid: 2 * wmax });
  });
  return res;
}
function svgCell(cs, d, v, loopKs, W, H) {
  const c = d.pos[v]; let x1 = c.x - cs.boxes[v].w / 2, x2 = c.x + cs.boxes[v].w / 2, y1 = c.y - cs.boxes[v].h / 2, y2 = c.y + cs.boxes[v].h / 2;
  const pad = 70, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, vw = Math.max(x2 - x1 + 2 * pad, 230), vh = vw * H / W;
  const vx = cx - vw / 2, vy = cy - vh / 2, inb = (px, py) => px > vx - 40 && px < vx + vw + 40 && py > vy - 40 && py < vy + vh + 40;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${W}" height="${H}"><defs><marker id="m" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9z" fill="none" stroke="#9ab" stroke-width="1"/></marker><marker id="n" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9z" fill="#4aa3df"/></marker><marker id="y" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9z" fill="#ffd54a"/></marker></defs>`;
  cs.links.forEach((l, k) => {
    const pts = ptsOf(d.paths[k]); if (!pts || !pts.some((p) => inb(p.x, p.y))) return; const loop = l[0] === l[1], mine = loopKs.includes(k);
    s += `<polyline points="${pts.map((q) => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join(' ')}" fill="none" stroke="${loop ? '#ffd54a' : l[2] === 2 ? '#8a94a6' : '#4aa3df'}" stroke-width="${loop ? (mine ? 2.6 : 1.8) : 1.2}" ${l[2] === 2 ? 'stroke-dasharray="5 3"' : ''} marker-end="url(#${loop ? 'y' : l[2] === 2 ? 'm' : 'n'})"/>`;
  });
  d.pos.forEach((p, i) => { if (!inb(p.x, p.y)) return; const b = cs.boxes[i]; s += `<rect x="${p.x - b.w / 2}" y="${p.y - b.h / 2}" width="${b.w}" height="${b.h}" rx="4" fill="#16203a" stroke="${i === v ? '#ffd54a' : '#4a6fa5'}"/><text x="${p.x}" y="${p.y + 4}" fill="#e3edf9" font-size="10.5" text-anchor="middle" font-family="sans-serif">${String(cs.labels[i]).slice(0, 20)}</text>`; });
  return s + '</svg>';
}
(async () => {
  const CS = await cases(), table = {}, drawings = {};
  for (const cs of CS) {
    drawings[cs.name] = {};
    for (const op of OPTIONS) {
      const t0 = Date.now();
      const d = lib.draw(cs.boxes, cs.links, { seed: 1, layout: 'tidyMycelium', midNames: 14, route: op.route });
      const ms = Date.now() - t0; drawings[cs.name][op.key] = d;
      const m = measure(cs, d); (table[op.key] = table[op.key] || []).push(...m.map((x) => ({ ...x, model: cs.name })));
      table[op.key].ms = (table[op.key].ms || 0) + ms;
    }
  }
  // summary
  const rows = [];
  for (const op of OPTIONS) {
    const T = table[op.key], n = T.length, sum = (f) => T.reduce((a, x) => a + f(x), 0);
    rows.push({ key: op.key, name: op.name, loops: n, crossings: sum((x) => x.cross), loopsCrossing: T.filter((x) => x.cross).length, closeToLink: T.filter((x) => x.close).length, throughClass: T.filter((x) => x.thru).length, meanReach: (sum((x) => x.reach) / n).toFixed(0), minReach: Math.min(...T.map((x) => x.reach)).toFixed(0), meanAim: (sum((x) => x.aim) / n).toFixed(0), worstAim: Math.max(...T.map((x) => x.aim)).toFixed(0), over35: T.filter((x) => x.aim > 35).length, round: (sum((x) => x.round) / n).toFixed(2), meanSize: (sum((x) => x.len) / n).toFixed(0) + 'x' + (sum((x) => x.wid) / n).toFixed(0), sec: (T.ms / 1000).toFixed(1) });
  }
  console.table(rows); if (process.env.HELD) { console.log('held-out models used:', CS.length); return; }
  // the cases: the captured Model, then the loops that are most crowded under the first option
  const base = OPTIONS[0].key, worstList = [];
  CS.forEach((cs) => table[base].filter((x) => x.model === cs.name).forEach((x) => worstList.push({ cs, ...x, score: x.cross * 3 + x.close * 2 + (x.thru ? 5 : 0) })));
  const pick = []; const cap = CS.find((c) => c.name === 'captured'), mk = table[base].find((x) => x.model === 'captured');
  pick.push({ cs: cap, v: mk.v, ks: [mk.k], title: 'Your model: Model' });
  const seenModel = {}; worstList.sort((a, b) => b.score - a.score).forEach((w) => { if (pick.length >= 11 || w.cs.name === 'captured' || w.cs.name === 'captured+loops' || (seenModel[w.cs.name] || 0) >= 1) return; seenModel[w.cs.name] = (seenModel[w.cs.name] || 0) + 1; pick.push({ cs: w.cs, v: w.v, ks: [w.k], title: w.cs.name + ': ' + String(w.cs.labels[w.v]).slice(0, 18) }); });
  let html = `<!doctype html><meta charset="utf-8"><title>Self-loop options</title><style>body{background:#0b0e13;color:#dbe4f0;font:13px sans-serif;margin:16px}table{border-collapse:collapse;margin:8px 0 18px}td,th{border:1px solid #2a3547;padding:4px 8px;text-align:right}th{background:#16203a}td:first-child,th:first-child{text-align:left}.grid{display:grid;grid-template-columns:70px repeat(${OPTIONS.length},246px);gap:6px;align-items:center}.grid div.h{font-weight:600;padding:4px}svg{background:#0b0e13;border:1px solid #2a3547;display:block}.t{font-weight:600;word-break:break-word}</style><h2>Self-loop options</h2><p>${OPTIONS.map((o) => '<b>' + o.key + '</b> ' + o.name).join(' &nbsp; ')}</p><table><tr>${Object.keys(rows[0]).map((k) => '<th>' + k + '</th>').join('')}</tr>${rows.map((r) => '<tr>' + Object.values(r).map((v) => '<td>' + v + '</td>').join('') + '</tr>').join('')}</table><div class="grid"><div></div>${OPTIONS.map((o) => '<div class="h">' + o.key + ': ' + o.name + '</div>').join('')}`;
  pick.forEach((p) => { html += `<div class="t">${p.title}</div>` + OPTIONS.map((o) => '<div>' + svgCell(p.cs, drawings[p.cs.name][o.key], p.v, p.ks, 246, 196) + '</div>').join(''); });
  html += '</div>';
  fs.writeFileSync(OUT, html); console.log('wrote', OUT, 'cases', pick.length);
})();
