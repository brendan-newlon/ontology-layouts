// Checks for the ontology layouts and the clean-up after them (src/ontology-layouts.js, from function _ogClRng to
// "// ── end of the layouts ──"):
//   1. clock: the layout code reads no wall clock except inside the work clock, so a drawing does not depend on the computer;
//   2. grid: the clean-up's spatial grid gives the same costs as checking every pair (its checkIndex mode compares the two
//      on every evaluation and throws on a difference);
//   3. repeatable: the same model laid out and cleaned up twice gives the same drawing;
//   4. tree: a pure taxonomy drawn as a tree, and cleaned up keeping it top-down, has no problem and every subclass below;
//   5. routes: the link routing after a layout leaves no parallel link hidden on another, gives every self-link a loop,
//      never makes a drawing worse than straight links (10 per link through a class, 6 per crossing), gives the same routes
//      twice, and counts its work on the work clock (so its time limit holds); when it moves classes off links still through
//      them (settle), the moved drawing overlaps no class and has no more problems than the one routed without moving;
//   6. moves: the passes after the clean-up (leaf swaps, leaves to open space, classes pushed off a link) never leave more
//      problems on straight links (10 per link through a class with a 9 px margin, 6 per crossing) than without them.
//   7. pull and api: pulling in never adds problems or overlaps; the public entry points exist and draw() returns paths that
//      start and end on the boxes at the returned positions;
//   8. keep: keeping an earlier drawing moves no old class (exact) or little (soft), puts no new class on another, and
//      relation classes (between: [a, b]) go onto their line at a cost of at most one crossing each.
//   9. explore: one class draws; straight routing gives one segment per link with repeated links apart; a burst of new
//      classes round a crowded class lands on free spots and moves no earlier class; the clean-up never stacks classes that
//      share the same many neighbours.
//  10. apart: classes with no link sitting inside the main graph move outside its area, with no new problem or overlap,
//      and the main graph stays where it was.
//  12. loops: every self-link has a visible loop in every layout, also on crowded classes and with several loops on one class:
//      at least 12 px out of its class, touching no other class, ends 4 px apart and clear of other links' ends, under 40% covered
//      by other links, not crossing the class's other loops (tips 8 px apart), arrowhead within 55 degrees of the center (15 on average).
//  13. names: each link's name has a place (routes[k].label, flat or along its link) that covers no arrowhead (the last 10 px of any
//      link), no other name and, for the names marked clear, no class; few names lie over a class or on another link's line.
//  14. curve: see checkCurve (loopCurve and loopNameSpot).
//  11. lab: in the Layout Lab (tools/layout-bench/playback.html), a press on a bend handle reshapes that bend, a press on a
//      link pulls a new bend into it, a press on a class moves the class, and a press on empty space pans.
// node tests/check_ontology_layout.mjs            -> "ontology layout clean" or the failures
// node tests/check_ontology_layout.mjs --self-test -> runs each check on a deliberately broken copy and confirms it fails
import fs from 'node:fs';
import vm from 'node:vm';
const appPath = new URL('../src/ontology-layouts.js', import.meta.url);

function layoutCode(src) {
  const a = src.indexOf('function _ogClRng('), b = src.indexOf('// ── end of the layouts ──');
  if (a < 0 || b < 0 || b < a) throw new Error('layout code anchors not found');
  return src.slice(a, b).replace(/\r\n/g, '\n');
}
function load(code) {
  const api = 'return { apart: _ogApart, pmetrics: _ogPlacementMetrics, auto: _ogAutoLayout, tree: _ogTreeLayout, leafSwap: _ogLeafSwap, cleanUp: _ogLayoutCleanUp, tidy: _ogHandTidy, now: _ogNow, sep: _ogClSeparate, route: _ogRouteLinks, routeMetrics: _ogRouteMetrics, tune: _OG_TUNE, segX: _ogClSegX, segBox: _ogClSegBox, api: OntologyLayouts };';
  return new Function('window', 'document', 'state', 'log', code + '\n' + api)({}, {}, { ui: {} }, () => {});
}
// small generated models: a few taxonomies with property links between them, fixed seeds
function model(seed, n, extra) {
  let a = seed; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const labels = [], edges = [];
  for (let i = 0; i < n; i++) labels.push('Class' + i + ['', 'Record', 'Assignment', 'Item'][i % 4]);
  for (let i = 1; i < n; i++) edges.push([i, Math.max(0, i - 1 - ((rnd() * 6) | 0)), rnd() < 0.6 ? 2 : 1]);
  for (let k = 0; k < extra; k++) { const s = (rnd() * n) | 0, t = (rnd() * n) | 0; if (s !== t) edges.push([s, t, 1]); }
  return { D: labels.map((l) => ({ w: l.length * 6.6 + 10, h: 20 })), edges };
}
const MODELS = [model(1, 14, 4), model(2, 30, 12), model(3, 45, 25), model(4, 70, 30)];

function checkClock(code) {
  const c0 = code.indexOf('// ── Work clock ──'), c1 = code.indexOf('// ── end of the work clock ──');
  if (c0 < 0 || c1 < 0) return ['the work clock section is missing'];
  const outside = code.slice(0, c0) + code.slice(c1), hits = outside.match(/performance\.now\(\)|Date\.now\(\)/g);
  return hits ? [hits.length + ' wall-clock read(s) in the layout code outside the work clock'] : [];
}
function checkGrid(L) {
  const bad = [];
  MODELS.forEach((m, i) => {
    const P = L.auto(m.D, m.edges, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })), E = m.edges.map(([s, t]) => ({ s, t }));
    for (const down of [undefined, m.edges.filter((e) => e[2] === 2).map(([c, p]) => [c, p])]) {
      try { L.tidy.run(P, m.D, E, { budgetMs: 300, checkIndex: true, down }); }
      catch (err) { bad.push('model ' + i + (down ? ' (kept top-down)' : '') + ': ' + err.message); }
    }
  });
  return bad;
}
function checkRepeatable(L) {
  const bad = [], hash = (P) => P.map((p) => p.x.toFixed(3) + ',' + p.y.toFixed(3)).join(';');
  MODELS.forEach((m, i) => {
    const once = () => { const t0 = L.now(), P = L.auto(m.D, m.edges, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })); L.sep(P, m.D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), 6, 200); return hash(L.cleanUp(P, m.D, m.edges, t0)); };
    if (once() !== once()) bad.push('model ' + i + ' gave two different drawings');
  });
  return bad;
}
// 4. tree: a pure taxonomy (wide fans, three levels) drawn by the tree layout and cleaned up keeping it top-down has no crossed
//    links, no link through a class, and every subclass below its superclass
function checkTree(L) {
  const bad = [], labels = [], edges = [];
  labels.push('Thing'); for (let i = 0; i < 4; i++) { const a = labels.length; labels.push('Category' + i); edges.push([a, 0, 2]);
    for (let j = 0; j < 3 + 3 * i; j++) { const b = labels.length; labels.push('Kind' + i + 'Member' + j); edges.push([b, a, 2]); if (j < 2) for (let k = 0; k < 3; k++) { labels.push('Leaf' + i + j + k); edges.push([labels.length - 1, b, 2]); } } }
  const D = labels.map((l) => ({ w: l.length * 6.6 + 10, h: 20 })), E = edges.map(([s, t]) => ({ s, t }));
  const t0 = L.now(), P = L.tree(D, edges, {}).pos.map((p) => ({ x: p.x, y: p.y })); L.sep(P, D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), 6, 40);
  for (const [name, Q] of [['tree', P], ['tree after clean-up', L.cleanUp(P, D, edges, t0, true)]]) {
    const m = L.tidy.measure(Q, D, E), up = edges.filter(([c, p]) => Q[c].y <= Q[p].y).length;
    if (m.cross || m.thru || up) bad.push(`${name}: ${m.cross} crossed, ${m.thru} through classes, ${up} subclass links not pointing down`);
  }
  // multiple superclasses (one of them deep in another branch) and a subclass cycle: every subclass link points down except
  // the one that closes the cycle
  const L2 = ['Thing', 'A', 'B', 'B1', 'B2', 'B3', 'C', 'Cyc1', 'Cyc2', 'Cyc3'], E2 = [[1, 0, 2], [2, 0, 2], [3, 2, 2], [4, 3, 2], [5, 4, 2], [6, 1, 2], [6, 5, 2], [7, 0, 2], [8, 7, 2], [9, 8, 2], [7, 9, 2]];
  const D2 = L2.map((l) => ({ w: l.length * 6.6 + 10, h: 20 })), Q2 = L.tree(D2, E2, {}).pos, up2 = E2.filter(([c, p]) => Q2[c].y <= Q2[p].y).length;
  if (up2 !== 1) bad.push(`tree with multiple superclasses and a cycle: ${up2} subclass links not pointing down (expected 1, the cycle's)`);
  // the passes after the clean-up keep a top-down drawing top-down: a subclass whose link is crossed just below its superclass,
  // with open space above, would step up there; told the subclass links, it must stay at least 20 px below
  const D3 = ['Parent', 'Child', 'Left', 'Right', 'Far', 'Other', 'Hub'].map((l) => ({ w: l.length * 6.6 + 10, h: 20 })), E3 = [[1, 0, 2], [2, 3, 1], [2, 4, 1], [3, 5, 1], [0, 6, 1], [6, 3, 1]];
  const P3 = [{ x: 0, y: 0 }, { x: 0, y: 170 }, { x: -220, y: 85 }, { x: 220, y: 85 }, { x: -220, y: 400 }, { x: 220, y: 400 }, { x: 320, y: -40 }];
  const free = L.leafSwap(P3, D3, E3, null), kept = L.leafSwap(P3, D3, E3, [[1, 0]]);
  if (free[1].y >= 20) bad.push('top-down fixture no longer tempts the passes: without the subclass links the child stays below (y ' + Math.round(free[1].y) + ')');
  if (kept[1].y < 20) bad.push('passes after the clean-up moved a subclass above its superclass in a top-down drawing (child y ' + Math.round(kept[1].y) + ')');
  return bad;
}
// 5. routes
function checkRoutes(L) {
  const bad = [];
  // reciprocal pairs, three links between two classes and a self-link, on top of each test model
  MODELS.forEach((m, i) => {
    const n = m.D.length, edges = m.edges.map((e) => [...e, 60]).concat([[0, 1, 1, 70], [1, 0, 1, 80], [2, 3, 1, 50], [2, 3, 1, 50], [3, 2, 1, 90], [4, 4, 1, 40]]);
    const t0 = L.now(), P = L.auto(m.D, edges, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })); L.sep(P, m.D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), 6, 200);
    const Q = L.cleanUp(P, m.D, edges, t0).map((p) => ({ x: p.x, y: p.y }));
    const w0 = performance.now(), r = L.route(Q, m.D, edges), wall = performance.now() - w0, r2 = L.route(Q, m.D, edges);
    const st = L.routeMetrics(Q, m.D, edges, edges.map(() => null)), ro = L.routeMetrics(r.pos, m.D, edges, r.routes), cost = (x) => 10 * x.thru + 6 * x.cross;
    const rs = L.route(Q, m.D, edges, { settle: false }), so = L.routeMetrics(Q, m.D, edges, rs.routes), score = (x) => x.cross * 6 + x.thru * 10 + x.labelOver * 8 + x.labelCrossed * 1.5;
    if (score(ro) > score(so)) bad.push(`model ${i}: moving classes off links left more problems (${score(ro)} against ${score(so)})`);
    r.pos.forEach((p, u) => r.pos.forEach((q, w) => { if (w > u && Math.abs(p.x - q.x) < (m.D[u].w + m.D[w].w) / 2 && Math.abs(p.y - q.y) < (m.D[u].h + m.D[w].h) / 2) bad.push(`model ${i}: classes ${u} and ${w} overlap after the routing`); }));
    if (ro.hidden) bad.push(`model ${i}: ${ro.hidden} parallel links hidden on another`);
    if (edges.some(([s, t], k) => s === t && !r.routes[k].loop)) bad.push(`model ${i}: a self-link without a loop`);
    if (cost(ro) > cost(st)) bad.push(`model ${i}: routed links worse than straight (${ro.cross} crossed, ${ro.thru} through classes against ${st.cross}, ${st.thru})`);
    if (JSON.stringify(r.routes) !== JSON.stringify(r2.routes)) bad.push(`model ${i}: two different routings`);
    // the work clock may run ahead of the wall clock but not far behind it: work done and not counted would let the time limit slip
  });
  // the work counted must keep up with the time taken, on a dense model where routing has plenty to do
  const d = model(4, 90, 140), Pd = L.auto(d.D, d.edges, { seed: 1 }).pos, w0 = performance.now(), rd = L.route(Pd, d.D, d.edges), wall = performance.now() - w0;
  if (wall > 2 * rd.stats.work + 25) bad.push(`dense model: routing took ${Math.round(wall)} ms but counted ${Math.round(rd.stats.work)} ms of work`);
  // moving classes off links where some links still run through classes after the bends: two denser models
  [model(5, 40, 60), model(6, 60, 90)].forEach((d2, i) => {
    const P2 = L.auto(d2.D, d2.edges, { seed: 1 }).pos, score = (x) => x.cross * 6 + x.thru * 10 + x.labelOver * 8 + x.labelCrossed * 1.5;
    const a = L.route(P2, d2.D, d2.edges), b = L.route(P2, d2.D, d2.edges, { settle: false });
    if (process.env.CHECK_VERBOSE) console.log('settle model', i, 'moved', a.stats.settled || 0, score(L.routeMetrics(a.pos, d2.D, d2.edges, a.routes)), score(L.routeMetrics(P2, d2.D, d2.edges, b.routes)));
    if (score(L.routeMetrics(a.pos, d2.D, d2.edges, a.routes)) > score(L.routeMetrics(P2, d2.D, d2.edges, b.routes))) bad.push(`dense model ${i}: moving classes off links left more problems`);
  });
  return bad;
}
// 6. moves after the clean-up
function checkMoves(L) {
  const bad = [];
  const problems = (P, D, E) => { let c = 0;
    E.forEach(([s, t], k) => { if (s === t) return; D.forEach((d, u) => { if (u !== s && u !== t && L.segBox(P[s].x - P[u].x, P[s].y - P[u].y, P[t].x - P[u].x, P[t].y - P[u].y, d.w / 2 + 9, d.h / 2 + 9)) c += 10; });
      E.forEach(([a, b], f) => { if (f > k && a !== b && a !== s && a !== t && b !== s && b !== t && L.segX(P[s], P[t], P[a], P[b])) c += 6; }); });
    return c; };
  MODELS.concat([model(7, 40, 6), model(8, 60, 10)]).forEach((m, i) => {
    const run = (off) => { Object.assign(L.tune, off ? { noSwap: true, noFence: true, noNudge: true, noPull: true } : { noSwap: false, noFence: false, noNudge: false, noPull: true });
      const t0 = L.now(), P = L.auto(m.D, m.edges, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })); L.sep(P, m.D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), 6, 200);
      // a tiny time limit for the clean-up itself, so both runs clean up the same way and only the passes after it differ
      return L.cleanUp(P, m.D, m.edges, t0 - 5000); };
    const a = problems(run(true), m.D, m.edges), b = problems(run(false), m.D, m.edges);
    Object.assign(L.tune, { noSwap: false, noFence: false, noNudge: false, noPull: false });
    if (b > a) bad.push(`model ${i}: the passes after the clean-up left more problems (${b} against ${a})`);
  });
  return bad;
}
// 7. pulling parts and groups in from the edge: never more problems, never a bigger box, never two boxes on each other
function checkPull(L) {
  const bad = [];
  const problems = (P, D, E) => { let c = 0;
    E.forEach(([s, t], k) => { if (s === t) return; D.forEach((d, u) => { if (u !== s && u !== t && L.segBox(P[s].x - P[u].x, P[s].y - P[u].y, P[t].x - P[u].x, P[t].y - P[u].y, d.w / 2 + 9, d.h / 2 + 9)) c += 10; });
      E.forEach(([a, b], f) => { if (f > k && a !== b && a !== s && a !== t && b !== s && b !== t && L.segX(P[s], P[t], P[a], P[b])) c += 6; }); });
    return c; };
  const area = (P, D) => { let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18; P.forEach((p, i) => { x1 = Math.min(x1, p.x - D[i].w / 2); x2 = Math.max(x2, p.x + D[i].w / 2); y1 = Math.min(y1, p.y - D[i].h / 2); y2 = Math.max(y2, p.y + D[i].h / 2); }); return (x2 - x1) * (y2 - y1); };
  // trees with long hanging chains and loosely joined groups: the shapes this pass is for
  const chainy = (seed, n) => { const m = model(seed, n, 3); for (let i = 0; i < 8; i++) m.edges.push([n + i, i ? n + i - 1 : 0, 1]); for (let i = 0; i < 8; i++) m.D.push({ w: 70, h: 20 }); return m; };
  [chainy(11, 20), chainy(12, 40), model(13, 60, 8), model(14, 90, 12)].forEach((m, i) => {
    const run = (off) => { L.tune.noPull = off; const t0 = L.now(), P = L.auto(m.D, m.edges, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })); L.sep(P, m.D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), 6, 200); return L.cleanUp(P, m.D, m.edges, t0 - 5000); };
    const A = run(true), B = run(false); L.tune.noPull = false;
    const pa = problems(A, m.D, m.edges), pb = problems(B, m.D, m.edges);
    if (pb > pa) bad.push(`model ${i}: pulling in left more problems (${pb} against ${pa})`);
    if (area(B, m.D) > area(A, m.D) * 1.0001) bad.push(`model ${i}: pulling in made the drawing bigger`);
    for (let u = 0; u < B.length; u++) for (let v = u + 1; v < B.length; v++) if (Math.abs(B[u].x - B[v].x) < (m.D[u].w + m.D[v].w) / 2 && Math.abs(B[u].y - B[v].y) < (m.D[u].h + m.D[v].h) / 2) { bad.push(`model ${i}: pulling in put two classes on each other`); u = v = 1e9; }
  });
  return bad;
}
// the public entry points: all present, and draw() hands back positions, routes and paths that belong together
function checkApi(L) {
  const bad = [], A = L.api || {};
  ['draw', 'tidyMycelium', 'bestRead', 'tidyStress', 'mycelium', 'cleanUp', 'nameSpots', 'routeLinks', 'routePaths', 'groups', 'routeMetrics', 'metrics', 'score', 'setTimeLimit', 'now'].forEach((k) => { if (typeof A[k] !== 'function') bad.push('OntologyLayouts.' + k + ' missing'); });
  if (bad.length) return bad;
  // names drawn at the middle of links: links between the same two classes (a link and its reverse, or several) get names that do not lie on each other, at any angle
  for (const [dx, dy] of [[200, 0], [0, 150], [150, 150], [-120, 60]]) for (const cnt of [2, 3, 4]) {
    const boxes = [{ w: 100, h: 40 }, { w: 100, h: 40 }], pos = [{ x: 0, y: 0 }, { x: dx, y: dy }], links = [];
    for (let i = 0; i < cnt; i++) links.push(i % 2 ? [1, 0, 1, 50] : [0, 1, 1, 50]);
    const sp = A.nameSpots(pos, boxes, links, { midNames: 14 });
    for (let i = 0; i < cnt; i++) for (let j = i + 1; j < cnt; j++) if (Math.abs(sp[i].x - sp[j].x) < 50 && Math.abs(sp[i].y - sp[j].y) < 14) { bad.push(`nameSpots: names ${i} and ${j} of ${cnt} parallel links at (${dx}, ${dy}) lie on each other`); i = j = cnt; }
  }
  const onBorder = (p, c, d) => { const ex = Math.abs(Math.abs(p.x - c.x) - d.w / 2), ey = Math.abs(Math.abs(p.y - c.y) - d.h / 2), inX = Math.abs(p.x - c.x) <= d.w / 2 + 0.5, inY = Math.abs(p.y - c.y) <= d.h / 2 + 0.5;
    return (ex < 0.5 && inY) || (ey < 0.5 && inX); };
  // the last two are dense enough that the routing pushes classes off Best Read's drawings (seeds found by trying; Tidy
  // Mycelium's own clean-up leaves the routing nothing to push there), so they are drawn with Best Read
  MODELS.concat([model(5, 20, 20), model(36, 30, 40)]).forEach((m, i) => {
    const D = m.D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), E = m.edges.map((e, k) => [e[0], e[1], e[2], e[2] === 1 ? 40 + (k % 3) * 20 : 0]);
    const r = A.draw(D, E, { arrow: 8, layout: i >= MODELS.length ? 'auto' : undefined }), n = D.length;
    if (r.pos.length !== n || r.paths.length !== E.length || r.groups.length !== n) { bad.push(`model ${i}: draw() returned the wrong number of positions, paths or groups`); return; }
    const ids = [...new Set(r.groups)].sort((a, b) => a - b); if (ids.some((g, j) => g !== j)) bad.push(`model ${i}: group numbers are not 0, 1, 2…`);
    let off = 0, gap = 0;
    E.forEach(([s, t], k) => { if (s === t) return; const p = r.paths[k], pts = p.points, last = pts[pts.length - 1];
      if (Math.abs(r.pos[s].x - r.pos[t].x) < (D[s].w + D[t].w) / 2 && Math.abs(r.pos[s].y - r.pos[t].y) < (D[s].h + D[t].h) / 2) return; // overlapping boxes: centers
      if (!onBorder(pts[0], r.pos[s], D[s]) || !onBorder(p.tip, r.pos[t], D[t])) off++;
      const L0 = pts.reduce((a, q, j) => a + (j ? Math.hypot(q.x - pts[j - 1].x, q.y - pts[j - 1].y) : 0), 0);
      if (L0 > 20 && Math.abs(Math.hypot(p.tip.x - last.x, p.tip.y - last.y) - 8) > 0.5 && pts.length === 2) gap++; });
    if (off) bad.push(`model ${i}: ${off} paths do not start and end on the borders of the classes at the returned positions`);
    if (gap) bad.push(`model ${i}: ${gap} paths do not stop an arrowhead's length short of their end class`);
  });
  // draw() options: your own positions (start), no clean-up, a time limit for one call, circles, the tree
  { const m = MODELS[1], D = m.D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), E = m.edges.map((e) => [e[0], e[1], e[2]]), n = D.length;
    const start = D.map((_, v) => ({ x: (v % 6) * 400, y: Math.floor(v / 6) * 300 })); // far apart: no overlap to remove
    const g = A.draw(D, E, { start, cleanUp: false, route: { settle: false } }); if (g.algo !== 'given' || g.pos.some((p, v) => Math.hypot(p.x - start[v].x, p.y - start[v].y) > 0.5)) bad.push('draw({ start, cleanUp: false }) did not keep the positions given');
    const before = A.setTimeLimit(1234); A.setTimeLimit(before); A.draw(D, E, { timeLimit: 300 }); const after = A.setTimeLimit(before);
    if (Math.abs(after - before) > 1e-6) bad.push(`draw({ timeLimit }) left the library's time limit at ${after} instead of ${before}`);
    const C = D.map((d) => ({ w: Math.max(40, d.w), h: 72, shape: 'circle', r: 20 })), c = A.draw(C, E, {}); let offC = 0;
    E.forEach(([s, t], k) => { if (s === t) return; const p0 = c.paths[k].points[0], A0 = c.pos[s]; if (Math.hypot(A0.x - c.pos[t].x, A0.y - c.pos[t].y) > 60 && Math.abs(Math.hypot(p0.x - A0.x, p0.y - A0.y) - 20) > 0.5) offC++; });
    if (offC) bad.push(`${offC} paths of circle classes do not start on the circle`);
    // a link end spread along the side of a circle class's box (a port) still starts and ends on the circle (2026-11-14: the
    // ports at crowded classes put it on the box side, 36 px out from a circle of 20)
    { const Cc = [{ w: 80, h: 72, shape: 'circle', r: 20 }, { w: 80, h: 72, shape: 'circle', r: 20 }], q = A.routePaths([{ x: 0, y: 0 }, { x: 0, y: 400 }], Cc, [[0, 1, 1]], [{ bends: [], ports: [{ x: 6, y: 36 }, { x: -6, y: -36 }], loop: null, label: null }], {})[0];
      const a = q.points[0], b = q.tip; if (Math.abs(Math.hypot(a.x, a.y) - 20) > 0.5 || Math.abs(Math.hypot(b.x, b.y - 400) - 20) > 0.5) bad.push('a link end at a port on a circle class does not start or end on the circle'); }
    const tr = A.draw(D, E, { layout: 'tree' }); if (tr.algo !== 'tree') bad.push('draw({ layout: "tree" }) did not draw the tree');
    // the default is Tidy Mycelium; each prefer gives a drawing of its own with no box on another
    const dft = A.draw(D, E, {}); if (dft.algo !== 'tidyMycelium') bad.push(`draw() drew with ${dft.algo}, not Tidy Mycelium`);
    const key = (r) => r.pos.map((p) => Math.round(p.x) + ',' + Math.round(p.y)).join(' ');
    const seen = new Set([key(dft)]);
    for (const prefer of ['smaller', 'faster']) { const r = A.draw(D, E, { prefer }); if (r.algo !== 'tidyMycelium') bad.push(`draw({ prefer: "${prefer}" }) drew with ${r.algo}`);
      if (seen.has(key(r))) bad.push(`draw({ prefer: "${prefer}" }) drew the same as another preference`); seen.add(key(r));
      for (let u = 0; u < n; u++) for (let v = u + 1; v < n; v++) if (Math.abs(r.pos[u].x - r.pos[v].x) < (D[u].w + D[v].w) / 2 - 1 && Math.abs(r.pos[u].y - r.pos[v].y) < (D[u].h + D[v].h) / 2 - 1) { bad.push(`draw({ prefer: "${prefer}" }) put a class on another`); u = v = n; } }
    // link names: Tidy Mycelium leaves room along each link for its name (2026-11-15: the names were dropped before the
    // placement, and on small graphs most names drawn at the middle of their link covered a class)
    let shortAll = 0, namedAll = 0;
    for (const mm of [MODELS[0], MODELS[1], MODELS[2]]) { const En = mm.edges.map((e) => [e[0], e[1], e[2], 90]), Pn = A.tidyMycelium(mm.D, En, { seed: 1 }).pos;
      const ext = (i, ux, uy) => Math.min(ux ? mm.D[i].w / 2 / Math.abs(ux) : 1e9, uy ? mm.D[i].h / 2 / Math.abs(uy) : 1e9); let short = 0;
      En.forEach(([a, b]) => { const dx = Pn[b].x - Pn[a].x, dy = Pn[b].y - Pn[a].y, d = Math.hypot(dx, dy) || 1; if (d - ext(a, dx / d, dy / d) - ext(b, dx / d, dy / d) < 90) short++; });
      shortAll += short; namedAll += En.length; }
    if (shortAll > 0.1 * namedAll) bad.push(`tidyMycelium left ${shortAll} of ${namedAll} links too short for their names`); }
  return bad;
}
// 8. keeping a drawing and relation classes: draw(..., { keep, exact: true }) leaves every old class exactly where it was and puts
//    no new class on another; draw(..., { keep }) moves old classes less than a tenth of a Best Read drawing (Tidy Mycelium's
//    tighter drawings leave new classes less room: less than 15%, measured 4-14%); a relation class
//    (between: [a, b]) off the line with room on it goes onto the line, and inline() never adds more than one crossing per class
function checkKeep(L) {
  const bad = [], A = L.api || {};
  if (typeof A.placeNew !== 'function' || typeof A.inline !== 'function') return ['OntologyLayouts.placeNew or .inline missing'];
  const problems = (P, D, E) => { let c = 0;
    E.forEach(([s, t], k) => { if (s === t) return; D.forEach((d, u) => { if (u !== s && u !== t && L.segBox(P[s].x - P[u].x, P[s].y - P[u].y, P[t].x - P[u].x, P[t].y - P[u].y, d.w / 2 + 9, d.h / 2 + 9)) c += 10; });
      E.forEach(([a, b], f) => { if (f > k && a !== b && a !== s && a !== t && b !== s && b !== t && L.segX(P[s], P[t], P[a], P[b])) c += 6; }); });
    return c; };
  for (const [lay, lim] of [['auto', 0.1], ['tidyMycelium', 0.15]]) MODELS.forEach((m, i) => {
    const n = m.D.length, isNew = (v) => v % 5 === 2, old = [...Array(n).keys()].filter((v) => !isNew(v)), at = new Map(old.map((v, j) => [v, j]));
    const E1 = m.edges.filter((e) => !isNew(e[0]) && !isNew(e[1])).map((e) => [at.get(e[0]), at.get(e[1]), e[2]]);
    const d1 = A.draw(old.map((v) => m.D[v]), E1, { layout: lay }), keep = Array.from({ length: n }, (_, v) => (isNew(v) ? null : d1.pos[at.get(v)]));
    const ex = A.draw(m.D, m.edges, { keep, exact: true }).pos;
    if (old.some((v) => ex[v].x !== keep[v].x || ex[v].y !== keep[v].y)) bad.push(`model ${i} (${lay}): exact keeping moved an old class`);
    for (let u = 0; u < n; u++) for (let v = u + 1; v < n; v++) if ((isNew(u) || isNew(v)) && Math.abs(ex[u].x - ex[v].x) < (m.D[u].w + m.D[v].w) / 2 && Math.abs(ex[u].y - ex[v].y) < (m.D[u].h + m.D[v].h) / 2) { bad.push(`model ${i} (${lay}): a new class placed on another`); u = v = 1e9; }
    const so = A.draw(m.D, m.edges, { keep }).pos; let x1 = 1e18, x2 = -1e18, y1 = 1e18, y2 = -1e18, mv = 0;
    old.forEach((v) => { x1 = Math.min(x1, keep[v].x); x2 = Math.max(x2, keep[v].x); y1 = Math.min(y1, keep[v].y); y2 = Math.max(y2, keep[v].y); mv += Math.hypot(so[v].x - keep[v].x, so[v].y - keep[v].y); });
    if (mv / old.length > lim * Math.hypot(x2 - x1, y2 - y1)) bad.push(`model ${i} (${lay}): keeping moved the old classes by more than ${lim * 100}% of the drawing`);
  });
  // a relation class pulled off its line, with room on the line
  { const D = [{ w: 80, h: 30 }, { w: 80, h: 30 }, { w: 90, h: 30, between: [0, 1] }, { w: 80, h: 30 }], E = [[0, 2, 1], [2, 1, 1], [3, 0, 1]];
    const P = A.inline([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 250, y: 220 }, { x: -200, y: 0 }], D, E);
    if (Math.abs(P[2].y) > 20) bad.push(`a relation class with room on its line stayed ${Math.round(P[2].y)} px off it`); }
  // a relation class whose line is crossed by five short links stays off it (moving there would cost several crossings);
  // a fixed drawing, so the check does not depend on how the layouts place things
  { const D = [{ w: 80, h: 30 }, { w: 80, h: 30 }, { w: 90, h: 30, between: [0, 1] }], E = [[0, 2, 1], [2, 1, 1]], P0 = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 300, y: 250 }];
    [100, 200, 300, 400, 500].forEach((x) => { const a = D.length; D.push({ w: 40, h: 20 }, { w: 40, h: 20 }); P0.push({ x, y: -60 }, { x, y: 60 }); E.push([a, a + 1, 1]); });
    const P = A.inline(P0, D, E);
    if (Math.abs(P[2].y) < 100) bad.push(`a relation class was moved onto its line across five links (to y ${Math.round(P[2].y)})`); }
  // every third relationship made a class: inline adds at most one crossing (6) per relation class
  MODELS.concat([model(7, 40, 6)]).forEach((m, i) => {
    const D = m.D.map((d) => ({ ...d })), E = []; let r = 0, R = 0;
    m.edges.forEach((e) => { if (e[2] === 1 && r++ % 3 === 0) { const c = D.length; D.push({ w: 90, h: 20, between: [e[0], e[1]] }); E.push([e[0], c, 1], [c, e[1], 1]); R++; } else E.push(e); });
    const t0 = L.now(), P = L.auto(D, E, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })); L.sep(P, D.map((d) => ({ w: d.w + 16, h: d.h + 12 })), 6, 200);
    const Q = A.inline(P, D, E), a = problems(P, D, E), b = problems(Q, D, E);
    if (b > a + 6 * R) bad.push(`model ${i}: putting relation classes on their lines added ${b - a} in problems for ${R} classes`);
  });
  return bad;
}
// 9. explore: growing a drawing by expansion. A drawing of one class (or none) works; straight routing draws a link alone
//    between its classes as one straight segment, even through a class, and repeated links as arcs side by side; arcs: false
//    draws repeated links as parallel straight lines, not on top of each other; a burst of new classes round a crowded
//    class lands on free spots, with every earlier class where it was.
function checkApart(L) {
  const bad = [];
  // a ring of ten linked classes, and three classes with no link in the middle of it (a ring this size, so a row of them
  // outside costs less than the 10% more area the pass allows)
  const D = [], E = [], P = [];
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; D.push({ w: 90, h: 24 }); P.push({ x: 520 * Math.cos(a), y: 400 * Math.sin(a) }); E.push([i, (i + 1) % 10, 1]); }
  for (let i = 0; i < 3; i++) { D.push({ w: 80, h: 24 }); P.push({ x: -100 + 100 * i, y: 0 }); }
  const Q = L.apart(P, D, E), EE = E.map(([s, t]) => ({ s, t })), N = D.map((d) => ({ w: d.w + 6, h: d.h + 6 }));
  for (let i = 0; i < 10; i++) if (Math.hypot(Q[i].x - P[i].x, Q[i].y - P[i].y) > 0.5) bad.push(`the main graph moved (class ${i})`);
  for (let i = 10; i < 13; i++) if (Math.abs(Q[i].x) < 520 + 45 && Math.abs(Q[i].y) < 400 + 12) bad.push(`class ${i}, with no link, was left inside the main graph`);
  const m0 = L.pmetrics(P, N, EE), m1 = L.pmetrics(Q, N, EE); if (m1.cross > m0.cross || m1.thru > m0.thru) bad.push('moving the classes with no link added problems');
  for (let i = 0; i < 13; i++) for (let j = i + 1; j < 13; j++) if (Math.abs(Q[i].x - Q[j].x) < (D[i].w + D[j].w) / 2 && Math.abs(Q[i].y - Q[j].y) < (D[i].h + D[j].h) / 2) bad.push(`classes ${i} and ${j} overlap`);
  // the same, with a chain of three linked classes (too big to move) hanging down just below where the row would go, its top
  // box 4 px under it: the row must go elsewhere or keep 6 px clear of every box
  const x1 = Math.min(...P.slice(0, 10).map((p) => p.x - D[0].w / 2)), y2 = Math.max(...P.slice(0, 10).map((p) => p.y + D[0].h / 2));
  const D2 = D.slice(), E2 = E.slice(), P2 = P.slice();
  for (let k = 0; k < 3; k++) { D2.push({ w: 90, h: 24 }); P2.push({ x: x1 + 45, y: y2 + 40 + 24 + 4 + 12 + 60 * k }); if (k) E2.push([12 + k, 13 + k, 1]); }
  const Q2 = L.apart(P2, D2, E2), close = (A, i, j) => Math.abs(A[i].x - A[j].x) < (D2[i].w + D2[j].w) / 2 + 5 && Math.abs(A[i].y - A[j].y) < (D2[i].h + D2[j].h) / 2 + 5;
  for (let i = 0; i < D2.length; i++) for (let j = i + 1; j < D2.length; j++) if (close(Q2, i, j) && !close(P2, i, j)) bad.push(`classes ${i} and ${j} were moved closer than 5 px (the pass keeps 6 px)`);
  return bad;
}
function checkExplore(L) {
  const bad = [], A = L.api || {};
  try { const one = A.draw([{ w: 80, h: 30 }], [], {}), none = A.draw([], [], {});
    if (one.pos.length !== 1 || !isFinite(one.pos[0].x) || none.pos.length !== 0) bad.push('a drawing of one class or none has the wrong positions'); }
  catch (err) { bad.push('a drawing of one class failed: ' + err.message); }
  { // class 4 lies on the link from 2 to 3 and links to nothing: routing with bends would take that link round it
    const D = [{ w: 90, h: 30 }, { w: 90, h: 30 }, { w: 90, h: 30 }, { w: 90, h: 30 }, { w: 60, h: 30 }], E = [[0, 1, 1, 30], [0, 1, 1, 40], [1, 0, 1, 30], [1, 2, 1, 20], [2, 3, 2], [3, 0, 1, 25], [2, 2, 1]];
    const P = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }, { x: 150, y: 200 }];
    for (const arcs of [true, false]) {
      const how = arcs ? 'straight routing' : 'straight routing with arcs: false', rr = A.routeLinks(P, D, E, arcs ? { straight: true, settle: false } : { straight: true, arcs: false, settle: false }), ps = A.routePaths(rr.pos, D, E, rr.routes, {});
      E.forEach(([s, t], k) => { if (s === t || (arcs && k === 1)) return; const rep = k <= 2, pts = ps[k].points.length; // the middle link of three stays straight
        if ((!rep || !arcs) && pts !== 2) bad.push(`${how} drew link ${k} with ${pts} points, not one straight segment`);
        if (rep && arcs && pts <= 2) bad.push(`${how} drew repeated link ${k} straight, not as an arc`); });
      const mid = (k) => { const q = ps[k].points, h = q[Math.floor(q.length / 2)], g = q[Math.ceil((q.length - 1) / 2)]; return arcs ? { x: (h.x + g.x) / 2, y: (h.y + g.y) / 2 } : { x: (q[0].x + q[q.length - 1].x) / 2, y: (q[0].y + q[q.length - 1].y) / 2 }; };
      for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) if (Math.hypot(mid(i).x - mid(j).x, mid(i).y - mid(j).y) < 4) bad.push(`${how} drew repeated links ${i} and ${j} on top of each other`);
      if (!rr.routes[6].loop) bad.push(`${how} left the self-link without a loop`); }
    // two links between the same two classes and nothing else (too few link ends for the port spreading to separate them)
    const D2 = [{ w: 90, h: 30 }, { w: 90, h: 30 }], E2 = [[0, 1, 1, 30], [1, 0, 1, 30]], r2 = A.routeLinks([{ x: 0, y: 0 }, { x: 300, y: 80 }], D2, E2, { straight: true, arcs: false }), p2 = A.routePaths(r2.pos, D2, E2, r2.routes, {});
    const m2 = p2.map((q) => ({ x: (q.points[0].x + q.points[q.points.length - 1].x) / 2, y: (q.points[0].y + q.points[q.points.length - 1].y) / 2 }));
    if (Math.hypot(m2[0].x - m2[1].x, m2[0].y - m2[1].y) < 4) bad.push('arcs: false drew two links between the same classes on one line'); }
  { // a hub with a ring of earlier classes round it, and twelve new classes that link only to the hub
    const D = [], E = [], keep = []; D.push({ w: 100, h: 34 }); keep.push({ x: 0, y: 0 });
    for (let i = 0; i < 7; i++) { const a = i * 2 * Math.PI / 7 + 0.3; D.push({ w: 100, h: 34 }); keep.push({ x: 260 * Math.cos(a), y: 200 * Math.sin(a) }); E.push([0, D.length - 1, 1, 40]); }
    for (let i = 0; i < 12; i++) { D.push({ w: 90, h: 34 }); keep.push(null); E.push([0, D.length - 1, i % 3 ? 1 : 2, 50]); }
    const P = A.placeNew(keep, D, E);
    keep.forEach((p, v) => { if (p && (P[v].x !== p.x || P[v].y !== p.y)) bad.push(`placing a burst moved earlier class ${v}`); if (!P[v] || !isFinite(P[v].x) || !isFinite(P[v].y)) bad.push(`class ${v} of a burst has no position`); });
    for (let u = 0; u < D.length; u++) for (let v = u + 1; v < D.length; v++) if ((!keep[u] || !keep[v]) && P[u] && P[v] && Math.abs(P[u].x - P[v].x) < (D[u].w + D[v].w) / 2 && Math.abs(P[u].y - P[v].y) < (D[u].h + D[v].h) / 2) bad.push(`burst: classes ${u} and ${v} overlap`); }
  { // classes with the same many neighbours (twins): stacking them on one spot removes the crossings between their links, so
    // the clean-up must treat an overlap as forbidden, not as one more cost
    const n = 50, D = Array.from({ length: n }, () => ({ w: 86, h: 86 })), E = []; let a = 7; const r = () => (a = (a * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let h = 0; h < 5; h++) for (let v = 5; v < n; v++) E.push([h, v, 1]);
    for (let k = 0; k < 150; k++) { const x = 5 + Math.floor(r() * (n - 5)), y = 5 + Math.floor(r() * (n - 5)); if (x !== y) E.push([x, y, 1]); }
    const P = L.auto(D, E, { seed: 1 }).pos.map((p) => ({ x: p.x, y: p.y })), C = L.cleanUp(P, D, E, L.now());
    let ov = 0; for (let u = 0; u < n; u++) for (let v = u + 1; v < n; v++) if (Math.abs(C[u].x - C[v].x) < 86 && Math.abs(C[u].y - C[v].y) < 86) ov++;
    if (ov) bad.push(`the clean-up put ${ov} pairs of classes with the same neighbours on top of each other`); }
  return bad;
}
// the Lab's press handler, run with stand-ins for the page: what a press on a bend handle, a link, a class and empty space starts
const labPath = new URL('../tools/layout-bench/playback.html', import.meta.url), labSrc = fs.readFileSync(labPath, 'utf8').replace(/\r\n/g, '\n');
function checkLab(lab) {
  const a = lab.indexOf("svg.addEventListener('pointerdown', (ev) => {"), b = lab.indexOf("\nsvg.addEventListener('pointermove'", a);
  if (a < 0 || b < 0) return ['the Lab press handler was not found'];
  const body = lab.slice(a + "svg.addEventListener('pointerdown', ".length, b).trimEnd().replace(/\);$/, ''), bad = [];
  const want = { handle: 'bend handle', link: 'bend link', node: 'move', empty: 'pan' };
  for (const where of Object.keys(want)) {
    const cls = where === 'handle' ? 'handle' : where === 'link' ? 'hit' : '', node = { dataset: { v: '0' } };
    const tgt = { dataset: { k: '0', j: '0', v: '0' }, classList: { contains: (c) => c === cls }, closest: (q) => (q === '.node' && where === 'node' ? node : null) };
    const env = { svg: { setPointerCapture() {} }, R: { E: [{ s: 0, t: 1 }] }, C: { P: [{ x: 0, y: 0 }, { x: 100, y: 0 }], routes: [{ bends: [{ t: 0.5, d: 10 }] }] }, PEN: false, playing: false, pause() {}, svgPt: () => ({ x: 0, y: 0 }),
      SEL: new Set(), ctxNow: () => ({}), render() {}, showSel() {}, view: {}, setPen() {} };
    const run = new Function(...Object.keys(env), `let BEND = null, mq = null, ndrag = null, pan = null, idrag = null, userView = false; const h = ${body}; return (ev) => { h(ev); return { BEND, ndrag, pan, mq }; };`)(...Object.values(env));
    const r = run({ target: tgt, clientX: 0, clientY: 0, pointerId: 1, button: 0, ctrlKey: false, metaKey: false, shiftKey: false });
    const got = r.BEND ? 'bend ' + r.BEND.kind : r.ndrag ? 'move' : r.pan ? 'pan' : r.mq ? 'area selection' : 'nothing';
    if (got !== want[where]) bad.push(`a press on ${where === 'empty' ? 'empty space' : where === 'handle' ? 'a bend handle' : 'a ' + where} starts ${got}, not ${want[where]}`);
  }
  return bad;
}
// graphs opened from a file stay in memory only: nothing of them in the browser's storage, and what earlier versions stored
// (the graphs and the Lab's notes on them) is deleted on load
const graphsPath = new URL('../tools/layout-bench/graphs.js', import.meta.url), graphsSrc = fs.readFileSync(graphsPath, 'utf8').replace(/\r\n/g, '\n');
function checkOpened(gs, lab) {
  const bad = [], mem = new Map([['layout-graphs:imported', '{"imp_a":{"name":"Old","labels":["OldSecret"],"edges":[]}}'], ['playback-notes:pb_imp_a_1', '{"labels":["OldSecret"]}'], ['playback-notes:pb_crm_1', '{}']]);
  const ls = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const lsProxy = new Proxy(ls, { ownKeys: () => [...mem.keys()], getOwnPropertyDescriptor: (t, k) => (mem.has(k) ? { enumerable: true, configurable: true, value: mem.get(k) } : Reflect.getOwnPropertyDescriptor(t, k)) });
  const win = {}, MODELS = {};
  try { new Function('window', 'MODELS', 'localStorage', 'document', gs)(win, MODELS, lsProxy, {}); } catch (err) { return ['graphs.js threw: ' + err.message]; }
  const G = win.LayoutGraphs; if (!G) return ['graphs.js did not set LayoutGraphs'];
  if (Object.keys(MODELS).length) bad.push('a graph stored by an earlier version is offered again');
  if ([...mem.values()].some((v) => v.includes('OldSecret'))) bad.push('what an earlier version stored of an opened graph is still in the storage');
  if (!mem.has('playback-notes:pb_crm_1')) bad.push('notes on a built-in graph deleted');
  const k = G.add({ name: 'Probe', labels: ['NewSecret'], edges: [] });
  if (!MODELS[k] || !MODELS[k].imported) bad.push('an opened graph is not offered');
  if ([...mem.values()].some((v) => v.includes('NewSecret'))) bad.push('an opened graph is written to the storage');
  if (typeof G.clear !== 'function') bad.push('no way to remove all opened graphs'); else { G.clear(); if (MODELS[k]) bad.push('removing all opened graphs leaves one'); }
  const line = lab.split('\n').find((l) => l.includes("localStorage.setItem('playback-notes:'"));
  if (!line || !/\.imported/.test(line)) bad.push('the Lab writes its notes on an opened graph (its class names and links) to the storage');
  return bad;
}
// 12. loops: a loop (self-link) is visible in every layout, also on crowded classes
//   visible = stands at least 12 px out of its class; touches no other class (2 px); has its two ends on the class's border, at
//   least 4 px apart, each at least 2 px from every other link's end there (so it is not hidden under one); is not covered by
//   another link (at most 40% of it within 1.5 px of one); stands apart from the class's other loops (ports 3 px, tips 8 px, one
//   inside another is fine); and its arrowhead points within 55 degrees of the class center (15 on average over the loops).
// The cases: the captured 25-class model whose loop is on a flat class crowded by links (the loop must be clear of the links
// beside it and small), generated models with loops on a quarter of the classes and several on one class, a hub with 24 links
// round a small box, and a hub with 44 links, loops on it and on a few classes round it; each in every layout the library offers.
function hubModel(seed, deg, w, h) {
  let a = seed; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const D = [{ w, h }], edges = [];
  for (let i = 1; i <= deg; i++) { D.push({ w: 50 + ((rnd() * 50) | 0), h: 20 }); edges.push(i % 3 ? [0, i, 1, 40] : [i, 0, i % 2 ? 2 : 1, 40]); }
  for (let k = 0; k < deg / 2; k++) { const s = 1 + ((rnd() * deg) | 0), t = 1 + ((rnd() * deg) | 0); if (s !== t) edges.push([s, t, 1, 40]); }
  return { D, edges };
}
const segDist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy; let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
// the violations of visibility of every loop of one drawing: d = draw(.., arrow 0), d8 = the same routes with arrowheads
function loopViolations(d, d8, D, edges, tag, overfull) {
  const bad = [], ptsOf = (p) => (Array.isArray(p) ? p : p && p.points), tips = new Map(), ends = new Map(), seen = [];
  edges.forEach(([s, t], k) => { const p = ptsOf(d.paths[k]); if (!p || p.length < 2) return; if (s !== t) { (ends.get(s) || ends.set(s, []).get(s)).push(p[0]); (ends.get(t) || ends.set(t, []).get(t)).push(p[p.length - 1]); } });
  const loops = new Map(); edges.forEach(([s, t], k) => { if (s === t) (loops.get(s) || loops.set(s, []).get(s)).push(k); });
  edges.forEach(([s, t], k) => {
    if (s !== t) return;
    const pts = ptsOf(d.paths[k]), c = d.pos[s], hw = D[s].w / 2, hh = D[s].h / 2, at = `${tag}, class ${s}, loop ${k}`;
    if (!pts || pts.length < 4) { bad.push(`${at}: a self-link without a drawn loop`); return; }
    const out = (q) => Math.hypot(Math.max(Math.abs(q.x - c.x) - hw, 0), Math.max(Math.abs(q.y - c.y) - hh, 0)), edge = (q) => Math.abs(Math.max(Math.abs(q.x - c.x) - hw, Math.abs(q.y - c.y) - hh));
    const reach = Math.max(...pts.map(out)); if (reach < 12) bad.push(`${at}: stands only ${reach.toFixed(0)} px out of its class (12 needed)`);
    const a = pts[0], b = pts[pts.length - 1];
    if (edge(a) > 1.5 || edge(b) > 1.5) bad.push(`${at}: does not start and end on the border`);
    if (!overfull && Math.hypot(a.x - b.x, a.y - b.y) < 4) bad.push(`${at}: its mouth is under 4 px wide`);
    d.pos.forEach((q, w) => { if (w !== s && pts.some((z) => Math.abs(z.x - q.x) < D[w].w / 2 + 2 && Math.abs(z.y - q.y) < D[w].h / 2 + 2)) bad.push(`${at}: touches class ${w}`); });
    if (!overfull) for (const q of ends.get(s) || []) for (const e of [a, b]) if (Math.hypot(e.x - q.x, e.y - q.y) < 2 - 1e-6) bad.push(`${at}: hidden under the end of another link`);
    // covered by other links
    let near = 0, tot = 0; for (let i = 2; i < pts.length - 2; i++) { tot++; let hit = false;
      edges.forEach((_, f) => { if (hit || f === k) return; const q = ptsOf(d.paths[f]); if (!q) return; for (let j = 0; j < q.length - 1 && !hit; j++) if (segDist(pts[i], q[j], q[j + 1]) < 1.5) hit = true; }); if (hit) near++; }
    if (!overfull && tot && near / tot > 0.4) bad.push(`${at}: ${(100 * near / tot).toFixed(0)}% of it lies on other links`);
    // apart from the class's other loops
    const tip = pts.reduce((a2, q) => (out(q) > out(a2) ? q : a2), pts[0]);
    for (const f of loops.get(s)) { if (f >= k) continue; const q = ptsOf(d.paths[f]), qa = q[0], qb = q[q.length - 1], qt = tips.get(f);
      if (Math.min(...[[a, qa], [a, qb], [b, qa], [b, qb]].map(([x, y]) => Math.hypot(x.x - y.x, x.y - y.y))) < 3 - 1e-6) bad.push(`${at}: its port lies on a port of loop ${f}`);
      if (qt && Math.hypot(qt.x - tip.x, qt.y - tip.y) < 8) bad.push(`${at}: stands on loop ${f} (tips under 8 px apart)`); }
    tips.set(k, tip);
    const ang = d8.paths[k].angle, tp = d8.paths[k].tip, want = Math.atan2(c.y - tp.y, c.x - tp.x), df = Math.atan2(Math.sin(ang - want), Math.cos(ang - want)), deg = Math.abs(df) * 180 / Math.PI;
    seen.push(deg); if (deg > 55) bad.push(`${at}: the arrowhead points ${deg.toFixed(0)} degrees away from the class center (55 allowed)`);
  });
  return { bad, seen };
}
function checkLoops(L) {
  const bad = [], seen = [], cases = [];
  { const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/self-loop-model.json', import.meta.url), 'utf8')), idx = new Map(fx.nodes.map((n, i) => [n.id, i]));
    cases.push({ name: 'captured model', D: fx.nodes.map((n) => ({ w: n.w, h: n.h })), edges: fx.edges.map((e) => [idx.get(e.s), idx.get(e.t), e.type === 'subclass' ? 2 : 1, e.nw]), layouts: ['tidyMycelium'], named: true }); }
  for (const [i, m] of [model(7, 30, 14), model(8, 45, 22)].entries()) { const edges = m.edges.map((e) => [...e, 50]); [3, 3, 8, 12, 12, 12, 20, 25].forEach((v) => edges.push([v, v, v % 2 ? 2 : 1, 40])); cases.push({ name: `model ${i}`, D: m.D, edges, layouts: ['tidyMycelium', 'auto', 'compact', 'grouped', 'tree', 'given', 'keep'] }); }
  { const h = hubModel(3, 24, 70, 20); h.edges.push([0, 0, 1, 40], [0, 0, 2, 40], [5, 5, 1, 40]); cases.push({ name: 'crowded hub', D: h.D, edges: h.edges, layouts: ['tidyMycelium', 'auto', 'tree', 'given'] }); }
  { const h = hubModel(4, 28, 60, 22); h.edges.push([0, 0, 1, 40], [0, 0, 2, 40], [0, 0, 1, 40], [7, 7, 2, 40], [9, 9, 1, 40], [9, 9, 2, 40]); cases.push({ name: 'hub crowded on all sides', D: h.D, edges: h.edges, layouts: ['tidyMycelium', 'auto', 'given'] }); }
  { const h = hubModel(5, 48, 60, 22); h.edges.push([0, 0, 1, 40], [0, 0, 2, 40], [0, 0, 1, 40]); cases.push({ name: 'hub with more link ends than its border holds', D: h.D, edges: h.edges, layouts: ['tidyMycelium', 'auto', 'given'], overfull: true }); }
  { const D = Array.from({ length: 6 }, () => ({ w: 80, h: 24 })), edges = [[0, 1, 1, 40], [1, 2, 1, 40], [2, 3, 2, 40], [3, 4, 1, 40], [4, 5, 1, 40]]; for (let i = 0; i < 5; i++) edges.push([2, 2, i % 2 ? 1 : 2, 40]); edges.push([4, 4, 1, 40]); cases.push({ name: 'five loops on one class', D, edges, layouts: ['tidyMycelium', 'auto', 'given'], roomFor: new Map([[2, 5]]) }); }
  for (const cs of cases) for (const layout of cs.layouts) {
    const tag = `${cs.name}, ${layout}`, o = { seed: 1, layout };
    if (layout === 'keep') { // loops added to a drawing that must not move (an exploration adds a self-link to a class already drawn)
      const plain = cs.edges.filter(([s, t]) => s !== t); o.keep = L.api.draw(cs.D, plain, { seed: 1 }).pos; o.exact = true; delete o.layout; }
    if (layout === 'given') o.start = cs.D.map((_, i) => ({ x: (i % 8) * 160 + ((i * 37) % 23), y: Math.floor(i / 8) * 90 + ((i * 53) % 29) }));
    const d = L.api.draw(cs.D, cs.edges, o), d8 = { paths: L.api.routePaths(d.pos, cs.D, cs.edges, d.routes, { arrow: 8 }) }; d8.pos = d.pos;
    const r = loopViolations(d, d8, cs.D, cs.edges, tag, cs.overfull); bad.push(...r.bad); seen.push(...r.seen);
    for (const [v, nl] of cs.roomFor || []) { // the layout keeps 36 px round a class with a loop and 11 px more for each further loop (three at most)
      const want = 36 + 11 * Math.min(3, nl - 1); d.pos.forEach((q, w) => { if (w === v) return; const gap = Math.max(Math.abs(q.x - d.pos[v].x) - (cs.D[w].w + cs.D[v].w) / 2, Math.abs(q.y - d.pos[v].y) - (cs.D[w].h + cs.D[v].h) / 2); if (layout !== 'given' && gap < want - 1) bad.push(`${tag}: class ${w} stands ${gap.toFixed(0)} px from class ${v}, which has ${nl} loops (${want} px kept free)`); }); }
    if (cs.named) { // the loop on the flat class Model, crowded by links: small and clear of the link beside it
      const k = cs.edges.findIndex(([s, t]) => s === t), p = d.paths[k].points, xs = p.map((q) => q.x), ys = p.map((q) => q.y); let gap = 1e9;
      cs.edges.forEach((_, f) => { if (f === k) return; const q = d.paths[f].points; for (let i = 2; i < p.length - 2; i++) for (let j = 0; j < q.length - 1; j++) gap = Math.min(gap, segDist(p[i], q[j], q[j + 1])); });
      const sz = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); if (sz > 60) bad.push(`${tag}: the loop on Model is ${sz.toFixed(0)} px across (60 allowed)`);
      if (gap < 8) bad.push(`${tag}: the loop on Model comes within ${gap.toFixed(1)} px of another link (8 needed)`); }
  }
  if (seen.length && seen.reduce((a, b) => a + b, 0) / seen.length > 15) bad.push(`loops come back aimed ${(seen.reduce((a, b) => a + b, 0) / seen.length).toFixed(0)} degrees from the class center on average (15 allowed)`);
  return bad;
}
// 13. names: link names are placed clear. The library says where to draw each name (routes[k].label: centre, width, height and
//   the angle of the text, 0 = flat, with labelRotate also along the link). Judged here on the drawn paths, independently of the
//   library: no name covers the last 10 px of any link before its class (the arrowhead), no two names overlap, a name marked
//   clear touches no class and no other name, the angle is the one the text is drawn at (0, or between -90 and 90 degrees along
//   the link), and few names are left over a class or on another link's line (8% and 20% of the links at most).
// The cases: the captured 26-class model with 49 relationship names (names as wide as the links are long, two to four links
// between the same classes), two generated models with names 30 to 125 px wide, each flat and along the links.
const obbRectHit = (o, qx, qy, hw, hh) => { const dx = qx - o.cx, dy = qy - o.cy, ax = Math.abs(o.ux), ay = Math.abs(o.uy);
  return !(Math.abs(dx * o.ux + dy * o.uy) > o.hw + hw * ax + hh * ay || Math.abs(-dx * o.uy + dy * o.ux) > o.hh + hw * ay + hh * ax || Math.abs(dx) > hw + o.hw * ax + o.hh * ay || Math.abs(dy) > hh + o.hw * ay + o.hh * ax); };
const obbHit = (a, b) => { const dx = b.cx - a.cx, dy = b.cy - a.cy; for (const [ux, uy] of [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]]) { const ra = a.hw * Math.abs(a.ux * ux + a.uy * uy) + a.hh * Math.abs(-a.uy * ux + a.ux * uy), rb = b.hw * Math.abs(b.ux * ux + b.uy * uy) + b.hh * Math.abs(-b.uy * ux + b.ux * uy); if (Math.abs(dx * ux + dy * uy) > ra + rb) return false; } return true; };
const inObb = (o, x, y) => { const dx = x - o.cx, dy = y - o.cy; return Math.abs(dx * o.ux + dy * o.uy) <= o.hw && Math.abs(-dx * o.uy + dy * o.ux) <= o.hh; };
function nameViolations(L, D, edges, d, tag, rotate) {
  const bad = [], m = edges.length, box = d.routes.map((r) => r.label && { cx: r.label.x, cy: r.label.y, ux: Math.cos(r.label.angle), uy: Math.sin(r.label.angle), hw: r.label.w / 2 - 0.5, hh: r.label.h / 2 - 0.5 });
  const arrow = [], overName = [], over = [], lines = [], lies = []; let names = 0;
  for (let k = 0; k < m; k++) { const r = d.routes[k], b = box[k]; if (!b) { if (edges[k][3] > 0 && edges[k][0] !== edges[k][1]) bad.push(`${tag}: link ${k} has a name width and no place for the name`); continue; }
    const a = r.label.angle; if (!rotate && a !== 0) bad.push(`${tag}: link ${k}: the name is turned (${a.toFixed(2)} rad) though names were asked flat`); if (a <= -Math.PI / 2 - 1e-9 || a > Math.PI / 2 + 1e-9) bad.push(`${tag}: link ${k}: text angle ${a.toFixed(2)} rad is upside down`);
    let onClass = false; D.forEach((c, i) => { if (obbRectHit(b, d.pos[i].x, d.pos[i].y, c.w / 2, c.h / 2)) onClass = true; });
    let onName = false; for (let j = 0; j < m; j++) if (j !== k && box[j] && obbHit(b, box[j])) { onName = true; if (j > k) overName.push(k); if (r.label.clear && d.routes[j].label.clear) lies.push(k); }
    if (r.label.clear && onClass) lies.push(k); if (onClass) over.push(k);
    let onLine = false; for (let j = 0; j < m && !onLine; j++) { if (j === k) continue; const p = d.paths[j].points; for (let i = 0; i < p.length - 1 && !onLine; i++) { const l = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y), n = Math.max(1, Math.ceil(l / 2)); for (let s = 0; s <= n; s++) if (inObb(b, p[i].x + (p[i + 1].x - p[i].x) * s / n, p[i].y + (p[i + 1].y - p[i].y) * s / n)) { onLine = true; break; } } }
    if (onLine) lines.push(k);
    if (edges[k][0] === edges[k][1]) { const p = d.paths[k].points; let on = false; for (let i = 0; i < p.length - 1 && !on; i++) { const l = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y), n = Math.max(1, Math.ceil(l / 2)); for (let s = 0; s <= n; s++) if (inObb(b, p[i].x + (p[i + 1].x - p[i].x) * s / n, p[i].y + (p[i + 1].y - p[i].y) * s / n)) { on = true; break; } }
      if (on) bad.push(`${tag}: link ${k}: the name of a loop lies on the loop itself`); } }
  for (let k = 0; k < m; k++) { const p = d.paths[k].points; let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
    let hidden = false; for (let s = Math.max(0, len - 10); s <= len && !hidden; s += 1) { let a = 0, q = null; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); if (a + l >= s || i === p.length - 1) { const u = l ? Math.min(1, (s - a) / l) : 0; q = { x: p[i - 1].x + (p[i].x - p[i - 1].x) * u, y: p[i - 1].y + (p[i].y - p[i - 1].y) * u }; break; } a += l; }
      for (let j = 0; j < m; j++) if (box[j] && q && inObb(box[j], q.x, q.y)) { hidden = true; break; } }
    if (hidden) arrow.push(k); }
  if (arrow.length) bad.push(`${tag}: ${arrow.length} of ${m} links have their arrowhead (last 10 px) under a name`);
  names += overName.length;
  if (lies.length) bad.push(`${tag}: ${lies.length} names marked clear touch a class or another name`);
  return { bad, n: edges.filter((e) => e[3] > 0).length, over: over.length, lines: lines.length, names };
}
function checkNames(L) {
  const bad = [], cases = [];
  { const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/long-names-model.json', import.meta.url), 'utf8')), idx = new Map(fx.nodes.map((n, i) => [n.id, i]));
    cases.push({ name: 'captured model', D: fx.nodes.map((n) => ({ w: n.w, h: n.h })), edges: fx.edges.map((e) => [idx.get(e.s), idx.get(e.t), e.type === 'subclass' ? 2 : 1, e.nw]), layouts: ['tidyMycelium', 'auto', 'given'] }); }
  for (const [i, m] of [model(11, 30, 22), model(12, 45, 30)].entries()) { const D = m.D.map((b, j) => ({ w: Math.max(b.w, 110), h: 24 + 6 * (j % 6) })); cases.push({ name: `model ${i}`, D, edges: m.edges.map((e, k) => [...e, 30 + ((k * 37) % 96)]), layouts: ['tidyMycelium', 'auto'] }); }
  { const fx = cases[0], loops = []; [3, 3, 10, 6, 14].forEach((v, i) => loops.push([v, v, i % 2 ? 1 : 2, 40])); cases.push({ name: 'captured model with loops', D: fx.D, edges: [...fx.edges, ...loops], layouts: ['tidyMycelium'] }); }
  let n = 0, over = 0, lines = 0, onNames = 0; const along = { flat: 0, along: 0 };
  for (const cs of cases) for (const layout of cs.layouts) for (const rotate of [false, true]) {
    const o = { seed: 1, layout, midNames: 14, arrow: 0, route: { labelRotate: rotate } }; if (layout === 'given') o.start = cs.D.map((_, i) => ({ x: (i % 6) * 190 + ((i * 37) % 23), y: Math.floor(i / 6) * 110 + ((i * 53) % 29) }));
    const d = L.api.draw(cs.D, cs.edges, o), r = nameViolations(L, cs.D, cs.edges, d, `${cs.name}, ${layout}, ${rotate ? 'along' : 'flat'}`, rotate); bad.push(...r.bad); n += r.n; over += r.over; lines += r.lines; onNames += r.names; if (layout === 'tidyMycelium' && r.names) bad.push(`${cs.name}, ${layout}: ${r.names} names lie on another name`); along[rotate ? 'along' : 'flat'] += r.lines; }
  if (onNames > 0.04 * n) bad.push(`${onNames} of ${n} names lie on another name (4% allowed)`);
  if (over > 0.08 * n) bad.push(`${over} of ${n} names lie over a class (8% allowed)`);
  if (lines > 0.2 * n) bad.push(`${lines} of ${n} names lie on another link's line (20% allowed)`);
  if (along.along > 0.9 * along.flat) bad.push(`names along their links lie on other links' lines ${along.along} times, flat names ${along.flat} times (along should be at most 90% of flat)`);
  bad.push(...checkFit(L, cases.filter((c) => !c.name.includes('loops'))));
  bad.push(...checkLoopNames(L));
  return bad;
}
// 13c. a loop's name stays with its loop: on a class with nothing in the way, whichever side the loop stands on, the name is
// flat (though names may turn along their links) and close to the loop (its box within 5 px of the drawn path).
function checkLoopNames(L) {
  const bad = [], D = [{ w: 112, h: 34 }, { w: 80, h: 24 }], NAMES = [40, 100, 160];
  for (const [dx, dy] of [[0, 300], [300, 0], [0, -300], [-300, 0], [220, 220], [-220, 220], [220, -220], [-220, -220]]) for (const w of NAMES) {
    const d = L.api.draw(D, [[0, 0, 1, w], [0, 1, 1]], { layout: 'given', start: [{ x: 0, y: 0 }, { x: dx, y: dy }], route: { labelRotate: true } });
    const lb = d.routes[0].label, p = d.paths[0].points; let gap = Infinity;
    for (let i = 1; i < p.length; i++) for (let t = 0; t <= 1; t += 0.02) { const x = p[i - 1].x + t * (p[i].x - p[i - 1].x), y = p[i - 1].y + t * (p[i].y - p[i - 1].y), c = Math.cos(-lb.angle), s = Math.sin(-lb.angle), u = (x - lb.x) * c - (y - lb.y) * s, v = (x - lb.x) * s + (y - lb.y) * c;
      gap = Math.min(gap, Math.hypot(Math.max(0, Math.abs(u) - lb.w / 2), Math.max(0, Math.abs(v) - lb.h / 2))); }
    if (lb.angle !== 0) bad.push(`loop name, neighbor at (${dx}, ${dy}), ${w} px: turned though a flat place is free`);
    if (gap > 5) bad.push(`loop name, neighbor at (${dx}, ${dy}), ${w} px: ${gap.toFixed(1)} px from its loop (5 allowed)`);
  }
  return bad;
}

// 13b. fitNames: the drawing is stretched, every distance between classes by one factor, by the least factor that gives every
//   name its length (the name, the arrowhead zone of 12 px and a 4 px gap on the part of its link between the two class borders),
//   up to fitMax. Judged on the drawn paths: with room to stretch (fitMax 4) every link with a name, not one of several between
//   the same two classes, is at least name + 12 px long between its class borders (a port may shave a few px off the 16 asked for) and no name is left unclear; the factor
//   never passes fitMax; a drawing without the option is not stretched; the stretched drawing is as much larger as the factor says.
function checkFit(L, cases) {
  const bad = [];
  for (const cs of cases) { const o = { seed: 1, layout: 'tidyMycelium', midNames: 14, arrow: 0, route: { labelRotate: true } }, base = L.api.draw(cs.D, cs.edges, o), tag = cs.name;
    if (base.fit) bad.push(`${tag}: a drawing made without fitNames carries a fit`);
    const big = L.api.draw(cs.D, cs.edges, { ...o, fitNames: true, fitMax: 4 }), cap = L.api.draw(cs.D, cs.edges, { ...o, fitNames: true, fitMax: 1.15 });
    if (!big.fit || big.fit.scale > 4 + 1e-9) bad.push(`${tag}: fitNames with fitMax 4 gave a factor ${big.fit && big.fit.scale}`);
    if (!cap.fit || cap.fit.scale > 1.15 + 1e-9) bad.push(`${tag}: fitNames with fitMax 1.15 gave a factor ${cap.fit && cap.fit.scale} (the cap is 1.15)`);
    if (big.fit && big.fit.short) bad.push(`${tag}: fitNames with room to stretch left ${big.fit.short} links too short for their names`);
    const pairs = new Map(); cs.edges.forEach((e, k) => { const g = Math.min(e[0], e[1]) + ',' + Math.max(e[0], e[1]); pairs.set(g, (pairs.get(g) || 0) + 1); });
    let short = 0, one = 0; cs.edges.forEach((e, k) => { if (e[0] === e[1] || !(e[3] > 0) || pairs.get(Math.min(e[0], e[1]) + ',' + Math.max(e[0], e[1])) > 1) return; one++; const p = big.paths[k].points; let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); if (len < e[3] + 12) short++; });
    if (short) bad.push(`${tag}: ${short} of ${one} single links are shorter than their name plus the 12 px arrowhead zone after fitNames (stretched ${big.fit.scale.toFixed(2)})`);
    const unclear = (d) => d.routes.filter((r, k) => r.label && cs.edges[k][0] !== cs.edges[k][1] && !r.label.clear).length;
    if (unclear(big) > Math.ceil(0.02 * cs.edges.length)) bad.push(`${tag}: ${unclear(big)} names still unclear after fitNames with room to stretch (${Math.ceil(0.02 * cs.edges.length)} allowed)`);
    if (big.fit && big.fit.scale > 1.02) { const ext = (d) => { const xs = d.pos.map((q) => q.x), ys = d.pos.map((q) => q.y); return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); };
      const r = ext(big) / ext(base); if (Math.abs(r - big.fit.scale) > 0.12 * big.fit.scale) bad.push(`${tag}: stretched by ${big.fit.scale.toFixed(2)} but the drawing is ${r.toFixed(2)} times as large`); }
  }
  return bad;
}
// 14. curve: loopCurve draws a loop's path as two quadratic curves and loopNameSpot keeps its name off that curve. Judged on the
//   curve written out again here: it starts and ends on the class's shape (box, ellipse, circle) near the path's ends, leaves and
//   arrives along the path's legs, reaches as far out as the path (not farther, unless the path stands under minOut), has both
//   control points at one distance from the center and no point inside the class; a name anywhere on or near the loop comes back
//   clear of it (beyond it, within its own length of the loop), a name already clear is not touched.
function checkCurve(L) {
  const bad = [], A = L.api || {};
  if (typeof A.loopCurve !== 'function' || typeof A.loopNameSpot !== 'function') return ['OntologyLayouts.loopCurve or .loopNameSpot missing'];
  const quad = (p, q, r, t) => ({ x: (1 - t) * (1 - t) * p.x + 2 * (1 - t) * t * q.x + t * t * r.x, y: (1 - t) * (1 - t) * p.y + 2 * (1 - t) * t * q.y + t * t * r.y });
  const sample = (c) => { const out = []; for (let i = 0; i <= 400; i++) out.push(quad(c.start, c.c1, c.mid, i / 400)); for (let i = 1; i <= 400; i++) out.push(quad(c.mid, c.c2, c.end, i / 400)); return out; };
  const covers = (q, nm) => q.some((p) => { const dx = p.x - nm.x, dy = p.y - nm.y, c = Math.cos(nm.angle), s = Math.sin(nm.angle); return Math.abs(dx * c + dy * s) <= nm.w / 2 && Math.abs(dy * c - dx * s) <= nm.h / 2; });
  let loops = 0, moved = 0, kept = 0;
  for (const [shape, w, h] of [['box', 120, 36], ['ellipse', 120, 36], ['ellipse', 190, 60], ['circle', 72, 72], ['box', 70, 90]]) {
    const D = [], E = [];
    for (let i = 0; i < 6; i++) D.push(shape === 'box' ? { w, h } : { w, h, shape });
    for (let i = 0; i < 5; i++) E.push([i, i + 1, i % 2 ? 1 : 2, 40]);
    E.push([0, 0, 1, 60], [2, 2, 1, 110], [2, 2, 1, 40], [2, 2, 2, 50], [5, 5, 1, 90]);
    const d = A.draw(D, E, { seed: 1, arrow: 0 }), d8 = A.routePaths(d.pos, D, E, d.routes, { arrow: 8 });
    E.forEach(([s, t], k) => {
      if (s !== t) return;
      const tag = `${shape} ${w} x ${h}, loop ${k}`, c = d.pos[s], path = d.paths[k], cu = A.loopCurve(path, c, D[s]);
      if (!cu) { bad.push(`${tag}: no curve`); return; }
      loops++;
      const q = sample(cu), pts = path.points, z = pts[pts.length - 1];
      const level = (p) => (shape === 'ellipse' ? Math.hypot((p.x - c.x) / (w / 2), (p.y - c.y) / (h / 2)) : shape === 'circle' ? Math.hypot(p.x - c.x, p.y - c.y) / (w / 2) : Math.max(Math.abs(p.x - c.x) / (w / 2), Math.abs(p.y - c.y) / (h / 2)));
      for (const [end, from] of [[cu.start, pts[0]], [cu.end, z]]) if (Math.abs(level(end) - 1) > 0.02 || Math.hypot(end.x - from.x, end.y - from.y) > (shape === 'box' ? 0.6 : Math.max(w, h) / 3)) bad.push(`${tag}: an end is not on the class's ${shape} by its path's end`);
      for (const [end, ctl, from, next] of [[cu.start, cu.c1, pts[0], pts[1]], [cu.end, cu.c2, z, pts[pts.length - 2]]]) {
        const a1 = Math.atan2(ctl.y - end.y, ctl.x - end.x), a2 = Math.atan2(next.y - from.y, next.x - from.x); if (Math.abs(Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2))) > 0.02) bad.push(`${tag}: the curve does not leave along its path`); }
      const ux = Math.cos(cu.direction), uy = Math.sin(cu.direction), along = (p) => (p.x - c.x) * ux + (p.y - c.y) * uy;
      const base = (along(cu.start) + along(cu.end)) / 2, far = Math.max(base + 14, ...pts.map(along)), reach = Math.max(...q.map(along));
      if (Math.abs(reach - far) > 1) bad.push(`${tag}: the curve reaches ${reach.toFixed(1)} px out, its path ${far.toFixed(1)}`);
      if (Math.abs(Math.hypot(cu.c1.x - c.x, cu.c1.y - c.y) - cu.dist) > 0.01 || Math.abs(Math.hypot(cu.c2.x - c.x, cu.c2.y - c.y) - cu.dist) > 0.01) bad.push(`${tag}: the control points are not both at dist from the center`);
      if (q.some((p) => level(p) < 0.98)) bad.push(`${tag}: the curve runs inside its class`);
      const cut = A.loopCurve(d8[k], c, D[s]); if (!cut || Math.hypot(cut.end.x - cu.end.x, cut.end.y - cu.end.y) > 1.5) bad.push(`${tag}: a path cut short for an arrowhead gives a curve that does not reach the class`);
      for (const [nw, angle] of [[30, 0], [90, 0], [90, 0.9], [160, -1.3], [60, Math.PI / 2]]) for (let i = 0; i <= 800; i += 80) for (const [ox, oy] of [[0, 0], [nw / 3, 6], [-5, -8]]) {
        const nm = { x: q[i].x + ox, y: q[i].y + oy, w: nw, h: 14, angle }, r = A.loopNameSpot(cu, nm), at = { x: r.x, y: r.y, w: nw, h: 14, angle: r.angle };
        if (covers(q, at)) { bad.push(`${tag}: a name ${nw} px wide at angle ${angle.toFixed(1)} is left on the curve`); return; }
        // as close as it can be: a step back toward the tip and the curve would cross it
        if (r.moved) { const bx = r.x - cu.mid.x, by = r.y - cu.mid.y, bl = Math.hypot(bx, by); if (bl > 8 && !covers(q, { ...at, x: r.x - 8 * bx / bl, y: r.y - 8 * by / bl })) { bad.push(`${tag}: a moved name is farther from its loop than it needs to be`); return; } }
        if (r.moved) { moved++; if (Math.min(...q.map((p) => Math.hypot(p.x - r.x, p.y - r.y))) > nw / 2 + 30) { bad.push(`${tag}: a moved name ends up far from its loop`); return; } if (angle === 0 && r.angle !== 0) { bad.push(`${tag}: a flat name was turned`); return; } }
      }
      const clear = { x: c.x - 500, y: c.y - 500, w: 60, h: 14, angle: 0.4 }, r = A.loopNameSpot(cu, clear); kept++;
      if (r.moved || r.x !== clear.x || r.y !== clear.y || r.angle !== clear.angle) bad.push(`${tag}: a name clear of the curve was moved`);
    });
  }
  if (A.loopCurve([{ x: 0, y: 0 }, { x: 10, y: 0 }], { x: 0, y: 0 }, { w: 10, h: 10 }) !== null) bad.push('a straight path gave a loop curve');
  if (loops < 20 || moved < 100) bad.push(`the check looked at too little: ${loops} loops, ${moved} names moved`);
  if (process.env.CHECK_VERBOSE) console.log('curve:', loops, 'loops,', moved, 'names moved,', kept, 'clear names kept');
  return bad;
}
// 15. site: the site builder's Markdown converter finishes on any line and turns every heading level into a heading.
function checkSite(builder) {
  const from = builder.indexOf('function markdown(md) {'), to = builder.indexOf('// ---------- a drawing of one graph');
  if (from < 0 || to < 0) return ['the Markdown converter is not where the check looks for it'];
  const md = vm.runInNewContext(`const esc = (t) => t, inline = (t) => t, slug = (t) => t; (${builder.slice(from, to)})`), bad = [];
  for (const line of ['#### four', '##### five', '#tag', '####']) {
    let out; try { out = vm.runInNewContext('md(text)', { md, text: `before\n\n${line}\nafter` }, { timeout: 500 }); } catch (err) { bad.push(`the converter did not finish on "${line}": ${err.message.slice(0, 60)}`); continue; }
    if (/^#+ /.test(line) && !/<h[45] /.test(out)) bad.push(`"${line}" is not a heading`);
  }
  return bad;
}
function runAll(code, lab = labSrc, gs = graphsSrc) {
  const out = { clock: checkClock(code) }, L = load(code);
  if (process.env.ONLY === 'site') return { site: checkSite(siteSrc) };
  if (process.env.ONLY) { const one = { loops: checkLoops, names: checkNames, curve: checkCurve }[process.env.ONLY]; if (one) return { clock: out.clock, [process.env.ONLY]: one(L) }; } // ONLY=loops: the loop checks alone
  out.grid = checkGrid(L); out.repeatable = checkRepeatable(L); out.tree = checkTree(L); out.routes = checkRoutes(L); out.moves = checkMoves(L); out.pull = checkPull(L); out.api = checkApi(L); out.keep = checkKeep(L); out.explore = checkExplore(L); out.apart = checkApart(L); out.loops = checkLoops(L); out.names = checkNames(L); out.curve = checkCurve(L); out.lab = checkLab(lab); out.opened = checkOpened(gs, lab); out.site = checkSite(siteSrc);
  return out;
}

const siteSrc = fs.readFileSync(new URL('../tools/build_site.mjs', import.meta.url), 'utf8');
const src = fs.readFileSync(appPath, 'utf8'), code = layoutCode(src);
if (process.argv.includes('--self-test')) {
  // each fixture breaks one thing; the matching check must report it
  const once = (src, a, b) => { if (src.split(a).length !== 2) throw new Error('fixture anchor not found exactly once: ' + a.slice(0, 70)); return src.replace(a, () => b); };
  const fixtures = [
    ['clock', 'a wall-clock read in a layout function', code.replace('function _ogClCrossings(P, EE) {', 'function _ogClCrossings(P, EE) { const _t = performance.now();')],
    ['grid', 'the grid skips every third cell along a link', code.replace('f(cy * G.cols + cx);', 'if ((cx + cy) % 3) f(cy * G.cols + cx);')],
    ['repeatable', 'the layout depends on the wall clock', code.replace('function _ogNow() {', 'function _ogNow() { return performance.now() * 37 % 1e9;')],
    ['tree', 'the tree gap ignores the lines to far children', code.replace('if (room > 1) G = Math.max(G,', 'if (room > 1e9) G = Math.max(G,')],
    ['tree', 'the passes after the clean-up ignore the subclass links', code.replace('const level = (v) => !dn ||', 'const level = (v) => true ||')],
    ['tree', 'levels by the shallowest superclass, not the deepest', code.replace('atLeast[k] = Math.max(atLeast[k], level[v] + 1);', 'atLeast[k] = atLeast[k] || level[v] + 1;')],
    ['routes', 'parallel links all on the straight line', code.replace('off: ks.map((_, i) => (i - (ks.length - 1) / 2) * o.sep)', 'off: ks.map(() => 0)')],
    ['routes', 'self-links left without a loop', once(code, 'R[k].loop = c.L.loop;', 'R[k].nope = c.L.loop;')],
    ['loops', 'loops flush against the class', once(once(code, 'LR = Math.max(o.loopReach, K.seen + 2)', 'LR = 3'), 'Math.max(reach, K.seen + 2)', 'reach')],
    ['loops', 'loops not kept off other classes', once(once(code, 'loopReach: 25', 'loopReach: 200'), 'for (const w of nearN) if (_ogPolyThru(pl, bb, P, N, w, o.pad)) { cost += W.thru; if (_ogPolyThru(pl, bb, P, N, w, 2)) viol++; }', '')],
    ['loops', 'loops leaving straight out, not aimed at the center', once(once(code, 'loopAim: 1,', 'loopAim: 0,'), 'near: 3, aim: 0.05 }', 'near: 3, aim: 0 }')],
    ['loops', 'two loops of one class on the same place', once(once(once(code, 'const it = items.concat(blocks).sort((a, b) => a.s - b.s), g = [];', 'const it = items.slice().sort((a, b) => a.s - b.s), g = [];'), 'for (const bl of blocks) { const d = cd(s, bl.s);', 'for (const bl of []) { const d = cd(s, bl.s);'), 'const nestIn = blocks.filter((b) => b.ls.length < 4)', 'const nestIn = blocks.filter(() => false)')],
    ['loops', 'loops placed without looking at the link ends round the class', once(once(code, 'const it = items.concat(blocks).sort((a, b) => a.s - b.s), g = [];', 'const it = blocks.slice().sort((a, b) => a.s - b.s), g = [];'), 'for (const it of items) { const d = cd(s, it.s); if (d < u + K.endApart - 1e-6) {', 'for (const it of []) { const d = cd(s, it.s); if (d < u + K.endApart - 1e-6) {')],
    ['loops', 'no guard for crowded classes: no nesting, no room, no squeezing', once(once(once(code, 'if (nestIn) {', 'if (false) {'), 'if (items.length || blocks.length) for (const need of', 'if (false) for (const need of'), 'if (sq && sq.w >= 9 &&', 'if (false &&')],
    ['loops', 'loops ignoring the direction of the links beside them, and links running under them', once(once(once(code, ', ...lims(c, a, b) });', ' });'), '{ ...sh, ...lm }', 'sh'), 'covered(c, k) > 0.4', 'covered(c, k) > 9')],
    ['names', 'names that may cover the arrowheads', once(code, 'if (hit) { cost += 12; return; }', 'if (hit) { cost += 0; return; }')],
    ['names', 'names that may lie on each other', once(code, 'cost += 8; });', 'cost += 0; });')],
    ['names', 'names that may lie over classes', once(code, 'N[v].h / 2 + 2)) cost += 10; });', 'N[v].h / 2 + 2)) cost += 0; });')],
    ['names', 'names marked clear whatever they cover', once(code, 'clear: best.cost - best.c.base < 1.9,', 'clear: true,')],
    ['names', 'names always flat, though asked along the link', once(code, 'rot = !!o.labelRotate,', 'rot = false,')],
    ['names', 'no room kept in the layout for names and arrowheads', once(code, 'o.nameRoom == null ? 16 : o.nameRoom', '0')],
    ['names', 'a loop\'s name on the loop itself', once(once(code, 'if (isLoop) { //', 'if (false) { //'), 'cost += g === k ? 10 : 1.5', 'cost += g === k ? 0 : 1.5')],
    ['names', 'fitNames that never stretches', once(code, 'if (fit.scale > 1.0005) {', 'if (fit.scale > 1e9) {')],
    ['names', 'fitNames that ignores its cap', once(code, 'const scale = Math.min(want, max);', 'const scale = want;')],
    ['names', 'fitNames that leaves out the arrowhead zone and the gap', once(code, 'n: e[3] + (tot - e[3]) / 2 + arrow + gap }', 'n: e[3] + (tot - e[3]) / 2 }')],
    ['names', 'a loop\'s name placed out by its half width, not close', once(code, 'const near = Math.min(', 'const near = e || Math.min(')],
    ['names', 'a loop\'s name turned as readily as flat', once(code, 'base: orient * 4 + j * 0.4,', 'base: (1 - orient) * 4 + j * 0.4,')],
    ['curve', 'the loop curve left out of OntologyLayouts', code.replace('loopCurve: _ogLoopCurve,', '')],
    ['curve', 'loop ends left on the box of an oval class', once(code, 'return { x: p.x / k, y: p.y / k };', 'return { x: p.x, y: p.y };')],
    ['curve', 'control points solved as for one cubic curve, so the loop overshoots its path', once(code, 'reach: Math.max(_ogQuadReach(a, c1, m, ux, uy), _ogQuadReach(m, c2, b, ux, uy))', 'reach: (a.x + b.x) / 8 * ux + (a.y + b.y) / 8 * uy + 0.75 * (m.x * ux + m.y * uy)')],
    ['curve', 'a path cut for an arrowhead drawn to where it was cut', once(code, 'if (!Array.isArray(path) && path.tip)', 'if (false)')],
    ['curve', 'a loop\'s name left on the curve', once(code, 'if (!curve || !_ogNameOnCurve(curve, name, pad))', 'if (true)')],
    ['curve', 'a moved name sent out by its whole half width', once(code, 'let at = spot(far); for (let ext = 0; ext < far;', 'let at = spot(far); for (let ext = far; ext < far;')],
    ['curve', 'a moved name put at the tip itself', once(code, 'let at = spot(far); for (let ext = 0; ext < far;', 'let at = spot(0); for (let ext = 0; ext < 0;')],
    ['curve', 'a name moved though the curve is clear of it', once(code, '!_ogNameOnCurve(curve, name, pad))', 'false)')],
    ['loops', 'no room grown for a class with several loops', once(code, '_OG_LOOP.nestReach * Math.min(3, nLoops.get(i) - 1)', '0')],
    ['routes', 'bends kept even when they make things worse', code.replace('if (r.c < best.c - 0.5) { best = r; bestW = w; }', 'if (r.c > best.c) { best = r; bestW = w; }').replace('if (bestW !== b.way && best.c < c0 - 0.5) {', 'if (bestW !== b.way) {')],
    ['routes', 'the routing checks not counted on the work clock', code.replace('_ogWorkN[2] += 14 * (n + m) + pl.length * 28; _ogWorkN[5]++;', '').replace('_ogClSegX(a, b, cc, d)', '_ogFreeX(a, b, cc, d)').replace('if (_ogClSegBox(ax, ay, bx, by, hw, hh)) return true;', 'if (_ogFreeBox(ax, ay, bx, by, hw, hh)) return true;')
      + '\nfunction _ogFreeX(a, b, c, d) { const w = _ogWorkN[0], r = _ogClSegX(a, b, c, d); _ogWorkN[0] = w; return r; }\nfunction _ogFreeBox(a, b, c, d, e, f) { const w = _ogWorkN[1], r = _ogClSegBox(a, b, c, d, e, f); _ogWorkN[1] = w; return r; }\n'],
    ['routes', 'classes pushed onto the link and kept even when worse', code.replace('if (score(_ogRouteMetrics(Q, items, edges, r2.routes, o.pad)) < score(_ogRouteMetrics(pos, items, edges, r.routes, o.pad)))', 'if (true)').replace('best = { need, nx: (dd < 0 ? -1 : 1) * nx, ny: (dd < 0 ? -1 : 1) * ny }', 'best = { need: need + 2 * Math.abs(dd), nx: (dd < 0 ? 1 : -1) * nx, ny: (dd < 0 ? 1 : -1) * ny }')],
    ['moves', 'a class pushed off a link even when that is worse', code.replace('if (!overlaps(v) && level(v) && cost(v) < before - 0.5) return true;', 'if (!overlaps(v) && level(v)) return true;')],
    ['moves', 'a leaf moved to the spot with the most problems', code.replace('if (x >= now) continue;', 'if (x > 1e9) continue;').replace('const sc = x * 200 - room(v, c) + 0.2 * r;', 'const sc = -x * 200;')],
    ['pull', 'a part pulled in even when that adds problems', code.replace('if (c1.c <= c0.c) {', 'if (true) {').replace("if ((!best || sc > best.sc) && cost(S, inS).c <= c0.c)", "if (!best || sc > best.sc)")],
    ['pull', 'parts pulled in on top of other classes', code.replace('if (!clash(S, inS, o.room) && (sc === 1 || gapsOk(S))) {', 'if (sc === 1 || gapsOk(S)) {').replace('if (inward > 30 && !clash(S, inS, o.groupRoom, true)) {', 'if (inward > 30) {')],
    ['api', 'routeLinks left out of OntologyLayouts', code.replace('routeLinks: _ogRouteLinks,', '')],
    ['api', 'paths not clipped at the start class', code.replace('if (i < pl.length - 1 && inside(pl[i], A, items[s])) pl =', 'if (false) pl =')],
    ['api', 'draw() returns the positions before the routing moved classes', code.replace('return { pos: rr.pos, routes: rr.routes,', 'return { pos: clean, routes: rr.routes,')],
    ['api', 'no room left for the arrowhead', code.replace('let rem = Math.min(o.arrow,', 'let rem = Math.min(0,')],
    ['api', 'the names of parallel links all at the one middle', code.replace('off = c * step', 'off = 0').replace('ux * c * T', '0').replace('uy * c * T', '0')],
    ['keep', 'exact keeping still runs the clean-up', code.replace('const clean = ex || o.cleanUp === false || lay.algo === "tidyMycelium" ? lay.pos :', 'const clean = o.cleanUp === false || lay.algo === "tidyMycelium" ? lay.pos :')],
    ['api', 'draw() defaults to Best Read, not Tidy Mycelium', code.replace('const kind = o.layout || (o.start ? "given" : "tidyMycelium")', 'const kind = o.layout || (o.start ? "given" : "auto")')],
    ['api', 'Tidy Mycelium places without the link names', code.replace('_tmBest(boxes, links, { seed: o.seed || 1, variant: v })', '_tmBest(boxes, links.map((e) => e.slice(0, 3)), { seed: o.seed || 1, variant: v })').replace('_ogLayoutCleanUp(r.pos, boxes, links, t0, false), cp', '_ogLayoutCleanUp(r.pos, boxes, links.map((e) => e.slice(0, 3)), t0, false), cp')],
    ['api', 'the prefer option ignored', code.replace('v = _TM_VAR[o.prefer] ? o.prefer : undefined', 'v = undefined')],
    ['api', 'draw({ timeLimit }) does not restore the limit', code.replace('finally { _ogSetTimeLimit(prev); }', 'finally { }')],
    ['api', 'the paths ignore circle classes', code.replace('if (it.shape === "circle") {', 'if (false) {')],
    ['api', 'a port on a circle class left on the box side', code.replace('const shaped = (it) => it && (it.shape === "circle" || it.shape === "ellipse");', 'const shaped = () => false;')],
    ['api', 'draw() ignores the positions given', code.replace(': kind === "given" ? { pos: o.start.map(', ': false ? { pos: o.start.map(')],
    ['keep', 'new classes placed without looking for a free spot', code.replace('const free = (v, p) => { _ogWorkN[2] += n;', 'const free = (v, p) => { return true;')],
    ['keep', 'the earlier positions ignored', code.replace('(keep && keep[v] && isFinite(keep[v].x)', '(false && keep[v] && isFinite(keep[v].x)')],
    ['keep', 'relation classes left off their line', code.replace('if (!R.length || n > 1500) return P;', 'return P;')],
    ['explore', 'a drawing of one class placed nowhere', code.replace(': boxes.length < 2 ? { pos: boxes.map(() => ({ x: 0, y: 0 })), algo: "single" }', ': boxes.length < 2 ? { pos: boxes.map(() => ({ x: NaN, y: 0 })), algo: "single" }')],
    ['explore', 'straight routing ignored', code.replace('if (o.straight) { o.bends = false; o.crossBends = false; }', '')],
    ['apart', 'classes with no link left in the main graph', code.replace('if (!units.length) return pos;', 'return pos;')],
    ['apart', 'parts moved over other classes', code.replace('if (hit) continue;', '')],
    ['explore', 'repeated links straight in straight routing', code.replace('if (o.arcs !== false) { b.ks.forEach(', 'if (!o.straight) { b.ks.forEach(')],
    ['explore', 'arcs: false ignored', code.replace('if (o.arcs !== false) { b.ks.forEach(', 'if (true) { b.ks.forEach(')],
    ['explore', 'repeated straight links on one line', code.replace('const d = (i - (b.ks.length - 1) / 2) * sp, q =', 'const d = 0, q =')],
    ['explore', 'a burst placed on the arc without a free-spot test', code.replace('const ok = spots.every((p, i) => { const v = B[i]; if (!free(v, p)) return false; P[v] = p; return true; });', 'const ok = spots.every((p, i) => { P[B[i]] = p; return true; });').replace('const blocked = (R) => { const iv = [];', 'const blocked = (R) => { return []; const iv = [];').replace('if (one <= best.c) {', 'if (false) {')],
    ['explore', 'an overlap only costs 1000 in the clean-up', code.replace('tight: 1, ov: 1e6, area: 6', 'tight: 1, ov: 1000, area: 6')],
    ['lab', 'a press on a link pans instead of pulling a bend', labSrc.replace('if (ev.button === 0 && (isH || isL) && !ev.shiftKey) {', 'if (ev.button === 0 && isH && !ev.shiftKey) {')],
    ['keep', 'relation classes moved whatever it costs', code.replace('if (c1 <= c0 + 6) {', 'if (true) {')],
    ['opened', 'opened graphs written to the storage', graphsSrc.replace("register(key, MEM[key]); return key;", "register(key, MEM[key]); set(KEY, MEM); return key;")],
    ['opened', 'what an earlier version stored left in the storage', graphsSrc.replace("try { localStorage.removeItem(KEY); Object.keys(localStorage)", "try { Object.keys(localStorage)")],
    ['opened', 'the Lab stores its notes on opened graphs', labSrc.replace("if (!MODELS[R.key] || !MODELS[R.key].imported) try { localStorage.setItem('playback-notes:'", "try { localStorage.setItem('playback-notes:'")],
    ['site', 'a paragraph that takes no line stalls the converter', once(once(siteSrc, 'const buf = [L[i++]];', 'const buf = [];'), '```|#{1,6} |', '```|#|')],
    ['site', 'fourth-level headings unknown', once(siteSrc, '#{1,6}) (.*)$/.exec(l)', '#{1,3}) (.*)$/.exec(l)')],
  ];
  let ok = true;
  for (const [check, what, broken] of fixtures) {
    if (process.env.ONLY && process.env.ONLY !== check) continue; // ONLY=loops node tests/check_ontology_layout.mjs --self-test: one check's fixtures
    if (broken === code || broken === labSrc || broken === graphsSrc) { console.log('FIXTURE NOT APPLIED:', what); ok = false; continue; }
    let res; try { res = check === 'site' ? checkSite(broken) : check === 'lab' ? checkLab(broken) : check === 'opened' ? (broken.includes('LayoutGraphs') && !broken.includes('<html') ? checkOpened(broken, labSrc) : checkOpened(graphsSrc, broken)) : runAll(broken)[check]; } catch (err) { res = ['threw: ' + err.message]; }
    console.log(res.length ? 'fires' : 'MISSED', '-', check, '-', what);
    if (!res.length) ok = false;
  }
  console.log(ok ? 'self-test ok' : 'self-test FAILED'); process.exit(ok ? 0 : 1);
}
const res = runAll(code), fails = Object.entries(res).flatMap(([k, v]) => v.map((x) => k + ': ' + x));
// dist/ is what apps load: it must be built from the current source
const { build } = await import('../tools/build_dist.mjs');
for (const [f, text] of Object.entries(build())) { const p = new URL('../' + f, import.meta.url); if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') !== text) fails.push(`dist: ${f} is out of date: run node tools/build_dist.mjs`); }
if (fails.length) { fails.forEach((f) => console.log(f)); process.exit(1); }
console.log('ontology layout clean');
