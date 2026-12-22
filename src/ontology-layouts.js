      // ── OG: Layout geometry helpers (Compact, Grouped and Auto layouts, below) ──
      // Seeded random numbers, segment crossings and distances, crossing counts, groups of closely linked classes (Louvain modularity),
      // and pushing boxes apart. Pure geometry, no Cytoscape.
      function _ogClRng(seed) { let a = seed | 0; return function () { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
      // ── Work clock ──
      // The layouts and the clean-up count their time limits in units of work, not on the computer's clock, so a model gets the
      // same drawing on any computer, however fast or busy it is: a slower one takes longer for the same drawing. _ogWorkN counts
      // the work done by kind; _OG_WORK_NS is what one unit of each kind takes, in nanoseconds, on the laptop the layouts were
      // tuned on. Within one run the wall clock still applies at 1/_OG_WALL_CAP speed, so on a computer more than that many times
      // slower the wait stays bounded and the drawing gets less work instead.
      const _ogWorkN = new Float64Array(7); // 0 link pairs tested, 1 link-box tests, 2 pair loops, 3 placement sums, 4 clean-up checks, 5 steps, 6 crossing-count visits
      const _OG_WORK_NS = [10, 30, 5, 5, 50, 600, 20], _OG_WALL_CAP = 2.5;
      // scale: the time limit as a multiple of 1.5 s, the limit the layouts' own time budgets are written for (their numbers, such
      // as the clean-up's 500 ms, are ms at 1.5 s). Every limit in the layouts is on this clock, so a scale of 2 lets each step do
      // twice the work before it stops (_ogSetTimeLimit). The default limit is 1 s (scale 2/3) since 2026-11-12.
      const _ogClk = { depth: 0, v0: 0, w0: 0, lag: 0, scale: 1000 / 1500 };
      function _ogWorkMs() { let s = 0; for (let i = 0; i < 7; i++) s += _ogWorkN[i] * _OG_WORK_NS[i] / 1e6; return _ogClk.lag + s / _ogClk.scale; }
      // Time limit for the layouts and the clean-up, in ms of the reference laptop (default 1000). The link routing never gets less
      // than its time at 1.5 s (_ogRouteLinks): it costs about 25 ms, and cutting it is what lost most quality at lower limits.
      // At 1000 instead of 1500 (2026-11-12, 15 development, 10 held-out and 26 public graphs, two seeds): about 22% faster, after
      // routing 5% more crossed links and 19% fewer links through classes; 750 was faster still but lost two unseen graphs. Longer limits let the steps that stop on time (restarts,
      // crossing swaps, the clean-up, bends) do more; the same limit gives the same drawing on any computer. Returns the previous limit.
      function _ogSetTimeLimit(ms) { const prev = 1500 * _ogClk.scale; _ogClk.scale = Math.max(0.05, (+ms || 1000) / 1500); return prev; }
      function _ogNow() {
        const v = _ogWorkMs(); if (!_ogClk.depth || _OG_TUNE.noWall) return v; // noWall: experiments only, drawings independent of this computer's load
        const w = _ogClk.v0 + (performance.now() - _ogClk.w0) / ((_OG_TUNE.wallCap || _OG_WALL_CAP) * _ogClk.scale); return w > v ? w : v;
      }
      // Runs fn as one timed run (nested calls join the outer run); afterwards the clock never runs backwards.
      function _ogClocked(fn) {
        if (_ogClk.depth++ === 0) { _ogClk.v0 = _ogWorkMs(); _ogClk.w0 = performance.now(); }
        try { return fn(); } finally { const end = _ogNow(); if (--_ogClk.depth === 0) { const v = _ogWorkMs(); if (end > v) _ogClk.lag += end - v; } }
      }
      // ── end of the work clock ──
      // ── Trace (playback in the Layout Lab) ──
      // Off unless _ogTraced runs a layout: then each step that moves classes reports the positions after it, so the lab can
      // replay the layout step by step. Reporting only copies positions; the drawing is the same with or without it.
      let _ogTr = null;
      function _ogTraced(sink, fn) { const prev = _ogTr; _ogTr = sink; try { return fn(); } finally { _ogTr = prev; } }
      // experiments and the lab: steps of the layouts left out (_OG_TUNE.skip = { cross, thru, tight })
      const _ogSkip = (k) => !!(_OG_TUNE.skip && _OG_TUNE.skip[k]);
      function _ogClSegX(a, b, c, d) {
        _ogWorkN[0]++;
        const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
        return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
      }
      function _ogClDPS(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy; let t = L2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
      function _ogClDSS(a, b, c, d) { return _ogClSegX(a, b, c, d) ? 0 : Math.min(_ogClDPS(a, c, d), _ogClDPS(b, c, d), _ogClDPS(c, a, b), _ogClDPS(d, a, b)); }
      // Edges [{s, t}] (self-links already dropped): how many pairs of links that share no end cross.
      function _ogClCrossings(P, EE) {
        let x = 0;
        for (let i = 0; i < EE.length; i++) for (let j = i + 1; j < EE.length; j++) {
          const e = EE[i], f = EE[j];
          if (e.s === f.s || e.s === f.t || e.t === f.s || e.t === f.t) continue;
          const A = P[e.s], B = P[e.t], C = P[f.s], D = P[f.t];
          if (Math.max(A.x, B.x) < Math.min(C.x, D.x) || Math.max(C.x, D.x) < Math.min(A.x, B.x) || Math.max(A.y, B.y) < Math.min(C.y, D.y) || Math.max(C.y, D.y) < Math.min(A.y, B.y)) continue;
          if (_ogClSegX(A, B, C, D)) x++;
        }
        return x;
      }
      // Community detection by modularity (multi-level Louvain). E: [a, b, weight]. Returns a group number per node.
      function _ogClLouvain(n, E) {
        let comOfNode = [...Array(n).keys()], curN = n, curE = E;
        for (let level = 0; level < 6; level++) {
          const adj = Array.from({ length: curN }, () => []), loops = Array(curN).fill(0); let m2 = 0;
          curE.forEach(([a, b, w]) => { m2 += 2 * w; if (a === b) { loops[a] += 2 * w; return; } adj[a].push([b, w]); adj[b].push([a, w]); });
          if (!m2) break;
          const deg = adj.map((l, i) => l.reduce((s, [, w]) => s + w, loops[i])), com = [...Array(curN).keys()], tot = deg.slice();
          let moved = true, pass = 0;
          while (moved && pass++ < 30) {
            moved = false;
            for (let i = 0; i < curN; i++) {
              const ci = com[i], wc = new Map(); adj[i].forEach(([j, w]) => wc.set(com[j], (wc.get(com[j]) || 0) + w));
              tot[ci] -= deg[i]; let best = ci, bg = (wc.get(ci) || 0) - tot[ci] * deg[i] / m2;
              wc.forEach((w, c) => { const g = w - tot[c] * deg[i] / m2; if (g > bg + 1e-12) { bg = g; best = c; } });
              tot[best] += deg[i]; if (best !== ci) { com[i] = best; moved = true; }
            }
          }
          const ids = new Map(); com.forEach((c) => { if (!ids.has(c)) ids.set(c, ids.size); });
          if (ids.size === curN) break;
          comOfNode = comOfNode.map((c) => ids.get(com[c]));
          const agg = new Map(); curE.forEach(([a, b, w]) => { const x = ids.get(com[a]), y = ids.get(com[b]); const k = x < y ? x + "," + y : y + "," + x; agg.set(k, (agg.get(k) || 0) + w); });
          curE = [...agg].map(([k, w]) => { const [x, y] = k.split(",").map(Number); return [x, y, w]; }); curN = ids.size;
        }
        return comOfNode;
      }
      // Groups smaller than minSize join the neighboring group they are most connected to.
      function _ogClMergeSmall(com, E, minSize) {
        for (let pass = 0; pass < 3; pass++) {
          const size = new Map(); com.forEach((c) => size.set(c, (size.get(c) || 0) + 1));
          const link = new Map();
          E.forEach(([a, b, w]) => { if (com[a] !== com[b]) for (const [x, y] of [[com[a], com[b]], [com[b], com[a]]]) { if (!link.has(x)) link.set(x, new Map()); link.get(x).set(y, (link.get(x).get(y) || 0) + w); } });
          let changed = false;
          [...size].filter(([, s]) => s < minSize).forEach(([c]) => {
            const l = link.get(c); if (!l) return; let best = null, bw = 0; l.forEach((w, o) => { if (w > bw) { bw = w; best = o; } });
            if (best !== null) { com = com.map((x) => x === c ? best : x); changed = true; }
          });
          if (!changed) break;
        }
        const ids = new Map(); return com.map((c) => { if (!ids.has(c)) ids.set(c, ids.size); return ids.get(c); });
      }
      // Push nodes apart until no two boxes come closer than pad. P: [{x, y}], N: [{w, h}], moved in place.
      // Returns whether anything moved.
      function _ogClSeparate(P, N, pad, iters) {
        const n = P.length; let any = false;
        for (let it = 0; it < iters; it++) {
          let moved = false; _ogWorkN[2] += n * (n - 1) / 2;
          for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
            const ox = (N[i].w + N[j].w) / 2 + pad - Math.abs(P[i].x - P[j].x); if (ox <= 0) continue;
            const oy = (N[i].h + N[j].h) / 2 + pad - Math.abs(P[i].y - P[j].y); if (oy <= 0) continue;
            moved = true;
            if (ox < oy) { const d = (P[i].x <= P[j].x ? 1 : -1) * (ox / 2 + 0.5); P[i].x -= d; P[j].x += d; }
            else { const d = (P[i].y <= P[j].y ? 1 : -1) * (oy / 2 + 0.5); P[i].y -= d; P[j].y += d; }
          }
          if (!moved) break;
          any = true;
        }
        return any;
      }
      // Does the segment (ax,ay)-(bx,by), given relative to a box's center, touch the box of half-sizes hw, hh?
      function _ogClSegBox(ax, ay, bx, by, hw, hh) {
        _ogWorkN[1]++;
        let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
        const clip = (p, q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
        return clip(-dx, ax + hw) && clip(dx, hw - ax) && clip(-dy, ay + hh) && clip(dy, hh - ay);
      }
      function _ogClFree(P, N, v, p, gap) {
        _ogWorkN[2] += P.length;
        for (let u = 0; u < P.length; u++) if (u !== v && Math.abs(P[u].x - p.x) < (N[u].w + N[v].w) / 2 + gap && Math.abs(P[u].y - p.y) < (N[u].h + N[v].h) / 2 + gap) return false;
        return true;
      }
      function _ogClIncidence(n, EE) { const inc = Array.from({ length: n }, () => []); EE.forEach((e, k) => { inc[e.s].push(k); inc[e.t].push(k); }); return inc; }
      // Crossings among a set of links (indexes) and every other link.
      function _ogClCrossSet(P, EE, ks) {
        const set = new Set(ks); let c = 0; _ogWorkN[6] += set.size * EE.length;
        for (const k of set) {
          const e = EE[k], A = P[e.s], B = P[e.t], x1 = Math.min(A.x, B.x), x2 = Math.max(A.x, B.x), y1 = Math.min(A.y, B.y), y2 = Math.max(A.y, B.y);
          for (let j = 0; j < EE.length; j++) {
            if (j === k || (set.has(j) && j < k)) continue;
            const f = EE[j]; if (e.s === f.s || e.s === f.t || e.t === f.s || e.t === f.t) continue;
            // links whose boxes lie apart cannot cross: skip the exact test
            const C = P[f.s], D = P[f.t]; if ((C.x < x1 && D.x < x1) || (C.x > x2 && D.x > x2) || (C.y < y1 && D.y < y1) || (C.y > y2 && D.y > y2)) continue;
            if (_ogClSegX(A, B, C, D)) c++;
          }
        }
        return c;
      }
      // Swap two classes, or move one beside a neighbor, when the number of crossed links drops and nothing overlaps.
      function _ogClFinCross(P, N, EE, budgetMs, seed) {
        const n = P.length, rnd = _ogClRng(seed || 1), inc = _ogClIncidence(n, EE), t0 = _ogNow(); let improved = true;
        while (improved && _ogNow() - t0 < budgetMs) {
          improved = false;
          // shuffled with the seeded generator (Fisher-Yates): a random sort comparator would depend on the browser's sort
          const order = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
          for (const v of order) {
            if (_ogNow() - t0 > budgetMs) break;
            if (!_ogClCrossSet(P, EE, inc[v])) continue;
            let best = null;
            for (let u = 0; u < n && !(best && best.c === 0); u++) {
              if (u === v) continue;
              _ogWorkN[5]++; const ks = inc[v].concat(inc[u]), before = _ogClCrossSet(P, EE, ks); if (!before) continue;
              const pv = P[v], pu = P[u]; P[v] = pu; P[u] = pv; const after = _ogClCrossSet(P, EE, ks); P[v] = pv; P[u] = pu;
              if (after < before && (!best || after - before < best.d)) best = { kind: "swap", u, d: after - before, c: after };
            }
            const cands = [];
            inc[v].forEach((k) => { const e = EE[k], o = e.s === v ? e.t : e.s; for (let a = 0; a < 12; a++) { const th = a * Math.PI / 6, r = (N[o].w + N[v].w) / 2 + 40 + (a % 3) * 25; cands.push({ x: P[o].x + Math.cos(th) * r, y: P[o].y + Math.sin(th) * r }); } });
            const keep = P[v], before = _ogClCrossSet(P, EE, inc[v]);
            for (const c of cands) {
              _ogWorkN[5]++;
              if (!_ogClFree(P, N, v, c, 8)) continue;
              P[v] = c; const after = _ogClCrossSet(P, EE, inc[v]); P[v] = keep;
              if (after < before && (!best || after - before < best.d)) best = { kind: "move", c2: c, d: after - before, c: after };
            }
            if (best) { if (best.kind === "swap") { const pv = P[v]; P[v] = P[best.u]; P[best.u] = pv; } else P[v] = best.c2; improved = true; if (_ogTr) _ogTr.snap("cross", P); }
          }
        }
      }
      // Links through class v (its box padded by pad), and v's own links through other classes.
      function _ogClThruCount(P, N, EE, inc, v, pad) {
        let c = 0; _ogWorkN[2] += EE.length + inc[v].length * P.length;
        // a link whose two ends lie beyond the same side of a box cannot touch it: the exact test is skipped
        const t = (ax, ay, bx, by, hw, hh) => !((ax < -hw && bx < -hw) || (ax > hw && bx > hw) || (ay < -hh && by < -hh) || (ay > hh && by > hh)) && _ogClSegBox(ax, ay, bx, by, hw, hh);
        for (const e of EE) { if (e.s === v || e.t === v) continue; if (t(P[e.s].x - P[v].x, P[e.s].y - P[v].y, P[e.t].x - P[v].x, P[e.t].y - P[v].y, N[v].w / 2 + pad, N[v].h / 2 + pad)) c++; }
        inc[v].forEach((k) => { const e = EE[k]; for (let u = 0; u < P.length; u++) { if (u === e.s || u === e.t) continue; if (t(P[e.s].x - P[u].x, P[e.s].y - P[u].y, P[e.t].x - P[u].x, P[e.t].y - P[u].y, N[u].w / 2 + pad, N[u].h / 2 + pad)) c++; } });
        return c;
      }
      // Move classes off links that run through them, never adding a crossing.
      function _ogClFinThru(P, N, EE, rounds, pad, budgetMs) {
        const n = P.length, inc = _ogClIncidence(n, EE), t0 = _ogNow();
        for (let r = 0; r < rounds; r++) {
          let moved = false;
          for (let v = 0; v < n; v++) {
            if (_ogNow() - t0 > budgetMs) return;
            const b0 = _ogClThruCount(P, N, EE, inc, v, pad); if (!b0) continue;
            const x0 = _ogClCrossSet(P, EE, inc[v]), keep = P[v]; let best = null;
            for (let a = 0; a < 16; a++) for (const d of [20, 45, 80, 120, 170, 230]) {
              const c = { x: keep.x + Math.cos(a * Math.PI / 8) * d, y: keep.y + Math.sin(a * Math.PI / 8) * d }; _ogWorkN[5]++;
              if (!_ogClFree(P, N, v, c, 8)) continue;
              P[v] = c; const b1 = _ogClThruCount(P, N, EE, inc, v, pad);
              if (b1 < b0 && _ogClCrossSet(P, EE, inc[v]) <= x0 && (!best || b1 < best.b || (b1 === best.b && d < best.d))) best = { c, b: b1, d };
              P[v] = keep;
            }
            if (best) { P[v] = best.c; moved = true; if (_ogTr) _ogTr.snap("thru", P); }
          }
          if (!moved) break;
        }
      }
      // Shorten long links: pull each class toward its neighbors when the total length of its links drops and nothing gets worse
      // (no overlap, no new crossing, no new link through a class); then shrink the drawing evenly as far as the boxes allow.
      function _ogClFinTight(P, N, EE, rounds, gap, budgetMs) {
        const n = P.length, inc = _ogClIncidence(n, EE), t0 = _ogNow();
        const len = (v) => { let s = 0; inc[v].forEach((k) => { const e = EE[k]; s += Math.hypot(P[e.s].x - P[e.t].x, P[e.s].y - P[e.t].y); }); return s; };
        for (let r = 0; r < rounds; r++) {
          let moved = false;
          const order = [...Array(n).keys()].sort((a, b) => len(b) - len(a));
          for (const v of order) {
            if (!inc[v].length) continue;
            if (_ogNow() - t0 > budgetMs) return;
            const l0 = len(v), x0 = _ogClCrossSet(P, EE, inc[v]), h0 = _ogClThruCount(P, N, EE, inc, v, 8), keep = P[v], cands = [];
            const nb = inc[v].map((k) => (EE[k].s === v ? EE[k].t : EE[k].s)), cx = nb.reduce((s, u) => s + P[u].x, 0) / nb.length, cy = nb.reduce((s, u) => s + P[u].y, 0) / nb.length;
            for (const f of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) { cands.push({ x: keep.x + (cx - keep.x) * f, y: keep.y + (cy - keep.y) * f }); nb.forEach((u) => cands.push({ x: keep.x + (P[u].x - keep.x) * f, y: keep.y + (P[u].y - keep.y) * f })); }
            let best = null;
            for (const c of cands) {
              _ogWorkN[5]++; if (!_ogClFree(P, N, v, c, gap)) continue;
              P[v] = c; const l1 = len(v);
              if (l1 < l0 - 4 && (!best || l1 < best.l) && _ogClCrossSet(P, EE, inc[v]) <= x0 && _ogClThruCount(P, N, EE, inc, v, 8) <= h0) best = { c, l: l1 };
              P[v] = keep;
            }
            if (best) { P[v] = best.c; moved = true; if (_ogTr) _ogTr.snap("tight", P); }
          }
          if (!moved) break;
        }
        const all = () => { let c = 0; for (let v = 0; v < n; v++) c += _ogClThruCount(P, N, EE, inc, v, 8); return c; }, h0 = all();
        let cxm = 0, cym = 0; P.forEach((p) => { cxm += p.x / n; cym += p.y / n; });
        for (let it = 0; it < 30; it++) {
          const old = P.map((p) => ({ x: p.x, y: p.y })); _ogWorkN[2] += n * n / 2;
          P.forEach((p) => { p.x = cxm + (p.x - cxm) * 0.96; p.y = cym + (p.y - cym) * 0.96; });
          let ok = true;
          for (let i = 0; i < n && ok; i++) for (let j = i + 1; j < n; j++) if (Math.abs(P[i].x - P[j].x) < (N[i].w + N[j].w) / 2 + gap && Math.abs(P[i].y - P[j].y) < (N[i].h + N[j].h) / 2 + gap) { ok = false; break; }
          if (!ok || all() > h0) { old.forEach((o, i) => { P[i].x = o.x; P[i].y = o.y; }); break; }
          if (_ogTr) _ogTr.snap("tight", P);
        }
      }
      // ── OG: Compact, Grouped and Auto layouts ────────────────────────────────
      // All three place every class at once so that straight distances match how many links apart two classes are (stress majorization
      // from a pivot-MDS start), then clean up: fewer crossings, classes moved off links, long links shortened. They differ in what they feed in:
      //  - Compact: plain link lengths; the best-scoring of a few variants (one-link classes placed afterwards in free directions, or moved
      //    there only when that is better; room round classes with many links; several random starts).
      //  - Grouped: links inside a group of closely linked classes (Louvain) shorter, links between groups longer, so the groups stand apart;
      //    a class with many links gets a ring wide enough for its neighbors; one-link classes placed afterwards. Best for large or
      //    hub-heavy models.
      //  - Auto: runs the variants that suit the size and keeps the best score.
      // Pure geometry, no Cytoscape: items [{w, h}], edges [[i, j, weight, labelWidth?]] (subclass links weight 2). Results { pos, crossings }.
      function _ogClPaths(m, adj) {
        // all-pairs shortest path lengths (Dijkstra with a binary heap); unreachable pairs get a distance a little beyond the longest one
        const D = Array.from({ length: m }, () => new Float64Array(m).fill(Infinity)); _ogWorkN[3] += 3 * m * m;
        for (let s = 0; s < m; s++) {
          const d = D[s]; d[s] = 0; const h = [[0, s]];
          while (h.length) {
            const top = h[0], last = h.pop();
            if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let k = i; if (l < h.length && h[l][0] < h[k][0]) k = l; if (r < h.length && h[r][0] < h[k][0]) k = r; if (k === i) break; const t = h[i]; h[i] = h[k]; h[k] = t; i = k; } }
            const du = top[0], u = top[1]; if (du > d[u]) continue;
            for (const [v, w] of adj[u]) { const nd = du + w; if (nd < d[v]) { d[v] = nd; h.push([nd, v]); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; const t = h[p]; h[p] = h[i]; h[i] = t; i = p; } } }
          }
        }
        let mx = 0; for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (isFinite(D[i][j])) mx = Math.max(mx, D[i][j]);
        for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (!isFinite(D[i][j])) D[i][j] = mx * 0.6 + 200;
        return D;
      }
      // Pivot MDS start: a good, repeatable first placement (no random start needed).
      function _ogClPivotMDS(D, n, rnd) {
        const k = Math.min(n, 60); _ogWorkN[3] += k * k * n + 400 * k * k + k * n; const piv = [Math.min(n - 1, Math.floor(rnd() * n))], mind = new Float64Array(n).fill(Infinity);
        while (piv.length < k) { const p = piv[piv.length - 1]; let b = -1, bi = 0; for (let i = 0; i < n; i++) { mind[i] = Math.min(mind[i], D[p][i]); if (mind[i] > b) { b = mind[i]; bi = i; } } piv.push(bi); }
        const C = Array.from({ length: n }, (_, i) => piv.map((p) => D[i][p] * D[i][p]));
        const rm = new Float64Array(n), cm = new Float64Array(k); let all = 0;
        for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { rm[i] += C[i][j] / k; cm[j] += C[i][j] / n; all += C[i][j] / (n * k); }
        for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) C[i][j] = -0.5 * (C[i][j] - rm[i] - cm[j] + all);
        const M = Array.from({ length: k }, () => new Float64Array(k));
        for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { let s = 0; for (let i = 0; i < n; i++) s += C[i][a] * C[i][b]; M[a][b] = s; }
        const vecs = [];
        for (let e = 0; e < 2; e++) {
          let v = Array.from({ length: k }, () => rnd() - 0.5);
          for (let it = 0; it < 200; it++) {
            const w = new Float64Array(k); for (let a = 0; a < k; a++) { let s = 0; for (let b = 0; b < k; b++) s += M[a][b] * v[b]; w[a] = s; }
            vecs.forEach((u) => { let dt = 0; for (let a = 0; a < k; a++) dt += w[a] * u[a]; for (let a = 0; a < k; a++) w[a] -= dt * u[a]; });
            let nr = 0; for (let a = 0; a < k; a++) nr += w[a] * w[a]; nr = Math.sqrt(nr) || 1; v = Array.from(w, (x) => x / nr);
          }
          vecs.push(v);
        }
        const P = Array.from({ length: n }, (_, i) => { let x = 0, y = 0; for (let j = 0; j < k; j++) { x += C[i][j] * vecs[0][j]; y += C[i][j] * vecs[1][j]; } return { x, y }; });
        // The projection gives the right shape at an arbitrary scale and offset (on a 3,000-class model, millions of px away).
        // Stress keeps any offset and needs many sweeps from a wrong scale, so center the drawing and scale it to five times the
        // size whose distances to the pivots best match their targets (least squares): stress then unfolds the drawing rather
        // than pressing it together, which on the 15 development graphs gave as many crossed links and fewer links through
        // classes than starting at the matching size. Retested over 51 graphs and three seeds with the clean-up,
        // the pull-in and the link routing: 1x, 2x, 3x and 5x all within 0.5% on crossings, links through classes and sharp
        // crossings together (the spread between seeds), so 5x stays; _OG_TUNE.pmdsScale sets it for experiments.
        let mx = 0, my = 0; P.forEach((p) => { mx += p.x / n; my += p.y / n; }); P.forEach((p) => { p.x -= mx; p.y -= my; });
        let num = 0, den = 0;
        for (let i = 0; i < n; i++) for (const p of piv) { const d = Math.hypot(P[i].x - P[p].x, P[i].y - P[p].y); if (isFinite(D[i][p])) { num += D[i][p] * d; den += d * d; } }
        const s = (den > 0 ? num / den : 1) * (_OG_TUNE.pmdsScale || 5); P.forEach((p) => { p.x *= s; p.y *= s; });
        return P;
      }
      // Stress majorization: each pair of classes pulled toward its target distance D, near pairs weighted most (1/d²).
      // deadline (work clock, optional): stop sweeping once it has passed; very large models get fewer sweeps, not a longer wait
      function _ogClStress(P, D, iters, rnd, deadline) {
        const n = P.length;
        for (let it = 0; it < iters && !(deadline && it && _ogNow() > deadline); it++) {
          let moved = 0; _ogWorkN[3] += n * n;
          for (let i = 0; i < n; i++) {
            const pi = P[i], Di = D[i]; let nx = 0, ny = 0, den = 0;
            for (let j = 0; j < n; j++) {
              if (i === j) continue;
              const pj = P[j], d = Di[j], w = 1 / (d * d); let dx = pi.x - pj.x, dy = pi.y - pj.y, cur = Math.sqrt(dx * dx + dy * dy);
              if (cur < 1e-3) { dx = rnd() - 0.5; dy = rnd() - 0.5; cur = Math.sqrt(dx * dx + dy * dy); }
              nx += w * (pj.x + d * dx / cur); ny += w * (pj.y + d * dy / cur); den += w;
            }
            const qx = nx / den, qy = ny / den; moved += Math.abs(qx - pi.x) + Math.abs(qy - pi.y); pi.x = qx; pi.y = qy;
          }
          if (_ogTr) _ogTr.snap("stress", P, { D }); // D: the target distances, for the playback's stress rings
          if (moved / n < 0.05) break;
        }
      }
      // Classes linked to one other class only (two links to the same class count as one), whose neighbor has other links
      // (a pair of classes linked only to each other stays together).
      function _ogClLeaves(n, EE) {
        const nb = Array.from({ length: n }, () => new Set()); EE.forEach((e) => { nb[e.s].add(e.t); nb[e.t].add(e.s); });
        const deg = nb.map((x) => x.size);
        const leafOf = new Array(n).fill(-1);
        EE.forEach((e) => { if (deg[e.s] === 1 && deg[e.t] > 1) leafOf[e.s] = e.t; else if (deg[e.t] === 1 && deg[e.s] > 1) leafOf[e.t] = e.s; });
        return leafOf;
      }
      // Put one-link classes beside their neighbor, in the direction where the new link crosses nothing and no link runs through the class,
      // at least gapOf[v] px from the neighbor's box (room for the link's text). improve: every class is placed already; move one only
      // when the new spot is better than where it is.
      function _ogClPlaceLeaves(P, N, EE, leafOf, gapOf, L, gap, improve, deadline, stage) {
        const n = P.length, kids = new Map(), claim = _OG_TUNE.leafClaim != null ? _OG_TUNE.leafClaim : 100;
        // side: a long name goes beside its neighbor rather than above or below it. Stacked above or below, a wide box blocks
        // the room of the classes beside it; to the side it reads like a list. Cost per unit of |sin| of the direction, for each
        // box height of width beyond three heights.
        const side = _OG_TUNE.leafSide != null ? _OG_TUNE.leafSide : 25, leafX = _OG_TUNE.leafX != null ? _OG_TUNE.leafX : 100;
        leafOf.forEach((p, v) => { if (p >= 0) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(v); } });
        const placed = new Uint8Array(n); for (let v = 0; v < n; v++) if (improve || leafOf[v] < 0) placed[v] = 1;
        // waiting[q]: one-link classes of q still to be placed. A spot nearer to another class with classes still waiting than to
        // its own neighbor is that class's room: taking it would leave the other's classes to cross this link later.
        const waiting = new Int32Array(n); if (!improve) leafOf.forEach((q, v) => { if (q >= 0) waiting[q]++; });
        // Every spot tried for a class lies within reach of its neighbor, so only the classes and links near there can count:
        // NB holds those classes for the class being placed (the same answers as checking all, much faster on large models).
        let NB = null;
        const freeAt = (v, p, c) => {
          _ogWorkN[2] += NB.length;
          for (const u of NB) {
            if (u === v || !placed[u]) continue; const g = u === p ? gapOf[v] : gap;
            if (Math.abs(P[u].x - c.x) < (N[u].w + N[v].w) / 2 + g && Math.abs(P[u].y - c.y) < (N[u].h + N[v].h) / 2 + g) return false;
          }
          return true;
        };
        // cost of a spot; gives up (Infinity) as soon as it cannot beat limit
        const costAt = (v, p, c, cur, limit) => {
          _ogWorkN[5]++;
          let cost = Math.hypot(c.x - P[p].x, c.y - P[p].y); const lim = limit === undefined ? Infinity : limit;
          if (side && N[v].w > 3 * N[v].h) cost += side * (N[v].w - 3 * N[v].h) / N[v].h * Math.abs(c.y - P[p].y) / (cost || 1);
          if (cost >= lim) return Infinity;
          for (const e of cur) {
            if (_ogClSegBox(P[e.s].x - c.x, P[e.s].y - c.y, P[e.t].x - c.x, P[e.t].y - c.y, N[v].w / 2 + 4, N[v].h / 2 + 4)) cost += 80;
            if (e.s !== p && e.t !== p && _ogClSegX(P[p], c, P[e.s], P[e.t])) cost += leafX;
            if (cost >= lim) return Infinity;
          }
          for (const u of NB) if (placed[u] && u !== p && u !== v && _ogClSegBox(P[p].x - P[u].x, P[p].y - P[u].y, c.x - P[u].x, c.y - P[u].y, N[u].w / 2 + 4, N[u].h / 2 + 4)) { cost += 80; if (cost >= lim) return Infinity; }
          if (claim) { const own = Math.hypot(c.x - P[p].x, c.y - P[p].y); for (const u of NB) if (waiting[u] && u !== p && placed[u] && Math.hypot(c.x - P[u].x, c.y - P[u].y) < own) { cost += claim; break; } }
          return cost;
        };
        const order = [...kids.keys()].sort((a, b) => kids.get(b).length - kids.get(a).length);
        for (const p of order) {
          for (const v of kids.get(p).sort((a, b) => N[b].w - N[a].w)) {
            // placing is cheap below a few hundred classes, so only very large models ever search less once the time is up
            const late = deadline && n > 300 && _ogNow() > deadline, dirs = late ? 16 : 48;
            // the farthest spot tried is under r0 + 3 L from the neighbor, and r0 is at most √2 × the larger of the two box gaps
            const R = Math.SQRT2 * Math.max((N[p].w + N[v].w) / 2 + gapOf[v] + 1, ((N[p].h + N[v].h) / 2 + gapOf[v] + 1) / 0.75) + 3 * L + 24;
            let rx1 = P[p].x - R, rx2 = P[p].x + R, ry1 = P[p].y - R, ry2 = P[p].y + R;
            if (improve) { rx1 = Math.min(rx1, P[v].x); rx2 = Math.max(rx2, P[v].x); ry1 = Math.min(ry1, P[v].y); ry2 = Math.max(ry2, P[v].y); }
            const mx = N[v].w / 2 + Math.max(gap, gapOf[v]) + 4, my = N[v].h / 2 + Math.max(gap, gapOf[v]) + 4;
            NB = []; for (let u = 0; u < n; u++) if (P[u].x + N[u].w / 2 + mx > rx1 && P[u].x - N[u].w / 2 - mx < rx2 && P[u].y + N[u].h / 2 + my > ry1 && P[u].y - N[u].h / 2 - my < ry2) NB.push(u);
            const cur = EE.filter((e) => placed[e.s] && placed[e.t] && e.s !== v && e.t !== v && Math.max(P[e.s].x, P[e.t].x) > rx1 - mx && Math.min(P[e.s].x, P[e.t].x) < rx2 + mx && Math.max(P[e.s].y, P[e.t].y) > ry1 - my && Math.min(P[e.s].y, P[e.t].y) < ry2 + my);
            let best = improve ? (freeAt(v, p, P[v]) ? { cost: costAt(v, p, P[v], cur) - 6, c: P[v] } : null) : null;
            if (improve && late) { placed[v] = 1; continue; }
            for (let a = 0; a < dirs; a++) {
              const th = a * 2 * Math.PI / dirs, ux = Math.cos(th), uy = Math.sin(th) * 0.75;
              // nearest distance in this direction at which the boxes are gapOf apart
              const r0 = Math.min(((N[p].w + N[v].w) / 2 + gapOf[v] + 1) / Math.max(Math.abs(ux), 1e-6), ((N[p].h + N[v].h) / 2 + gapOf[v] + 1) / Math.max(Math.abs(uy), 1e-6));
              let tries = 0;
              for (let r = r0; r < r0 + L * 3 && tries < (late ? 2 : 6) && !(best && best.cost < 100 && r > best.cost); r += 18) {
                const c = { x: P[p].x + ux * r, y: P[p].y + uy * r };
                if (!freeAt(v, p, c)) continue;
                tries++;
                const cost = costAt(v, p, c, cur, best ? best.cost : Infinity);
                if (!best || cost < best.cost) best = { cost, c };
                if (cost < 100) break;
              }
            }
            if (best && best.cost >= 100 && !improve) {
              // every nearby spot crosses a link or has one running through it: look further out, all round
              for (let a = 0; a < 72; a++) {
                const th = a * 2 * Math.PI / 72, ux = Math.cos(th), uy = Math.sin(th) * 0.75;
                const r0 = Math.min(((N[p].w + N[v].w) / 2 + gapOf[v] + 1) / Math.max(Math.abs(ux), 1e-6), ((N[p].h + N[v].h) / 2 + gapOf[v] + 1) / Math.max(Math.abs(uy), 1e-6));
                for (let r = r0; r < r0 + L * 1.5 && !(best.cost < 100 && r > best.cost); r += 24) {
                  const c = { x: P[p].x + ux * r, y: P[p].y + uy * r };
                  if (!freeAt(v, p, c)) continue;
                  const cost = costAt(v, p, c, cur, best.cost);
                  if (cost < best.cost) best = { cost, c };
                  if (cost < 100) break;
                }
              }
            }
            // no free spot near the neighbor (a crowded hub on a very large model): look further out, ring by ring, and in the
            // end take the outermost spot tried, so a class is never left where it started
            if (!best) for (let r = 4, done = false; r <= 12 && !done; r += 2) for (let a = 0; a < 16; a++) {
              const th = a * Math.PI / 8, c = { x: P[p].x + Math.cos(th) * r * L, y: P[p].y + Math.sin(th) * r * L * 0.75 };
              if (freeAt(v, p, c) || r === 12) { best = { cost: 0, c }; done = true; break; }
            }
            if (best) P[v] = best.c; placed[v] = 1; if (waiting[p]) waiting[p]--;
          }
          // the playback shows a class's one-link classes appear together, as they are placed one right after the other
          if (_ogTr) _ogTr.snap(stage || "leaves", P, { show: kids.get(p), p });
        }
      }
      // One layout run. cfg: { L, init: "pmds", leaves, leafFix, hub, pods, restarts, budget }.
      function _ogStressLayout(items, edges, cfg, opts) {
        const n = items.length; if (n < 2 || !edges.length) return null;
        const o = opts || {}, sc = o.roomy ? 1.3 : 1, L = (cfg.L || 170) * sc, seed = o.seed || 1, rnd = _ogClRng(seed * 31 + 7);
        const N = items.map((it) => ({ w: it.w + 16 * sc, h: it.h + 12 * sc }));
        const EE = edges.filter(([a, b]) => a !== b).map(([a, b, w, lab]) => ({ s: a, t: b, sub: w === 2, lab: lab || 0 }));
        if (!EE.length) return null;
        // experiments: cfg.stressShare (from _OG_TUNE) is the share of the budget the starts and stress get (default 0.4);
        // cfg.stressSave also takes the time saved off the budget, so later steps do not get it
        const share = cfg.stressShare != null ? cfg.stressShare : 0.4, sBud = (cfg.budget || 1500) * share;
        const t0 = _ogNow(), budget = (cfg.budget || 1500) * (cfg.stressSave ? 1 - 0.4 + share : 1), left = () => Math.max(20, budget - (_ogNow() - t0));
        const leafAll = _ogClLeaves(n, EE), leafOf = cfg.leaves ? leafAll : new Array(n).fill(-1);
        // room beside a one-link class: at least 40 px, more when its link carries text
        const gapOf = new Array(n).fill(40 * sc); EE.forEach((e) => { [e.s, e.t].forEach((v) => { if (leafAll[v] >= 0) gapOf[v] = Math.max(gapOf[v], e.lab + 16); }); });
        const core = [...Array(n).keys()].filter((v) => leafOf[v] < 0), ci = new Map(core.map((v, k) => [v, k])), m = core.length;
        const nb = Array.from({ length: n }, () => new Set()); EE.forEach((e) => { nb[e.s].add(e.t); nb[e.t].add(e.s); });
        // a class with k links needs a ring of radius about k × (box width + gap) / 2π to hold its neighbors side by side
        const ring = new Array(n).fill(0);
        if (cfg.hub) for (let v = 0; v < n; v++) { let s = 0; nb[v].forEach((u) => (s += Math.max(N[u].w, N[u].h * 2.5) + cfg.hub)); ring[v] = s / (2 * Math.PI); }
        let com = null;
        if (cfg.pods) { const E3 = EE.map((e) => [e.s, e.t, 1]); com = _ogClMergeSmall(_ogClLouvain(n, E3), E3, 4); }
        const adj = Array.from({ length: m }, () => []);
        EE.forEach((e) => {
          if (!ci.has(e.s) || !ci.has(e.t)) return;
          let len = L * (e.sub ? 0.9 : 1);
          if (cfg.hub) len = Math.max(len, Math.min(3 * L, Math.max(ring[e.s], ring[e.t])));
          if (com) len *= com[e.s] === com[e.t] ? 0.85 : cfg.pods;
          if (e.lab) len = Math.max(len, (N[e.s].w + N[e.t].w) / 2 + e.lab + 24);
          adj[ci.get(e.s)].push([ci.get(e.t), len]); adj[ci.get(e.t)].push([ci.get(e.s), len]);
        });
        const D = _ogClPaths(m, adj);
        // halo (cfg.halo, off by default): a class that hides k one-link classes stands apart from the rest by sqrt(k) × L / π, as if it were a disc
        if (cfg.halo) {
          const nl = new Array(m).fill(0); leafOf.forEach((p, v) => { if (p >= 0 && ci.has(p)) nl[ci.get(p)]++; });
          // cfg.haloMin2: only a class hiding two or more leaves gets a halo, of sqrt(k - 1) × L / π
          const R = nl.map((k) => (cfg.haloMin2 ? (k >= 2 ? Math.sqrt(k - 1) : 0) : Math.sqrt(k)) * cfg.halo * L / Math.PI);
          for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (i !== j) D[i][j] += R[i] + R[j];
        }
        const NC = core.map((v) => N[v]), EC = EE.filter((e) => ci.has(e.s) && ci.has(e.t)).map((e) => ({ s: ci.get(e.s), t: ci.get(e.t) }));
        const restarts = cfg.restarts != null ? cfg.restarts : (m <= 30 ? 8 : m <= 80 ? 4 : 2), countX = EC.length <= 2500;
        let best = null;
        if (_ogTr) { _ogTr.begin(cfg.name, n, core, leafOf); _ogTr.map = core; }
        for (let r = 0; r < Math.max(1, restarts) && (r === 0 || _ogNow() - t0 < sBud); r++) {
          const PC = cfg.init === "pmds" && r === 0 && m > 2 ? _ogClPivotMDS(D, m, rnd) : NC.map(() => ({ x: (rnd() - 0.5) * 400, y: (rnd() - 0.5) * 400 }));
          if (_ogTr) { _ogTr.restart(r); _ogTr.snap(cfg.init === "pmds" && r === 0 && m > 2 ? "start" : "restart", PC); }
          _ogClStress(PC, D, cfg.sweeps != null ? cfg.sweeps : 120, rnd, t0 + sBud); _ogClSeparate(PC, NC, 12, 120);
          if (_ogTr) _ogTr.snap("separate", PC);
          const x = countX ? _ogClCrossings(PC, EC) : 0; if (!best || x < best.x) best = { x, P: PC, r };
        }
        if (_ogTr) _ogTr.keepRestart(best.r);
        const PC = best.P;
        if (countX && EC.length) {
          // _OG_TUNE.order (experiments, the playback): the order of these three steps; each keeps its own share of the time
          const fin = { cross: () => { _ogClFinCross(PC, NC, EC, Math.min(m <= 30 ? 150 : 300, left() / 3), seed); _ogClSeparate(PC, NC, 12, 120); if (_ogTr) _ogTr.snap("separate", PC); },
            thru: () => _ogClFinThru(PC, NC, EC, 12, 10, left() / 3), tight: () => _ogClFinTight(PC, NC, EC, 12, 26 * sc, left() / 2) };
          (_OG_TUNE.order || ["cross", "thru", "tight"]).forEach((k) => { if (fin[k] && !_ogSkip(k)) fin[k](); });
          if (!_ogSkip("thru")) _ogClFinThru(PC, NC, EC, 8, 10, left() / 2);
        } else if (EC.length && !_ogSkip("tight")) _ogClFinTight(PC, NC, EC, 6, 26 * sc, left() / 2);
        const P = new Array(n); core.forEach((v, k) => (P[v] = PC[k]));
        for (let v = 0; v < n; v++) if (!P[v]) P[v] = { x: 0, y: 0 };
        if (_ogTr) _ogTr.map = null;
        const deadline = t0 + budget;
        if (cfg.leaves) {
          _ogClPlaceLeaves(P, N, EE, leafOf, gapOf, L, 10, false, deadline);
          if (!_ogSkip("thru")) _ogClFinThru(P, N, EE, 6, 10, left() / 2);
          if (!_ogSkip("tight")) _ogClFinTight(P, N, EE, 6, 26 * sc, left());
        }
        if (cfg.leaves || cfg.leafFix) {
          // clean-up may have pulled a one-link class closer than its room allows, or a better spot may be free now
          const short = leafAll.map((p, v) => p >= 0 && Math.max(Math.abs(P[v].x - P[p].x) - (N[v].w + N[p].w) / 2, Math.abs(P[v].y - P[p].y) - (N[v].h + N[p].h) / 2) < gapOf[v] - 0.5 ? p : -1);
          if (short.some((p) => p >= 0)) _ogClPlaceLeaves(P, N, EE, short, gapOf, L, 10, false, deadline, "leaffix");
          // and the clean-up may have moved a link across a one-link class's link or through its box: put those classes back once more
          const isBad = (v, p) => {
            for (const e of EE) {
              if (e.s === v || e.t === v) continue;
              if (_ogClSegBox(P[e.s].x - P[v].x, P[e.s].y - P[v].y, P[e.t].x - P[v].x, P[e.t].y - P[v].y, N[v].w / 2 + 2, N[v].h / 2 + 2)) return true;
              if (e.s !== p && e.t !== p && _ogClSegX(P[p], P[v], P[e.s], P[e.t])) return true;
            }
            for (let u = 0; u < n; u++) if (u !== v && u !== p && _ogClSegBox(P[p].x - P[u].x, P[p].y - P[u].y, P[v].x - P[u].x, P[v].y - P[u].y, N[u].w / 2 + 2, N[u].h / 2 + 2)) return true;
            return false;
          };
          for (let pass = 0; pass < 2 && (n <= 300 || _ogNow() < deadline + budget / 4); pass++) {
            const bad = leafAll.map((p, v) => (p >= 0 && isBad(v, p) ? p : -1));
            if (!bad.some((p) => p >= 0)) break;
            _ogClPlaceLeaves(P, N, EE, bad, gapOf, L, 10, false, deadline, "leaffix");
          }
          if (cfg.leafFix) _ogClPlaceLeaves(P, N, EE, leafAll, gapOf, L, 10, true, deadline, "leaffix");
        }
        return { pos: P, crossings: countX ? _ogClCrossings(P, EE) : 0 };
      }
      // The variants the layouts choose from (tested on 28 model shapes, 9 to 540 classes).
      const _OG_VARIANTS = {
        stress: { family: "compact" },
        mds: { family: "compact", init: "pmds", leafFix: true },
        hubs: { family: "compact", init: "pmds", hub: 20, leaves: true },
        leaves: { family: "compact", init: "pmds", leaves: true },
        groups: { family: "grouped", init: "pmds", pods: 1.6, hub: 20, leaves: true }
      };
      // Run each variant (sharing the time budget), score each, keep the best. Returns { pos, crossings, algo, variant, scores } or null.
      function _ogBestOf(items, edges, opts, list, total) {
        const n = items.length, o = opts || {}, sc = o.roomy ? 1.3 : 1, N = items.map((it) => ({ w: it.w + 16 * sc, h: it.h + 12 * sc }));
        const EE = edges.filter(([a, b]) => a !== b).map(([a, b]) => ({ s: a, t: b }));
        const t0 = _ogNow(), scores = {}; let best = null;
        // experiments: _OG_TUNE.layoutScale shrinks the shared budget; fixedShare gives each variant total / count (time a variant
        // leaves is not handed on); variants keeps only the named variants (the first one when none of them is in the list)
        if (_OG_TUNE.layoutScale) total *= _OG_TUNE.layoutScale;
        if (_OG_TUNE.variants) { const keep = list.filter((c) => _OG_TUNE.variants.includes(c.name)); list = keep.length ? keep : list.slice(0, 1); }
        list.forEach((cfg, k) => {
          const spent = _ogNow() - t0; if (k && spent > total) return;
          let r = null;
          try { r = _ogStressLayout(items, edges, { ...cfg, budget: Math.max(150, _OG_TUNE.fixedShare ? total / list.length : (total - spent) / (list.length - k)) }, o); }
          catch (err) { if (typeof log === "function") log("debug", "Layout variant " + cfg.name + " failed: " + (err && err.message)); }
          if (!r) return;
          // the drawing that is scored is the one returned: separated so that no boxes touch
          const P = r.pos.map((p) => ({ x: p.x, y: p.y })); _ogClSeparate(P, N, 6, 40);
          if (_ogTr) _ogTr.snap("separate", P);
          const s = _ogChoiceScore(_ogPlacementMetrics(P, N, EE)), fam = cfg.family;
          if (_ogTr) _ogTr.score(cfg.name, s);
          if (scores[fam] === undefined || s < scores[fam]) scores[fam] = s;
          if (!best || s < best.score) best = { score: s, pos: P, crossings: r.crossings, algo: fam, variant: cfg.name };
        });
        if (_ogTr && best) _ogTr.chosen(best.variant);
        return best && { pos: best.pos, crossings: best.crossings, algo: best.algo, variant: best.variant, scores };
      }
      const _OG_TUNE = {}; // experiments only: settings merged into every variant (the benchmark sets them; empty in use)
      const _ogV = (k, extra) => ({ ..._OG_VARIANTS[k], ..._OG_TUNE, name: k, ...(extra || {}) });
      // Small models are cheap, so several variants are tried; larger ones give the whole time to fewer (sharing it starves the clean-up).
      const _ogCompactVariants = (n) => n <= 30 ? [_ogV("mds"), _ogV("stress"), _ogV("hubs"), _ogV("leaves")] : n <= 60 ? [_ogV("mds"), _ogV("stress"), _ogV("leaves")] : [_ogV("mds")];
      function _ogCompactLayout(items, edges, opts) {
        const n = items.length;
        return _ogClocked(() => _ogBestOf(items, edges, opts, _ogCompactVariants(n), (opts && opts.budgetMs) || 1500));
      }
      // Grouped needs enough classes to form groups; smaller models go to the force layout. Above 100 classes the layout gets
      // 0.6 s so that the clean-up after it has time left: on large models that gives fewer problems than a longer layout.
      function _ogGroupedLayout(items, edges, opts) {
        const n = items.length; if (n < 8 || !edges.length) return null;
        return _ogClocked(() => _ogBestOf(items, edges, opts, [_ogV("groups", { L: n >= 100 ? 260 : 170 })], (opts && opts.budgetMs) || (n > 100 ? 600 : 1000)));
      }
      // How good a placement is, for choosing among layouts: crossed links, links through classes, near-touching links, touching classes,
      // mean link length, links much longer than the typical link, and the area taken per unit of class area.
      // P: [{x, y}], N: [{w, h}], EE: [{s, t}].
      function _ogPlacementMetrics(P, N, EE) {
        const n = P.length; let near = 0, thru = 0, ov = 0, len = 0, boxArea = 0; _ogWorkN[2] += EE.length * EE.length / 2 + n * n / 2;
        const cross = EE.length <= 2500 ? _ogClCrossings(P, EE) : 0;
        // links whose boxes lie 30 px or more apart cannot be near each other: the exact distance is skipped
        if (EE.length <= 1500) for (let i = 0; i < EE.length; i++) {
          const e = EE[i], A = P[e.s], B = P[e.t], x1 = Math.min(A.x, B.x) - 30, x2 = Math.max(A.x, B.x) + 30, y1 = Math.min(A.y, B.y) - 30, y2 = Math.max(A.y, B.y) + 30;
          for (let j = i + 1; j < EE.length; j++) {
            const f = EE[j]; if (e.s === f.s || e.s === f.t || e.t === f.s || e.t === f.t) continue;
            const C = P[f.s], D = P[f.t]; if ((C.x <= x1 && D.x <= x1) || (C.x >= x2 && D.x >= x2) || (C.y <= y1 && D.y <= y1) || (C.y >= y2 && D.y >= y2)) continue;
            if (_ogClDSS(A, B, C, D) < 30) near++;
          }
        }
        const lens = [];
        for (const e of EE) {
          const A = P[e.s], B = P[e.t], l = Math.hypot(A.x - B.x, A.y - B.y); len += l; lens.push(l);
          for (let i = 0; i < n; i++) {
            if (i === e.s || i === e.t) continue;
            // a link whose two ends lie beyond the same side of a class's box cannot touch it
            const hw = N[i].w / 2 + 6, hh = N[i].h / 2 + 6, ax = A.x - P[i].x, ay = A.y - P[i].y, bx = B.x - P[i].x, by = B.y - P[i].y;
            if ((ax < -hw && bx < -hw) || (ax > hw && bx > hw) || (ay < -hh && by < -hh) || (ay > hh && by > hh)) continue;
            if (_ogClSegBox(ax, ay, bx, by, hw, hh)) thru++;
          }
        }
        lens.sort((a, b) => a - b); const med = lens[lens.length >> 1] || 1; let lout = 0; lens.forEach((l) => (lout += Math.max(0, l / med - 1.8)));
        let x1 = 1e9, x2 = -1e9, y1 = 1e9, y2 = -1e9;
        for (let i = 0; i < n; i++) {
          boxArea += N[i].w * N[i].h;
          x1 = Math.min(x1, P[i].x - N[i].w / 2); x2 = Math.max(x2, P[i].x + N[i].w / 2); y1 = Math.min(y1, P[i].y - N[i].h / 2); y2 = Math.max(y2, P[i].y + N[i].h / 2);
          for (let j = i + 1; j < n; j++) if (Math.abs(P[i].x - P[j].x) < (N[i].w + N[j].w) / 2 && Math.abs(P[i].y - P[j].y) < (N[i].h + N[j].h) / 2) ov++;
        }
        const area = (x2 - x1) * (y2 - y1);
        return { n, cross, near, thru, ov, len: len / Math.max(1, EE.length), lout, area, fill: area / Math.max(1, boxArea) };
      }
      function _ogPlacementScore(m) {
        return _ogChoiceScore(m) + Math.max(0, m.len - 350) / 2 + 25 * (m.lout || 0);
      }
      // Top-down tree for models made mostly of subclass links. Classes stand on levels: each class one level below its deepest
      // superclass (the longest chain of subclass links from a root), so every superclass is on a higher level than its
      // subclasses, second superclasses included. Each class hangs under one superclass on the level just above; subtrees sit
      // side by side under it, and each level sits deep enough below the one above that no straight line from a parent to its
      // child clips a sibling's box. The tree itself then has no crossing and no link through a class; only second
      // superclasses and relationships can cross. In a subclass cycle, the link that closes the cycle is the only one that
      // points up. items [{w, h}], edges [[i, j, weight]] -> { pos } (classes with no link go in a row underneath).
      function _ogTreeLayout(items, edges, opts) {
        const n = items.length, sc = opts && opts.roomy ? 1.3 : 1, SIB = 18 * sc, MINGAP = 50 * sc;
        const N = items.map((it) => ({ w: it.w + 16 * sc, h: it.h + 12 * sc }));
        const par = Array.from({ length: n }, () => []), kidsAll = Array.from({ length: n }, () => []), linked = new Uint8Array(n);
        edges.forEach(([a, b, w]) => { if (a === b) return; linked[a] = linked[b] = 1; if (w === 2) { par[a].push(b); kidsAll[b].push(a); } });
        // levels by the longest chain (a class is placed once all its superclasses are); a class left in a cycle is released
        // with the level its placed superclasses give it
        const level = new Array(n).fill(-1), atLeast = new Array(n).fill(0), waiting = par.map((ps) => ps.length), order = [];
        let head = 0;
        const expand = () => { for (; head < order.length; head++) { const v = order[head];
          for (const k of kidsAll[v]) { if (level[k] >= 0) continue; atLeast[k] = Math.max(atLeast[k], level[v] + 1); if (--waiting[k] === 0) { level[k] = atLeast[k]; order.push(k); } } } };
        for (let v = 0; v < n; v++) if (linked[v] && !waiting[v]) { level[v] = 0; order.push(v); }
        expand();
        for (let v = 0; v < n; v++) if (level[v] < 0 && linked[v]) { level[v] = atLeast[v]; order.push(v); expand(); }
        // each class hangs under a superclass on the level just above (there is one unless the class starts a level-0 tree)
        const tp = new Array(n).fill(-1), kids = Array.from({ length: n }, () => []);
        for (const v of order) { const p = par[v].find((u) => level[u] === level[v] - 1); if (p !== undefined) { tp[v] = p; kids[p].push(v); } }
        const size = new Array(n).fill(1); for (let i = order.length - 1; i >= 0; i--) if (tp[order[i]] >= 0) size[tp[order[i]]] += size[order[i]];
        // a balanced fan: small subtrees at the two ends, large ones toward the middle
        const fan = (ks) => { const out = []; ks.slice().sort((a, b) => size[a] - size[b] || a - b).forEach((v, i) => (i % 2 ? out.push(v) : out.unshift(v))); return out; };
        const gap = []; // gap[d]: how far level d sits below level d − 1, the largest any parent on level d − 1 needs
        function lay(v) { // x offsets of the subtree of v from v, and its extents
          const ks = fan(kids[v]); if (!ks.length) return { pts: [[v, 0]], l: -N[v].w / 2, r: N[v].w / 2 };
          const subs = ks.map(lay), X = []; let x = 0;
          subs.forEach((s, i) => { if (i) x += SIB; x -= s.l; X.push(x); x += s.r; });
          const mid = (X[0] + X[X.length - 1]) / 2; for (let i = 0; i < X.length; i++) X[i] -= mid;
          // the line to child i, from the parent's center, clears neighbor j's box (j nearer the parent) at depth G when
          // G ≥ |X_i| · (h_j/2 + 4) / (|X_i − X_j| − w_j/2); a deeper level only clears it more
          let G = MINGAP + (N[v].h + Math.max(...ks.map((k) => N[k].h))) / 2;
          ks.forEach((k, i) => [i - 1, i + 1].forEach((j) => { if (j < 0 || j >= ks.length || Math.abs(X[j]) >= Math.abs(X[i])) return;
            const room = Math.abs(X[i] - X[j]) - N[ks[j]].w / 2; if (room > 1) G = Math.max(G, Math.abs(X[i]) * (N[ks[j]].h / 2 + 4) / room); }));
          _ogWorkN[2] += ks.length * 2;
          const d = level[v] + 1; gap[d] = Math.max(gap[d] || 0, G);
          const pts = [[v, 0]]; let l = -N[v].w / 2, r = N[v].w / 2;
          subs.forEach((s, i) => { s.pts.forEach(([u, dx]) => pts.push([u, X[i] + dx])); l = Math.min(l, X[i] + s.l); r = Math.max(r, X[i] + s.r); });
          return { pts, l, r };
        }
        const X = new Array(n); let x = 0;
        fan(order.filter((v) => tp[v] < 0)).forEach((v) => { const s = lay(v); x -= s.l; s.pts.forEach(([u, dx]) => (X[u] = x + dx)); x += s.r + 3 * SIB; });
        const Y = [0]; let top = 0; for (let d = 1; d < gap.length || d <= Math.max(0, ...level); d++) Y[d] = Y[d - 1] + (gap[d] || MINGAP + 40 * sc);
        level.forEach((d) => { if (d > top) top = d; });
        const P = new Array(n); let ux = 0;
        for (let v = 0; v < n; v++) if (X[v] !== undefined) P[v] = { x: X[v], y: Y[level[v]] };
        for (let v = 0; v < n; v++) if (!P[v]) { P[v] = { x: ux + N[v].w / 2, y: Y[top] + 80 * sc }; ux += N[v].w + SIB; }
        return { pos: P, crossings: 0 };
      }
      // The score Best Read chooses by: the readability score without its penalties for long links (mean length beyond 350 px
      // and links much longer than the typical one). Those penalties made it pass over pod layouts with fewer crossings; on the
      // 15 development graphs, choosing without them gave 6.5% fewer crossings plus links through classes for 7% more area.
      function _ogChoiceScore(m) { return 10 * m.cross + 8 * m.thru + 2 * m.near + 40 * m.ov + m.len / 10 + Math.max(0, (m.fill || 0) - 8) * 4 * Math.sqrt(m.n || 1); }
      // Automatic choice: the variants that suit the size, best score kept. Returns { pos, crossings, algo, scores } or null.
      // (It used to draw the top-down tree when most links were subclass links. Over the 51 benchmark graphs the
      // tree was kept once, on Dublin Core terms, where the drawing kept without it has no crossing and no link through a class
      // either; these layouts are for business models joined mostly by relationships, so it was dropped. _ogTreeLayout is still
      // there for an app that wants a taxonomy drawn as a tree.)
      function _ogAutoLayout(items, edges, opts) {
        // dense models (more than two links per class) give their time to fewer variants, or the clean-up of each is starved.
        // The time limits leave the clean-up after the layout its share of 1.5 s (0.9 s up to 100 classes, 0.6 s above).
        const n = items.length, dense = n > 30 && edges.length > 2 * n, list = n > 100 ? [] : dense ? [_ogV("mds")] : _ogCompactVariants(n);
        if (n >= 8) list.push(_ogV("groups", { L: n >= 100 ? 260 : 170 }));
        if (!list.length) list.push(_ogV("mds"));
        if (_OG_TUNE.addHalo && n >= 8) list.push(_ogV("hubs", { halo: 1, name: "hubs+halo" }));
        if (_OG_TUNE.addHaloGroups && n >= 8) list.push(_ogV("groups", { L: n >= 100 ? 260 : 170, halo: 1, name: "groups+halo" }));
        return _ogClocked(() => _ogBestOf(items, edges, opts, list, (opts && opts.budgetMs) || (n <= 30 ? 1500 : n <= 100 ? 900 : 600)));
      }
      // ── Clean-up after a layout ──
      // Generalized from recorded sessions of a person tidying these layouts by hand. It runs after a layout, on its positions:
      //   1. single moves: a class at the end of a crossed link, or one a link runs through, moves into nearby open space (a grid
      //      over the drawing whose cells hold no class and no link) or is nudged a little; link length is not a goal;
      //   2. leaf units: a leaf, a short leaf chain, a leaf triangle or loop hangs off the rest of the graph by one class (its anchor),
      //      so it can always be turned around that anchor, stretched, mirrored or reordered until it crosses nothing; a single
      //      leaf with a long label tries sideways spots first, since a long label reads best on a link that runs sideways;
      //   3. crowd spreading: problems are counted on a grid of cells one link long; the regions with the most problems are spread
      //      outward in 8 slices around their center, more where open space lies beyond, pushing the neighbors further out a
      //      little too; a few single moves then repair, and the step is kept only if the drawing ends up better;
      //   4. group moves: the classes on one side of a remaining problem move together away from the line, with a few repair moves;
      //   5. a last pass over leaf units and single classes, which can be left on a line by the moves before.
      // Growing the drawing's area is penalised, so open space inside the drawing is used before the drawing gets bigger.
      // A class or problem that could not be improved is tried again only once something near it has moved.
      // Straight links only. _ogHandTidy.run(P, D, E, opts) with P [{x,y}], D [{w,h}], E [{s,t}] -> { P, log, stats };
      // opts.budgetMs bounds the whole run, opts.record keeps every step for replaying it.
      const _ogHandTidy = (function () {
        'use strict';
        const orient = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        function crosses(a, b, c, d) {
          const d1 = orient(a, b, c), d2 = orient(a, b, d); if (d1 * d2 >= 0) return false;
          const d3 = orient(c, d, a), d4 = orient(c, d, b); return d3 * d4 < 0;
        }
        function crossAt(a, b, c, d) { const d3 = orient(c, d, a), d4 = orient(c, d, b), t = d3 / (d3 - d4); return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }; }
        function angle(a, b, c, d) {
          const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y;
          return Math.acos(Math.min(1, Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))) * 180 / Math.PI;
        }
        function segBox(a, b, c, hw, hh) { // Liang-Barsky: does segment a-b touch the box of half-size hw, hh centered on c?
          let t0 = 0, t1 = 1; const dx = b.x - a.x, dy = b.y - a.y;
          const p = [-dx, dx, -dy, dy], q = [a.x - (c.x - hw), c.x + hw - a.x, a.y - (c.y - hh), c.y + hh - a.y];
          for (let i = 0; i < 4; i++) {
            if (p[i] === 0) { if (q[i] < 0) return false; continue; }
            const r = q[i] / p[i];
            if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
          }
          return true;
        }
        const DEF = { budgetMs: 2000, idleMs: 110, unitSize: 4, clearance: 8, groupDepth: 4, groups: true, spread: true, spreadRepair: true, finish: true, order: ['single', 'unit', 'spread', 'group'], cell: 0.3, repReach: 1.8, repOpen: 12, repCap: 99, crowdMax: 10, groupTop: 1, spreadShare: 0.5, downGap: 20, W: { cross: 6, sharp: 3, thru: 10, tight: 1, ov: 1e6, area: 6 } };

        function Model(P0, D, E0, o) {
          const n = P0.length, seen = new Set(), E = [];
          E0.forEach((e) => { if (e.s === e.t) return; const k = Math.min(e.s, e.t) + ',' + Math.max(e.s, e.t); if (!seen.has(k)) { seen.add(k); E.push({ s: e.s, t: e.t }); } });
          const inc = Array.from({ length: n }, () => []), adj = Array.from({ length: n }, () => []);
          E.forEach((e, k) => { inc[e.s].push(k); inc[e.t].push(k); adj[e.s].push(e.t); adj[e.t].push(e.s); });
          const M = { n, m: E.length, P: P0.map((p) => ({ x: p.x, y: p.y })), D, E, inc, adj, o, W: o.W,
            hw: D.map((d) => d.w / 2 + o.clearance), hh: D.map((d) => d.h / 2 + o.clearance),
            // classes keep at least 16 px apart sideways and 12 px vertically, the gap the layouts' overlap removal leaves
            ow: D.map((d) => d.w / 2 + 8), oh: D.map((d) => d.h / 2 + 6), mN: new Uint8Array(n), mE: new Uint8Array(E.length),
            // for the grid: the extent a class is listed with (its larger box plus a pixel), and scratch marks
            ex: D.map((d) => d.w / 2 + Math.max(o.clearance, 8) + 1), ey: D.map((d) => d.h / 2 + Math.max(o.clearance, 6) + 1),
            vSeen: new Int32Array(n), eSeen: new Int32Array(E.length), tSeen: new Int32Array(n), sSeen: new Int32Array(n), qStamp: 0, eStamp: new Int32Array(E.length), isMovedE: new Uint8Array(E.length), isMovedN: new Uint8Array(n) };
          const ls = E.map((e) => Math.hypot(M.P[e.s].x - M.P[e.t].x, M.P[e.s].y - M.P[e.t].y)).sort((a, b) => a - b);
          M.medLen = ls[ls.length >> 1] || 150; M.A0 = bboxArea(M);
          // opts.down [[subclass, superclass]]: keep each subclass at least opts.downGap px below its superclass (a drawing that
          // starts top-down stays top-down); a link drawn upward costs as much as an overlap
          M.dn = null; if (o.down && o.down.length) { M.dn = Array.from({ length: n }, () => []); o.down.forEach(([c, p]) => { if (c !== p) { M.dn[c].push([p, 1]); M.dn[p].push([c, -1]); } }); }
          return M;
        }
        // cramped classes among S and their neighbors, each counted once (a stamp per evaluation instead of a new Set)
        function tightAround(M, S) {
          const q = ++M.qStamp, seen = M.tSeen; let c = 0;
          const one = (v) => { if (seen[v] !== q) { seen[v] = q; if (minAngle(M, v) < 15) c += M.W.tight; } };
          for (const v of S) { one(v); for (const u of M.adj[v]) one(u); }
          return c;
        }
        const upward = (M, v, u, dir) => (dir > 0 ? M.P[v].y < M.P[u].y + M.o.downGap : M.P[u].y < M.P[v].y + M.o.downGap);
        function upCost(M, S, mN) { let c = 0; for (const v of S) for (const [u, dir] of M.dn[v]) if ((!mN[u] || u > v) && upward(M, v, u, dir)) c += M.W.ov; return c; }
        function upAll(M) { let c = 0; if (M.dn) M.o.down.forEach(([v, u]) => { if (v !== u && upward(M, v, u, 1)) c += M.W.ov; }); return c; }
        function bboxArea(M) {
          let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18;
          M.P.forEach((p, i) => { const w = M.D[i].w / 2, h = M.D[i].h / 2; if (p.x - w < x1) x1 = p.x - w; if (p.x + w > x2) x2 = p.x + w; if (p.y - h < y1) y1 = p.y - h; if (p.y + h > y2) y2 = p.y + h; });
          return (x2 - x1) * (y2 - y1);
        }
        const areaPen = (M) => M.W.area * 100 * Math.max(0, bboxArea(M) / M.A0 - 1);
        function minAngle(M, v) {
          _ogWorkN[4] += 2; const a = M.adj[v]; if (a.length < 2) return 360;
          const th = a.map((u) => Math.atan2(M.P[u].y - M.P[v].y, M.P[u].x - M.P[v].x)).sort((x, y) => x - y);
          let mn = 2 * Math.PI - (th[th.length - 1] - th[0]); for (let i = 1; i < th.length; i++) mn = Math.min(mn, th[i] - th[i - 1]);
          return mn * 180 / Math.PI;
        }
        function pairCost(M, a, f) {
          _ogWorkN[4]++;
          const ea = M.E[a], ef = M.E[f]; if (ea.s === ef.s || ea.s === ef.t || ea.t === ef.s || ea.t === ef.t) return 0;
          const A = M.P[ea.s], B = M.P[ea.t], C = M.P[ef.s], D = M.P[ef.t];
          if (Math.max(A.x, B.x) < Math.min(C.x, D.x) || Math.max(C.x, D.x) < Math.min(A.x, B.x) || Math.max(A.y, B.y) < Math.min(C.y, D.y) || Math.max(C.y, D.y) < Math.min(A.y, B.y)) return 0;
          if (!crosses(A, B, C, D)) return 0;
          return M.W.cross + (angle(A, B, C, D) < 30 ? M.W.sharp : 0);
        }
        const thruCost = (M, k, v) => { _ogWorkN[4]++; const e = M.E[k]; return v !== e.s && v !== e.t && segBox(M.P[e.s], M.P[e.t], M.P[v], M.hw[v], M.hh[v]) ? M.W.thru : 0; };
        const overlaps = (M, u, v) => ++_ogWorkN[4] && Math.abs(M.P[u].x - M.P[v].x) < M.ow[u] + M.ow[v] && Math.abs(M.P[u].y - M.P[v].y) < M.oh[u] + M.oh[v];
        // Spatial index: a grid of cells one link long. Each class is listed in the cells its box covers, each link in the cells
        // its line passes through, so a check looks only at what is nearby instead of at every link and class. Positions are
        // objects that are replaced, never changed in place, so a class whose position object is not the one the grid was built
        // with has moved: it and its links are checked directly, and the grid is rebuilt once many classes have moved. The
        // grid's bounds hold every class when it is built, so nothing outside them can be missed. Same results as checking all.
        function buildGrid(M) {
          const ex = M.ex, ey = M.ey; let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18;
          M.P.forEach((p, i) => { x1 = Math.min(x1, p.x - ex[i]); x2 = Math.max(x2, p.x + ex[i]); y1 = Math.min(y1, p.y - ey[i]); y2 = Math.max(y2, p.y + ey[i]); });
          const s = cellSize(M.medLen, x1, y1, x2, y2); x1 -= s; y1 -= s; x2 += s; y2 += s;
          const cols = Math.max(1, Math.ceil((x2 - x1) / s)), rows = Math.max(1, Math.ceil((y2 - y1) / s));
          const G = { s, x1, y1, x2: x1 + cols * s, y2: y1 + rows * s, cols, rows, nodes: Array.from({ length: cols * rows }, () => []), edges: Array.from({ length: cols * rows }, () => []), ref: M.P.slice(), stamp: 0 };
          M.P.forEach((p, i) => boxCells(G, p, ex[i], ey[i], (c) => G.nodes[c].push(i)));
          M.E.forEach((e, k) => segCells(G, M.P[e.s], M.P[e.t], (c) => G.edges[c].push(k)));
          M.grid = G; M.gridBuilds = (M.gridBuilds || 0) + 1; return G;
        }
        // A cell is never smaller than 1/256 of the drawing's width or height (nor than 1 px), so stacked classes or one class
        // far away cannot make a grid of millions of cells
        const cellSize = (base, x1, y1, x2, y2) => Math.max(base, Math.max(x2 - x1, y2 - y1) / 256, 1);
        const cellX = (G, x) => Math.min(G.cols - 1, Math.max(0, Math.floor((x - G.x1) / G.s))), cellY = (G, y) => Math.min(G.rows - 1, Math.max(0, Math.floor((y - G.y1) / G.s)));
        function boxCells(G, p, hw, hh, f) {
          const a = cellX(G, p.x - hw), b = cellX(G, p.x + hw), c = cellY(G, p.y - hh), d = cellY(G, p.y + hh);
          for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) f(y * G.cols + x);
        }
        // the cells a segment passes through (clipped to the grid), stepping from cell to cell along the line
        function segCells(G, A, B, f) {
          let t0 = 0, t1 = 1; const dx = B.x - A.x, dy = B.y - A.y;
          const p = [-dx, dx, -dy, dy], q = [A.x - G.x1, G.x2 - A.x, A.y - G.y1, G.y2 - A.y];
          for (let i = 0; i < 4; i++) {
            if (p[i] === 0) { if (q[i] < 0) return; continue; }
            const r = q[i] / p[i]; if (p[i] < 0) { if (r > t1) return; if (r > t0) t0 = r; } else { if (r < t0) return; if (r < t1) t1 = r; }
          }
          const ax = A.x + t0 * dx, ay = A.y + t0 * dy, bx = A.x + t1 * dx, by = A.y + t1 * dy;
          let cx = cellX(G, ax), cy = cellY(G, ay); const tx = cellX(G, bx), ty = cellY(G, by), sx = Math.sign(bx - ax), sy = Math.sign(by - ay);
          const ddx = Math.abs(bx - ax), ddy = Math.abs(by - ay);
          let tMaxX = sx ? Math.abs((G.x1 + (cx + (sx > 0 ? 1 : 0)) * G.s - ax) / (bx - ax)) : Infinity, tMaxY = sy ? Math.abs((G.y1 + (cy + (sy > 0 ? 1 : 0)) * G.s - ay) / (by - ay)) : Infinity;
          const tdX = sx ? G.s / ddx : Infinity, tdY = sy ? G.s / ddy : Infinity;
          for (let guard = G.cols + G.rows + 4; guard > 0; guard--) {
            f(cy * G.cols + cx);
            if (cx === tx && cy === ty) break;
            if (tMaxX < tMaxY) { tMaxX += tdX; cx += sx; } else { tMaxY += tdY; cy += sy; }
            if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) break;
          }
        }
        // The grid, rebuilt when too many classes have moved since it was built; and the moved classes and their links. The
        // classes being evaluated (marked in M.mN) are checked directly anyway, so they never count as moved: a spread of many
        // classes would otherwise rebuild the grid for every candidate.
        function freshGrid(M) {
          let G = M.grid, moved = [];
          if (G) { for (let v = 0; v < M.n; v++) if (M.P[v] !== G.ref[v] && !M.mN[v]) moved.push(v); }
          if (!G || moved.length > Math.max(12, M.n / 12)) { G = buildGrid(M); moved = []; }
          const movedE = []; if (moved.length) { G.stamp++; const st = M.eStamp; moved.forEach((v) => M.inc[v].forEach((k) => { if (st[k] !== G.stamp) { st[k] = G.stamp; movedE.push(k); } })); }
          return { G, moved, movedE };
        }
        // Cost of everything that involves the classes in S (their links, their boxes, their neighbors' angles)
        function local(M, S) {
          _ogWorkN[5]++; _ogWorkN[2] += M.n;
          if (M.o.index === false) return localAll(M, S);
          const { mN, mE, W } = M, A = [], vSeen = M.vSeen, eSeen = M.eSeen;
          S.forEach((v) => (mN[v] = 1)); S.forEach((v) => M.inc[v].forEach((k) => { if (!mE[k]) { mE[k] = 1; A.push(k); } }));
          const { G, moved: movedN, movedE } = freshGrid(M), movedL = movedE.filter((k) => !mE[k]), isMovedE = M.isMovedE, isMovedN = M.isMovedN;
          movedL.forEach((k) => (isMovedE[k] = 1)); movedN.forEach((v) => (isMovedN[v] = 1));
          let c = 0;
          for (const a of A) {
            const e = M.E[a], q = ++M.qStamp;
            segCells(G, M.P[e.s], M.P[e.t], (cell) => {
              for (const f of G.edges[cell]) if (eSeen[f] !== q) { eSeen[f] = q; if (!mE[f] && !isMovedE[f]) c += pairCost(M, a, f); }
              for (const v of G.nodes[cell]) if (vSeen[v] !== q) { vSeen[v] = q; if (!mN[v] && !isMovedN[v]) c += thruCost(M, a, v); }
            });
            for (const f of movedL) c += pairCost(M, a, f);
            for (const f of A) if (f > a) c += pairCost(M, a, f);
            for (const v of movedN) c += thruCost(M, a, v);
            for (const v of S) c += thruCost(M, a, v);
          }
          for (const v of S) {
            const q = ++M.qStamp;
            boxCells(G, M.P[v], M.ex[v], M.ey[v], (cell) => {
              for (const f of G.edges[cell]) if (eSeen[f] !== q) { eSeen[f] = q; if (!mE[f] && !isMovedE[f]) c += thruCost(M, f, v); }
              for (const u of G.nodes[cell]) if (vSeen[u] !== q) { vSeen[u] = q; if (!mN[u] && !isMovedN[u] && overlaps(M, u, v)) c += W.ov; }
            });
            for (const f of movedL) c += thruCost(M, f, v);
            for (const u of movedN) if (overlaps(M, u, v)) c += W.ov;
            for (const u of S) if (u > v && overlaps(M, u, v)) c += W.ov;
          }
          movedL.forEach((k) => (isMovedE[k] = 0)); movedN.forEach((v) => (isMovedN[v] = 0));
          c += tightAround(M, S);
          if (M.dn) c += upCost(M, S, mN);
          S.forEach((v) => (mN[v] = 0)); A.forEach((k) => (mE[k] = 0));
          if (M.o.checkIndex) { const b = localAll(M, S); if (Math.abs(b - c) > 1e-6) throw new Error('grid check: local ' + c + ' vs ' + b + ' for ' + S.join(',')); }
          return c;
        }
        // The same cost by checking every link and class (the reference the grid is checked against)
        function localAll(M, S) {
          const { mN, mE, E, n, m, W } = M, A = [];
          S.forEach((v) => (mN[v] = 1)); S.forEach((v) => M.inc[v].forEach((k) => { if (!mE[k]) { mE[k] = 1; A.push(k); } }));
          let c = 0;
          for (const a of A) {
            for (let f = 0; f < m; f++) { if (f === a || (mE[f] && f < a)) continue; c += pairCost(M, a, f); }
            for (let v = 0; v < n; v++) c += thruCost(M, a, v);
          }
          for (const v of S) {
            for (let f = 0; f < m; f++) if (!mE[f]) c += thruCost(M, f, v);
            for (let u = 0; u < n; u++) if (u !== v && !(mN[u] && u < v) && overlaps(M, u, v)) c += W.ov;
          }
          c += tightAround(M, S);
          if (M.dn) c += upCost(M, S, mN);
          S.forEach((v) => (mN[v] = 0)); A.forEach((k) => (mE[k] = 0));
          return c;
        }
        // Whole-drawing cost and the list of problems, in the same order as checking every pair would give them
        function total(M, wantIssues) {
          if (M.o.index === false) return totalAll(M, wantIssues);
          _ogWorkN[2] += M.m * 8 + M.n * 8; const { E, n, m, W } = M, G = buildGrid(M), eSeen = M.eSeen, vSeen = M.vSeen, cr = [], th = []; let c = 0;
          for (let a = 0; a < m; a++) {
            const q = ++M.qStamp, fs = [], vs = [];
            segCells(G, M.P[E[a].s], M.P[E[a].t], (cell) => {
              for (const f of G.edges[cell]) if (f > a && eSeen[f] !== q) { eSeen[f] = q; fs.push(f); }
              for (const v of G.nodes[cell]) if (vSeen[v] !== q) { vSeen[v] = q; vs.push(v); }
            });
            fs.sort((x, y) => x - y).forEach((f) => { const pc = pairCost(M, a, f); if (pc) { c += pc; if (wantIssues) { const ea = E[a], ef = E[f]; cr.push({ kind: 'cross', edges: [a, f], q: crossAt(M.P[ea.s], M.P[ea.t], M.P[ef.s], M.P[ef.t]), nodes: [ea.s, ea.t, ef.s, ef.t] }); } } });
            vs.sort((x, y) => x - y).forEach((v) => { if (thruCost(M, a, v)) { c += W.thru; if (wantIssues) th.push({ kind: 'thru', edges: [a], q: { ...M.P[v] }, nodes: [v, E[a].s, E[a].t] }); } });
          }
          for (let u = 0; u < n; u++) { const q = ++M.qStamp; boxCells(G, M.P[u], M.ex[u], M.ey[u], (cell) => { for (const v of G.nodes[cell]) if (v > u && vSeen[v] !== q) { vSeen[v] = q; if (overlaps(M, u, v)) c += W.ov; } }); }
          const issues = wantIssues ? cr.concat(th) : null;
          for (let v = 0; v < n; v++) if (minAngle(M, v) < 15) { c += W.tight; if (wantIssues) issues.push({ kind: 'tight', edges: [], q: { ...M.P[v] }, nodes: [v, ...M.adj[v]] }); }
          c += upAll(M) + areaPen(M);
          if (M.o.checkIndex) { const b = totalAll(M, true); if (Math.abs(b.c - c) > 1e-6 || (wantIssues && b.issues.length !== issues.length)) throw new Error('grid check: total ' + c + ' vs ' + b.c); }
          return wantIssues ? { c, issues } : c;
        }
        function totalAll(M, wantIssues) {
          const { E, n, m, W } = M, issues = []; let c = 0;
          for (let a = 0; a < m; a++) for (let f = a + 1; f < m; f++) { const pc = pairCost(M, a, f); if (pc) { c += pc; if (wantIssues) { const ea = E[a], ef = E[f]; issues.push({ kind: 'cross', edges: [a, f], q: crossAt(M.P[ea.s], M.P[ea.t], M.P[ef.s], M.P[ef.t]), nodes: [ea.s, ea.t, ef.s, ef.t] }); } } }
          for (let k = 0; k < m; k++) for (let v = 0; v < n; v++) if (thruCost(M, k, v)) { c += W.thru; if (wantIssues) issues.push({ kind: 'thru', edges: [k], q: { ...M.P[v] }, nodes: [v, E[k].s, E[k].t] }); }
          for (let u = 0; u < n; u++) for (let v = u + 1; v < n; v++) if (overlaps(M, u, v)) c += W.ov;
          for (let v = 0; v < n; v++) if (minAngle(M, v) < 15) { c += W.tight; if (wantIssues) issues.push({ kind: 'tight', edges: [], q: { ...M.P[v] }, nodes: [v, ...M.adj[v]] }); }
          c += upAll(M) + areaPen(M);
          return wantIssues ? { c, issues } : c;
        }
        // Try candidate positions for the classes S; apply the best one if it lowers the cost by more than eps. Returns the gain.
        function best(M, S, cands, eps = 0.01) {
          M.evals = (M.evals || 0) + cands.length + 1; _ogWorkN[2] += M.n;
          // the area of everything but S is the same for every candidate: measure it once, then add S's boxes per candidate
          const sq = ++M.qStamp, inS = M.sSeen; for (const v of S) inS[v] = sq; let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18;
          M.P.forEach((p, i) => { if (inS[i] === sq) return; const w = M.D[i].w / 2, h = M.D[i].h / 2; if (p.x - w < x1) x1 = p.x - w; if (p.x + w > x2) x2 = p.x + w; if (p.y - h < y1) y1 = p.y - h; if (p.y + h > y2) y2 = p.y + h; });
          const pen = () => { let a = x1, b = y1, c = x2, d = y2; for (const v of S) { const p = M.P[v], w = M.D[v].w / 2, h = M.D[v].h / 2; if (p.x - w < a) a = p.x - w; if (p.x + w > c) c = p.x + w; if (p.y - h < b) b = p.y - h; if (p.y + h > d) d = p.y + h; } return M.W.area * 100 * Math.max(0, (c - a) * (d - b) / M.A0 - 1); };
          const before = local(M, S) + pen(), old = S.map((v) => M.P[v]);
          let bestD = -eps, bestC = null;
          for (const c of cands) {
            S.forEach((v, i) => (M.P[v] = c[i]));
            const d = local(M, S) + pen() - before; if (d < bestD) { bestD = d; bestC = c; }
          }
          S.forEach((v, i) => (M.P[v] = old[i]));
          if (bestC) { S.forEach((v, i) => (M.P[v] = { x: bestC[i].x, y: bestC[i].y })); return -bestD; }
          return 0;
        }
        const DIRS = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
        function singleCands(M, v) {
          const p = M.P[v], out = [], L = M.medLen;
          for (const s of [0.08, 0.2, 0.4, 0.75, 1.2, 1.8]) for (const [dx, dy] of DIRS) out.push([{ x: p.x + dx * s * L, y: p.y + dy * s * L }]);
          return out;
        }
        // Pendant units: the classes cut off from the rest of the graph by removing one class (their anchor), up to unitSize classes
        function findUnits(M, K) {
          const units = [], key = new Set();
          for (let a = 0; a < M.n; a++) {
            if (M.adj[a].length < 2) continue;
            const seen = new Set([a]);
            for (const u0 of M.adj[a]) {
              if (seen.has(u0)) continue;
              const comp = [u0], q = [u0]; seen.add(u0); // the whole component: stopping early would leave parts of it to look small
              while (q.length) { const x = q.pop(); for (const y of M.adj[x]) if (!seen.has(y)) { seen.add(y); comp.push(y); q.push(y); } }
              if (comp.length > K || comp.length >= M.n - 1) continue;
              const k = a + ':' + comp.slice().sort((x, y) => x - y).join(','); if (key.has(k)) continue; key.add(k);
              units.push({ anchor: a, nodes: comp });
            }
          }
          return units;
        }
        function perms(arr) { if (arr.length <= 1) return [arr]; const out = []; arr.forEach((x, i) => perms(arr.filter((_, j) => j !== i)).forEach((p) => out.push([x, ...p]))); return out; }
        function unitCands(M, U) {
          const a = M.P[U.anchor], rel = U.nodes.map((v) => ({ x: M.P[v].x - a.x, y: M.P[v].y - a.y }));
          if (U.nodes.length === 1) { // a single leaf: every direction at its own distance and further out, turned and stretched together
            const v = U.nodes[0], r0 = Math.max(Math.hypot(rel[0].x, rel[0].y), 0.5 * M.medLen), out = [];
            for (const s of [1, 1.6, 2.4]) for (let k = 0; k < 24; k++) { const th = k * Math.PI / 12; out.push({ th, p: [{ x: a.x + s * r0 * Math.cos(th), y: a.y + s * r0 * Math.sin(th) }] }); }
            // a long label reads best on a link that runs sideways, so for long labels the sideways spots come first and win ties
            if (M.D[v].w > 100) out.sort((p, q) => Math.abs(Math.sin(p.th)) - Math.abs(Math.sin(q.th)));
            return out.map((c) => c.p);
          }
          const cx = rel.reduce((s, r) => s + r.x, 0) / rel.length, cy = rel.reduce((s, r) => s + r.y, 0) / rel.length, ax = Math.atan2(cy, cx);
          const mirror = (r) => { const c = Math.cos(2 * ax), s = Math.sin(2 * ax); return { x: c * r.x + s * r.y, y: s * r.x - c * r.y }; };
          const orders = U.nodes.length <= 3 ? perms(rel.map((_, i) => i)) : [rel.map((_, i) => i)], out = [];
          // coarse pass: every turn, mirror and order at the same size; the size is tried afterwards around the winner (unitScale)
          for (const ord of orders) for (const mi of [0, 1]) for (const s of [1]) for (let k = 0; k < 24; k++) {
            if (k === 0 && s === 1 && !mi && ord.every((x, i) => x === i)) continue;
            const th = k * Math.PI / 12, c = Math.cos(th), sn = Math.sin(th);
            out.push(ord.map((j) => { let r = rel[j]; if (mi) r = mirror(r); return { x: a.x + s * (c * r.x - sn * r.y), y: a.y + s * (sn * r.x + c * r.y) }; }));
          }
          return out;
        }
        function unitScale(M, U) {
          const a = M.P[U.anchor], rel = U.nodes.map((v) => ({ x: M.P[v].x - a.x, y: M.P[v].y - a.y })), out = [];
          for (const s of [1.4, 2, 2.8, 0.75]) for (const k of [-1, 0, 1]) {
            const th = k * Math.PI / 24, c = Math.cos(th), sn = Math.sin(th);
            out.push(rel.map((r) => ({ x: a.x + s * (c * r.x - sn * r.y), y: a.y + s * (sn * r.x + c * r.y) })));
          }
          return out;
        }
        // Open space: a grid over the drawing with cells about half a link long. A cell is open when no class box and no link
        // passes through it. Single moves try the open cells near a class (plus small nudges) instead of a fixed ring of spots.
        function openGrid(M) {
          let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18;
          M.P.forEach((p, i) => { x1 = Math.min(x1, p.x - M.hw[i]); x2 = Math.max(x2, p.x + M.hw[i]); y1 = Math.min(y1, p.y - M.hh[i]); y2 = Math.max(y2, p.y + M.hh[i]); });
          const s = cellSize(M.medLen * (M.o.cell || 0.5), x1, y1, x2, y2), cols = Math.max(1, Math.ceil((x2 - x1) / s)), rows = Math.max(1, Math.ceil((y2 - y1) / s)), busy = new Uint8Array(cols * rows);
          const cellOf = (x, y) => [Math.min(cols - 1, Math.max(0, ((x - x1) / s) | 0)), Math.min(rows - 1, Math.max(0, ((y - y1) / s) | 0))];
          M.P.forEach((p, i) => { const [a, b] = cellOf(p.x - M.hw[i], p.y - M.hh[i]), [c, d] = cellOf(p.x + M.hw[i], p.y + M.hh[i]); for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) busy[y * cols + x] = 1; });
          M.E.forEach((e) => { const A = M.P[e.s], B = M.P[e.t], k = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / (s / 3))); for (let j = 0; j <= k; j++) { const [x, y] = cellOf(A.x + (B.x - A.x) * j / k, A.y + (B.y - A.y) * j / k); busy[y * cols + x] = 1; } });
          const open = []; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!busy[y * cols + x]) open.push({ x: x1 + (x + 0.5) * s, y: y1 + (y + 0.5) * s });
          return { s, x1, y1, cols, rows, open, busy };
        }
        const DIR8 = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
        function openCands(M, v, grid, reach, maxOpen) {
          const p = M.P[v], L = M.medLen, out = [];
          for (const s of [0.1, 0.25]) for (const [dx, dy] of DIR8) out.push([{ x: p.x + dx * s * L, y: p.y + dy * s * L }]);
          // only the cells within reach: the open cells of the window around the class, nearest first
          const R = reach * L, s = grid.s, near = [], a = Math.max(0, Math.floor((p.x - R - grid.x1) / s)), b = Math.min(grid.cols - 1, Math.floor((p.x + R - grid.x1) / s));
          for (let y = Math.max(0, Math.floor((p.y - R - grid.y1) / s)), y2 = Math.min(grid.rows - 1, Math.floor((p.y + R - grid.y1) / s)); y <= y2; y++) for (let x = a; x <= b; x++) {
            if (grid.busy[y * grid.cols + x]) continue; const c = { x: grid.x1 + (x + 0.5) * s, y: grid.y1 + (y + 0.5) * s }, d = Math.hypot(c.x - p.x, c.y - p.y); if (d < R) near.push([d, c]);
          }
          near.sort((u, w) => u[0] - w[0] || u[1].y - w[1].y || u[1].x - w[1].x);
          for (let i = 0; i < near.length && i < maxOpen; i++) out.push([{ x: near[i][1].x, y: near[i][1].y }]);
          return out;
        }
        // Crowds, from a density grid over the drawing (cells half a link long): a class counts 1 in its cell, a link 0.25 in each
        // cell it passes. Cells at least twice the average density, touching each other, form a crowd around its center of weight.
        function crowdsOf(M) {
          let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18;
          M.P.forEach((p) => { x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); });
          const s = cellSize(M.medLen * 0.5, x1, y1, x2, y2), cols = Math.max(1, Math.ceil((x2 - x1) / s) + 1), rows = Math.max(1, Math.ceil((y2 - y1) / s) + 1), dens = new Float32Array(cols * rows);
          const ci = (x, y) => Math.min(rows - 1, Math.max(0, ((y - y1) / s) | 0)) * cols + Math.min(cols - 1, Math.max(0, ((x - x1) / s) | 0));
          M.P.forEach((p) => (dens[ci(p.x, p.y)] += 1));
          M.E.forEach((e) => { const A = M.P[e.s], B = M.P[e.t], k = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / (s / 3))), seen = new Set(); for (let j = 1; j < k; j++) seen.add(ci(A.x + (B.x - A.x) * j / k, A.y + (B.y - A.y) * j / k)); seen.forEach((c) => (dens[c] += 0.25)); });
          let sum = 0; dens.forEach((d) => (sum += d)); const avg = sum / dens.length, thr = Math.max(2 * avg, 1.5), seen = new Uint8Array(dens.length), out = [];
          const center = (c) => ({ x: x1 + ((c % cols) + 0.5) * s, y: y1 + (((c / cols) | 0) + 0.5) * s });
          for (let c0 = 0; c0 < dens.length; c0++) {
            if (seen[c0] || dens[c0] < thr) continue;
            const cells = [], q = [c0]; seen[c0] = 1;
            while (q.length) { const c = q.pop(); cells.push(c); const cx = c % cols, cy = (c / cols) | 0;
              for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue; const n = ny * cols + nx; if (!seen[n] && dens[n] >= thr) { seen[n] = 1; q.push(n); } } }
            let w = 0, x = 0, y = 0; cells.forEach((c) => { const p = center(c); w += dens[c]; x += dens[c] * p.x; y += dens[c] * p.y; });
            const ctr = { x: x / w, y: y / w }; let r0 = 0; cells.forEach((c) => { const p = center(c); r0 = Math.max(r0, Math.hypot(p.x - ctr.x, p.y - ctr.y)); });
            out.push({ c: ctr, r0: r0 + s * 0.75, weight: w, cells: cells.map(center) });
          }
          return { s, avg, dens, cols, rows, x1, y1, crowds: out.sort((a, b) => b.weight - a.weight), center, ci };
        }
        // Problem regions: a crowd worth spreading is one with problems in it. Problems (crossings, links through classes) are
        // counted on a grid of cells one link long. Hot cells hold at least 2 problems and at least half as many as the worst
        // cell; touching hot cells form a region, the regions with the most problems come first, and each is centered on the
        // mean of its problems, with a radius of at most one and a half cells, so that a spread stays local.
        function problemCrowds(M, issues) {
          const s = M.medLen, cells = new Map();
          issues.forEach((is) => { if (is.kind === 'tight') return; const k = Math.floor(is.q.x / s) + ',' + Math.floor(is.q.y / s); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(is); });
          let most = 0; cells.forEach((l) => (most = Math.max(most, l.length)));
          const hotMin = Math.max(2, Math.ceil(most / 2));
          for (const [k, l] of [...cells]) if (l.length < hotMin) cells.delete(k);
          const seen = new Set(), out = [];
          for (const k0 of cells.keys()) {
            if (seen.has(k0)) continue;
            const q = [k0], list = [], cl = []; seen.add(k0);
            while (q.length) { const k = q.pop(); cl.push(k); list.push(...cells.get(k)); const [x, y] = k.split(',').map(Number);
              for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const n = (x + dx) + ',' + (y + dy); if (cells.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } } }
            const c = { x: list.reduce((a, is) => a + is.q.x, 0) / list.length, y: list.reduce((a, is) => a + is.q.y, 0) / list.length };
            const r0 = Math.min(1.5 * s, Math.max(...list.map((is) => Math.hypot(is.q.x - c.x, is.q.y - c.y))) + 0.6 * s);
            out.push({ c, r0, weight: list.length, cells: cl.map((k) => { const [x, y] = k.split(',').map(Number); return { x: (x + 0.5) * s, y: (y + 0.5) * s }; }), cellSize: s });
          }
          return out.sort((a, b) => b.weight - a.weight);
        }
        // Pizza slices: the drawing around a crowd's center is cut into 8 slices. Classes inside the crowd move outward in
        // proportion to their distance from the center, classes beyond it are pushed less the further out they are, so the room
        // is made by shifting the neighbors too. "room" weights each slice by how much low-density space lies beyond it.
        function spreadCands(M, dg, C) {
          const L = M.medLen, R = 3 * C.r0, room = new Array(8).fill(0), S = [];
          for (let v = 0; v < M.n; v++) if (Math.hypot(M.P[v].x - C.c.x, M.P[v].y - C.c.y) < R) S.push(v);
          for (let c = 0; c < dg.dens.length; c++) { const p = dg.center(c), d = Math.hypot(p.x - C.c.x, p.y - C.c.y); if (d < C.r0 || d > C.r0 + 4 * dg.s) continue;
            const k = (Math.floor((Math.atan2(p.y - C.c.y, p.x - C.c.x) + Math.PI) / (Math.PI / 4)) + 8) % 8; room[k] += Math.max(0, dg.avg - dg.dens[c]) + (dg.dens[c] === 0 ? 0.5 : 0); }
          const mx = Math.max(...room) || 1, cands = [];
          for (const a of [0.25, 0.5, 0.8]) for (const mode of ['even', 'room']) {
            cands.push(S.map((v) => { const p = M.P[v], dx = p.x - C.c.x, dy = p.y - C.c.y, d = Math.hypot(dx, dy); if (d < 1e-6) return { x: p.x, y: p.y };
              const k = (Math.floor((Math.atan2(dy, dx) + Math.PI) / (Math.PI / 4)) + 8) % 8, w = mode === 'even' ? 1 : 0.3 + 0.7 * room[k] / mx;
              const disp = a * L * w * (d <= C.r0 ? d / C.r0 : Math.max(0, 1 - (d - C.r0) / (2 * C.r0)));
              return { x: p.x + dx / d * disp, y: p.y + dy / d * disp }; }));
          }
          return { S, cands, room };
        }
        // Problems near a point, found only among the links and classes around it
        function issuesNear(M, q, R) {
          const L = [], V = [];
          for (let k = 0; k < M.m; k++) { const A = M.P[M.E[k].s], B = M.P[M.E[k].t]; if (Math.max(A.x, B.x) > q.x - R && Math.min(A.x, B.x) < q.x + R && Math.max(A.y, B.y) > q.y - R && Math.min(A.y, B.y) < q.y + R) L.push(k); }
          for (let v = 0; v < M.n; v++) if (Math.abs(M.P[v].x - q.x) < R && Math.abs(M.P[v].y - q.y) < R) V.push(v);
          const out = [];
          for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (pairCost(M, L[i], L[j])) { const a = M.E[L[i]], f = M.E[L[j]]; out.push({ kind: 'cross', edges: [L[i], L[j]], q: crossAt(M.P[a.s], M.P[a.t], M.P[f.s], M.P[f.t]), nodes: [a.s, a.t, f.s, f.t] }); }
          for (const k of L) for (const v of V) if (thruCost(M, k, v)) out.push({ kind: 'thru', edges: [k], q: { ...M.P[v] }, nodes: [v, M.E[k].s, M.E[k].t] });
          return out;
        }
        const cp = (S, M) => S.map((v) => [Math.round(M.P[v].x * 10) / 10, Math.round(M.P[v].y * 10) / 10]);
        function run(P0, D, E0, opts = {}) {
          const o = { ...DEF, ...opts, W: { ...DEF.W, ...(opts.W || {}) } }, t0 = _ogNow(), M = Model(P0, D, E0, o), log = [];
          // budgetMs is the whole clean-up: the rounds get 80% of it, the final leaf pass the rest
          // idleMs: the rounds also stop once that long (work clock) has passed without a kept move; late moves were rare and small,
          // and the final pass then gets the time (tested 2026-11-12 on 25 graphs, two seeds: same measures, about 8% faster)
          let keptAt = t0;
          const timeUp = () => { const t = _ogNow(); return t - t0 > o.budgetMs * (o.finish ? 0.8 : 1) || (o.idleMs > 0 && t - keptAt > o.idleMs); }, rec = !!o.record;
          const units = o.unitSize > 0 ? findUnits(M, o.unitSize) : [];
          const start = total(M, true); let cur = start.c, rounds = 0;
          const stats = { start: start.c, units: units.length, unitMoves: 0, singleMoves: 0, groupTried: 0, groupKept: 0, skipped: 0 };
          // "Nothing changed here since it last failed": each class carries the time of its last move; a class or problem that was
          // tried without success is tried again only once something within reach has moved.
          const stamp = new Int32Array(M.n); let clock = 1;
          const moved = (S) => { clock++; S.forEach((v) => (stamp[v] = clock)); keptAt = _ogNow(); };
          const quietSince = (q, R, c) => { for (let v = 0; v < M.n; v++) if (stamp[v] > c && Math.abs(M.P[v].x - q.x) < R && Math.abs(M.P[v].y - q.y) < R) return false; return true; };
          const failedV = new Map(), failedU = new Map(), failedIssue = new Map(), failedCrowd = [], reach = 2 * M.medLen;
          // singleQuiet / unitQuiet: the clock when a whole pass of single moves / leaf-unit moves last ran and kept nothing (-1:
          // it kept something or ran out of time). The final pass is the same two passes again, so when neither has found
          // anything and nothing has moved since, it has nothing to do and is not run.
          let singleQuiet = -1, unitQuiet = -1;
          let grid = openGrid(M);
          const repair = (q, R, steps, S) => { // a few single moves on the classes in problems around the point
            const reps = [];
            for (let s = 0; s < steps && !timeUp(); s++) {
              const cand = new Set(); issuesNear(M, q, R).forEach((is) => is.nodes.forEach((v) => cand.add(v)));
              let bestG = 0, bestV = -1, bestP = null;
              [...cand].slice(0, o.repCap || 8).forEach((v) => { const old = M.P[v], g = best(M, [v], o.repOld ? singleCands(M, v) : openCands(M, v, grid, o.repReach || 1.2, o.repOpen || 6)); if (g > bestG) { bestG = g; bestV = v; bestP = M.P[v]; } M.P[v] = old; });
              if (bestV < 0) break;
              if (rec) reps.push({ v: bestV, from: cp([bestV], M)[0] });
              M.P[bestV] = bestP; S.add(bestV);
              if (rec) reps[reps.length - 1].to = cp([bestV], M)[0];
            }
            return reps;
          };
          const PH = stats.phase = { single: 0, unit: 0, spread: 0, group: 0 }; let tp = _ogNow();
          const trace = stats.trace = [];
          const lap = (k) => { const t = _ogNow(); PH[k] += t - tp; if (o.trace) trace.push([k, t - t0, Math.round(total(M))]); tp = _ogNow(); };
          const step = (x) => { if (rec) log.push({ round: rounds, t: _ogNow() - t0, ...x }); else log.push(x); };
          // stage markers for the walk-through: when each stage started and ended, how many tries it made and how many it kept
          let tally = null;
          const stage = (phase) => { if (!rec) return; if (tally) log.push({ kind: 'phase-end', ...tally, ms: _ogNow() - t0 - tally.t0 }); tally = phase ? { phase, round: rounds, t0: _ogNow() - t0, tried: 0, kept: 0, skipped: 0 } : null; if (phase) log.push({ kind: 'phase', phase, round: rounds, t: _ogNow() - t0 }); };
          const tick = (k) => { if (tally) tally[k]++; };
          let gained = 0;
          // 1. single classes at the end of a crossed link or under a link: move into open space
          // up: when to stop; own: a stage of its own (false in the finish, which is one stage for both passes)
          const doSingle = (up = timeUp, own = true) => {
            if (own) stage('single'); const c0 = clock;
            const { issues } = total(M, true), hot = new Set(); issues.forEach((is) => is.nodes.forEach((v) => hot.add(v)));
            grid = openGrid(M);
            // for the playback: the open-space grid this pass chose from, on its stage marker (record only)
            if (rec) { const ph = log.findLast((x) => x.kind === 'phase'); if (ph && !ph.grid) ph.grid = { s: grid.s, x1: grid.x1, y1: grid.y1, cols: grid.cols, rows: grid.rows, busy: Array.from(grid.busy).join(''), reach: 1.8 * M.medLen }; }
            for (const v of hot) {
              if (up()) break;
              if (failedV.has(v) && quietSince(M.P[v], reach, failedV.get(v))) { stats.skipped++; tick('skipped'); continue; }
              tick('tried');
              const from = rec ? cp([v], M) : null;
              const g = best(M, [v], openCands(M, v, grid, 1.8, 12));
              if (g > 0) { gained += g; stats.singleMoves++; tick('kept'); moved([v]); failedV.delete(v); step({ kind: 'move', nodes: [v], from, to: rec ? cp([v], M) : null, gain: +g.toFixed(1) }); }
              else failedV.set(v, clock);
            }
            if (own && !up()) singleQuiet = clock === c0 ? clock : -1;
            if (own) lap('single');
          };
          // 2. leaf units involved in a problem (the easy fixes): turn, mirror or reorder them around their anchor, then stretch or shrink
          const doUnit = (up = timeUp, own = true) => {
            if (own) stage('unit'); const c0 = clock;
            const { issues } = total(M, true), hot = new Set(); issues.forEach((is) => is.nodes.forEach((v) => hot.add(v)));
            for (const U of units) {
              if (up()) break;
              if (!U.nodes.some((v) => hot.has(v)) && !hot.has(U.anchor)) continue;
              if (failedU.has(U) && quietSince(M.P[U.anchor], reach, failedU.get(U))) { stats.skipped++; tick('skipped'); continue; }
              const from = rec ? cp(U.nodes, M) : null; tick('tried');
              const g = best(M, U.nodes, unitCands(M, U)) + best(M, U.nodes, unitScale(M, U));
              if (g > 0) { gained += g; stats.unitMoves++; tick('kept'); moved(U.nodes); failedU.delete(U); step({ kind: 'unit', anchor: U.anchor, nodes: U.nodes.slice(), from, to: rec ? cp(U.nodes, M) : null, gain: +g.toFixed(1) }); }
              else failedU.set(U, clock);
            }
            if (own && !up()) unitQuiet = clock === c0 ? clock : -1;
            if (own) lap('unit');
          };
          // 3. spread the regions with the most problems: cut the space around each into slices and shift them outward, toward open space
          const doSpread = () => {
            if (!o.spread || timeUp()) return;
            stage('spread');
            const dg = crowdsOf(M), crowds = o.spreadAll ? dg.crowds : problemCrowds(M, total(M, true).issues);
            for (const C of crowds.slice(0, o.spreadMax || 6)) {
              if (timeUp()) break;
              if (failedCrowd.some((f) => Math.hypot(f.x - C.c.x, f.y - C.c.y) < C.r0 && quietSince(C.c, 3 * C.r0, f.at))) { stats.skipped++; tick('skipped'); continue; }
              // a crowd is a part of the drawing: when the classes it would push hold more than spreadShare of all classes, pushing
              // them outward only scales the whole drawing up (seen in the Lab: every class moved, nothing changed relative to the
              // rest), so it is not tried. On 62 graphs no such try had paid off.
              { let k = 0; const R3 = 3 * C.r0; for (let v = 0; v < M.n; v++) if (Math.hypot(M.P[v].x - C.c.x, M.P[v].y - C.c.y) < R3) k++; if (k > o.spreadShare * M.n) { stats.skipped++; tick('skipped'); continue; } }
              tick('tried');
              const { S, cands, room } = spreadCands(M, dg, C); if (S.length < 3) continue; const share0 = +(S.length / M.n).toFixed(2);
              const snapAll = M.P.slice(); let g = best(M, S, cands), pushed = null;
              if (!(g > 0) && o.spreadRepair) { // the room pays off only after a few single moves: push, repair, keep if better overall
                const snap = M.P.slice(); let bestC = 0, bestF = Infinity;
                cands.forEach((c, ci) => { S.forEach((v, i) => (M.P[v] = c[i])); const f = local(M, S) + areaPen(M); if (f < bestF) { bestF = f; bestC = ci; } });
                S.forEach((v, i) => (M.P[v] = cands[bestC][i]));
                if (rec) pushed = S.map((v) => [v, Math.round(M.P[v].x * 10) / 10, Math.round(M.P[v].y * 10) / 10]);
                const Sx = new Set(S); repair(C.c, 1.5 * C.r0 + M.medLen, o.groupDepth, Sx);
                const Sa = [...Sx], F1 = local(M, Sa) + areaPen(M), now = Sa.map((v) => M.P[v]); Sa.forEach((v) => (M.P[v] = snap[v]));
                const F0b = local(M, Sa) + areaPen(M);
                if (F1 < F0b - 0.5) { Sa.forEach((v, i) => (M.P[v] = now[i])); g = F0b - F1; S.length = 0; Sa.forEach((v) => S.push(v)); } else M.P = snap;
              }
              if (g > 0) { gained += g; stats.spreadMoves = (stats.spreadMoves || 0) + 1; tick('kept'); moved(S);
                step({ kind: 'spread', share: share0, center: { x: Math.round(C.c.x), y: Math.round(C.c.y) }, r0: Math.round(C.r0), problems: C.weight, cells: rec ? C.cells.map((p) => [Math.round(p.x), Math.round(p.y)]) : undefined, cell: Math.round(C.cellSize || dg.s), room: rec ? room.map((x) => +x.toFixed(1)) : undefined, nodes: S.slice(), from: rec ? S.map((v) => [Math.round(snapAll[v].x * 10) / 10, Math.round(snapAll[v].y * 10) / 10]) : null, to: rec ? cp(S, M) : null, pushed: pushed || undefined, gain: +g.toFixed(1) }); }
              else { failedCrowd.push({ x: C.c.x, y: C.c.y, at: clock }); if (rec) step({ kind: 'spread-rejected', problems: C.weight, share: share0, nodes: S.length }); }
            }
            lap('spread');
          };
          // 4. group moves with look-ahead, on the problems still left
          const doGroup = () => {
            if (!o.groups || timeUp()) return;
            stage('group');
              const { issues } = total(M, true); grid = openGrid(M);
              const R = 1.3 * M.medLen;
              for (const is of issues.filter((x) => x.kind !== 'tight')) {
                if (timeUp()) break;
                const key = is.kind + is.edges.join(',') + (is.kind === 'thru' ? ':' + is.nodes[0] : '');
                if (failedIssue.has(key) && quietSince(is.q, 2 * R, failedIssue.get(key))) { stats.skipped++; tick('skipped'); continue; }
                const tries = [];
                for (const k of is.edges) {
                  const e = M.E[k], A = M.P[e.s], B = M.P[e.t], L = Math.hypot(B.x - A.x, B.y - A.y) || 1, nx = -(B.y - A.y) / L, ny = (B.x - A.x) / L;
                  for (const side of [1, -1]) {
                    // the crowd: classes on this side of the line, near the problem, nearest first, at most 10
                    const G = []; for (let v = 0; v < M.n; v++) { const dx = M.P[v].x - is.q.x, dy = M.P[v].y - is.q.y, d = Math.hypot(dx, dy); if (d < R && side * (dx * nx + dy * ny) > 0) G.push([d, v]); }
                    if (G.length < 2) continue;
                    const crowd = G.sort((a, b) => a[0] - b[0]).slice(0, o.crowdMax || 1e9).map((x) => x[1]);
                    for (const d of (o.groupDist || [0.3, 0.7])) for (const phi of [-0.5, 0, 0.5]) {
                      const c = Math.cos(phi), s = Math.sin(phi), ux = side * (c * nx - s * ny), uy = side * (s * nx + c * ny);
                      tries.push({ G: crowd, side, line: k, dx: ux * d * M.medLen, dy: uy * d * M.medLen });
                    }
                  }
                }
                // rank by the immediate effect, look ahead on the most promising two
                tries.forEach((t) => { const old = t.G.map((v) => M.P[v]), b = local(M, t.G) + areaPen(M); t.G.forEach((v) => (M.P[v] = { x: M.P[v].x + t.dx, y: M.P[v].y + t.dy })); t.imm = local(M, t.G) + areaPen(M) - b; t.G.forEach((v, i) => (M.P[v] = old[i])); });
                tries.sort((a, b) => a.imm - b.imm);
                let kept = false;
                for (const t of tries.slice(0, o.groupTop || 2)) {
                  if (timeUp() || t.imm > 40) break;
                  stats.groupTried++; tick('tried');
                  const snap = M.P.slice(), S = new Set(t.G), from = rec ? cp(t.G, M) : null;
                  t.G.forEach((v) => (M.P[v] = { x: M.P[v].x + t.dx, y: M.P[v].y + t.dy }));
                  const reps = repair(is.q, 2 * R, o.groupDepth, S);
                  const Sa = [...S], F1 = local(M, Sa) + areaPen(M), now = Sa.map((v) => M.P[v]);
                  Sa.forEach((v) => (M.P[v] = snap[v])); const F0 = local(M, Sa) + areaPen(M);
                  const info = rec ? { imm: +t.imm.toFixed(1), rank: tries.indexOf(t), problem: { kind: is.kind, q: { x: Math.round(is.q.x), y: Math.round(is.q.y) }, edges: is.edges.map((k) => [M.E[k].s, M.E[k].t]) }, nodes: t.G.slice(), from, dx: Math.round(t.dx), dy: Math.round(t.dy), repairs: reps } : {};
                  if (F1 < F0 - 0.5) { Sa.forEach((v, i) => (M.P[v] = now[i])); gained += F0 - F1; stats.groupKept++; tick('kept'); moved(Sa); step({ kind: 'group', ...info, nodes: t.G.slice(), dx: Math.round(t.dx), dy: Math.round(t.dy), gain: +(F0 - F1).toFixed(1), after: rec ? Sa.map((v) => [v, ...cp([v], M)[0]]) : undefined }); kept = true; break; }
                  if (rec) step({ kind: 'group-rejected', ...info, loss: +(F1 - F0).toFixed(1) });
                  M.P = snap;
                }
                if (!kept) failedIssue.set(key, clock);
              }
            lap('group');
          };
          const STAGES = { single: doSingle, unit: doUnit, spread: doSpread, group: doGroup };
          while (!timeUp()) {
            rounds++; gained = 0; tp = _ogNow();
            for (const k of o.order) STAGES[k]();
            stage(null);
            const now = total(M); if (cur - now < 0.5 && gained < 0.5) break; cur = now;
          }
          // finish: one last pass over leaves and single classes, even when the time is up, since it is cheap and the group moves
          // can leave a leaf on a line (the hand sessions also tidied leaves last)
          // the rounds stop at 80% of the budget, so the finish has the rest; it stops at the budget too
          if (o.finish && !(singleQuiet === clock && unitQuiet === clock)) {
            rounds++; stage('finish');
            const hardUp = () => _ogNow() - t0 > o.budgetMs;
            doUnit(hardUp, false); doSingle(hardUp, false);
          }
          stage(null); stats.end = total(M); stats.rounds = rounds; stats.ms = _ogNow() - t0; stats.evals = M.evals;
          return { P: M.P, log, stats };
        }
        // The measures shown in the Layout Lab (straight links; a link through a class counts within 6 px of its box)
        function measure(P, D, E0) {
          const M = Model(P, D, E0, { ...DEF, clearance: 6 }), { E, n, m } = M;
          let cross = 0, sharp = 0, thru = 0, tight = 0;
          for (let a = 0; a < m; a++) for (let f = a + 1; f < m; f++) { const pc = pairCost(M, a, f); if (pc) { cross++; if (pc > M.W.cross) sharp++; } }
          for (let k = 0; k < m; k++) for (let v = 0; v < n; v++) if (thruCost(M, k, v)) thru++;
          for (let v = 0; v < n; v++) if (minAngle(M, v) < 15) tight++;
          let boxA = 0; D.forEach((d) => (boxA += (d.w + 16) * (d.h + 12)));
          return { cross, sharp, thru, tight, area: +(bboxArea(M) / boxA).toFixed(2) };
        }
        return { run, measure, findUnits: (P, D, E, K) => findUnits(Model(P, D, E, DEF), K),
          openSpace: (P, D, E, cell) => openGrid(Model(P, D, E, { ...DEF, cell: cell || DEF.cell })) };
      })();
      // The clean-up as the layouts use it: whatever is left of 1.5 s after the layout (on the work clock), at most 500 ms.
      // With less than 100 ms left it is skipped: it would change too little.
      // topDown: the layout drew subclasses below their superclasses (the tree), and the clean-up keeps them there.
      function _ogLayoutCleanUp(pos, items, edges, startedAt, topDown) {
        const budgetMs = Math.min(500, 1500 - (_ogNow() - startedAt));
        const down = topDown ? edges.filter((e) => e[2] === 2 && e[0] !== e[1]).map((e) => [e[0], e[1]]) : null;
        const swap0 = (P) => (_OG_TUNE.noSwap ? P : _ogClocked(() => _ogLeafSwap(P, items, edges, down))); // a top-down drawing stays top-down
        const swap1 = (P) => { const Q = swap0(P); return _OG_TUNE.noPull || topDown ? Q : _ogClocked(() => _ogPullIn(Q, items, edges, _OG_TUNE.pull)); }; // a top-down tree keeps its levels
        const swap = (P) => { const Q = swap1(P); return topDown || !items.some((d) => d && d.between) ? Q : _ogClocked(() => _ogInline(Q, items, edges)); };
        // last, classes with no link and small separate parts move out of the way of the main graph
        const fin = (P) => (_OG_TUNE.noApart ? P : _ogClocked(() => _ogApart(P, items, edges)));
        if (budgetMs < 100) return fin(swap(pos));
        return fin(swap(_ogClocked(() => _ogHandTidy.run(pos, items, edges.map((e) => ({ s: e[0], t: e[1] })), { budgetMs, down, ...(_OG_TUNE.cleanup || {}) }).P)));
      }
      // Problems that involve class v: its links through other boxes (10 each, with a pad px margin) and across other links
      // (6 each), and other links through its box (10 each). Classes without a position yet (P[u] null) and their links are left out.
      function _ogVCost(P, items, EE, inc, v, pad) {
        const n = P.length, m = EE.length; let c = 0; _ogWorkN[1] += n + m; _ogWorkN[0] += m * inc[v].length;
        for (const k of inc[v]) { const e = EE[k], a = P[e.s], b = P[e.t]; if (!a || !b) continue;
          for (let u = 0; u < n; u++) if (u !== e.s && u !== e.t && P[u] && _ogClSegBox(a.x - P[u].x, a.y - P[u].y, b.x - P[u].x, b.y - P[u].y, items[u].w / 2 + pad, items[u].h / 2 + pad)) c += 10;
          for (let f = 0; f < m; f++) { const g = EE[f]; if (g.s === e.s || g.s === e.t || g.t === e.s || g.t === e.t || !P[g.s] || !P[g.t]) continue; if (_ogClSegX(a, b, P[g.s], P[g.t])) c += 6; } }
        for (let f = 0; f < m; f++) { const g = EE[f]; if (g.s === v || g.t === v || !P[g.s] || !P[g.t]) continue; if (_ogClSegBox(P[g.s].x - P[v].x, P[g.s].y - P[v].y, P[g.t].x - P[v].x, P[g.t].y - P[v].y, items[v].w / 2 + pad, items[v].h / 2 + pad)) c += 10; }
        return c;
      }
      // Keep a drawing the reader knows: classes with a position in keep ([{x, y}] or null per class) stay exactly there, and
      // each new class (null) goes where it has the fewest problems, then the shortest links, round the classes it links to
      // (or beside the drawing if it links to none yet), on a free spot. A second round reconsiders each new class once all
      // are placed. For redrawing a model after a small edit without moving what the reader has seen. Positions out.
      function _ogPlaceNew(keep, items, edges) {
        const n = items.length, P = Array.from({ length: n }, (_, v) => (keep && keep[v] && isFinite(keep[v].x) && isFinite(keep[v].y) ? { x: keep[v].x, y: keep[v].y } : null));
        const fresh = []; for (let v = 0; v < n; v++) if (!P[v]) fresh.push(v);
        if (!fresh.length) return P;
        const EE = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] })), inc = _ogClIncidence(n, EE), N = items.map((d) => ({ w: d.w + 16, h: d.h + 12 }));
        const nbr = (v) => inc[v].map((k) => (EE[k].s === v ? EE[k].t : EE[k].s)).filter((u) => P[u]);
        const free = (v, p) => { _ogWorkN[2] += n; for (let u = 0; u < n; u++) if (u !== v && P[u] && Math.abs(P[u].x - p.x) < (N[u].w + N[v].w) / 2 + 14 && Math.abs(P[u].y - p.y) < (N[u].h + N[v].h) / 2 + 14) return false; return true; };
        const beside = (v) => { let x2 = -1e18, y1 = 1e18, y2 = -1e18, any = false; P.forEach((p, u) => { if (!p) return; any = true; x2 = Math.max(x2, p.x + N[u].w / 2); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); }); return any ? { x: x2 + N[v].w, y: (y1 + y2) / 2 } : { x: 0, y: 0 }; };
        const place = (v) => { const nb = nbr(v); let c;
          if (nb.length) { c = { x: 0, y: 0 }; nb.forEach((u) => { c.x += P[u].x / nb.length; c.y += P[u].y / nb.length; }); } else c = beside(v);
          let best = null;
          for (const r of [0, 70, 100, 140, 190, 250, 320, 400, 500, 620, 760, 920]) for (let k = 0; k < (r ? 24 : 1); k++) {
            const p = { x: c.x + r * Math.cos(k * Math.PI / 12), y: c.y + r * 0.7 * Math.sin(k * Math.PI / 12) }; if (!free(v, p)) continue;
            P[v] = p; let len = 0; nb.forEach((u) => (len += Math.hypot(P[u].x - p.x, P[u].y - p.y)));
            const sc = _ogVCost(P, items, EE, inc, v, 9) * 1e4 + len; P[v] = null; if (!best || sc < best.sc) best = { sc, p }; }
          P[v] = best ? best.p : c; };
        // Bursts (a graph browser expanding a class): new classes whose one placed neighbour is the same class go on an arc round
        // it, in its most open direction, side by side (subclasses together), on one ring or two staggered rings, at the
        // length the layouts give a link with its name. Placed one at a time instead, they fill whatever gaps the ring search
        // finds first and their links cross each other.
        const fanned = new Set();
        if (!_OG_TUNE.noFan) {
          const burst = new Map(), labTo = new Map(), subTo = new Set();
          edges.forEach((e) => { if (e[0] === e[1]) return; for (const [v, u] of [[e[0], e[1]], [e[1], e[0]]]) { if (P[v] || !P[u]) continue; labTo.set(v, Math.max(labTo.get(v) || 0, e[3] || 0)); if (e[2] === 2) subTo.add(v); } });
          for (const v of fresh) { const nb = [...new Set(nbr(v))]; if (nb.length === 1) { const a = nb[0]; if (!burst.has(a)) burst.set(a, []); burst.get(a).push(v); } }
          for (const [a, B] of burst) {
            if (B.length < 2) continue;
            B.sort((x, y) => subTo.has(y) - subTo.has(x) || x - y);
            const A = P[a], size = Math.max(...B.map((v) => Math.max(N[v].w, N[v].h))), s0 = size + 14;
            const R0 = Math.max(...B.map((v) => (N[a].w + N[v].w) / 2 + (labTo.get(v) || 0) + 24), (Math.max(N[a].w, N[a].h) + size) / 2 + 30);
            const blocked = (R) => { const iv = []; _ogWorkN[2] += n;
              for (let u = 0; u < n; u++) { if (u === a || !P[u]) continue; const d = Math.hypot(P[u].x - A.x, P[u].y - A.y); if (d < 1e-6) continue;
                const th = Math.atan2(P[u].y - A.y, P[u].x - A.x), near = d < R + 2 * s0;
                const h = near ? Math.asin(Math.min(1, (Math.max(N[u].w, N[u].h) / 2 + s0 / 2 + 14) / Math.max(d, 1))) : 0;
                const link = nbr(a).includes(u) ? Math.asin(Math.min(1, (s0 / 2 + 9) / R)) : 0; const w = Math.max(h, link); if (w > 0) iv.push([th - w, th + w]); }
              return iv; };
            const largestGap = (iv) => { if (!iv.length) return { mid: 0, len: 2 * Math.PI };
              const pts = iv.map(([x, y]) => [((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), y - x]).sort((p, q) => p[0] - q[0]);
              const cov = []; for (const [st, len] of pts) { const en = st + len; if (cov.length && st <= cov[cov.length - 1][1]) cov[cov.length - 1][1] = Math.max(cov[cov.length - 1][1], en); else cov.push([st, en]); }
              if (cov[cov.length - 1][1] - 2 * Math.PI >= cov[0][0]) return { mid: 0, len: 0 };
              let best = { mid: 0, len: -1 }; for (let i = 0; i < cov.length; i++) { const st = cov[i][1], en = i + 1 < cov.length ? cov[i + 1][0] : cov[0][0] + 2 * Math.PI; if (en - st > best.len) best = { mid: (st + en) / 2, len: en - st }; }
              return best; };
            // every arc (four radii, the three widest gaps, one ring or two) and the one-at-a-time placement are scored the
            // same way (problems first, then link length); the cheapest wins
            // a link name sits at the middle of its link: one covering a class or another new name counts 8, as in the routing
            const costOf = () => { let c = 0; const nb = B.map((v) => ({ x: (P[v].x + A.x) / 2, y: (P[v].y + A.y) / 2, w: labTo.get(v) || 0 }));
              for (let i = 0; i < B.length; i++) { const v = B[i]; c += _ogVCost(P, items, EE, inc, v, 9) * 1e4 + Math.hypot(P[v].x - A.x, P[v].y - A.y); const q = nb[i]; if (!q.w) continue;
                for (let u = 0; u < n; u++) if (P[u] && Math.abs(P[u].x - q.x) < (items[u].w + q.w) / 2 + 2 && Math.abs(P[u].y - q.y) < items[u].h / 2 + 9) c += 8e4;
                for (let j = i + 1; j < B.length; j++) if (nb[j].w && Math.abs(nb[j].x - q.x) < (q.w + nb[j].w) / 2 + 2 && Math.abs(nb[j].y - q.y) < 16) c += 8e4; }
              return c; };
            let best = null;
            for (const R of [R0, R0 * 1.35, R0 * 1.8, R0 * 2.4]) {
              const iv = blocked(R); const gaps = [];
              { const g0 = largestGap(iv); if (g0.len > 0) gaps.push(g0); }
              for (const sh of [-1, 1]) { const g0 = gaps[0]; if (!g0 || g0.len < Math.PI / 2) continue; gaps.push({ mid: g0.mid + sh * g0.len / 4, len: g0.len / 2 }); }
              for (const g of gaps) for (const rings of [1, 2]) {
                const per = Math.ceil(B.length / rings), step = Math.min(1.5 * s0 / R, g.len / Math.max(per, 1)); if (step * R < s0 * (rings === 1 ? 1 : 0.6)) continue;
                const spots = B.map((v, i) => { const ring = rings === 1 ? 0 : i % 2, j = rings === 1 ? i : i >> 1, cnt = rings === 1 ? B.length : (ring ? B.length >> 1 : per);
                  const th = g.mid + (j - (cnt - 1) / 2) * step, rr = R + ring * s0 * 0.9; return { x: A.x + rr * Math.cos(th), y: A.y + rr * Math.sin(th) }; });
                const ok = spots.every((p, i) => { const v = B[i]; if (!free(v, p)) return false; P[v] = p; return true; });
                if (ok) { const c = costOf(); if (!best || c < best.c) best = { c, spots }; }
                B.forEach((v) => (P[v] = null));
              }
            }
            if (!best) continue;
            for (const v of B) place(v); const one = costOf(), oneAt = B.map((v) => P[v]); B.forEach((v) => (P[v] = null));
            if (one <= best.c) { B.forEach((v, i) => (P[v] = oneAt[i])); } else B.forEach((v, i) => (P[v] = best.spots[i]));
            B.forEach((v) => fanned.add(v));
          }
        }
        // the new class with the most placed neighbours goes first
        const todo = new Set(fresh.filter((v) => !fanned.has(v)));
        while (todo.size) { let pick = -1, most = -1; for (const v of todo) { const c = nbr(v).length; if (c > most) { most = c; pick = v; } } todo.delete(pick); place(pick); }
        for (const v of fresh) { if (fanned.has(v)) continue; P[v] = null; place(v); }
        if (_ogTr) _ogTr.snap("place", P);
        return P;
      }
      // Relation classes (a relationship modelled as a class, as with reification or an association class): a box with
      // between: [subject, object] moves onto the line between those two classes, as near its middle as there is room, when that
      // costs it at most one crossing more than where it is (a link through a box counts 10, a crossing 6). Measured on the 15
      // development graphs with every third relationship made a class: relation classes bent by more than 45 degrees 100 -> 66
      // of 225, with fewer crossed links and links through classes in total. Positions in, new positions out.
      function _ogInline(pos, items, edges) {
        const n = pos.length, P = pos.map((p) => ({ x: p.x, y: p.y })), EE = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] })), m = EE.length;
        const R = []; items.forEach((d, v) => { const b = d && d.between; if (b && b.length === 2 && b[0] !== b[1] && b.every((u) => u >= 0 && u < n && u !== v)) R.push(v); });
        if (!R.length || n > 1500) return P;
        const inc = _ogClIncidence(n, EE), pad = 9;
        const cost = (v) => _ogVCost(P, items, EE, inc, v, pad);
        const clash = (v) => { _ogWorkN[2] += n; for (let u = 0; u < n; u++) if (u !== v && Math.abs(P[u].x - P[v].x) < (items[u].w + items[v].w) / 2 + 10 && Math.abs(P[u].y - P[v].y) < (items[u].h + items[v].h) / 2 + 10) return true; return false; };
        // how far a point lies off the line between the two classes, as a share of their distance
        const off = (v, p) => { const [a, b] = items[v].between, A = P[a], B = P[b], L = Math.hypot(B.x - A.x, B.y - A.y) || 1; return Math.abs((B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x)) / L / L; };
        let moved = 0;
        for (let pass = 0; pass < 2; pass++) for (const v of R) {
          const [a, b] = items[v].between, A = P[a], B = P[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
          const old = P[v], f0 = off(v, old); if (f0 < 0.05) continue;
          const c0 = cost(v); let best = null;
          for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) for (const d of [0, 12, -12, 24, -24, 40, -40]) {
            const p = { x: A.x + dx * t + nx * d, y: A.y + dy * t + ny * d }; if (off(v, p) >= f0 * 0.7) continue;
            P[v] = p; if (!clash(v)) { const c1 = cost(v); if (c1 <= c0 + 6) { const sc = c1 * 100 + off(v, p) * 50 + Math.abs(t - 0.5); if (!best || sc < best.sc) best = { sc, p }; } }
            P[v] = old; }
          if (best) { P[v] = best.p; moved++; }
        }
        if (_ogTr && moved) _ogTr.snap("inline", P);
        return P;
      }
      // Two one-link classes of the same class trade places when that leaves fewer problems: a link through a box (with a
      // 9 px margin, as the drawing is measured) counts 10, a crossing 6. A long name beside a link that passes close by is
      // the usual case: the shorter box fits where the longer one was in the way. Positions in, new positions out.
      // down [[subclass, superclass]] (a top-down drawing): no move may leave a subclass less than 20 px below its superclass.
      function _ogLeafSwap(pos, items, edges, down) {
        const n = pos.length, P = pos.map((p) => ({ x: p.x, y: p.y })), EE = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] })), m = EE.length;
        if (!m || n > 1500) return P;
        const dn = down && down.length ? Array.from({ length: n }, () => []) : null;
        if (dn) down.forEach(([c, q]) => { if (c !== q) { dn[c].push([c, q]); dn[q].push([c, q]); } });
        const level = (v) => !dn || dn[v].every(([c, q]) => P[c].y >= P[q].y + 20);
        const leafOf = _ogClLeaves(n, EE), kids = new Map(), inc = _ogClIncidence(n, EE), pad = 9;
        leafOf.forEach((p, v) => { if (p >= 0) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(v); } });
        // problems that involve class v: its links (crossings, through boxes) and links through its box
        const cost = (v) => _ogVCost(P, items, EE, inc, v, pad);
        let swaps = 0;
        kids.forEach((ks) => {
          if (ks.length < 2 || ks.length > 40) return;
          for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
            const a = ks[i], b = ks[j], before = cost(a) + cost(b); if (!before) continue;
            const pa = P[a]; P[a] = P[b]; P[b] = pa;
            const after = cost(a) + cost(b);
            // the two classes must not overlap anything at their new places
            const clash = [a, b].some((v) => { for (let u = 0; u < n; u++) if (u !== v && Math.abs(P[u].x - P[v].x) < (items[u].w + items[v].w) / 2 + 4 && Math.abs(P[u].y - P[v].y) < (items[u].h + items[v].h) / 2 + 4) return true; return false; });
            if (clash || after >= before - 0.5 || !level(a) || !level(b)) { P[b] = P[a]; P[a] = pa; } else swaps++;
          }
        });
        if (_ogTr && swaps) _ogTr.snap("swap", P);
        let moved = 0;
        const t0 = _ogNow(), late = () => _ogNow() - t0 > 120; // these passes stop after 120 ms of the work clock
        const overlaps = (v) => { _ogWorkN[2] += n; for (let u = 0; u < n; u++) if (u !== v && Math.abs(P[u].x - P[v].x) < (items[u].w + items[v].w) / 2 + 6 && Math.abs(P[u].y - P[v].y) < (items[u].h + items[v].h) / 2 + 6) return true; return false; };
        // "Don't fence me in": a one-link class whose link still crosses another link or runs through a class looks for the
        // most open spot round its neighbor (out to 4 link lengths, 48 directions): problems first (a crossing 6, a link through a
        // class 10, as in the link routing), then the most room
        // around it (clearance to the nearest class or link, up to 120 px), then the shorter link. Taken only if its problems
        // get fewer.
        if (!_OG_TUNE.noFence) {
          const L0 = 170, segs = EE;
          const probs = (v, c) => { const p = leafOf[v]; let x = 0; _ogWorkN[0] += m; _ogWorkN[1] += n + m;
            for (const g of segs) { if (g.s === v || g.t === v) continue;
              if (g.s !== p && g.t !== p && _ogClSegX(P[p], c, P[g.s], P[g.t])) x += 6;
              if (_ogClSegBox(P[g.s].x - c.x, P[g.s].y - c.y, P[g.t].x - c.x, P[g.t].y - c.y, items[v].w / 2 + pad, items[v].h / 2 + pad)) x += 10; }
            for (let u = 0; u < n; u++) if (u !== v && u !== p && _ogClSegBox(P[p].x - P[u].x, P[p].y - P[u].y, c.x - P[u].x, c.y - P[u].y, items[u].w / 2 + pad, items[u].h / 2 + pad)) x += 10;
            return x; };
          const room = (v, c) => { let d = _OG_TUNE.fenceRoom || 120; _ogWorkN[1] += n + m;
            for (let u = 0; u < n; u++) if (u !== v) { const gx = Math.abs(P[u].x - c.x) - (items[u].w + items[v].w) / 2, gy = Math.abs(P[u].y - c.y) - (items[u].h + items[v].h) / 2; d = Math.min(d, Math.max(gx, gy)); }
            for (const g of segs) { if (g.s === v || g.t === v) continue; d = Math.min(d, _ogClDPS(c, P[g.s], P[g.t]) - Math.max(items[v].w, items[v].h) / 2); }
            return d; };
          for (let v = 0; v < n; v++) {
            const p = leafOf[v]; if (p < 0) continue; if (late()) break; const now = probs(v, P[v]); if (!now) continue;
            let best = null; const old = P[v];
            for (let a = 0; a < 48; a++) { const th = a * Math.PI / 24, ux = Math.cos(th), uy = Math.sin(th) * 0.75;
              const r0 = Math.min(((items[p].w + items[v].w) / 2 + 40) / Math.max(Math.abs(ux), 1e-6), ((items[p].h + items[v].h) / 2 + 40) / Math.max(Math.abs(uy), 1e-6));
              for (let r = r0; r < r0 + 3 * L0; r += 30) { const c = { x: P[p].x + ux * r, y: P[p].y + uy * r }; P[v] = c;
                const free = !overlaps(v) && level(v); P[v] = old; if (!free) continue;
                const x = probs(v, c); if (x >= now) continue; const sc = x * 200 - room(v, c) + 0.2 * r;
                if (!best || sc < best.sc) best = { sc, c }; } }
            if (best) { P[v] = best.c; moved++; }
          }
        }
        if (_ogTr && moved) _ogTr.snap("fence", P);
        if (_OG_TUNE.noNudge) return P;
        // Then a class that a link runs through (or within the margin of) is pushed off the line, to the side it is on, just far
        // enough to clear it (or twice that); or, when one end of the link is a one-link class, that end turns round its neighbor
        // by 8 to 30 degrees. Kept only if the problems involving the moved class get fewer and it overlaps nothing.
        const tryMove = (v, x, y) => { const o = P[v], before = cost(v); P[v] = { x, y }; if (!overlaps(v) && level(v) && cost(v) < before - 0.5) return true; P[v] = o; return false; };
        for (let pass = 0; pass < 3; pass++) {
          let any = false;
          for (let k = 0; k < m && !late(); k++) {
            const e = EE[k]; _ogWorkN[1] += n;
            for (let u = 0; u < n; u++) {
              if (u === e.s || u === e.t) continue; const a = P[e.s], b = P[e.t], c = P[u];
              if (!_ogClSegBox(a.x - c.x, a.y - c.y, b.x - c.x, b.y - c.y, items[u].w / 2 + pad, items[u].h / 2 + pad)) continue;
              const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, d = (c.x - a.x) * nx + (c.y - a.y) * ny, sg = d >= 0 ? 1 : -1;
              const need = Math.abs(nx) * items[u].w / 2 + Math.abs(ny) * items[u].h / 2 + pad + 2 - Math.abs(d);
              let done = false;
              for (const f of [1, 2]) if (!done && tryMove(u, c.x + sg * nx * need * f, c.y + sg * ny * need * f)) done = true;
              for (const end of [e.s, e.t]) { if (done || leafOf[end] < 0) continue; const h = P[leafOf[end]], q = P[end], r = Math.hypot(q.x - h.x, q.y - h.y), a0 = Math.atan2(q.y - h.y, q.x - h.x);
                for (const da of [8, -8, 15, -15, 30, -30]) { const t = a0 + da * Math.PI / 180; if (tryMove(end, h.x + r * Math.cos(t), h.y + r * Math.sin(t))) { done = true; break; } } }
              if (done) { moved++; any = true; }
            }
          }
          if (!any) break;
        }
        if (_ogTr && moved) _ogTr.snap("nudge", P);
        return P;
      }
      // "Pull in": a part that hangs off the rest by one link (a one-link class, a chain, a small tree) and sprawls toward
      // the edge of the drawing turns round the class it hangs from and/or draws in toward it, into open space, when that
      // leaves no more problems (crossing 6, link through a class 10, measured on the part's links and on links through its
      // boxes) and either shrinks the drawing's box or, with the box unchanged, makes the part's links much shorter. Parts
      // on the edge go first; at most `ms` of the work clock. Positions in, new positions out.
      const _OG_PULL = { ms: 100, maxPart: 0.4, gain: 0.01, shorter: 0.25, room: 14, pad: 9, minGap: 70, groupRoom: 40, stretch: 150, groupGain: 0.1 };
      function _ogPullIn(pos, items, edges, opt) {
        const o = { ..._OG_PULL, ...(opt || {}) }, n = pos.length, P = pos.map((p) => ({ x: p.x, y: p.y }));
        const EE = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] })), m = EE.length;
        if (n < 4 || !m || n > 1500) return P;
        const inc = _ogClIncidence(n, EE), pad = o.pad, t0 = _ogNow();
        // parts hanging by one link: strip one-link classes until none is left; each stripped class hangs from the
        // neighbor still there when it went, and a part is a stripped class with everything hanging below it
        const deg = inc.map((l) => l.length), gone = new Array(n).fill(false), up = new Array(n).fill(-1), q = [];
        for (let v = 0; v < n; v++) if (deg[v] === 1) q.push(v);
        let left = n;
        while (q.length && left > 1) { const v = q.shift(); if (gone[v] || deg[v] !== 1) continue; gone[v] = true; left--;
          for (const k of inc[v]) { const u = EE[k].s === v ? EE[k].t : EE[k].s; if (!gone[u]) { up[v] = u; if (--deg[u] === 1) q.push(u); } } }
        const kids = Array.from({ length: n }, () => []); for (let v = 0; v < n; v++) if (gone[v] && up[v] >= 0) kids[up[v]].push(v);
        const below = (v) => { const S = [v]; for (let i = 0; i < S.length; i++) S.push(...kids[S[i]]); return S; };
        // every stripped class with what hangs below it is a part (a whole hanging tree, and each of its branches)
        const parts = []; for (let v = 0; v < n; v++) if (gone[v] && up[v] >= 0) { const S = below(v); if (S.length <= o.maxPart * n) parts.push({ root: v, hang: up[v], S }); }
        if (!parts.length) return P;
        const box = () => { let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18; for (let u = 0; u < n; u++) { const p = P[u], w = items[u].w / 2, h = items[u].h / 2; if (p.x - w < x1) x1 = p.x - w; if (p.x + w > x2) x2 = p.x + w; if (p.y - h < y1) y1 = p.y - h; if (p.y + h > y2) y2 = p.y + h; } return { x1, y1, x2, y2, a: (x2 - x1) * (y2 - y1) }; };
        // problems involving the part (its links against all links and boxes, other links through its boxes) and its link length
        const cost = (S, inS) => { let c = 0, len = 0; const ek = new Set(); for (const v of S) for (const k of inc[v]) ek.add(k); _ogWorkN[0] += ek.size * m; _ogWorkN[1] += ek.size * n + m * S.length;
          for (const k of ek) { const e = EE[k], a = P[e.s], b = P[e.t]; len += Math.hypot(b.x - a.x, b.y - a.y);
            for (let u = 0; u < n; u++) if (u !== e.s && u !== e.t && _ogClSegBox(a.x - P[u].x, a.y - P[u].y, b.x - P[u].x, b.y - P[u].y, items[u].w / 2 + pad, items[u].h / 2 + pad)) c += 10;
            for (let f = 0; f < m; f++) { if (ek.has(f) && f <= k) continue; const g = EE[f]; if (g.s === e.s || g.s === e.t || g.t === e.s || g.t === e.t) continue; if (_ogClSegX(a, b, P[g.s], P[g.t])) c += 6; } }
          for (let f = 0; f < m; f++) { if (ek.has(f)) continue; const g = EE[f]; for (const v of S) if (_ogClSegBox(P[g.s].x - P[v].x, P[g.s].y - P[v].y, P[g.t].x - P[v].x, P[g.t].y - P[v].y, items[v].w / 2 + pad, items[v].h / 2 + pad)) c += 10; }
          return { c, len }; };
        // the part's boxes must keep `room` px from every other box (and from each other when drawn in)
        const clash = (S, inS, gap, rigid) => { _ogWorkN[2] += S.length * n; for (const v of S) for (let u = 0; u < n; u++) { if (u === v || (inS[u] && (rigid || u < v))) continue; if (Math.abs(P[u].x - P[v].x) < (items[u].w + items[v].w) / 2 + gap && Math.abs(P[u].y - P[v].y) < (items[u].h + items[v].h) / 2 + gap) return true; } return false; };
        const edgeDist = (S, B) => { let d = 1e18; for (const v of S) { const p = P[v], w = items[v].w / 2, h = items[v].h / 2; d = Math.min(d, p.x - w - B.x1, B.x2 - p.x - w, p.y - h - B.y1, B.y2 - p.y - h); } return d; };
        // a link drawn in keeps at least minGap px between its two boxes (or what it had), so its name still fits
        const gap = (e) => { const a = P[e.s], b = P[e.t], dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), L = Math.hypot(dx, dy) || 1;
          const inA = Math.min(dx ? items[e.s].w / 2 * L / dx : 1e9, dy ? items[e.s].h / 2 * L / dy : 1e9), inB = Math.min(dx ? items[e.t].w / 2 * L / dx : 1e9, dy ? items[e.t].h / 2 * L / dy : 1e9); return L - inA - inB; };
        const gap0 = EE.map(gap), gapsOk = (S) => { for (const v of S) for (const k of inc[v]) if (gap(EE[k]) < Math.min(gap0[k], o.minGap)) return false; return true; };
        const angs = [20, -20, 40, -40, 60, -60, 90, -90, 120, -120, 150, -150, 180], scales = [1, 0.85, 0.7, 0.55];
        let moved = 0;
        for (let pass = 0; pass < 2; pass++) {
          let B = box(); parts.sort((a, b) => edgeDist(a.S, B) - edgeDist(b.S, B) || b.S.length - a.S.length);
          let any = false;
          for (const pt of parts) {
            if (_ogNow() - t0 > o.ms) break;
            const S = pt.S, inS = new Array(n).fill(false); S.forEach((v) => (inS[v] = true));
            B = box(); const c0 = cost(S, inS), old = S.map((v) => P[v]), h = P[pt.hang];
            // only a part that is wrong is moved: one in a problem, or one whose link is drawn out (more than stretch px between
            // the two boxes). A part that is fine where it is stays there, even if moving it would make the drawing a little
            // smaller ("it's not broken; don't fix it").
            if (o.stretch && !c0.c) { const k = inc[pt.root].find((k) => EE[k].s === pt.hang || EE[k].t === pt.hang); if (k == null || gap(EE[k]) <= o.stretch) continue; }
            let best = null;
            for (const sc of scales) for (const da of [0, ...angs]) {
              if (sc === 1 && da === 0) continue; const t = da * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
              S.forEach((v, i) => { const dx = old[i].x - h.x, dy = old[i].y - h.y; P[v] = { x: h.x + sc * (dx * cs - dy * sn), y: h.y + sc * (dx * sn + dy * cs) }; });
              if (!clash(S, inS, o.room) && (sc === 1 || gapsOk(S))) { const c1 = cost(S, inS);
                if (c1.c <= c0.c) { const B1 = box(), gain = (B.a - B1.a) / B.a, short = 1 - c1.len / (c0.len || 1);
                  const ok = gain > o.gain || (gain > -1e-9 && short > o.shorter);
                  if (ok) { const sc2 = c1.c * 1e6 - gain * 1e4 - short * 100 + Math.abs(da) / 180; if (!best || sc2 < best.sc) best = { sc: sc2, at: S.map((v) => P[v]) }; } } }
              S.forEach((v, i) => (P[v] = old[i]));
            }
            if (best) { S.forEach((v, i) => (P[v] = best.at[i])); moved++; any = true; }
          }
          if (!any) break;
        }
        // groups (Louvain communities of 4 or more) slide straight toward the middle of the drawing, as a block, by the largest
        // step that keeps room round every box, no more problems and a smaller box: closes the empty bands between groups
        if (!o.noGroups && n >= 12) {
          const com = _ogClMergeSmall(_ogClLouvain(n, EE.map((e) => [e.s, e.t, 1])), EE.map((e) => [e.s, e.t, 1]), 4), G = new Map();
          com.forEach((c, v) => { if (!G.has(c)) G.set(c, []); G.get(c).push(v); });
          const groups = [...G.values()].filter((S) => S.length < n * 0.6);
          for (let pass = 0; pass < 3; pass++) {
            let any = false; const B = box(); groups.sort((a, b) => edgeDist(a, B) - edgeDist(b, B));
            for (const S of groups) {
              if (_ogNow() - t0 > o.ms * 2) break;
              const inS = new Array(n).fill(false); S.forEach((v) => (inS[v] = true));
              const B0 = box(), cx = (B0.x1 + B0.x2) / 2, cy = (B0.y1 + B0.y2) / 2; let gx = 0, gy = 0; S.forEach((v) => { gx += P[v].x; gy += P[v].y; }); gx /= S.length; gy /= S.length;
              const c0 = cost(S, inS), old = S.map((v) => P[v]), d0 = Math.hypot(gx - cx, gy - cy); let best = null;
              for (let k = 0; k < 16; k++) { const th = k * Math.PI / 8, ux = Math.cos(th), uy = Math.sin(th);
                if (ux * (cx - gx) + uy * (cy - gy) <= 0) continue; // only steps toward the middle
                for (const st of [640, 320, 160, 80, 40]) {
                  S.forEach((v, i) => (P[v] = { x: old[i].x + ux * st, y: old[i].y + uy * st }));
                  const inward = d0 - Math.hypot(gx + ux * st - cx, gy + uy * st - cy);
                  if (inward > 30 && !clash(S, inS, o.groupRoom, true)) { const B1 = box(), gain = (B0.a - B1.a) / B0.a;
                    // a slide must close a real gap: the drawing at least groupGain smaller (a group that sits fine stays)
                    if (gain >= o.groupGain) { const sc = gain * 1e4 + inward; if ((!best || sc > best.sc) && cost(S, inS).c <= c0.c) best = { sc, gain, at: S.map((v) => P[v]) }; } }
                  S.forEach((v, i) => (P[v] = old[i])); } }
              if (best) { S.forEach((v, i) => (P[v] = best.at[i])); moved++; any = true; }
            }
            if (!any) break;
          }
        }
        if (_ogTr && moved) _ogTr.snap("pull", P);
        return P;
      }
      // ── end of the clean-up ──
      // Apart: classes with no link, and small parts of the graph not linked to the rest, that sit inside or against the area
      // of the largest part move out to one side of it, each part as it was drawn, so that they neither crowd the main graph
      // nor look linked to it. A small part has at most a quarter of the largest part's classes and at most 12. Each side is
      // tried, the parts packed in rows along it (largest first); the side that leaves the smallest drawing wins. A move is kept
      // only when crossed links and links through classes do not rise, no box overlaps another and the drawing grows by at
      // most 10%. Only when the largest part has 6 classes or more and twice as many as any other part.
      function _ogApart(pos, items, edges) {
        const n = pos.length; if (n < 8 || n > 1500) return pos;
        const par = Array.from({ length: n }, (_, i) => i), root = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
        edges.forEach(([s, t]) => { if (s !== t) par[root(s)] = root(t); });
        const parts = new Map(); for (let i = 0; i < n; i++) { const r = root(i); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(i); }
        const C = [...parts.values()].sort((a, b) => b.length - a.length);
        if (C.length < 2 || C[0].length < 6 || C[0].length < 2 * C[1].length) return pos;
        const G = 40, lim = Math.min(12, Math.max(1, Math.floor(C[0].length / 4)));
        const box = (vs, P) => { let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
          for (const v of vs) { x1 = Math.min(x1, P[v].x - items[v].w / 2); x2 = Math.max(x2, P[v].x + items[v].w / 2); y1 = Math.min(y1, P[v].y - items[v].h / 2); y2 = Math.max(y2, P[v].y + items[v].h / 2); }
          return { x1, y1, x2, y2 }; };
        const M = box(C[0], pos), near = (b) => b.x1 < M.x2 + G && b.x2 > M.x1 - G && b.y1 < M.y2 + G && b.y2 > M.y1 - G;
        const units = C.slice(1).filter((c) => c.length <= lim).map((vs) => ({ vs, b: box(vs, pos) })).filter((u) => near(u.b));
        if (!units.length) return pos;
        units.sort((a, b) => b.vs.length - a.vs.length || (b.b.x2 - b.b.x1) - (a.b.x2 - a.b.x1) || a.vs[0] - b.vs[0]);
        const EE = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] })), Np = items.map((d) => ({ w: d.w + 6, h: d.h + 6 }));
        const all = Array.from({ length: n }, (_, i) => i), area = (P) => { const b = box(all, P); return (b.x2 - b.x1) * (b.y2 - b.y1); };
        const m0 = _ogPlacementMetrics(pos, Np, EE), A0 = area(pos), moving = new Set(units.flatMap((u) => u.vs)), still = all.filter((v) => !moving.has(v));
        let best = null;
        for (const side of ["below", "right", "above", "left"]) {
          const along = side === "below" || side === "above", span = Math.max(along ? M.x2 - M.x1 : M.y2 - M.y1, ...units.map((u) => (along ? u.b.x2 - u.b.x1 : u.b.y2 - u.b.y1)));
          const P = pos.map((p) => ({ x: p.x, y: p.y })); let a = 0, b = 0, row = 0; // a: along the side, b: depth of the current row, row: its height
          for (const u of units) {
            const w = along ? u.b.x2 - u.b.x1 : u.b.y2 - u.b.y1, h = along ? u.b.y2 - u.b.y1 : u.b.x2 - u.b.x1;
            if (a > 0 && a + w > span) { b += row + G / 2; a = 0; row = 0; }
            const x = side === "below" || side === "above" ? M.x1 + a : side === "right" ? M.x2 + G + b : M.x1 - G - b - h;
            const y = side === "below" ? M.y2 + G + b : side === "above" ? M.y1 - G - b - h : M.y1 + a;
            for (const v of u.vs) P[v] = { x: pos[v].x + x - u.b.x1, y: pos[v].y + y - u.b.y1 };
            a += w + G / 2; row = Math.max(row, h);
          }
          const hit = still.some((s) => [...moving].some((v) => Math.abs(P[s].x - P[v].x) < (items[s].w + items[v].w) / 2 + 6 && Math.abs(P[s].y - P[v].y) < (items[s].h + items[v].h) / 2 + 6));
          if (hit) continue;
          const m = _ogPlacementMetrics(P, Np, EE), A = area(P);
          if (m.cross > m0.cross || m.thru > m0.thru || A > A0 * 1.1) continue;
          if (!best || A < best.A) best = { P, A };
        }
        if (!best) return pos;
        if (_ogTr) _ogTr.snap("apart", best.P);
        return best.P;
      }
      // ── Link routing after a layout ──
      // The layouts place classes; this draws the links between them, on the final positions, without moving any class:
      //   1. parallel links: two or more links between the same two classes (a link and its reverse, or two relationships)
      //      become arcs spread evenly on both sides of the straight line, so none hides another and each name has room;
      //   2. self-links: a loop in the widest free arc of the class's border, sized to the arc, kept visible (_ogPlaceLoops);
      //   3. bends: a link that still runs through a class (or, if that pays off, crosses another) gets one or two bends that
      //      take it round the obstacle, kept only when the drawing gets better counting the extra length;
      //   4. ports: at a class with three or more links, link ends that would meet the box closer than portGap px apart are
      //      spread along the side of the box they reach, in the same order, so each link meets the box at its own point;
      //   5. names: each link's name is placed on its path where it covers no class, no other name and as few links as can be.
      // A route is { bends: [{t, d}], ports: [start, end] offsets from the class centers or null, loop, label }. A bend lies at
      // fraction t along the line between the two centers and d px to its left (d < 0: right); the path is a Catmull-Rom curve
      // from the start through the bends to the end (_ogRoutePoly). Same input, same routes: the time limit is on the work clock.
      // items [{w, h}] as drawn, edges [[s, t, kind, nameWidth?]] -> { routes (one per edge), stats }.
      const _OG_ROUTE = { sep: 24, pad: 9, samples: 8, bends: true, crossBends: true, ports: 3, portGap: 10, loopReach: 25, loopAim: 1, loopTilt: 55, loopSplay: 12, loopMouth: 16, loopBulge: 0, loopNear: 12, loopSearch: 'local', loopRound: 0, loopSmall: 0.7, loopClean: 1.5, labels: true, labelH: 14, labelSide: true, labelRotate: false, labelArrow: 12, labelTries: 99, settle: true, straight: false, arcs: true, budgetMs: 250, W: { thru: 10, cross: 6, sharp: 3, len: 5, bend: 1.5, turn: 3, out: 1, near: 3, aim: 0.05 } };
      // A class's border as one closed path of length 2(w + h) times two, walked clockwise from the middle of the top side; s is
      // the distance along it. _ogRimParam: the s of a point (x, y) from the class center (ray: the point where the line from the
      // center through (x, y) meets the border). _ogLoopAt: a self-link's loop standing on the border at s: the two ends (ports,
      // u px either side of s along the border, round corners) and the two points of the loop's outer edge, `reach` px out. Each
      // leg stands out along the line from the class center through its end (loopAim 1; 0 = straight out from the border), kept
      // within loopTilt degrees of straight out so a loop on the long side of a flat class still stands clear of it, and the two
      // legs are at least 2 x loopSplay degrees apart, so the arrowhead where the loop comes back points at the center (give or
      // take loopSplay) and the loop is never a thin sliver.
      function _ogRimParam(hw, hh, x, y, ray) {
        if (ray) { const k = Math.max(Math.abs(x) / hw, Math.abs(y) / hh) || 1; x /= k; y /= k; }
        const per = 4 * (hw + hh);
        if (Math.abs(x) * hh >= Math.abs(y) * hw) return x > 0 ? hw + (y + hh) : hw + 2 * hh + 2 * hw + (hh - y);
        return y > 0 ? hw + 2 * hh + (hw - x) : (x >= 0 ? x : per + x);
      }
      function _ogRimAt(hw, hh, s) {
        const per = 4 * (hw + hh); s = ((s % per) + per) % per;
        if (s < hw) return { x: s, y: -hh, nx: 0, ny: -1 };
        if ((s -= hw) < 2 * hh) return { x: hw, y: -hh + s, nx: 1, ny: 0 };
        if ((s -= 2 * hh) < 2 * hw) return { x: hw - s, y: hh, nx: 0, ny: 1 };
        if ((s -= 2 * hw) < 2 * hh) return { x: -hw, y: hh - s, nx: -1, ny: 0 };
        return { x: -hw + (s - 2 * hh), y: -hh, nx: 0, ny: -1 };
      }
      // sh: the shape {r: reach factor, a0/a1: aim factor of each leg (so a loop may lean one way), w: px added to the mouth,
      // b: bulge (fraction of reach) that makes the loop rounder, l0/l1: the directions (absolute angles) the links beside the
      // loop leave in; the legs stay between them}. Returns the two ports, the two points of the loop's outer edge and how far
      // (degrees) the legs point from straight away from the class center.
      function _ogLoopAt(hw, hh, s, u, reach, o, sh) {
        sh = sh || {}; reach *= sh.r == null ? 1 : sh.r; u += sh.w || 0;
        const a = _ogRimAt(hw, hh, s - u), c = _ogRimAt(hw, hh, s), b = _ogRimAt(hw, hh, s + u); // the middle one counts as much as the ends: on a short side the ends lie on the sides above and below
        let nx = a.nx + c.nx + b.nx, ny = a.ny + c.ny + b.ny; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
        const na = Math.atan2(ny, nx), TAU = 2 * Math.PI, rad = Math.PI / 180;
        const aim = o && o.loopAim != null ? o.loopAim : 1, tilt = (o && o.loopTilt != null ? o.loopTilt : 55) * rad, splay = (o && o.loopSplay != null ? o.loopSplay : 12) * rad, bulge = ((o && o.loopBulge) || 0) + (sh.b || 0);
        const turn = (p, f) => { let d = Math.atan2(p.y, p.x) - na; d -= TAU * Math.round(d / TAU); return Math.max(-tilt, Math.min(tilt, aim * f * d)); }; // how far a leg leans from straight out, toward the center line
        let t0 = na + turn(a, sh.a0 == null ? 1 : sh.a0), t1 = na + turn(b, sh.a1 == null ? 1 : sh.a1), lim = false;
        // l0, l1: the directions the links beside the loop leave in (absolute angles): its legs stay between them, so it does not cross them
        const rel = (x) => { x -= na; return x - TAU * Math.round(x / TAU); };
        if (sh.l0 != null && Math.abs(rel(sh.l0)) < 2.1) { lim = true; if (na + rel(sh.l0) > t0) t0 = na + rel(sh.l0); }
        if (sh.l1 != null && Math.abs(rel(sh.l1)) < 2.1) { lim = true; if (na + rel(sh.l1) < t1) t1 = na + rel(sh.l1); }
        if (t1 - t0 < 2 * splay) { const m = (t0 + t1) / 2, hf = lim ? Math.max(0.03, Math.min(splay, (t1 - t0) / 2)) : splay; t0 = m - hf; t1 = m + hf; }
        const leg = (p, t, side) => { const k = reach / Math.max(0.55, Math.cos(t - na)), w = reach * bulge * side; return { x: p.x + Math.cos(t) * k + Math.sin(t) * w, y: p.y + Math.sin(t) * k - Math.cos(t) * w }; }; // `reach` px clear of the border; the bulge pushes the point out to its side
        const off = (p, t) => Math.abs(((t - Math.atan2(p.y, p.x)) % TAU + 1.5 * TAU) % TAU - TAU / 2); // how far a leg points from straight away from the center, in radians
        return { ports: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }], loop: [leg(a, t0, 1), leg(b, t1, -1)], aimOff: Math.max(off(a, t0), off(b, t1)) / rad };
      }
      // ── Self-links ──
      // A loop is placed last, when every other link is final, by a closed form: the class's border is a circle of length `per`;
      // every link end on it (and every loop placed before, as an interval) is a point; the widest free arc between two of them
      // takes the loop, in its middle, sized to the arc: a small round loop in a wide arc, a narrow taller one in a tight arc.
      // That is three candidates, each judged once (judge), not a search along the border. Only when none is clean does a coarse
      // search along the border run (loopSearch), and only when no arc is wide enough does the guard's ladder run: nest round
      // the class's earlier loops, open an arc by sliding the neighboring link ends along the border (_ogLoopRoom), squeeze into
      // the widest arc, and last stand where the fewest ends lie under the mouth. Every candidate is judged for visibility:
      //   visible = the loop stands at least `seen` px out of its class, touches no other class (2 px), has its ports at least
      //   `endApart` px from another link's end and `loopApart` px from another loop's port, with a mouth of at least `mouth` px,
      //   does not cross another loop of its class (nested loops are fine), its tip is `tipApart` px from theirs, and its
      //   arrowhead points within `aim` degrees of the class center.
      // The least-violating candidate wins when none is visible; stats.loopsBad counts those (none in the checks' fixtures).
      const _OG_LOOP = { seen: 12, tipApart: 8, endApart: 2, loopApart: 3, mouth: 4, aim: 55, uMin: 5, edge: 4, minEnd: 3, nestU: 6, nestReach: 11 };
      // Where a link end meets class v's border, as a distance along it (the port when it has one, else where the line toward
      // the end's first bend or the other class meets it)
      function _ogLoopEnd(P, N, E, R, v, k, which) {
        const e = E[k], hw = N[v].w / 2, hh = N[v].h / 2, pt = R[k].ports && R[k].ports[which];
        if (pt) return _ogRimParam(hw, hh, pt.x, pt.y);
        const pts = _ogRoutePts(P[e.s], P[e.t], R[k].bends), to = which === 0 ? (pts[0] || P[e.t]) : (pts[pts.length - 1] || P[e.s]);
        return _ogRimParam(hw, hh, to.x - P[v].x, to.y - P[v].y, true);
      }
      // The direction a path ends in against the direction to the class center, in degrees (0: the arrowhead points at the center)
      function _ogLoopAim(pl, c) {
        const A = pl[pl.length - 1], B = pl[pl.length - 2], tx = A.x - B.x, ty = A.y - B.y, ax = c.x - A.x, ay = c.y - A.y;
        return Math.acos(Math.max(-1, Math.min(1, (tx * ax + ty * ay) / ((Math.hypot(tx, ty) * Math.hypot(ax, ay)) || 1)))) * 180 / Math.PI;
      }
      function _ogPlaceLoops(C) {
        const { P, N, E, R, PL, BB, o, n, m, stats, costOf } = C, W = o.W, K = _OG_LOOP, NEED = 2 * (K.uMin + K.edge), ACC = 1;
        const loopsOf = new Map(), at = Array.from({ length: n }, () => []);
        E.forEach((e, k) => { if (e.s === e.t) { if (!loopsOf.has(e.s)) loopsOf.set(e.s, []); loopsOf.get(e.s).push(k); } else { at[e.s].push([k, 0]); at[e.t].push([k, 1]); } });
        for (const [v, ks] of loopsOf) {
          const hw = N[v].w / 2, hh = N[v].h / 2, per = 4 * (hw + hh), cc = P[v], LR = Math.max(o.loopReach, K.seen + 2), uMax = Math.max(8, Math.min(o.loopMouth, 0.6 * Math.min(hw, hh)));
          const cd = (a, b) => { const d = Math.abs(a - b) % per; return Math.min(d, per - d); }; // distance along the border
          const items = at[v].map(([k, which]) => ({ s: _ogLoopEnd(P, N, E, R, v, k, which), h: 0, k, which })); // the link ends (h 0) ...
          const blocks = []; // ... and the loops placed so far: { s, h: half the outer mouth, ls: [{ k, u, reach, sh, tip }] }; loops nested in one another share a block
          const out = (p) => Math.hypot(Math.max(Math.abs(p.x - cc.x) - hw, 0), Math.max(Math.abs(p.y - cc.y) - hh, 0));
          // only what lies near the class can touch a loop: the classes and the links (loops placed so far included) in its reach
          const rg = LR * 1.1 + 3 * K.nestReach + o.pad + o.loopNear + 6, x1 = cc.x - hw - rg, x2 = cc.x + hw + rg, y1 = cc.y - hh - rg, y2 = cc.y + hh + rg, nearN = [], nearM = []; _ogWorkN[2] += n + m;
          for (let w = 0; w < n; w++) if (w !== v && Math.abs(P[w].x - cc.x) < N[w].w / 2 + hw + rg && Math.abs(P[w].y - cc.y) < N[w].h / 2 + hh + rg) nearN.push(w);
          for (let f = 0; f < m; f++) { const b = BB[f]; if ((E[f].s !== E[f].t || R[f].loop) && b.x2 >= x1 && b.x1 <= x2 && b.y2 >= y1 && b.y1 <= y2) nearM.push(f); }
          const gaps = () => { const it = items.concat(blocks).sort((a, b) => a.s - b.s), g = []; // the free arcs between neighbors, widest first
            if (!it.length) { for (let j = 0; j < 8; j++) g.push({ c: (per * j) / 8, w: per }); return g; }
            for (let i = 0; i < it.length; i++) { const a = it[i], b = it[(i + 1) % it.length], w = (i + 1 < it.length ? b.s : b.s + per) - b.h - (a.s + a.h); g.push({ c: a.s + a.h + w / 2, w, a, b }); }
            return g.sort((a, b) => b.w - a.w || a.c - b.c); };
          // the direction a link leaves the border in, at its end it (null for a loop)
          const theta = (it) => { if (it.h) return null; if (it.th === undefined) { const q = PL[it.k], len = q.length, i0 = it.which === 0 ? 0 : len - 1, i1 = it.which === 0 ? Math.min(2, len - 1) : Math.max(len - 3, 0); it.th = Math.atan2(q[i1].y - q[i0].y, q[i1].x - q[i0].x); } return it.th; };
          // the links on each side of a place s on the border: the loop's legs are kept between the directions they leave in
          const lims = (s, a, b) => { if (!a || !b) { let da = 1e9, db = 1e9; for (const it of items.concat(blocks)) { const d = (((it.s - s) % per) + per) % per; if (d > 1e-6 && d < db) { db = d; b = it; } const e = (per - d) % per; if (e > 1e-6 && e < da) { da = e; a = it; } } }
            const ta = a && theta(a), tb = b && theta(b); return a === b ? {} : { l0: ta == null ? null : ta + 0.09, l1: tb == null ? null : tb - 0.09 }; };
          const build = (s, u, reach, sh) => { s = ((s % per) + per) % per; const L = _ogLoopAt(hw, hh, s, u, Math.max(reach, K.seen + 2), o, sh), pl = _ogRoutePoly(cc, cc, L, o.samples); _ogWorkN[2] += 700;
            let tip = pl[0], d = -1; for (const p of pl) { const e = out(p); if (e > d) { d = e; tip = p; } }
            return { s, u, reach, sh, L, pl, bb: _ogPolyBox(pl), tip, far: d }; };
          // the closed-form shape for an arc of width w: round and small when wide, narrow and taller when tight (side: px kept clear of each neighbor)
          const shaped = (c, w, side, a, b) => { const u = Math.min(uMax, w / 2 - (side || K.edge)); if (u < (side ? 2 : K.uMin)) return null;
            const q = Math.max(0, Math.min(1, (u - K.uMin) / ((uMax - K.uMin) || 1))); return build(c, u, LR * (1 - (1 - o.loopSmall) * q), { b: (o.loopBulge || 0) + o.loopRound * q, ...lims(c, a, b) }); };
          // the share of a candidate's length that lies on other links (within 1.5 px)
          const covered = (c, k) => { let hit = 0, tot = 0; _ogWorkN[2] += 60 * nearM.length;
            for (let i = 2; i < c.pl.length - 2; i++) { tot++; const p = c.pl[i]; let h = false;
              for (const f of nearM) { if (f === k) continue; const b = BB[f]; if (p.x < b.x1 - 1.5 || p.x > b.x2 + 1.5 || p.y < b.y1 - 1.5 || p.y > b.y2 + 1.5) continue; const q = PL[f]; for (let j = 0; j < q.length - 1; j++) if (_ogClDPS(p, q[j], q[j + 1]) < 1.5) { h = true; break; } if (h) break; }
              if (h) hit++; }
            return tot ? hit / tot : 0; };
          // problems of a candidate loop for link k: cost (a class touched, a link crossed: a clean loop has none), soft (links
          // close beside it, link ends beside its mouth, aim: these only rank) and viol (breaks of visibility)
          const judge = (k, c) => {
            const { pl, bb, s, u } = c; let cost = 0, soft = 0, viol = 0; _ogWorkN[2] += 3 * (nearN.length + nearM.length) + 500;
            const aim = _ogLoopAim(pl, cc); soft += W.aim * Math.max(0, aim - 15);
            if (c.far < K.seen) viol++; if (aim > K.aim) viol++; if (Math.hypot(c.L.ports[0].x - c.L.ports[1].x, c.L.ports[0].y - c.L.ports[1].y) < K.mouth) viol++;
            for (const w of nearN) if (_ogPolyThru(pl, bb, P, N, w, o.pad)) { cost += W.thru; if (_ogPolyThru(pl, bb, P, N, w, 2)) viol++; }
            const g = o.loopNear;
            for (const f of nearM) { if (f === k) continue; const b = BB[f]; if (b.x2 + g < bb.x1 || b.x1 - g > bb.x2 || b.y2 + g < bb.y1 || b.y1 - g > bb.y2) continue;
              cost += _ogPolyCross(pl, PL[f], bb, b)[0] * W.cross;
              if (g > 0) { const d = _ogPolyGap(pl, bb, PL[f], b, g); if (d < g) soft += W.near * (1 - d / g); } }
            const pa = c.L.ports[0], pb = c.L.ports[1]; let endHit = false; // an end under the mouth or a port on an end: one offense however many ends
            for (const it of items) { const d = cd(s, it.s); if (d < u + K.endApart - 1e-6) { cost += 7; endHit = true; } else if (d < u + 12) { soft += 2 * (1 - (d - u - K.endApart) / (10 - K.endApart));
              if (d < u + 6) { const q = _ogRimAt(hw, hh, it.s); if (Math.min(Math.hypot(pa.x - q.x, pa.y - q.y), Math.hypot(pb.x - q.x, pb.y - q.y)) < K.endApart - 1e-6) { cost += 7; endHit = true; } } } } // a link end under or beside the mouth (round a corner the distance along the border is more than the distance apart)
            if (endHit) viol++;
            for (const bl of blocks) { const d = cd(s, bl.s);
              if (d < u + bl.h) { if (!(c.into === bl && u >= bl.h + K.loopApart - 1e-6)) { cost += 7; viol += 3; continue; } } // overlapping loops must nest one in the other (an offense against another loop counts triple: it is worse than a link end under the mouth)
              else if (d - u - bl.h < K.loopApart - 1e-6) viol += 3; // ports on one another
              for (const l of bl.ls) { if (Math.hypot(l.tip.x - c.tip.x, l.tip.y - c.tip.y) < K.tipApart) viol += 3; if (d - u - bl.h < 6 && Math.min(...l.ports.flatMap((q) => [Math.hypot(q.x - pa.x, q.y - pa.y), Math.hypot(q.x - pb.x, q.y - pb.y)])) < K.loopApart + 0.2) viol += 3; } }
            return { cost, soft, viol };
          };
          // slides the link ends (and loops placed) round the border apart so that an arc of `need` px opens, their order kept, at
          // least minEnd px between ends, edge px between an end and a loop; tries the widest arcs and takes the one that moves
          // least; gives up when the moved links get more crossings or links through classes. Returns the arc's middle or null.
          const openRoom = (need) => {
            const it = items.concat(blocks).sort((a, b) => a.s - b.s); if (!it.length) return null;
            const rel = (s, c) => ((s - c + 1.5 * per) % per) - per / 2, sepOf = (a, b) => (a.h && b.h ? K.edge + K.loopApart : a.h || b.h ? K.edge : K.minEnd); let best = null;
            for (const g of gaps().slice(0, it.length > 40 ? 16 : 40)) {
              const x = it.map((q) => ({ q, x: rel(q.s, g.c) })), to = new Map(); let D = 0, lo = 1e9, hi = -1e9;
              for (const [side, list] of [[-1, x.filter((z) => z.x < 0).sort((a, b) => b.x - a.x)], [1, x.filter((z) => z.x >= 0).sort((a, b) => a.x - b.x)]]) {
                let bound = side * need / 2, prev = null;
                for (const z of list) { const q = z.q, gap = prev ? sepOf(prev, q) : 0, nx = side < 0 ? Math.min(z.x, bound - gap - q.h) : Math.max(z.x, bound + gap + q.h);
                  to.set(q, nx); D += Math.abs(nx - z.x); bound = nx + side * q.h; prev = q; lo = Math.min(lo, nx - q.h); hi = Math.max(hi, nx + q.h); } }
              if (hi - lo > per - K.minEnd) continue; if (!best || D < best.D) best = { c: g.c, D, to };
            }
            if (!best) return null;
            const moved = [...best.to].filter(([q, nx]) => Math.abs(nx - rel(q.s, best.c)) > 1e-6), mEnds = moved.filter(([q]) => !q.h), mBlocks = moved.filter(([q]) => q.h);
            if (!moved.length) return best.c;
            const ks2 = new Set(mEnds.map(([q]) => q.k)), before = [...ks2].reduce((s, k) => s + costOf(k, PL[k], BB[k], ks2), 0), old = mEnds.map(([q]) => (R[q.k].ports ? R[q.k].ports.slice() : null));
            mEnds.forEach(([q, nx]) => { const p = _ogRimAt(hw, hh, best.c + nx); if (!R[q.k].ports) R[q.k].ports = [null, null]; R[q.k].ports[q.which] = { x: p.x, y: p.y }; });
            const NP = new Map([...ks2].map((k) => { const pl = _ogRoutePoly(P[E[k].s], P[E[k].t], R[k], o.samples); return [k, [pl, _ogPolyBox(pl)]]; }));
            const after = [...ks2].reduce((s, k) => s + costOf(k, NP.get(k)[0], NP.get(k)[1], ks2), 0);
            if (after > before + 2 * W.cross) { mEnds.forEach(([q], i) => (R[q.k].ports = old[i])); return null; } // a loop in view is worth a crossing or two among the links moved
            NP.forEach(([pl, bb], k) => { PL[k] = pl; BB[k] = bb; }); mEnds.forEach(([q, nx]) => { q.s = (((best.c + nx) % per) + per) % per; q.th = undefined; });
            for (const [q, nx] of mBlocks) { q.s = (((best.c + nx) % per) + per) % per; for (const l of q.ls) { const c2 = build(q.s, l.u, l.reach, l.sh); R[l.k].loop = c2.L.loop; R[l.k].ports = c2.L.ports; PL[l.k] = c2.pl; BB[l.k] = c2.bb; l.tip = c2.tip; l.ports = c2.L.ports; } }
            return best.c;
          };
          for (const k of ks) {
            let best = null;
            const tryC = (c, how) => { if (!c) return false; const j = judge(k, c); c.how = how; c.cost = j.cost; c.viol = j.viol; if (!c.viol && c.cost < ACC && covered(c, k) > 0.4) { c.viol++; c.cost += 7; }
              c.rank = c.cost + j.soft; if (!best || c.viol < best.viol || (c.viol === best.viol && c.rank < best.rank - 1e-9)) best = c; return !c.viol && c.cost < ACC && j.soft < o.loopClean; };
            const clean = () => best && !best.viol && best.cost < ACC;
            const commit = () => { const c = best, l = { k, u: c.u, reach: c.reach, sh: c.sh, tip: c.tip, ports: c.L.ports }; R[k].loop = c.L.loop; R[k].ports = c.L.ports; PL[k] = c.pl; BB[k] = c.bb; nearM.push(k);
              if (c.into) { c.into.ls.push(l); c.into.h = c.u; } else blocks.push({ s: c.s, h: c.u, ls: [l] });
              stats.loops++; stats[c.how] = (stats[c.how] || 0) + 1; if (c.viol) stats.loopsBad = (stats.loopsBad || 0) + 1; };
            const G = gaps(), wide = G.filter((g) => g.w >= NEED); let ok = false;
            // 1. closed form: the middle of each of the widest arcs (all eight places when the class has no other link)
            for (const g of wide.slice(0, items.length || blocks.length ? 3 : 8)) if (tryC(shaped(g.c, g.w, 0, g.a, g.b), 'loopsClosed')) ok = true;
            // 2. when none is clean enough: more shapes and places, round the widest arcs (or all along the border)
            if (!ok && o.loopSearch && wide.length) {
              const at1 = (s) => { let free = per; for (const it of items.concat(blocks)) free = Math.min(free, cd(s, it.s) - it.h); const u = Math.min(uMax, free - K.edge); if (u < K.uMin) return false;
                const lm = lims(s); for (const sh of [{ r: o.loopSmall, b: o.loopRound }, { r: 1, b: 0 }, { r: 0.85, b: 0.05, a0: 0.3 }, { r: 0.85, b: 0.05, a1: 0.3 }]) if (tryC(build(s, u, LR * sh.r, { ...sh, ...lm }), 'loopsSearched')) return true; return false; };
              if (o.loopSearch === 'full') { const step = Math.max(6, per / Math.max(12, Math.min(40, Math.round(per / 12)))); for (let s = 0; s < per - 1e-6 && !ok; s += step) ok = at1(s); }
              else for (const g of wide.slice(0, 4)) { for (const d of g.w >= 36 ? [0, -g.w / 4, g.w / 4] : [0]) if (at1(g.c + d)) { ok = true; break; } if (ok) break; }
            }
            if (ok || clean()) { commit(); continue; }
            // no clean loop: the guard's ladder. 3. nest outside the class's loop with the fewest loops, at a growing radius
            const nestIn = blocks.filter((b) => b.ls.length < 4).sort((a, b) => a.ls.length - b.ls.length || a.h - b.h)[0];
            if (nestIn) { const top = nestIn.ls[nestIn.ls.length - 1], c = build(nestIn.s, nestIn.h + K.nestU, Math.max(...nestIn.ls.map((l) => l.reach)) + K.nestReach, top.sh); c.into = nestIn; if (tryC(c, 'loopsNested') || clean()) { commit(); continue; } }
            // 4. open an arc: slide the neighboring link ends and loops along the border
            if (items.length || blocks.length) for (const need of [2 * (Math.min(uMax, 8) + K.edge), NEED]) {
              const c0 = openRoom(need); if (c0 == null) continue; if (tryC(shaped(c0, need, 0), 'loopsRoom') || clean()) ok = true; break; }
            if (ok) { commit(); continue; }
            // 5. squeeze into the widest arc: a narrow loop between two link ends
            const sq = gaps()[0]; if (sq && sq.w >= 9 && (tryC(shaped(sq.c, sq.w, 2, sq.a, sq.b), 'loopsSqueezed') || clean())) { commit(); continue; }
            // 6. stand where the fewest ends lie under the mouth, a little taller; the least bad candidate seen stands
            { const step = Math.max(4, per / 48); let bs = 0, bn = 1e9;
              for (let s = 0; s < per - 1e-6; s += step) { let cnt = 0; for (const it of items.concat(blocks)) if (cd(s, it.s) < 8 + it.h + 2) cnt += it.h ? 3 : 1; if (cnt < bn) { bn = cnt; bs = s; } }
              tryC(build(bs, Math.min(uMax, 8), LR * 1.1, { b: 0 }), 'loopsLeast'); }
            commit();
          }
        }
      }
      function _ogRoutePts(A, B, bends) {
        const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        return bends.map((h) => ({ x: A.x + h.t * dx + h.d * nx, y: A.y + h.t * dy + h.d * ny }));
      }
      // The drawn path as points: straight from end to end, or the Catmull-Rom curve sampled with `samples` segments per piece.
      // A, B: the class centers; pa, pb: port offsets from them (or null); loop: absolute points of a self-link's loop.
      function _ogRoutePoly(A, B, r, samples) {
        const s = samples || 8, a = r && r.ports && r.ports[0] ? { x: A.x + r.ports[0].x, y: A.y + r.ports[0].y } : A, b = r && r.ports && r.ports[1] ? { x: B.x + r.ports[1].x, y: B.y + r.ports[1].y } : B;
        const mid = r && r.loop ? r.loop.map((p) => ({ x: A.x + p.x, y: A.y + p.y })) : r && r.bends && r.bends.length ? _ogRoutePts(A, B, r.bends) : [];
        if (!mid.length) return [a, b];
        const pts = [a, ...mid, b], out = [a];
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
          const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }, c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
          for (let j = 1; j <= s; j++) { const t = j / s, u = 1 - t; out.push({ x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x, y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y }); }
        }
        return out;
      }
      const _ogPolyBox = (pl) => { let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18; for (const p of pl) { if (p.x < x1) x1 = p.x; if (p.x > x2) x2 = p.x; if (p.y < y1) y1 = p.y; if (p.y > y2) y2 = p.y; } return { x1, y1, x2, y2 }; };
      const _ogPolyLen = (pl) => { let s = 0; for (let i = 1; i < pl.length; i++) s += Math.hypot(pl[i].x - pl[i - 1].x, pl[i].y - pl[i - 1].y); return s; };
      // crossings between two paths (each crossing point once), and how many of them are sharp (under 30°)
      function _ogPolyCross(p, q, bp, bq) {
        if (bp.x2 < bq.x1 || bq.x2 < bp.x1 || bp.y2 < bq.y1 || bq.y2 < bp.y1) return [0, 0];
        let c = 0, sh = 0;
        for (let i = 0; i < p.length - 1; i++) {
          const a = p[i], b = p[i + 1];
          if (Math.max(a.x, b.x) < bq.x1 || Math.min(a.x, b.x) > bq.x2 || Math.max(a.y, b.y) < bq.y1 || Math.min(a.y, b.y) > bq.y2) continue;
          for (let j = 0; j < q.length - 1; j++) {
            const cc = q[j], d = q[j + 1];
            if (Math.max(a.x, b.x) < Math.min(cc.x, d.x) || Math.max(cc.x, d.x) < Math.min(a.x, b.x) || Math.max(a.y, b.y) < Math.min(cc.y, d.y) || Math.max(cc.y, d.y) < Math.min(a.y, b.y)) continue;
            if (_ogClSegX(a, b, cc, d)) { c++; const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - cc.x, vy = d.y - cc.y; if (Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1) > 0.866) sh++; }
          }
        }
        return [c, sh];
      }
      // the least distance from the points of path p (all but its first and last two) to path q, or gap when it is more than gap
      function _ogPolyGap(p, bp, q, bq, gap) {
        if (bp.x2 + gap < bq.x1 || bq.x2 + gap < bp.x1 || bp.y2 + gap < bq.y1 || bq.y2 + gap < bp.y1) return gap;
        let m = gap;
        for (let i = 2; i < p.length - 2; i++) {
          const a = p[i];
          for (let j = 0; j < q.length - 1; j++) {
            const b = q[j], c = q[j + 1], dx = c.x - b.x, dy = c.y - b.y, l2 = dx * dx + dy * dy; let w = l2 ? ((a.x - b.x) * dx + (a.y - b.y) * dy) / l2 : 0; w = w < 0 ? 0 : w > 1 ? 1 : w;
            const d = Math.hypot(a.x - b.x - w * dx, a.y - b.y - w * dy); if (d < m) m = d;
          }
        }
        return m;
      }
      // does the path touch the box of class v (half-sizes plus pad)?
      function _ogPolyThru(pl, bb, P, N, v, pad) {
        const c = P[v], hw = N[v].w / 2 + pad, hh = N[v].h / 2 + pad;
        if (bb.x2 < c.x - hw || bb.x1 > c.x + hw || bb.y2 < c.y - hh || bb.y1 > c.y + hh) return false;
        for (let i = 0; i < pl.length - 1; i++) {
          const ax = pl[i].x - c.x, ay = pl[i].y - c.y, bx = pl[i + 1].x - c.x, by = pl[i + 1].y - c.y;
          if ((ax < -hw && bx < -hw) || (ax > hw && bx > hw) || (ay < -hh && by < -hh) || (ay > hh && by > hh)) continue;
          if (_ogClSegBox(ax, ay, bx, by, hw, hh)) return true;
        }
        return false;
      }
      // settle (on by default): a class that a drawn link still runs through (curve included, with the 9 px margin) is pushed
      // off it, perpendicular to the piece of the path that crosses it, just far enough, if it then overlaps nothing; the links
      // are routed again and the moved drawing is kept only if it has fewer problems (crossing 6, link through a class 10,
      // name over a class or name 8, link across a name 1.5). Only when the first routing used under half its time.
      // Returns { routes, stats, pos }: pos is the positions the routes belong to (the input itself when nothing moved).
      function _ogRouteLinks(pos, items, edges, opts) { const w0 = _ogWorkMs(); return _ogClocked(() => {
        // the routing gets at least its time at a 1.5 s limit, whatever the layouts' limit (budgetMs is on the scaled clock)
        const k = Math.max(1, _ogClk.scale) / _ogClk.scale; if (k !== 1) opts = { ...(opts || {}), budgetMs: ((opts && opts.budgetMs) || _OG_ROUTE.budgetMs) * k };
        const o = { ..._OG_ROUTE, ...(opts || {}) }; let r = _ogRouteRun(pos, items, edges, opts); r.pos = pos;
        if (o.settle && r.stats.ms < o.budgetMs / 2) {
          const n = pos.length, m = edges.length, score = (q) => q.cross * 6 + q.thru * 10 + q.labelOver * 8 + q.labelCrossed * 1.5;
          const Q = pos.map((p) => ({ x: p.x, y: p.y })); let moved = 0;
          edges.forEach(([s, t], k) => { if (s === t) return; const pl = _ogRoutePoly(pos[s], pos[t], r.routes[k], o.samples); _ogWorkN[1] += n * pl.length;
            for (let u = 0; u < n; u++) { if (u === s || u === t) continue; const c = Q[u], hw = items[u].w / 2, hh = items[u].h / 2; let best = null;
              for (let i = 0; i < pl.length - 1; i++) if (_ogClSegBox(pl[i].x - c.x, pl[i].y - c.y, pl[i + 1].x - c.x, pl[i + 1].y - c.y, hw + o.pad, hh + o.pad)) {
                const a = pl[i], b = pl[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, dd = (c.x - a.x) * nx + (c.y - a.y) * ny, need = Math.abs(nx) * hw + Math.abs(ny) * hh + o.pad + 2 - Math.abs(dd);
                if (!best || need > best.need) best = { need, nx: (dd < 0 ? -1 : 1) * nx, ny: (dd < 0 ? -1 : 1) * ny }; }
              if (!best) continue; const nq = { x: c.x + best.nx * best.need, y: c.y + best.ny * best.need }; let free = true;
              for (let w = 0; w < n && free; w++) if (w !== u && Math.abs(Q[w].x - nq.x) < (items[w].w + items[u].w) / 2 + 6 && Math.abs(Q[w].y - nq.y) < (items[w].h + items[u].h) / 2 + 6) free = false;
              if (free) { Q[u] = nq; moved++; } } });
          if (moved) {
            const r2 = _ogRouteRun(Q, items, edges, { ...(opts || {}), budgetMs: o.budgetMs - r.stats.ms }); _ogWorkN[0] += 2 * m * m * o.samples; _ogWorkN[1] += 2 * m * n;
            if (score(_ogRouteMetrics(Q, items, edges, r2.routes, o.pad)) < score(_ogRouteMetrics(pos, items, edges, r.routes, o.pad))) { r2.pos = Q; r2.stats.settled = moved; r2.stats.t.settle = r.stats.ms; r = r2; }
          }
        }
        r.stats.work = _ogWorkMs() - w0; return r; }); }
      function _ogRouteRun(pos, items, edges, opts) {
        const o = { ..._OG_ROUTE, ...(opts || {}), W: { ..._OG_ROUTE.W, ...((opts && opts.W) || {}) } }, P = pos, N = items, n = P.length, t0 = _ogNow();
        // straight: no bends (a link through a class is not bent round it). Repeated and reciprocal links between two classes
        // still become arcs side by side and self-links loops, as by default.
        // arcs: false forces repeated links straight too: parallel straight lines, their ends spread across the two boxes.
        // Self-links stay loops either way (a link from a class to itself has no straight line to draw).
        if (o.straight) { o.bends = false; o.crossBends = false; }
        const E = edges.map(([s, t, w, lab]) => ({ s, t, sub: w === 2, lab: lab || 0 })), m = E.length;
        const R = E.map(() => ({ bends: [], ports: null, loop: null, label: null }));
        const stats = { parallel: 0, loops: 0, bent: 0, bends: 0, ported: 0, labels: 0, ms: 0, t: {} };
        let tq = t0; const lap = (k) => { const x = _ogNow(); stats.t[k] = x - tq; tq = x; }; // work-clock ms per step, for the playback
        // 1. parallel links: bundles of links between the same two classes, spread sep px apart, the middle one straight when odd
        const bundles = new Map();
        E.forEach((e, k) => { if (e.s === e.t) return; const key = Math.min(e.s, e.t) + ',' + Math.max(e.s, e.t); if (!bundles.has(key)) bundles.set(key, []); bundles.get(key).push(k); });
        const B = [...bundles.values()].map((ks) => { const lo = Math.min(E[ks[0]].s, E[ks[0]].t), hi = Math.max(E[ks[0]].s, E[ks[0]].t);
          return { lo, hi, ks, off: ks.map((_, i) => (i - (ks.length - 1) / 2) * o.sep), way: [] }; });
        // a bundle's centerline bends (in the lo -> hi frame) plus each member's offset give the member's bends in its own frame
        const memberBends = (b, i) => {
          const k = b.ks[i], flip = E[k].s !== b.lo, off = b.off[i];
          let w = b.way.length ? b.way.map((h) => ({ t: h.t, d: h.d + off })) : off ? [{ t: 0.5, d: off }] : [];
          if (flip) w = w.map((h) => ({ t: 1 - h.t, d: -h.d })).reverse();
          return w;
        };
        B.forEach((b) => { if (b.ks.length > 1) stats.parallel += b.ks.length;
          if (o.arcs !== false) { b.ks.forEach((k, i) => (R[k].bends = memberBends(b, i))); return; }
          if (b.ks.length < 2) return; // parallel straight lines: the same offset at both ends, kept inside the smaller box
          const A = P[b.lo], Bp = P[b.hi], L = Math.hypot(Bp.x - A.x, Bp.y - A.y) || 1, nx = -(Bp.y - A.y) / L, ny = (Bp.x - A.x) / L;
          const half = Math.min(N[b.lo].w, N[b.lo].h, N[b.hi].w, N[b.hi].h) * 0.4, sp = Math.min(o.sep, 2 * half / (b.ks.length - 1));
          b.ks.forEach((k, i) => { const d = (i - (b.ks.length - 1) / 2) * sp, q = { x: nx * d, y: ny * d }; R[k].ports = [{ ...q }, { ...q }]; });
        });
        lap("arcs");
        // 2. self-links: placed after step 4, when every other link is where it will be drawn (see "self-links" below)
        // the box round the classes: a bend that takes a link outside it costs W.out per 20 px, so a link goes round obstacles
        // through the open space inside the drawing rather than in a wide arc beyond its edge
        let fx1 = Infinity, fy1 = Infinity, fx2 = -Infinity, fy2 = -Infinity;
        for (let v = 0; v < n; v++) { fx1 = Math.min(fx1, P[v].x - N[v].w / 2); fx2 = Math.max(fx2, P[v].x + N[v].w / 2); fy1 = Math.min(fy1, P[v].y - N[v].h / 2); fy2 = Math.max(fy2, P[v].y + N[v].h / 2); }
        const outside = (pl) => { let d = 0; for (const p of pl) d = Math.max(d, fx1 - p.x, p.x - fx2, fy1 - p.y, p.y - fy2); return d; };
        // current paths of every link, for the checks below
        const PL = E.map((e, k) => _ogRoutePoly(P[e.s], P[e.t], R[k], o.samples)), BB = PL.map(_ogPolyBox);
        // 3. bends round classes in the way
        const costOf = (k, pl, bb, skip) => { // problems on one link's path: through classes, crossings with links outside skip
          const e = E[k]; let c = 0, x = 0; _ogWorkN[2] += 14 * (n + m) + pl.length * 28; _ogWorkN[5]++;
          for (let v = 0; v < n; v++) if (v !== e.s && v !== e.t && _ogPolyThru(pl, bb, P, N, v, o.pad)) c += o.W.thru;
          for (let f = 0; f < m; f++) {
            if (skip.has(f)) continue; const g = E[f]; if (e.s === g.s || e.s === g.t || e.t === g.s || e.t === g.t) continue;
            const [cx, sh] = _ogPolyCross(pl, PL[f], bb, BB[f]); x += cx; c += cx * o.W.cross + sh * o.W.sharp;
          }
          return c;
        };
        const bundleCost = (b, way) => {
          const keep = b.way; b.way = way; const skip = new Set(b.ks); let c = 0, len = 0;
          const pls = b.ks.map((k, i) => { const pl = _ogRoutePoly(P[E[k].s], P[E[k].t], { bends: memberBends(b, i), ports: R[k].ports }, o.samples); return pl; });
          pls.forEach((pl, i) => { const bb = _ogPolyBox(pl); c += costOf(b.ks[i], pl, bb, skip) + o.W.out * outside(pl) / 20; len += _ogPolyLen(pl); });
          // members of one bundle never cross each other (they share their ends), so only the outside counts
          b.way = keep;
          const straight = Math.hypot(P[b.hi].x - P[b.lo].x, P[b.hi].y - P[b.lo].y) || 1;
          let turn = 0; if (way.length) { const pts = [P[b.lo], ..._ogRoutePts(P[b.lo], P[b.hi], way), P[b.hi]];
            for (let i = 1; i < pts.length - 1; i++) { const ux = pts[i].x - pts[i - 1].x, uy = pts[i].y - pts[i - 1].y, vx = pts[i + 1].x - pts[i].x, vy = pts[i + 1].y - pts[i].y; if (ux * vx + uy * vy < 0) turn++; } }
          return { c: c + o.W.len * Math.max(0, len / b.ks.length / straight - 1) + o.W.bend * way.length + o.W.turn * turn, pls };
        };
        if (o.bends && m) {
          const deadline = t0 + o.budgetMs;
          const problems = (b) => { let c = 0, th = 0; b.ks.forEach((k) => { c += costOf(k, PL[k], BB[k], new Set(b.ks)); for (let v = 0; v < n; v++) if (v !== b.lo && v !== b.hi && _ogPolyThru(PL[k], BB[k], P, N, v, o.pad)) th++; }); return [c, th]; };
          // links through classes first (the time may run out on a dense model), then the most problems first
          const work = B.map((b) => { const [c, th] = problems(b); return { b, c, th }; }).filter((x) => x.th || (o.crossBends && x.c >= o.W.cross)).sort((p, q) => (q.th > 0) - (p.th > 0) || q.c - p.c);
          // a second pass for links still through a class: the bends made since may have opened a way round
          const again = () => work.filter((x) => x.th && problems(x.b)[1]);
          const routeBundle = (b) => {
            if (_ogNow() > deadline) return;
            const A = P[b.lo], Bq = P[b.hi], dx = Bq.x - A.x, dy = Bq.y - A.y, L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2);
            const td = (p) => ({ t: ((p.x - A.x) * dx + (p.y - A.y) * dy) / L2, d: ((p.x - A.x) * -dy + (p.y - A.y) * dx) / L });
            const spread = Math.max(...b.off.map(Math.abs));
            // obstacles: classes the bundle runs through, and the ends of links it crosses
            // obstacles: classes the bundle runs through, and for each link it crosses, that link's end nearer the crossing
            // (going round it removes the crossing); at most four such ends, the nearest to the bundle's middle
            const obst = new Set(), near = new Map(), mid = { x: (P[b.lo].x + P[b.hi].x) / 2, y: (P[b.lo].y + P[b.hi].y) / 2 };
            b.ks.forEach((k) => { _ogWorkN[2] += n + m; for (let v = 0; v < n; v++) if (v !== b.lo && v !== b.hi && _ogPolyThru(PL[k], BB[k], P, N, v, o.pad)) obst.add(v);
              if (o.crossBends) for (let f = 0; f < m; f++) { const g = E[f]; if (b.ks.includes(f) || g.s === b.lo || g.s === b.hi || g.t === b.lo || g.t === b.hi) continue;
                if (_ogPolyCross(PL[k], PL[f], BB[k], BB[f])[0]) { const v = Math.hypot(P[g.s].x - mid.x, P[g.s].y - mid.y) < Math.hypot(P[g.t].x - mid.x, P[g.t].y - mid.y) ? g.s : g.t; near.set(v, Math.hypot(P[v].x - mid.x, P[v].y - mid.y)); } } });
            const ends = [...near].sort((p, q) => p[1] - q[1]).slice(0, 4).map((x) => x[0]).filter((v) => !obst.has(v));
            const around = (v, mg) => { const out = [], hw = N[v].w / 2 + mg, hh = N[v].h / 2 + mg; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push(td({ x: P[v].x + sx * hw, y: P[v].y + sy * hh }));
              const q = td(P[v]), ext = (Math.abs(-dy / L) * N[v].w + Math.abs(dx / L) * N[v].h) / 2 + mg; out.push({ t: q.t, d: q.d + ext }, { t: q.t, d: q.d - ext }); return out; };
            const ok = (h) => h.t > 0.04 && h.t < 0.96, sp = [];
            [...obst].slice(0, 6).forEach((v) => sp.push(...around(v, o.pad + 10 + spread).filter(ok))); ends.forEach((v) => sp.push(...around(v, o.pad + 10 + spread).filter(ok)));
            const cands = sp.map((h) => [h]);
            for (const t of [0.5, 0.33, 0.67]) for (const f of [0.18, 0.32, 0.5, 0.75]) for (const sg of [1, -1]) cands.push([{ t, d: sg * f * L }]);
            // two bends: pairs on the same side, in order along the link (at most 60)
            const pairs = []; for (let i = 0; i < sp.length; i++) for (let j = 0; j < sp.length; j++) if (sp[i].t < sp[j].t - 0.05 && Math.sign(sp[i].d) === Math.sign(sp[j].d)) pairs.push([sp[i], sp[j]]);
            pairs.sort((p, q) => Math.abs(p[0].d) + Math.abs(p[1].d) - Math.abs(q[0].d) - Math.abs(q[1].d)); cands.push(...pairs.slice(0, 60));
            let best = bundleCost(b, b.way), bestW = b.way; const c0 = best.c;
            for (const w of cands) { if (_ogNow() > deadline) break; const r = bundleCost(b, w); if (r.c < best.c - 0.5) { best = r; bestW = w; } }
            if (bestW !== b.way && best.c < c0 - 0.5) {
              b.way = bestW; stats.bent += b.ks.length; stats.bends += bestW.length * b.ks.length;
              b.ks.forEach((k, i) => { R[k].bends = memberBends(b, i); PL[k] = best.pls[i]; BB[k] = _ogPolyBox(PL[k]); });
            }
          };
          work.forEach((x) => routeBundle(x.b));
          again().forEach((x) => routeBundle(x.b));
        }
        lap("bends");
        // 4. ports: spread link ends that would meet a crowded box at nearly the same point
        if (o.ports) {
          const endsAt = Array.from({ length: n }, () => []);
          E.forEach((e, k) => { if (e.s === e.t) return; endsAt[e.s].push([k, 0]); endsAt[e.t].push([k, 1]); });
          for (let v = 0; v < n; v++) {
            if (endsAt[v].length < o.ports) continue; const hw = N[v].w / 2, hh = N[v].h / 2, faces = [[], [], [], []];
            endsAt[v].forEach(([k, which]) => {
              const e = E[k], pts = _ogRoutePts(P[e.s], P[e.t], R[k].bends), toward = which === 0 ? (pts[0] || P[e.t]) : (pts[pts.length - 1] || P[e.s]);
              const ux = toward.x - P[v].x, uy = toward.y - P[v].y, sx = Math.abs(ux) > 1e-9 ? hw / Math.abs(ux) : Infinity, sy = Math.abs(uy) > 1e-9 ? hh / Math.abs(uy) : Infinity;
              if (sx <= sy) faces[ux > 0 ? 1 : 3].push({ k, which, at: uy * sx }); else faces[uy > 0 ? 2 : 0].push({ k, which, at: ux * sy });
            });
            faces.forEach((f, fi) => {
              if (f.length < 2) return; f.sort((a, b) => a.at - b.at);
              const half = (fi % 2 ? hh : hw) - 3, gap = Math.min(o.portGap, 2 * half / (f.length - 1 || 1));
              let clash = false; for (let i = 1; i < f.length; i++) if (f[i].at - f[i - 1].at < gap - 0.01) clash = true;
              if (!clash) return;
              // keep the order, push apart to the gap, then centre the run on where the ends wanted to be, inside the side
              const want = f.map((x) => x.at), at = want.slice(); for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + gap);
              const shift = (want.reduce((s, x) => s + x, 0) - at.reduce((s, x) => s + x, 0)) / at.length; for (let i = 0; i < at.length; i++) at[i] += shift;
              const lo = -half - at[0], hi = half - at[at.length - 1]; const sh = lo > 0 ? lo : hi < 0 ? hi : 0; for (let i = 0; i < at.length; i++) at[i] = Math.max(-half, Math.min(half, at[i] + sh));
              // kept only if these links get no more crossings or links through classes than before
              const ks = new Set(f.map((x) => x.k)), before = [...ks].reduce((s, k) => s + costOf(k, PL[k], BB[k], ks), 0), old = f.map((x) => R[x.k].ports && R[x.k].ports.slice());
              f.forEach((x, i) => { const p = fi === 0 ? { x: at[i], y: -hh } : fi === 2 ? { x: at[i], y: hh } : fi === 1 ? { x: hw, y: at[i] } : { x: -hw, y: at[i] };
                if (!R[x.k].ports) R[x.k].ports = [null, null]; R[x.k].ports[x.which] = p; });
              const NP = new Map([...ks].map((k) => { const pl = _ogRoutePoly(P[E[k].s], P[E[k].t], R[k], o.samples); return [k, [pl, _ogPolyBox(pl)]]; }));
              const after = [...ks].reduce((s, k) => s + costOf(k, NP.get(k)[0], NP.get(k)[1], ks), 0);
              if (after > before + 0.01) { f.forEach((x, i) => (R[x.k].ports = old[i])); return; }
              NP.forEach(([pl, bb], k) => { PL[k] = pl; BB[k] = bb; }); stats.ported += f.length;
            });
          }
        }
        lap("ports");
        // 2. self-links, placed now that every other link is where it will be drawn (see "Self-links" above _ogPlaceLoops)
        if (E.some((e) => e.s === e.t)) _ogPlaceLoops({ P, N, E, R, PL, BB, o, n, m, stats, costOf });
        lap("loops");
        // 5. names: on the path or just beside it (touching it, on either side), where they cover no class, no other name and no
        //    arrowhead (the last labelArrow px of any link), and as few links as possible; on the path wins a tie. A name is a
        //    rectangle w x labelH: horizontal, and with labelRotate also standing along the path (text drawn along its link).
        if (o.labels) {
          const H = o.labelH, AR = o.labelArrow, rot = !!o.labelRotate, placed = [], order = E.map((e, k) => k).filter((k) => E[k].lab > 0).sort((a, b) => E[b].lab - E[a].lab);
          const lens = PL.map(_ogPolyLen);
          const at = (pl, L) => { let s = 0; for (let i = 1; i < pl.length; i++) { const l = Math.hypot(pl[i].x - pl[i - 1].x, pl[i].y - pl[i - 1].y); if (s + l >= L) { const u = l ? (L - s) / l : 0; return { x: pl[i - 1].x + u * (pl[i].x - pl[i - 1].x), y: pl[i - 1].y + u * (pl[i].y - pl[i - 1].y) }; } s += l; } return pl[pl.length - 1]; };
          // the visible part of a link: the path between the two class borders (it starts at the centers unless ports are set)
          const leave = (pts, v) => { const hw = N[v].w / 2 - 0.01, hh = N[v].h / 2 - 0.01, c = P[v], inn = (p) => Math.abs(p.x - c.x) < hw && Math.abs(p.y - c.y) < hh; if (!inn(pts[0])) return 0; let s = 0;
            for (let i = 1; i < pts.length; i++) { const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, l = Math.hypot(dx, dy); if (!inn(pts[i])) { const ax = pts[i - 1].x - c.x, ay = pts[i - 1].y - c.y, tx = dx > 0 ? (hw - ax) / dx : dx < 0 ? (-hw - ax) / dx : 1e9, ty = dy > 0 ? (hh - ay) / dy : dy < 0 ? (-hh - ay) / dy : 1e9; return s + l * Math.max(0, Math.min(1, tx, ty)); } s += l; } return s; };
          const vis = PL.map((pl, k) => { const e = E[k]; if (e.s === e.t) return [0, lens[k]]; const a = leave(pl, e.s), b = lens[k] - leave(pl.slice().reverse(), e.t); return b - a > 1 ? [a, b] : [0, lens[k]]; });
          const zones = PL.map((pl, k) => { const e1 = vis[k][1], z = [at(pl, Math.max(0, e1 - AR))]; let s = 0; for (let i = 1; i < pl.length - 1; i++) { s += Math.hypot(pl[i].x - pl[i - 1].x, pl[i].y - pl[i - 1].y); if (s > e1 - AR && s < e1) z.push(pl[i]); } z.push(at(pl, e1)); return z; });
          const grid = (cell) => { const G = new Map(), seen = new Map(); let ep = 0;
            return { add(id, x1, y1, x2, y2) { for (let i = Math.floor(x1 / cell), i1 = Math.floor(x2 / cell); i <= i1; i++) for (let j = Math.floor(y1 / cell), j1 = Math.floor(y2 / cell); j <= j1; j++) { const key = i * 65536 + j; let g = G.get(key); if (!g) G.set(key, (g = [])); g.push(id); } },
              near(x1, y1, x2, y2, f) { ep++; for (let i = Math.floor(x1 / cell), i1 = Math.floor(x2 / cell); i <= i1; i++) for (let j = Math.floor(y1 / cell), j1 = Math.floor(y2 / cell); j <= j1; j++) { const g = G.get(i * 65536 + j); if (g) for (const id of g) if (seen.get(id) !== ep) { seen.set(id, ep); _ogWorkN[2] += 9; f(id); } } } }; };
          const gC = grid(80), gL = grid(80), gP = grid(80);
          for (let v = 0; v < n; v++) gC.add(v, P[v].x - N[v].w / 2, P[v].y - N[v].h / 2, P[v].x + N[v].w / 2, P[v].y + N[v].h / 2);
          for (let g = 0; g < m; g++) gL.add(g, BB[g].x1, BB[g].y1, BB[g].x2, BB[g].y2);
          const FR = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82], sides = o.labelSide ? [0, 1, -1] : [0];
          const obbRect = (b, qx, qy, hw, hh) => { const dx = qx - b.cx, dy = qy - b.cy, ax = Math.abs(b.ux), ay = Math.abs(b.uy);
            return !(Math.abs(dx * b.ux + dy * b.uy) > b.hw + hw * ax + hh * ay || Math.abs(-dx * b.uy + dy * b.ux) > b.hh + hw * ay + hh * ax || Math.abs(dx) > hw + b.hw * ax + b.hh * ay || Math.abs(dy) > hh + b.hw * ay + b.hh * ax); };
          const obbObb = (a, b) => { const dx = b.cx - a.cx, dy = b.cy - a.cy; for (const [ux, uy] of [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]]) { const ra = a.hw * Math.abs(a.ux * ux + a.uy * uy) + a.hh * Math.abs(-a.uy * ux + a.ux * uy), rb = b.hw * Math.abs(b.ux * ux + b.uy * uy) + b.hh * Math.abs(-b.uy * ux + b.ux * uy); if (Math.abs(dx * ux + dy * uy) > ra + rb) return false; } return true; };
          const obbSeg = (b, p, q) => { const ax = p.x - b.cx, ay = p.y - b.cy, bx = q.x - b.cx, by = q.y - b.cy; return _ogClSegBox(ax * b.ux + ay * b.uy, -ax * b.uy + ay * b.ux, bx * b.ux + by * b.uy, -bx * b.uy + by * b.ux, b.hw, b.hh); };
          for (const k of order) {
            const w = E[k].lab, pl = PL[k], len = lens[k], v0 = vis[k][0], vl = vis[k][1] - v0; let best = null;
            const cands = [], isLoop = E[k].s === E[k].t;
            if (isLoop) { // a loop's name stands beyond its tip, never on the loop itself
              const ce = P[E[k].s], hw0 = N[E[k].s].w / 2, hh0 = N[E[k].s].h / 2, pt = R[k].ports; let tip = pl[0], dd = -1e9;
              for (const p of pl) { const d = Math.max(Math.abs(p.x - ce.x) - hw0, Math.abs(p.y - ce.y) - hh0); if (d > dd) { dd = d; tip = p; } }
              const bx0 = pt ? ce.x + (pt[0].x + pt[1].x) / 2 : ce.x, by0 = pt ? ce.y + (pt[0].y + pt[1].y) / 2 : ce.y; let nx = tip.x - bx0, ny = tip.y - by0; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
              const sh = (pt ? Math.hypot(pt[0].x - pt[1].x, pt[0].y - pt[1].y) / 2 : 12) + H / 2 + 2;
              // First choice: flat and close, its box 2 px from the tip. Farther out or to a side only when that covers something, and
              // turned along the class's border only when no flat place is clear (a turned name by a loop reads as no link's name).
              for (const orient of rot ? [0, 1] : [0]) { let ux = 1, uy = 0; if (orient) { ux = -ny; uy = nx; if (ux < 0 || (ux === 0 && uy < 0)) { ux = -ux; uy = -uy; } }
                const nu = Math.abs(nx * ux + ny * uy), nv = Math.abs(-nx * uy + ny * ux), e = nu * w / 2 + nv * H / 2 + 2;
                const near = Math.min(nu > 1e-6 ? (w / 2 + 2) / nu : Infinity, nv > 1e-6 ? (H / 2 + 2) / nv : Infinity);
                [[near, 0], [e, 0], [e, 1], [e, -1]].forEach(([d, sft], j) => cands.push({ along: orient, f: 0.5, side: 0, base: orient * 4 + j * 0.4,
                  pre: { cx: tip.x + nx * d - ny * sft * sh, cy: tip.y + ny * d + nx * sft * sh, ux, uy } })); }
            } else for (const orient of rot ? [1, 0] : [0]) FR.forEach((f) => { for (const side of sides) cands.push({ along: orient, f, side, base: Math.abs(f - 0.5) * 4 + (side ? 0.6 : 0) + (orient ? 0 : rot ? 0.3 : 0) }); });
            cands.sort((a, b) => a.base - b.base);
            let tried = 0; for (const c of cands) { if (best && (best.cost <= c.base || (best.cost < 8 && ++tried > o.labelTries))) break;
              const s = v0 + vl * c.f, p0 = c.pre || at(pl, s), a = at(pl, Math.max(0, s - w / 2)), b = at(pl, Math.min(len, s + w / 2)); let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
              let ux = 1, uy = 0; if (c.pre) { ux = c.pre.ux; uy = c.pre.uy; } else if (c.along) { ux = tx; uy = ty; if (ux < 0 || (ux === 0 && uy < 0)) { ux = -ux; uy = -uy; } }
              let cx = c.pre ? c.pre.cx : p0.x, cy = c.pre ? c.pre.cy : p0.y;
              if (c.side) { const nx = -ty * c.side, ny = tx * c.side, d = Math.abs(nx * ux + ny * uy) * w / 2 + Math.abs(-nx * uy + ny * ux) * H / 2 + 2; cx += nx * d; cy += ny * d; }
              const bx = { cx, cy, ux, uy, hw: w / 2, hh: H / 2 }; let cost = c.base; const RR = w / 2 + H / 2 + 2, lim = best ? best.cost : Infinity;
              gC.near(cx - RR, cy - RR, cx + RR, cy + RR, (v) => { if (obbRect(bx, P[v].x, P[v].y, N[v].w / 2 + 2, N[v].h / 2 + 2)) cost += 10; });
              gP.near(cx - RR, cy - RR, cx + RR, cy + RR, (q) => { if (obbObb(bx, placed[q].pad)) cost += 8; });
              _ogWorkN[2] += 60;
              // the name's own bounding box: a link whose box or segment lies outside it cannot touch the name
              const zb = { cx, cy, ux, uy, hw: bx.hw + 1, hh: bx.hh + 1 }, ex = Math.abs(ux) * bx.hw + Math.abs(uy) * bx.hh + 1, ey = Math.abs(uy) * bx.hw + Math.abs(ux) * bx.hh + 1, nx1 = cx - ex, nx2 = cx + ex, ny1 = cy - ey, ny2 = cy + ey;
              const apart = (p, q) => (p.x < nx1 && q.x < nx1) || (p.x > nx2 && q.x > nx2) || (p.y < ny1 && q.y < ny1) || (p.y > ny2 && q.y > ny2);
              if (cost < lim) gL.near(nx1, ny1, nx2, ny2, (g) => { if (cost >= lim) return; const gb = BB[g]; if (gb.x2 < nx1 || gb.x1 > nx2 || gb.y2 < ny1 || gb.y1 > ny2) return; const z = zones[g]; let hit = false;
                for (let i = 0; i < z.length - 1 && !hit; i++) if (!apart(z[i], z[i + 1]) && obbSeg(zb, z[i], z[i + 1])) hit = true; if (hit) { cost += 12; return; }
                if (g === k && !isLoop) return; const gl = PL[g]; _ogWorkN[2] += gl.length; for (let i = 0; i < gl.length - 1; i++) if (!apart(gl[i], gl[i + 1]) && obbSeg(bx, gl[i], gl[i + 1])) { cost += g === k ? 10 : 1.5; break; } });
              if (!best || cost < best.cost) best = { cost, bx, c, x: cx, y: cy }; }
            const mid = at(pl, v0 + vl / 2), q = best.bx;
            R[k].label = { x: best.x, y: best.y, w, h: H, clear: best.cost - best.c.base < 1.9, at: best.c.f, side: best.c.side, angle: best.c.along ? Math.atan2(q.uy, q.ux) : 0, dx: best.x - mid.x, dy: best.y - mid.y };
            const rq = q.hw + q.hh + 2; gP.add(placed.length, q.cx - rq, q.cy - rq, q.cx + rq, q.cy + rq); q.pad = { cx: q.cx, cy: q.cy, ux: q.ux, uy: q.uy, hw: q.hw + 2, hh: q.hh + 1 }; placed.push(q); stats.labels++;
          }
        }
        lap("names"); stats.ms = _ogNow() - t0;
        return { routes: R, stats };
      }
      // The measures on the drawn paths: crossings (each crossing point), sharp crossings, links through classes (box plus pad),
      // links hidden on top of another (parallel links drawn on the same line), link ends meeting a box closer than 4 px to
      // another end, names over a class or another name, names with a link across them, bends.
      function _ogRouteMetrics(pos, items, edges, routes, pad) {
        const P = pos, N = items, n = P.length, E = edges.map(([s, t, w, lab]) => ({ s, t, lab: lab || 0 })), m = E.length, R = routes || E.map(() => null), pd = pad == null ? 9 : pad;
        const PL = E.map((e, k) => (e.s === e.t && !(R[k] && R[k].loop) ? null : _ogRoutePoly(P[e.s], P[e.t], R[k], 8))), BB = PL.map((p) => p && _ogPolyBox(p));
        let cross = 0, sharp = 0, thru = 0, hidden = 0, ends = 0, labelOver = 0, labelCrossed = 0, bends = 0;
        for (let a = 0; a < m; a++) { if (!PL[a]) continue; bends += R[a] && R[a].bends ? R[a].bends.length : 0;
          for (let b = a + 1; b < m; b++) { if (!PL[b]) continue; const e = E[a], f = E[b];
            if (e.s === f.s || e.s === f.t || e.t === f.s || e.t === f.t) { // shares an end: hidden if it lies on the same line
              if (e.s !== e.t && f.s !== f.t && Math.min(e.s, e.t) === Math.min(f.s, f.t) && Math.max(e.s, e.t) === Math.max(f.s, f.t)) {
                const q = PL[b], p = PL[a], mp = p[p.length >> 1], mq = q[q.length >> 1], same = (p.length === 2 && q.length === 2) || Math.hypot(mp.x - mq.x, mp.y - mq.y) < 4; if (same) hidden++; }
              continue; }
            const [c, s] = _ogPolyCross(PL[a], PL[b], BB[a], BB[b]); cross += c; sharp += s; }
          for (let v = 0; v < n; v++) if (v !== E[a].s && v !== E[a].t && _ogPolyThru(PL[a], BB[a], P, N, v, pd)) thru++;
        }
        // where each link meets each end's box
        const meet = Array.from({ length: n }, () => []);
        E.forEach((e, k) => { if (!PL[k] || e.s === e.t) return; for (const [v, seq] of [[e.s, PL[k]], [e.t, PL[k].slice().reverse()]]) {
          const c = P[v], hw = N[v].w / 2, hh = N[v].h / 2, i = seq.findIndex((q) => Math.abs(q.x - c.x) > hw || Math.abs(q.y - c.y) > hh); if (i <= 0) { meet[v].push(seq[0]); continue; }
          const a = seq[i - 1], b = seq[i]; let lo = 0, hi = 1; for (let it = 0; it < 20; it++) { const md = (lo + hi) / 2, x = a.x + md * (b.x - a.x), y = a.y + md * (b.y - a.y); if (Math.abs(x - c.x) > hw || Math.abs(y - c.y) > hh) hi = md; else lo = md; }
          meet[v].push({ x: a.x + hi * (b.x - a.x), y: a.y + hi * (b.y - a.y) }); } });
        meet.forEach((l) => { for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (Math.hypot(l[i].x - l[j].x, l[i].y - l[j].y) < 4) ends++; });
        const L = R.map((r, k) => (r && r.label ? { k, x1: r.label.x - r.label.w / 2, x2: r.label.x + r.label.w / 2, y1: r.label.y - r.label.h / 2, y2: r.label.y + r.label.h / 2 } : null)).filter(Boolean);
        L.forEach((q, i) => {
          for (let v = 0; v < n; v++) if (q.x1 < P[v].x + N[v].w / 2 && P[v].x - N[v].w / 2 < q.x2 && q.y1 < P[v].y + N[v].h / 2 && P[v].y - N[v].h / 2 < q.y2) labelOver++;
          for (let j = i + 1; j < L.length; j++) { const r = L[j]; if (q.x1 < r.x2 && r.x1 < q.x2 && q.y1 < r.y2 && r.y1 < q.y2) labelOver++; }
          const cx = (q.x1 + q.x2) / 2, cy = (q.y1 + q.y2) / 2, hw = (q.x2 - q.x1) / 2, hh = (q.y2 - q.y1) / 2;
          for (let g = 0; g < m; g++) { if (g === q.k || !PL[g]) continue; const pl = PL[g]; for (let i2 = 0; i2 < pl.length - 1; i2++) if (_ogClSegBox(pl[i2].x - cx, pl[i2].y - cy, pl[i2 + 1].x - cx, pl[i2 + 1].y - cy, hw, hh)) { labelCrossed++; break; } }
        });
        let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18, boxA = 0;
        P.forEach((p, i) => { x1 = Math.min(x1, p.x - N[i].w / 2); x2 = Math.max(x2, p.x + N[i].w / 2); y1 = Math.min(y1, p.y - N[i].h / 2); y2 = Math.max(y2, p.y + N[i].h / 2); boxA += (N[i].w + 16) * (N[i].h + 12); });
        PL.forEach((pl) => pl && pl.forEach((p) => { x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); }));
        L.forEach((q) => { x1 = Math.min(x1, q.x1); x2 = Math.max(x2, q.x2); y1 = Math.min(y1, q.y1); y2 = Math.max(y2, q.y2); });
        return { cross, sharp, thru, hidden, ends, labelOver, labelCrossed, bends, area: (x2 - x1) * (y2 - y1) / boxA };
      }
      // ── end of the link routing ──
      // ── Drawing helpers and public entry points ──
      // Groups of closely linked classes (Louvain modularity, groups under 4 classes merged into their best-linked neighbor),
      // numbered 0, 1, 2… in order of first appearance: the groups Mycelium keeps together and the pull-in slides, for a
      // renderer that draws hulls or background areas round related classes. Same input, same groups.
      function _ogGroups(n, edges) {
        const E3 = edges.filter((e) => e[0] !== e[1]).map((e) => [e[0], e[1], 1]), com = E3.length ? _ogClMergeSmall(_ogClLouvain(n, E3), E3, 4) : [...Array(n).keys()];
        const id = new Map(); return com.map((c) => { if (!id.has(c)) id.set(c, id.size); return id.get(c); });
      }
      // Each route as points ready to draw: from the border of the start box to the border of the end box (the routes run
      // between centers or ports). arrow > 0: the path stops that many px short of the end box along its last direction, so
      // an arrowhead of that length drawn from the path's end to `tip` touches the border without entering the box; `angle`
      // (radians) is the arrowhead's direction. Boxes that overlap give the straight line between centers.
      // -> [{ points: [{x, y}], tip: {x, y}, angle }], one per edge.
      function _ogRoutePaths(pos, items, edges, routes, opts) {
        const o = { arrow: 0, samples: 8, ...(opts || {}) };
        // where a path ends: on the box, or on the circle or ellipse drawn for the class (boxes[i].shape, r)
        const inside = (p, c, it) => { const dx = p.x - c.x, dy = p.y - c.y;
          if (it.shape === "circle") { const r = it.r || Math.min(it.w, it.h) / 2; return dx * dx + dy * dy <= r * r + 1e-6; }
          if (it.shape === "ellipse") { const a = it.w / 2, b = it.h / 2; return (dx * dx) / (a * a) + (dy * dy) / (b * b) <= 1 + 1e-9; }
          return Math.abs(dx) <= it.w / 2 + 1e-6 && Math.abs(dy) <= it.h / 2 + 1e-6; };
        const leave = (a, b, c, it) => { // a inside the box, b outside: where a-b crosses the border
          let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (inside({ x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m }, c, it)) lo = m; else hi = m; }
          return { x: a.x + (b.x - a.x) * hi, y: a.y + (b.y - a.y) * hi }; };
        return edges.map(([s, t], k) => {
          const A = pos[s], B = pos[t], r = routes ? routes[k] : null; let pl = _ogRoutePoly(A, B, r, o.samples), i = 0;
          // a port is on the side of the box; a circle or ellipse drawn inside that box starts the path where the line from its
          // center to the port leaves it (so ends spread along a side stay apart, and on the shape)
          const shaped = (it) => it && (it.shape === "circle" || it.shape === "ellipse");
          if (r && r.ports && s !== t) {
            if (r.ports[0] && shaped(items[s]) && !inside(pl[0], A, items[s])) pl[0] = leave(A, pl[0], A, items[s]);
            if (r.ports[1] && shaped(items[t]) && !inside(pl[pl.length - 1], B, items[t])) pl[pl.length - 1] = leave(B, pl[pl.length - 1], B, items[t]);
          }
          while (i < pl.length - 1 && inside(pl[i + 1], A, items[s])) i++;
          if (i < pl.length - 1 && inside(pl[i], A, items[s])) pl = [leave(pl[i], pl[i + 1], A, items[s]), ...pl.slice(i + 1)];
          let j = pl.length - 1; while (j > 0 && inside(pl[j - 1], B, items[t])) j--;
          if (j > 0 && inside(pl[j], B, items[t])) pl = [...pl.slice(0, j), leave(pl[j], pl[j - 1], B, items[t])];
          if (pl.length < 2 || inside(pl[0], B, items[t]) && s !== t) pl = [{ x: A.x, y: A.y }, { x: B.x, y: B.y }];
          const tip = pl[pl.length - 1]; let rem = Math.min(o.arrow, _ogPolyLen(pl) / 2);
          if (rem > 0) for (let q = pl.length - 1; q > 0; q--) {
            const a = pl[q - 1], b = pl[q], l = Math.hypot(b.x - a.x, b.y - a.y);
            if (l >= rem) { pl = [...pl.slice(0, q), { x: b.x - (b.x - a.x) * rem / l, y: b.y - (b.y - a.y) * rem / l }]; break; }
            rem -= l; }
          const e = pl[pl.length - 1], f = rem > 0 ? e : pl[pl.length - 2];
          return { points: pl, tip, angle: Math.atan2(tip.y - f.y, tip.x - f.x) };
        });
      }
      // ── Tidy Mycelium ──
      // The default layout (2026-11): Mycelium's groups on the core of the graph, with the parts that hang off it set aside and
      // placed afterwards, then the clean-up, then the empty space taken in. _ogTidyMycelium runs all three.
      //   1. hanging units: every part that hangs off the rest by one class (a leaf, a chain, a small tree, a triangle or loop, a
      //      small cluster) is set aside, up to K classes; its anchor remembers how many units and how many classes it hides;
      //   2. Mycelium on the core: Louvain groups (shorter links inside, longer between), hub rings, and room reserved round each
      //      anchor in proportion to what it hides (stress distances grow by R(i) + R(j));
      //   3. clean-up of the core (fewer crossings, classes off links);
      //   4. units placed largest first, each into the most open slice round its anchor (rays cast through the drawing so far;
      //      large units prefer slices that open to the outside), laid out radially in that slice; single leaves by the library's
      //      leaf placement;
      //   5. classes off links, boxes apart; then the library's clean-up (_ogLayoutCleanUp);
      //   6. empty space taken in (_tmCompact): bands and islands move inward as blocks, each class with what hangs from it steps
      //      inward, while that adds no problem.
      const _TM_DEF = { K: 8, Kfrac: 0.25, L: 170, Lbig: 260, pods: 2, podIn: 2, hub: 20, room: 1, roomMode: 'add', cntW: 0.5, linkShare: 0.5,
        restarts: 8, sweeps: 240, finCross: true, finThru: true, coreTight: false, endTight: true, endTightR: 2, unitGap: 0.75, dirs: 36, outward: 0.5,
        budget: 1000, singlesBySlice: false, shrink: 'strict', shrinkMs: 150, shrinkF: 0.88, shrinkSlack: 0.06, hubBig: 20, tries: 1, triesMs: 400, grid: true, coreRoom: 0.25, denseCore: 2.7, budgetBig: 0 };

      function _tmUnits(n, EE, K, Kfrac) {
        const adj = Array.from({ length: n }, () => []), seen = new Set();
        EE.forEach((e) => { const k = Math.min(e.s, e.t) + ',' + Math.max(e.s, e.t); if (e.s === e.t || seen.has(k)) return; seen.add(k); adj[e.s].push(e.t); adj[e.t].push(e.s); });
        const comp = new Int32Array(n).fill(-1), comps = [];
        for (let s = 0; s < n; s++) if (comp[s] < 0) { const q = [s]; comp[s] = comps.length; for (let i = 0; i < q.length; i++) for (const w of adj[q[i]]) if (comp[w] < 0) { comp[w] = comps.length; q.push(w); } comps.push(q); }
        const disc = new Int32Array(n).fill(-1), low = new Int32Array(n), par = new Int32Array(n).fill(-1), sub = new Int32Array(n), kids = Array.from({ length: n }, () => []);
        let time = 0;
        const roots = comps.map((c) => c.reduce((b, v) => (adj[v].length > adj[b].length ? v : b), c[0]));
        for (const r of roots) {
          const st = [[r, 0]]; disc[r] = low[r] = time++;
          while (st.length) {
            const top = st[st.length - 1], v = top[0];
            if (top[1] < adj[v].length) { const w = adj[v][top[1]++];
              if (disc[w] < 0) { par[w] = v; kids[v].push(w); disc[w] = low[w] = time++; st.push([w, 0]); } else if (w !== par[v]) low[v] = Math.min(low[v], disc[w]);
            } else { st.pop(); sub[v] += 1; if (par[v] >= 0) { low[par[v]] = Math.min(low[par[v]], low[v]); sub[par[v]] += sub[v]; } }
          }
        }
        const unitOf = new Int32Array(n).fill(-1), units = [];
        const collect = (c) => { const out = [c]; for (let i = 0; i < out.length; i++) out.push(...kids[out[i]]); return out; };
        comps.forEach((cc, k) => {
          if (cc.length < 4) return;
          const lim = Math.max(1, Math.min(K, Math.floor(cc.length * Kfrac))), st = [roots[k]];
          while (st.length) { const v = st.pop();
            for (const c of kids[v]) {
              if (low[c] >= disc[v] && sub[c] <= lim) { const nodes = collect(c), id = units.length; nodes.forEach((u) => (unitOf[u] = id)); units.push({ anchor: v, nodes }); }
              else st.push(c);
            }
          }
        });
        return { unitOf, units, adj };
      }

      // A grid over the drawing for the slice search: each cell lists the boxes (grown by pad) and links that touch it, so a ray
      // only tests what lies in the cells it passes (cells walked exactly, so a crossing point is always in a cell both pass).
      function _tmWalk(ax, ay, bx, by, cs, f) {
        let x = Math.floor(ax / cs), y = Math.floor(ay / cs); const X = Math.floor(bx / cs), Y = Math.floor(by / cs), dx = bx - ax, dy = by - ay;
        const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, tdx = dx ? Math.abs(cs / dx) : Infinity, tdy = dy ? Math.abs(cs / dy) : Infinity;
        let tmx = dx ? (sx > 0 ? (x + 1) * cs - ax : ax - x * cs) / Math.abs(dx) : Infinity, tmy = dy ? (sy > 0 ? (y + 1) * cs - ay : ay - y * cs) / Math.abs(dy) : Infinity, t = 0;
        for (let g = 0; g < 1e5; g++) { if (f(x, y, t) === false) return; if (x === X && y === Y) return; if (tmx < tmy) { t = tmx; tmx += tdx; x += sx; } else { t = tmy; tmy += tdy; y += sy; } }
      }
      function _tmGrid(cs, pad) {
        const cells = new Map(), key = (x, y) => x * 73856093 ^ y * 19349663, G = { cs, pad, boxes: [], segs: [], stamp: 0 };
        const at = (x, y, mk) => { const k = key(x, y); let c = cells.get(k); if (!c && mk) { c = { b: [], s: [] }; cells.set(k, c); } return c; };
        G.addBox = (v, p, d) => { const i = G.boxes.length; G.boxes.push({ v, x: p.x, y: p.y, hw: d.w / 2 + pad, hh: d.h / 2 + pad, mark: 0 });
          for (let x = Math.floor((p.x - d.w / 2 - pad) / cs); x <= Math.floor((p.x + d.w / 2 + pad) / cs); x++) for (let y = Math.floor((p.y - d.h / 2 - pad) / cs); y <= Math.floor((p.y + d.h / 2 + pad) / cs); y++) at(x, y, true).b.push(i); };
        G.addSeg = (A, B, s, t) => { const i = G.segs.length; G.segs.push({ A: { x: A.x, y: A.y }, B: { x: B.x, y: B.y }, s, t, mark: 0 }); _tmWalk(A.x, A.y, B.x, B.y, cs, (x, y) => { at(x, y, true).s.push(i); }); };
        // free length from p along (ux, uy), at most cap; boxes of skipV and links with an end at skipV do not count
        G.ray = (p, ux, uy, cap, skipV) => {
          const st = ++G.stamp, q = { x: p.x + ux * cap, y: p.y + uy * cap }; let best = cap;
          _tmWalk(p.x, p.y, q.x, q.y, cs, (x, y, t) => {
            if (t * cap > best + 1) return false;
            const c = at(x, y, false); if (!c) return;
            for (const i of c.b) { const b = G.boxes[i]; if (b.mark === st || b.v === skipV) continue; b.mark = st;
              let t0 = 0, t1 = cap;
              for (const [o, d, lo, hi] of [[p.x, ux, b.x - b.hw, b.x + b.hw], [p.y, uy, b.y - b.hh, b.y + b.hh]]) {
                if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 1; t1 = 0; } continue; }
                let a = (lo - o) / d, e = (hi - o) / d; if (a > e) { const z = a; a = e; e = z; } t0 = Math.max(t0, a); t1 = Math.min(t1, e); }
              if (t0 <= t1 && t0 < best) best = t0; }
            for (const i of c.s) { const g = G.segs[i]; if (g.mark === st || g.s === skipV || g.t === skipV) continue; g.mark = st;
              const A = g.A, B = g.B, rx = q.x - p.x, ry = q.y - p.y, sx = B.x - A.x, sy = B.y - A.y, den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) continue;
              const tt = ((A.x - p.x) * sy - (A.y - p.y) * sx) / den, u = ((A.x - p.x) * ry - (A.y - p.y) * rx) / den;
              if (tt > 1e-6 && tt <= 1 && u >= 0 && u <= 1) best = Math.min(best, tt * cap); }
          });
          return best;
        };
        return G;
      }

      // (brute-force version of G.ray, for checking) free length along a ray from p in direction (ux, uy): to the first box (grown by pad) or link it meets, at most cap
      function _tmRay(p, ux, uy, cap, P, N, placed, segs, skipV, pad) {
        let best = cap; const q = { x: p.x + ux * cap, y: p.y + uy * cap };
        for (let v = 0; v < P.length; v++) {
          if (!placed[v] || v === skipV) continue; const hw = N[v].w / 2 + pad, hh = N[v].h / 2 + pad, c = P[v];
          // slab test: entry distance of the ray into the box
          let t0 = 0, t1 = cap;
          for (const [o, d, lo, hi] of [[p.x, ux, c.x - hw, c.x + hw], [p.y, uy, c.y - hh, c.y + hh]]) {
            if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 1; t1 = 0; } continue; }
            let a = (lo - o) / d, b = (hi - o) / d; if (a > b) { const t = a; a = b; b = t; }
            t0 = Math.max(t0, a); t1 = Math.min(t1, b);
          }
          if (t0 <= t1 && t0 < best) best = t0;
        }
        for (const [A, B] of segs) {
          // segment p-q against A-B
          const rx = q.x - p.x, ry = q.y - p.y, sx = B.x - A.x, sy = B.y - A.y, den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) continue;
          const t = ((A.x - p.x) * sy - (A.y - p.y) * sx) / den, u = ((A.x - p.x) * ry - (A.y - p.y) * rx) / den;
          if (t > 1e-6 && t <= 1 && u >= 0 && u <= 1) best = Math.min(best, t * cap);
        }
        return best;
      }

      function _tmLayout(items, edges, opts) {
        const o = opts || {}, T = { ..._TM_DEF, ...(o.tm || {}) }, n = items.length, seed = o.seed || 1, rnd = _ogClRng(seed * 31 + 7);
        const t0 = _ogNow(), stage = {}; let tl = _ogNow(); const mark = (k) => { const t = _ogNow(); stage[k] = (stage[k] || 0) + t - tl; tl = t; };
        const N = items.map((it) => ({ w: it.w + 16, h: it.h + 12 }));
        const EE = edges.filter(([a, b]) => a !== b).map(([a, b, w, lab]) => ({ s: a, t: b, sub: w === 2, lab: lab || 0 }));
        if (n < 2 || !EE.length) return { pos: items.map((_, i) => ({ x: i * 200, y: 0 })), stage };
        const L = n >= 100 ? T.Lbig : T.L, rec = o.rec || null;
        // tr: the playback's recorder (_ogTraced), or null; it gets the positions after every sweep and move, as the library's layouts report them
        const tr = typeof _ogTr !== 'undefined' ? _ogTr : null;
        // 1. hanging units
        const { unitOf, units, adj } = _tmUnits(n, EE, T.K, T.Kfrac);
        const mass = new Float64Array(n), cnt = new Int32Array(n); units.forEach((u) => { mass[u.anchor] += u.nodes.length; cnt[u.anchor]++; });
        const core = [], ci = new Int32Array(n).fill(-1); for (let v = 0; v < n; v++) if (unitOf[v] < 0) { ci[v] = core.length; core.push(v); }
        const m = core.length; mark('units');
        // rec (the lab's walk-through): positions after each step; a class not placed yet sits on its anchor and is listed as hidden
        const snap = (k, PP, extra) => { if (!rec) return; const at = (v) => (PP[v] ? { x: PP[v].x, y: PP[v].y } : unitOf[v] >= 0 && PP[units[unitOf[v]].anchor] ? { x: PP[units[unitOf[v]].anchor].x, y: PP[units[unitOf[v]].anchor].y } : { x: 0, y: 0 });
          rec.push({ k, P: Array.from({ length: n }, (_, v) => at(v)), hidden: Array.from({ length: n }, (_, v) => v).filter((v) => !PP[v]), ...(extra || {}) }); };
        const fullOf = (PCx) => { const Q = new Array(n); core.forEach((v, k) => (Q[v] = PCx[k])); return Q; };
        // 2. Mycelium on the core
        const EC = EE.filter((e) => ci[e.s] >= 0 && ci[e.t] >= 0);
        const ring = new Float64Array(n); const hubW = n >= 100 && T.hubBig != null ? T.hubBig : T.hub;
        if (hubW) for (const v of core) { let s = 0; for (const u of adj[v]) if (T.ringAll || ci[u] >= 0) s += Math.max(N[u].w, N[u].h * 2.5) + hubW; ring[v] = s / (2 * Math.PI); }
        let com = null;
        if (T.pods && T.comAll && n >= 8) { const E3 = EE.map((e) => [e.s, e.t, 1]), cAll = _ogClMergeSmall(_ogClLouvain(n, E3), E3, 4); com = core.map((v) => cAll[v]); }
        else if (T.pods && m >= 8) { const E3 = EC.map((e) => [ci[e.s], ci[e.t], 1]); com = _ogClMergeSmall(_ogClLouvain(m, E3), E3, 4); }
        // room round an anchor: grows with the classes it hides (sqrt: they spread out in 2-D) and with the number of separate units
        // leaving it (each needs a slice of its own)
        const R = core.map((v) => (mass[v] ? T.room * L * (Math.sqrt(mass[v]) + T.cntW * Math.max(0, cnt[v] - 1)) / Math.PI : 0));
        const A = Array.from({ length: m }, () => []);
        EC.forEach((e) => { const a = ci[e.s], b = ci[e.t]; let len = L * (e.sub ? 0.9 : 1);
          if (hubW) len = Math.max(len, Math.min(3 * L, Math.max(ring[e.s], ring[e.t])));
          if (com) len *= com[a] === com[b] ? T.podIn : T.pods;
          if (e.lab) len = Math.max(len, (N[e.s].w + N[e.t].w) / 2 + e.lab + 24);
          if (T.roomMode === 'link' || T.roomMode === 'both') len += (R[a] + R[b]) * (T.roomMode === 'both' ? T.linkShare : 1);
          A[a].push([b, len]); A[b].push([a, len]); });
        const roomInfo = core.map((v, k) => ({ v, r: R[k], units: cnt[v], classes: mass[v] })).filter((x) => x.r > 0);
        const NC = core.map((v) => N[v]), EC2 = EC.map((e) => ({ s: ci[e.s], t: ci[e.t] }));
        if (tr) { tr.begin(o.tryName || 'Tidy Mycelium', n, core, unitOf); tr.tmPhase = 'core'; tr.map = core; }
        let PC;
        if (m === 1) PC = [{ x: 0, y: 0 }];
        else {
          const D = _ogClPaths(m, A);
          if (T.roomMode === 'add' || T.roomMode === 'both') for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (i !== j) D[i][j] += R[i] + R[j];
          if (T.roomMode === 'max') for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (i !== j) D[i][j] = Math.max(D[i][j], R[i] + R[j] + L * 0.6);
          mark('paths');
          const sBud = T.budget * 0.35; let best = null;
          for (let r = 0; r < Math.max(1, T.restarts) && (r === 0 || _ogNow() - t0 < sBud); r++) {
            const P0 = r === 0 && m > 2 ? _ogClPivotMDS(D, m, rnd) : T.init3d && m > 3 && (T.init3d === 'all' || r % 2) ? _tm3d(D, m, rnd, T) : NC.map(() => ({ x: (rnd() - 0.5) * 400, y: (rnd() - 0.5) * 400 }));
            const start = rec ? P0.map((p) => ({ x: p.x, y: p.y })) : null;
            if (tr) { tr.restart(r); tr.snap(r === 0 && m > 2 ? 'tm-start' : 'restart', P0, { room: roomInfo, groups: com ? new Set(com).size : 0 }); }
            _ogClStress(P0, D, T.sweeps, rnd, t0 + sBud); _ogClSeparate(P0, NC, 12, 120); if (tr) tr.snap('separate', P0);
            const x = EC2.length <= 2500 ? _ogClCrossings(P0, EC2) : 0; if (!best || x < best.x) best = { x, P: P0, r, start };
          }
          PC = best.P; mark('stress'); if (tr) tr.keepRestart(best.r);
          if (rec) { snap('start', fullOf(best.start), { room: roomInfo, restart: best.r, groups: com ? new Set(com).size : 0 }); snap('stress', fullOf(PC), { room: roomInfo, restart: best.r, crossings: best.x }); }
          const left = () => Math.max(20, T.budget - (_ogNow() - t0));
          // coreRoom: the core's crossing swaps and moves off links see each anchor as big as the room it keeps for its parts
          const NR = T.coreRoom ? core.map((v, k) => ({ w: NC[k].w + 2 * T.coreRoom * R[k], h: NC[k].h + 2 * T.coreRoom * R[k] })) : NC;
          if (EC2.length && EC2.length <= 2500) {
            if (T.finCross) { _ogClFinCross(PC, NR, EC2, Math.min(m <= 30 ? 150 : 300, left() / 3) * (T.coreX || 1), seed); _ogClSeparate(PC, NR, 12, 120); }
            if (T.finThru) _ogClFinThru(PC, NR, EC2, 12, 10, left() / 3);
            if (T.coreTight) { _ogClFinTight(PC, NC, EC2, 12, 26, left() / 2); if (T.coreThru2) _ogClFinThru(PC, NR, EC2, 8, 10, left() / 2); }
          }
          mark('coreClean');
          snap('coreClean', fullOf(PC), { room: roomInfo });
        }
        // the time the core's last checks took (often finding nothing to move) goes to a frame of their own, not to the first part placed
        if (tr && m > 1 && EC2.length) tr.snap('thru', PC);
        if (tr) tr.map = null;
        const P = new Array(n), placed = new Uint8Array(n); core.forEach((v, k) => { P[v] = PC[k]; placed[v] = 1; });
        // 4. units, largest first, each into the most open slice round its anchor
        let cx = 0, cy = 0; core.forEach((v) => { cx += P[v].x / m; cy += P[v].y / m; });
        const segs = [], GR = T.grid ? _tmGrid(L * 0.5, 10) : null;
        EE.forEach((e) => { if (placed[e.s] && placed[e.t]) { segs.push([P[e.s], P[e.t], e.s, e.t]); if (GR) GR.addSeg(P[e.s], P[e.t], e.s, e.t); } });
        if (GR) core.forEach((v) => GR.addBox(v, P[v], N[v]));
        const gapOf = new Array(n).fill(40); EE.forEach((e) => { [e.s, e.t].forEach((v) => { if (unitOf[v] >= 0) gapOf[v] = Math.max(gapOf[v], e.lab + 16); }); });
        const Lu = T.unitGap * L, leafOf = new Array(n).fill(-1);
        const order = units.map((u, k) => k).sort((a, b) => units[b].nodes.length - units[a].nodes.length || a - b);
        for (const k of order) {
          const U = units[k], a = U.anchor, inU = new Set(U.nodes);
          if (U.nodes.length === 1 && !T.singlesBySlice) { leafOf[U.nodes[0]] = a; continue; }
          // BFS tree from the anchor inside the unit
          const dep = new Map([[a, 0]]), tpar = new Map(), ch = new Map([[a, []]]), q = [a];
          for (let i = 0; i < q.length; i++) { const v = q[i]; for (const w of adj[v]) if (inU.has(w) && !dep.has(w)) { dep.set(w, dep.get(v) + 1); tpar.set(w, v); ch.set(w, []); ch.get(v).push(w); q.push(w); } }
          const lc = new Map(); for (let i = q.length - 1; i >= 0; i--) { const v = q[i], c = ch.get(v); lc.set(v, c.length ? c.reduce((s, w) => s + lc.get(w), 0) : 1); }
          const dmax = Math.max(...U.nodes.map((v) => dep.get(v))), leaves = lc.get(a), wmax = Math.max(...U.nodes.map((v) => N[v].w));
          const r0 = Math.max(Lu, (N[a].w + wmax) / 2 + Math.max(...U.nodes.filter((v) => tpar.get(v) === a).map((v) => gapOf[v]))), need = r0 + (dmax - 1) * Lu + wmax / 2;
          const half = Math.min(Math.PI * 0.45, Math.max(0.25, leaves * (wmax + 24) / (2 * (r0 + (dmax - 1) * Lu)))), cap = need * 2.2;
          const out = Math.atan2(P[a].y - cy, P[a].x - cx), far = Math.hypot(P[a].x - cx, P[a].y - cy) > 1;
          let bestTh = 0, bestS = -Infinity, bestFr = 0; const segsA = GR ? null : segs.filter((s) => s[2] !== a && s[3] !== a);
          const ray = (th) => (GR ? GR.ray(P[a], Math.cos(th), Math.sin(th), cap, a) : _tmRay(P[a], Math.cos(th), Math.sin(th), cap, P, N, placed, segsA, a, 10));
          const tried = rec || tr ? [] : null;
          for (let d = 0; d < T.dirs; d++) {
            const th = d * 2 * Math.PI / T.dirs; let fr = Infinity;
            for (const off of [-half, -half / 2, 0, half / 2, half]) fr = Math.min(fr, ray(th + off) / (off ? Math.cos(off) * 0.5 + 0.5 : 1));
            const s = Math.min(fr, need * 1.5) / need + (far ? T.outward * Math.min(1, U.nodes.length / 4) * Math.cos(th - out) : 0) + (fr >= cap * 0.98 ? 0.3 * T.outward : 0);
            if (tried) tried.push([th, Math.min(fr, cap)]);
            if (s > bestS) { bestS = s; bestTh = th; bestFr = fr; }
          }
          // radial layout in the slice [bestTh - half, bestTh + half]
          const ang = new Map([[a, [bestTh - half, bestTh + half]]]), cntD = new Map(); U.nodes.forEach((v) => cntD.set(dep.get(v), (cntD.get(dep.get(v)) || 0) + 1));
          for (const v of q) { const [lo, hi] = ang.get(v); let x = lo; for (const w of ch.get(v)) { const span = (hi - lo) * lc.get(w) / lc.get(v); ang.set(w, [x, x + span]); x += span; } }
          for (const v of U.nodes) {
            const d = dep.get(v), [lo, hi] = ang.get(v), th = (lo + hi) / 2;
            let r = r0 + (d - 1) * Lu; r = Math.max(r, cntD.get(d) * (wmax + 24) / (2 * half));
            P[v] = { x: P[a].x + Math.cos(th) * r, y: P[a].y + Math.sin(th) * r * 0.85 }; placed[v] = 1;
          }
          EE.forEach((e) => { if ((inU.has(e.s) || inU.has(e.t)) && placed[e.s] && placed[e.t]) { segs.push([P[e.s], P[e.t], e.s, e.t]); if (GR) GR.addSeg(P[e.s], P[e.t], e.s, e.t); } });
          if (GR) U.nodes.forEach((v) => GR.addBox(v, P[v], N[v]));
          snap('unit', P, { anchor: a, nodes: U.nodes.slice(), wedge: { th: bestTh, half, r: need, free: Math.min(bestFr, cap), cap }, rays: tried, outward: far ? out : null });
          if (tr) tr.snap('tm-unit', P, { show: U.nodes, from: a, ov: { slice: { anchor: a, at: { x: P[a].x, y: P[a].y }, th: bestTh, half, r: need, free: Math.min(bestFr, cap), cap, outward: far ? out : null, rays: tried.map(([t, f]) => [+t.toFixed(4), Math.round(f)]) } } });
        }
        mark('units');
        for (let v = 0; v < n; v++) if (!P[v]) P[v] = { x: P[leafOf[v]] ? P[leafOf[v]].x : 0, y: P[leafOf[v]] ? P[leafOf[v]].y : 0 };
        const singles = leafOf.map((p, v) => (p >= 0 ? v : -1)).filter((v) => v >= 0);
        if (rec && singles.length) { const Q = P.slice(); singles.forEach((v) => (Q[v] = null)); snap('beforeLeaves', Q, { singles }); }
        if (singles.length) _ogClPlaceLeaves(P, N, EE, leafOf, gapOf, L, 10, false, t0 + T.budget);
        mark('leaves');
        if (singles.length) snap('leaves', P, { singles });
        _ogClSeparate(P, N, 12, 120); if (tr) { tr.snap('separate', P); tr.tmPhase = 'fin'; }
        if (EE.length <= 2500) { _ogClFinThru(P, N, EE, 6, 10, Math.max(20, T.budget - (_ogNow() - t0)) / 2); if (T.endTight) { // kept only if it leaves no more links too short for their names
          const sn = T.nameGuard === false ? 0 : _tmShortNames(P, N, EE), keep = sn >= 0 && T.nameGuard !== false ? P.map((p) => ({ x: p.x, y: p.y })) : null;
          _ogClFinTight(P, N, EE, T.endTightR || 6, 26, Math.min(T.endTightMs || 1e9, Math.max(20, T.budget - (_ogNow() - t0))));
          if (keep && _tmShortNames(P, N, EE) > sn) keep.forEach((q, i) => { P[i].x = q.x; P[i].y = q.y; }); } }
        mark('finish');
        snap('finish', P);
        if (T.shrink) { const kept = _tmShrink(P, N, EE, T, t0); snap('shrink', P, { kept }); }
        mark('shrink');
        return { pos: P, stage, units: units.length, core: m, algo: 'tidymycelium', rec };
      }

      // Pull in: the whole drawing shrinks toward its center a step at a time, boxes pushed apart after each step.
      //   strict: a step is kept only when it adds no crossing and no link through a class;
      //   slack: a step is kept while the problems stay within shrinkSlack x links of where they started (the clean-up repairs);
      //   repair: after each step a short crossing pass and links-off-classes pass, then kept only when nothing got worse.
      // Returns how many steps were kept.
      // named links too short for their name: the gap between the two boxes (with their margins) under the name's width
      const _tmShortNames = (P, N, EE) => { let c = 0; for (const e of EE) if (e.lab && Math.hypot(P[e.s].x - P[e.t].x, P[e.s].y - P[e.t].y) < (N[e.s].w + N[e.t].w) / 2 + e.lab) c++; return c; };
      function _tmShrink(P, N, EE, T, t0) {
        const n = P.length; if (n > 600 || EE.length > 1500) return 0;
        const E2 = EE.map((e) => ({ s: e.s, t: e.t })), cost = (Q) => { const m = _ogPlacementMetrics(Q, N, E2); return m.cross + m.thru + 1000 * m.ov + (T.nameGuard === false ? 0 : _tmShortNames(Q, N, EE)); };
        const mode = T.shrink === true ? 'strict' : T.shrink, c0 = cost(P), lim = mode === 'slack' ? c0 + Math.max(1, Math.round(T.shrinkSlack * E2.length)) : Infinity;
        let cur = c0, f = T.shrinkF, kept = 0; const end = _ogNow() + T.shrinkMs;
        while (_ogNow() < end && f < 0.995) {
          let cx = 0, cy = 0; P.forEach((p) => { cx += p.x / n; cy += p.y / n; });
          const Q = P.map((p) => ({ x: cx + (p.x - cx) * f, y: cy + (p.y - cy) * f })); _ogClSeparate(Q, N, 12, 60);
          if (mode === 'repair') { _ogClFinCross(Q, N, E2, 15, 7); _ogClSeparate(Q, N, 12, 60); _ogClFinThru(Q, N, E2, 2, 10, 15); }
          const c = cost(Q);
          if (mode === 'slack' ? c <= lim : c <= cur) { Q.forEach((q, i) => { P[i].x = q.x; P[i].y = q.y; }); cur = c; kept++; if (typeof _ogTr !== 'undefined' && _ogTr) _ogTr.snap('tm-shrink', P, { f }); } else f = 1 - (1 - f) / 2;
        }
        return kept;
      }

      // A start for the core found in 3-D: stress with a third axis, where parts can pass round each other, then the thinnest axis
      // squashed a little at a time while the stress goes on (a ball letting out its air), then dropped.
      function _tm3d(D, m, rnd, T) {
        const X = new Float64Array(m), Y = new Float64Array(m), Z = new Float64Array(m); let sc = 0; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) sc = Math.max(sc, D[i][j]);
        for (let i = 0; i < m; i++) { X[i] = (rnd() - 0.5) * sc; Y[i] = (rnd() - 0.5) * sc; Z[i] = (rnd() - 0.5) * sc; }
        const sweep = (zf) => { _ogWorkN[3] += m * m * 1.5;
          for (let i = 0; i < m; i++) { const Di = D[i]; let nx = 0, ny = 0, nz = 0, den = 0;
            for (let j = 0; j < m; j++) { if (i === j) continue; const d = Di[j], w = 1 / (d * d); let dx = X[i] - X[j], dy = Y[i] - Y[j], dz = Z[i] - Z[j], cur = Math.sqrt(dx * dx + dy * dy + dz * dz);
              if (cur < 1e-3) { dx = rnd() - 0.5; dy = rnd() - 0.5; dz = rnd() - 0.5; cur = Math.sqrt(dx * dx + dy * dy + dz * dz); }
              nx += w * (X[j] + d * dx / cur); ny += w * (Y[j] + d * dy / cur); nz += w * (Z[j] + d * dz / cur); den += w; }
            X[i] = nx / den; Y[i] = ny / den; Z[i] = (nz / den) * zf; } };
        const s3 = T.sweeps3d || 60; for (let k = 0; k < s3; k++) sweep(1);
        // turn so that z is the thinnest axis (power iteration on the covariance for the two widest axes)
        let mx = 0, my = 0, mz = 0; for (let i = 0; i < m; i++) { mx += X[i] / m; my += Y[i] / m; mz += Z[i] / m; }
        const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (let i = 0; i < m; i++) { const v = [X[i] - mx, Y[i] - my, Z[i] - mz]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += v[a] * v[b]; }
        const pw = (M, o) => { let v = [rnd() + 0.1, rnd() + 0.1, rnd() + 0.1]; for (let it = 0; it < 60; it++) { if (o) { const d = v[0] * o[0] + v[1] * o[1] + v[2] * o[2]; v = v.map((x, k) => x - d * o[k]); }
          const w = [0, 1, 2].map((a) => M[a][0] * v[0] + M[a][1] * v[1] + M[a][2] * v[2]); const l = Math.hypot(...w) || 1; v = w.map((x) => x / l); } return v; };
        const e1 = pw(C), e2 = pw(C, e1), e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        for (let i = 0; i < m; i++) { const v = [X[i] - mx, Y[i] - my, Z[i] - mz]; X[i] = v[0] * e1[0] + v[1] * e1[1] + v[2] * e1[2]; Y[i] = v[0] * e2[0] + v[1] * e2[1] + v[2] * e2[2]; Z[i] = v[0] * e3[0] + v[1] * e3[1] + v[2] * e3[2]; }
        for (let k = 0; k < (T.flat3d || 12); k++) sweep(T.squash3d || 0.7);
        return Array.from({ length: m }, (_, i) => ({ x: X[i], y: Y[i] }));
      }

      // One layout, a few tries: the placement (before the clean-up) with tm.tries seeds, the best by Best Read's own choice score.
      // Links per class in the 2-core (what is left once every class with one link or none is peeled off, again and again)
      function _tmCoreDensity(n, edges) {
        const adj = Array.from({ length: n }, () => new Set()); edges.forEach((e) => { if (e[0] !== e[1]) { adj[e[0]].add(e[1]); adj[e[1]].add(e[0]); } });
        const deg = adj.map((s) => s.size), gone = new Array(n).fill(false); let q = deg.map((d, i) => (d <= 1 ? i : -1)).filter((i) => i >= 0);
        while (q.length) { const nq = []; for (const v of q) { if (gone[v]) continue; gone[v] = true; adj[v].forEach((w) => { if (!gone[w] && --deg[w] <= 1) nq.push(w); }); } q = nq; }
        let c = 0, e = 0; for (let v = 0; v < n; v++) if (!gone[v]) { c++; adj[v].forEach((w) => { if (!gone[w]) e++; }); }
        return c ? e / 2 / c : 0;
      }
      // A dense core (more than denseCore links per class) is placed as Mycelium places it: only one-link classes set aside, no room
      // kept round them (rings round busy classes count every neighbor instead), groups found on the whole graph, links inside a
      // group 0.85 and between groups 1.6 times the usual length, and a last tightening of the core. Found over 3 seeds on 62 graphs.
      const _TM_DENSE = { K: 1, room: 0, ringAll: true, comAll: true, coreTight: true, coreThru2: true, pods: 1.6, podIn: 0.85, sweeps: 120 };
      // The default places with room (core links twice the usual length, the usual length 170: the fewest problems) and then takes
      // the room back in bands and islands that take along what is in their way. prefer 'smaller' places tighter (150, core links
      // 1.6 times, links on graphs over 100 classes at 200 rather than 260) and its bands take along more: smaller drawings, a few
      // more problems. prefer 'faster' gives the core one start and fewer sweeps and takes in less: about 40% less time, a few
      // more problems and larger drawings. Measured over 62 graphs (docs/ONTOLOGY-LAYOUT-ALGORITHMS.md).
      const _TM_VAR = { smaller: { L: 150, pods: 1.6, podIn: 1.6, Lbig: 200, cp: { lasso: 8, bandMs: 60 } },
        faster: { after: { restarts: 1, sweeps: 60, budget: 300 }, cp: { lasso: 0, bandMs: 8, bandRounds: 1 } } };
      _TM_VAR.smallest = _TM_VAR.smaller;
      function _tmBest(items, edges, opts) {
        const o0 = opts || {}, vb = _TM_VAR[o0.variant] || {}, T0 = { ..._TM_DEF, ...vb, ...(o0.tm || {}) }, dense = T0.denseCore && _tmCoreDensity(items.length, edges) > T0.denseCore;
        const big = T0.budgetBig && items.length > 100 ? { budget: T0.budgetBig } : {}; // a big graph: less time, as Mycelium gives it
        const o = { ...o0, tm: { ...vb, ...(dense ? _TM_DENSE : {}), ...big, ...(vb.after || {}), ...(o0.tm || {}) } }, T = { ..._TM_DEF, ...(o.tm || {}) }, k = Math.max(1, T.tries || 1);
        if (k === 1) { const r = _tmLayout(items, edges, o); r.dense = dense; return r; }
        const N = items.map((it) => ({ w: it.w + 16, h: it.h + 12 })), E2 = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] }));
        let best = null; const t0 = _ogNow();
        for (let i = 0; i < k; i++) {
          if (i && _ogNow() - t0 > (T.triesMs || 400)) break;
          const r = _tmLayout(items, edges, { ...o, tryName: 'Try ' + (i + 1), rec: o.rec ? [] : null, seed: (o.seed || 1) + 1000 * i, tm: { ...T, budget: T.budget / (T.split ? k : 1), ...(T.altPods && i % 2 ? { pods: 1, podIn: 1 } : {}) } });
          const pm = _ogPlacementMetrics(r.pos, N, E2), s = T.choose === 'p1' ? pm.cross + pm.thru + 100 * pm.ov + pm.len / 1e4 : _ogChoiceScore(pm);
          if (typeof _ogTr !== 'undefined' && _ogTr) _ogTr.score('Try ' + (i + 1), s);
          if (!best || s < best.s) best = { s, r, i };
          if (T.choose === 'p1' && best.s < 1) break; // nothing left to improve
        }
        if (typeof _ogTr !== 'undefined' && _ogTr) _ogTr.chosen('Try ' + (best.i + 1));
        if (o.rec) { o.rec.push(...best.r.rec); best.r.recTry = best.i; best.r.recTries = k; }
        return best.r;
      }

      // The pull-in at the very end (after the clean-up): the whole drawing shrinks toward its middle while that adds no crossing,
      // no link through a class and no overlap; parts that have no problem are pulled in too.
      function _tmEndPull(P, items, edges, ms, f) {
        const N = items.map((it) => ({ w: it.w + 16, h: it.h + 12 })), EE = edges.filter((e) => e[0] !== e[1]).map((e) => ({ s: e[0], t: e[1] }));
        return _tmShrink(P, N, EE, { shrink: 'strict', shrinkF: f || 0.8, shrinkMs: ms || 100 }, 0);
      }
      _tmBest.endPull = _tmEndPull;

      // The last step (after the clean-up, before the links are drawn): empty space taken in.
      // Take in empty space: each class, carrying every part that hangs from it, steps toward the middle, toward the classes it
      // links to, or toward the class it hangs from, while that adds no crossing and no link through a class, keeps boxes `gap`
      // apart and leaves each link room for its name. Outermost first; a class that could not move is tried again only once
      // something near it has moved. A grid of cells holds the boxes and links, so each try looks only at what is nearby.
      function _tmCX(ax, ay, bx, by, cx, cy, dx, dy) { const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
        if (d1 * d2 >= 0) return false; const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx); return d3 * d4 < 0; }
      function _tmCB(ax, ay, bx, by, x0, y0, x1, y1) { let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
        const cl = (p, q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
        return cl(-dx, ax - x0) && cl(dx, x1 - ax) && cl(-dy, ay - y0) && cl(dy, y1 - ay) && t0 <= t1; }
      function _tmCompact(P, boxes, lay, v) {
        const o = v || {}, n = P.length, LE = lay.filter((e) => e[0] !== e[1]), E = LE.map((e) => [e[0], e[1]]), m = E.length, pad = o.pad ?? 9, gap = o.gap ?? 20, ms = o.ms ?? 300, maxR = o.rounds ?? 12, minL = o.minL;
        if (n < 2) return P;
        const adj = Array.from({ length: n }, () => []); E.forEach((e, k) => { adj[e[0]].push(k); adj[e[1]].push(k); });
        const other = (k, u) => (E[k][0] === u ? E[k][1] : E[k][0]);
        // the parts that hang from each class: one-link classes peeled again and again
        const par = new Array(n).fill(-1), left = adj.map((l, u) => new Set(l.map((k) => other(k, u)))), gone = new Array(n).fill(false);
        let q = [...Array(n).keys()].filter((u) => left[u].size === 1);
        while (q.length) { const nq = []; for (const u of q) { if (gone[u] || left[u].size !== 1) continue; const p = [...left[u]][0]; if (left[p].size <= 1 && !gone[p] && p < u) continue;
          gone[u] = true; par[u] = p; left[p].delete(u); if (left[p].size === 1) nq.push(p); } q = nq; }
        const ch = Array.from({ length: n }, () => []); par.forEach((p, u) => p >= 0 && ch[p].push(u));
        const carry = Array.from({ length: n }, (_, u) => { const out = [u], st = [...ch[u]]; while (st.length) { const w = st.pop(); out.push(w); st.push(...ch[w]); } return out; });
        const X = new Float64Array(n), Y = new Float64Array(n); P.forEach((p, i) => { X[i] = p.x; Y[i] = p.y; });
        const hw = boxes.map((b) => b.w / 2), hh = boxes.map((b) => b.h / 2);
        const clear = (k) => { const [a, b] = E[k], dx = Math.abs(X[a] - X[b]), dy = Math.abs(Y[a] - Y[b]), d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
          const ext = (w) => Math.min(ux ? hw[w] / ux : 1e9, uy ? hh[w] / uy : 1e9); return d - ext(a) - ext(b); };
        // room along each link for its name: the name's width (links[3]); a link without one (no name drawn) keeps 24 px (minL: a
        // length for links whose names are not known)
        const need = E.map((e, k) => Math.min(LE[k][3] ? LE[k][3] + (o.nameGap ?? 12) : LE[k].length <= 3 && minL != null ? minL : (o.bare ?? 24), clear(k)) - 0.5);
        // grid
        const CS = 140, G = new Map(), key = (i, j) => i * 65536 + j;
        const cellsOf = (x0, y0, x1, y1, f) => { for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++) for (let j = Math.floor(y0 / CS); j <= Math.floor(y1 / CS); j++) f(key(i, j)); };
        const cell = (c) => { let g = G.get(c); if (!g) G.set(c, (g = { b: new Set(), e: new Set(), t: 0 })); return g; };
        const bB = (u) => [X[u] - hw[u] - gap, Y[u] - hh[u] - gap, X[u] + hw[u] + gap, Y[u] + hh[u] + gap];
        const eB = (k) => { const [a, b] = E[k]; return [Math.min(X[a], X[b]), Math.min(Y[a], Y[b]), Math.max(X[a], X[b]), Math.max(Y[a], Y[b])]; };
        // the hot paths walk the cells directly (no closures per cell)
        const put = (bb, kind, id, add) => { const i0 = Math.floor(bb[0] / CS), i1 = Math.floor(bb[2] / CS), j0 = Math.floor(bb[1] / CS), j1 = Math.floor(bb[3] / CS);
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = i * 65536 + j; if (add) cell(c)[kind].add(id); else { const g = G.get(c); if (g) g[kind].delete(id); } } };
        const addB = (u) => put(bB(u), 'b', u, true), delB = (u) => put(bB(u), 'b', u, false), addE = (k) => put(eB(k), 'e', k, true), delE = (k) => put(eB(k), 'e', k, false);
        for (let u = 0; u < n; u++) addB(u);
        for (let k = 0; k < m; k++) addE(k);
        const seenB = new Int32Array(n), seenE = new Int32Array(m); let ep = 0;
        const nearB = (bb, f) => { ep++; const i0 = Math.floor(bb[0] / CS), i1 = Math.floor(bb[2] / CS), j0 = Math.floor(bb[1] / CS), j1 = Math.floor(bb[3] / CS);
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const g = G.get(i * 65536 + j); if (g) for (const w of g.b) if (seenB[w] !== ep) { seenB[w] = ep; _ogWorkN[4] += 3; f(w); } } };
        const nearE = (bb, f) => { ep++; const i0 = Math.floor(bb[0] / CS), i1 = Math.floor(bb[2] / CS), j0 = Math.floor(bb[1] / CS), j1 = Math.floor(bb[3] / CS);
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const g = G.get(i * 65536 + j); if (g) for (const k of g.e) if (seenE[k] !== ep) { seenE[k] = ep; _ogWorkN[4] += 3; f(k); } } };
        // two or more links between the same two classes are drawn as arcs that bow out about 12 px each way: such a link is wider
        const mult = new Map(); E.forEach(([a, b]) => { const kk = Math.min(a, b) * 1e6 + Math.max(a, b); mult.set(kk, (mult.get(kk) || 0) + 1); });
        const padK = E.map(([a, b]) => pad + (o.arcPad ?? 12) * Math.max(0, mult.get(Math.min(a, b) * 1e6 + Math.max(a, b)) - 1));
        const pM = Math.max(pad, ...padK);
        const thru = (k, w) => { const [a, b] = E[k], p = padK[k]; return a !== w && b !== w && _tmCB(X[a], Y[a], X[b], Y[b], X[w] - hw[w] - p, Y[w] - hh[w] - p, X[w] + hw[w] + p, Y[w] + hh[w] + p); };
        const inS = new Int32Array(n), inK = new Int32Array(m); let sp = 0;
        // midNames (an app that draws each link's name at the middle of the link, this many px high): a name tag that covers a
        // class (its ends included) or another tag counts as a link through a class, so the take-in never adds one
        const TH = o.midNames || 0, tagW = LE.map((e) => e[3] || 0), tagM = Math.max(0, ...tagW) / 2 + TH;
        const tagBox = (w, k) => { const mx = (X[E[k][0]] + X[E[k][1]]) / 2, my = (Y[E[k][0]] + Y[E[k][1]]) / 2, ex = Math.abs(X[w] - mx), ey = Math.abs(Y[w] - my);
          if (boxes[w].shape === 'circle') return Math.hypot(Math.max(0, ex - tagW[k] / 2), Math.max(0, ey - TH / 2)) < (boxes[w].r || hw[w]);
          return ex < hw[w] + tagW[k] / 2 && ey < hh[w] + TH / 2; };
        const tagTag = (k, j) => !(Math.min(E[k][0], E[k][1]) === Math.min(E[j][0], E[j][1]) && Math.max(E[k][0], E[k][1]) === Math.max(E[j][0], E[j][1])) && Math.abs(X[E[k][0]] + X[E[k][1]] - X[E[j][0]] - X[E[j][1]]) / 2 < (tagW[k] + tagW[j]) / 2 && Math.abs(Y[E[k][0]] + Y[E[k][1]] - Y[E[j][0]] - Y[E[j][1]]) / 2 < TH;
        const tagRect = (k, m) => { const mx = (X[E[k][0]] + X[E[k][1]]) / 2, my = (Y[E[k][0]] + Y[E[k][1]]) / 2; return [mx - tagW[k] / 2 - m, my - TH / 2 - m, mx + tagW[k] / 2 + m, my + TH / 2 + m]; };
        function tags(S, ks) { let t = 0;
          for (const k of ks) { if (!tagW[k]) continue; const bb = tagRect(k, pM);
            nearB(bb, (w) => { if (tagBox(w, k)) t++; }); for (const u of S) if (tagBox(u, k)) t++;
            nearE(tagRect(k, tagM), (j) => { if (tagW[j] && tagTag(k, j)) t++; }); for (const j of ks) if (j > k && tagW[j] && tagTag(k, j)) t++; }
          for (const u of S) nearE([X[u] - hw[u] - tagM, Y[u] - hh[u] - tagM, X[u] + hw[u] + tagM, Y[u] + hh[u] + tagM], (j) => { if (tagW[j] && tagBox(u, j)) t++; });
          return t; }
        function cost(S, ks, lim, rigid) { // rigid: S moves as one block, so links inside it keep their crossings with each other // crossings and links through classes that touch S (the moved boxes and links are off the grid while tried)
          let c = 0, t = 0;
          for (const k of ks) { const [a, b] = E[k];
            nearE(eB(k), (j) => { const [p, r] = E[j]; if (p === a || p === b || r === a || r === b) return; if (_tmCX(X[a], Y[a], X[b], Y[b], X[p], Y[p], X[r], Y[r])) c++; });
            const ink = rigid && inS[a] === sp && inS[b] === sp; for (const j of ks) if (j > k) { const [p, r] = E[j]; if (ink && inS[p] === sp && inS[r] === sp) continue; if (p === a || p === b || r === a || r === b) continue; if (_tmCX(X[a], Y[a], X[b], Y[b], X[p], Y[p], X[r], Y[r])) c++; }
            const bb = eB(k), pk = padK[k]; nearB([bb[0] - pk, bb[1] - pk, bb[2] + pk, bb[3] + pk], (w) => { if (thru(k, w)) t++; });
            if (lim && (c > lim[0] || t > lim[1])) return [c, t]; } // already worse: no need to count on
          for (const u of S) { nearE([X[u] - hw[u] - pM, Y[u] - hh[u] - pM, X[u] + hw[u] + pM, Y[u] + hh[u] + pM], (k) => { if (thru(k, u)) t++; });
            for (const k of ks) if (!(rigid && inS[E[k][0]] === sp && inS[E[k][1]] === sp) && thru(k, u)) t++; if (lim && t > lim[1]) return [c, t]; }
          if (TH) t += tags(S, ks);
          return [c, t]; }
        // two links from the same class lying on each other: within 4 px for more than 12 px outside the class's box
        const onLine = (k, j) => { const [a, b] = E[k], [p, r] = E[j]; const s = a === p || a === r ? a : b === p || b === r ? b : -1; if (s < 0) return false;
          const u = s === a ? b : a, w = s === p ? r : p; if (u === w) return false; _ogWorkN[4] += 3; const x1 = X[u] - X[s], y1 = Y[u] - Y[s], x2 = X[w] - X[s], y2 = Y[w] - Y[s];
          const l1 = Math.hypot(x1, y1) || 1, l2 = Math.hypot(x2, y2) || 1; if (x1 * x2 + y1 * y2 <= 0) return false; const sn = Math.abs(x1 * y2 - y1 * x2) / l1 / l2;
          const ux = Math.abs(x1) / l1, uy = Math.abs(y1) / l1, ex = Math.min(ux ? hw[s] / ux : 1e9, uy ? hh[s] / uy : 1e9);
          return Math.min(l1, l2, sn > 1e-6 ? 4 / sn : 1e9) - ex > 12; };
        const lov = o.lineOv !== false;
        function onLines(ks) { if (!lov) return 0; let c = 0; for (const k of ks) for (const e of E[k]) for (const j of adj[e]) if (j !== k && (inK[j] !== sp || j > k) && onLine(k, j)) c++; return c; }
        function clash(S, ks) { _ogWorkN[5]++;
          for (const k of ks) if (clear(k) < need[k]) return 'name';
          for (const u of S) { let hit = false; nearB(bB(u), (w) => { if (!hit && Math.abs(X[u] - X[w]) < hw[u] + hw[w] + gap && Math.abs(Y[u] - Y[w]) < hh[u] + hh[w] + gap) hit = true; }); if (hit) return 'gap'; }
          for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const u = S[i], w = S[j]; if (Math.abs(X[u] - X[w]) < hw[u] + hw[w] + 1 && Math.abs(Y[u] - Y[w]) < hh[u] + hh[w] + 1) return 'gap'; }
          return ''; }
        // repelled, not passed through: a class may not cross another link on its way (its box's corners and middle swept along the move)
        function sweeps(S, ox, oy) {
          for (let i = 0; i < S.length; i++) { const u = S[i], dx = X[u] - ox[i], dy = Y[u] - oy[i];
            const bb = [Math.min(ox[i], X[u]) - hw[u], Math.min(oy[i], Y[u]) - hh[u], Math.max(ox[i], X[u]) + hw[u], Math.max(oy[i], Y[u]) + hh[u]]; let hit = false;
            nearE(bb, (k) => { if (hit) return; const [a, b] = E[k]; if (inS[a] === sp || inS[b] === sp) return;
              for (const [sx, sy] of [[0, 0], [-hw[u], -hh[u]], [hw[u], -hh[u]], [-hw[u], hh[u]], [hw[u], hh[u]]]) if (_tmCX(ox[i] + sx, oy[i] + sy, X[u] + sx, Y[u] + sy, X[a], Y[a], X[b], Y[b])) { hit = true; return; } });
            if (hit) return true; }
          return false; }
        const t0 = _ogNow(), failAt = new Float64Array(n).fill(-1); let moves = 0, rounds = 0, tick = 1, fixed = 0;
        // a class that a link runs through (or passes within pad of) is pushed, with what hangs from it, just clear of the line,
        // when that leaves fewer crossings plus links through classes
        function unThru() {
          for (let w = 0; w < n; w++) { let ks0 = []; nearE([X[w] - hw[w] - pM, Y[w] - hh[w] - pM, X[w] + hw[w] + pM, Y[w] + hh[w] + pM], (k) => { if (thru(k, w)) ks0.push(k); });
            for (const k of ks0) { const [a, b] = E[k]; if (!thru(k, w)) continue; let nx = -(Y[b] - Y[a]), ny = X[b] - X[a]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
              const d = (X[w] - X[a]) * nx + (Y[w] - Y[a]) * ny, sg = d < 0 ? -1 : 1, ext = hw[w] * Math.abs(nx) + hh[w] * Math.abs(ny), sh = ext + pad + 1.5 - Math.abs(d);
              const S = carry[w].includes(a) || carry[w].includes(b) ? [w] : carry[w]; sp++; S.forEach((x) => (inS[x] = sp)); const ks = []; S.forEach((x) => adj[x].forEach((j) => { if (inK[j] !== sp) { inK[j] = sp; ks.push(j); } }));
              S.forEach(delB); ks.forEach(delE); const ox = S.map((x) => X[x]), oy = S.map((x) => Y[x]), c0 = cost(S, ks); let ok = false;
              for (const f of [1, 1.6, -1]) { const s2 = f < 0 ? -(ext + pad + 1.5 + Math.abs(d)) : sh * f; S.forEach((x, i) => { X[x] = ox[i] + sg * s2 * nx; Y[x] = oy[i] + sg * s2 * ny; });
                if (!clash(S, ks)) { const c1 = cost(S, ks, c0); if (c1[0] <= c0[0] && c1[0] + c1[1] < c0[0] + c0[1]) { ok = true; break; } } }
              if (!ok) S.forEach((x, i) => { X[x] = ox[i]; Y[x] = oy[i]; }); else fixed++;
              S.forEach(addB); ks.forEach(addE); } } }
        unThru();
        const WHY = { name: 0, gap: 0, sweep: 0, cross: 0, thru: 0, line: 0 }; let GRP = null; if (o.groups !== false && n >= 12) { const top = [...Array(n).keys()].filter((u) => par[u] < 0), ti = new Map(top.map((u, i) => [u, i]));
          const E3 = E.filter(([a, b]) => ti.has(a) && ti.has(b)).map(([a, b]) => [ti.get(a), ti.get(b), 1]);
          if (E3.length) { const c = _ogClMergeSmall(_ogClLouvain(top.length, E3), E3, 3), by = new Map(); top.forEach((u, i) => { if (!by.has(c[i])) by.set(c[i], []); by.get(c[i]).push(u); });
            GRP = [...by.values()].filter((g) => g.length >= 2 && g.length < top.length); } }
        const touched = (u) => { let t = 0; cellsOf(X[u] - 2 * CS, Y[u] - 2 * CS, X[u] + 2 * CS, Y[u] + 2 * CS, (c) => { const g = G.get(c); if (g && g.t > t) t = g.t; }); return t; };
        // a hanging part on the edge of the drawing turns round the class it hangs from, as a whole, into open space inside: only
        // when there is ample room there (twice the usual gap all round), it adds no crossing, no link through a class and no line on
        // a line, and the drawing's extent gets at least 3% smaller. Otherwise it stays outside, where there is room.
        let jumped = 0;
        // ample room: no other box within twice the usual gap of the part's new place
        const crowded = (S) => { for (const u of S) { let hit = false; const g2 = 2 * gap; nearB([X[u] - hw[u] - g2, Y[u] - hh[u] - g2, X[u] + hw[u] + g2, Y[u] + hh[u] + g2], (w) => { if (!hit && inS[w] !== sp && Math.abs(X[u] - X[w]) < hw[u] + hw[w] + g2 && Math.abs(Y[u] - Y[w]) < hh[u] + hh[w] + g2) hit = true; }); if (hit) return true; } return false; };
        function relocate() { if (o.jump === false) return 0; let got = 0;
          let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18; for (let i = 0; i < n; i++) { x0 = Math.min(x0, X[i] - hw[i]); x1 = Math.max(x1, X[i] + hw[i]); y0 = Math.min(y0, Y[i] - hh[i]); y1 = Math.max(y1, Y[i] + hh[i]); }
          const roots = [...Array(n).keys()].filter((u) => par[u] >= 0 && par[par[u]] < 0 || par[u] >= 0 && carry[u].length >= 1).filter((u) => par[u] >= 0);
          for (const u of roots) { if (_ogNow() - t0 > ms) break; const p = par[u], S = carry[u];
            // touches the extent? only a part on the edge of the drawing can make it smaller
            let edge = false; for (const w of S) if (X[w] - hw[w] <= x0 + 1 || X[w] + hw[w] >= x1 - 1 || Y[w] - hh[w] <= y0 + 1 || Y[w] + hh[w] >= y1 - 1) { edge = true; break; } if (!edge) continue;
            let a0 = 1e18, b0 = 1e18, a1 = -1e18, b1 = -1e18; for (let i = 0; i < n; i++) if (!S.includes(i)) { a0 = Math.min(a0, X[i] - hw[i]); a1 = Math.max(a1, X[i] + hw[i]); b0 = Math.min(b0, Y[i] - hh[i]); b1 = Math.max(b1, Y[i] + hh[i]); }
            const ext = () => { let p0 = a0, q0 = b0, p1 = a1, q1 = b1; for (const w of S) { p0 = Math.min(p0, X[w] - hw[w]); p1 = Math.max(p1, X[w] + hw[w]); q0 = Math.min(q0, Y[w] - hh[w]); q1 = Math.max(q1, Y[w] + hh[w]); } return (p1 - p0) * (q1 - q0); };
            sp++; S.forEach((x) => (inS[x] = sp)); const ks = []; S.forEach((x) => adj[x].forEach((q) => { if (inK[q] !== sp) { inK[q] = sp; ks.push(q); } }));
            S.forEach(delB); ks.forEach(delE); const ox = S.map((x) => X[x]), oy = S.map((x) => Y[x]), A0 = ext(), c0 = cost(S, ks), l0 = onLines(ks); let best = null;
            for (let dg = 15; dg < 360; dg += 15) for (const sc of [1, 0.75]) { const a = dg * Math.PI / 180, cs = Math.cos(a) * sc, sn = Math.sin(a) * sc;
              S.forEach((x, i) => { const dx = ox[i] - X[p], dy = oy[i] - Y[p]; X[x] = X[p] + dx * cs - dy * sn; Y[x] = Y[p] + dx * sn + dy * cs; });
              const A1 = ext(); if (A1 > A0 * 0.97 || best && A1 >= best.A) continue; if (clash(S, ks) || crowded(S)) continue;
              const c1 = cost(S, ks); if (c1[0] > c0[0] || c1[1] > c0[1] || onLines(ks) > l0) continue; best = { A: A1, x: S.map((x) => X[x]), y: S.map((x) => Y[x]) }; }
            if (best) { S.forEach((x, i) => { X[x] = best.x[i]; Y[x] = best.y[i]; }); got++; jumped++; tick++; S.forEach((w, i) => cellsOf(Math.min(ox[i], X[w]) - 1, Math.min(oy[i], Y[w]) - 1, Math.max(ox[i], X[w]) + 1, Math.max(oy[i], Y[w]) + 1, (c) => (cell(c).t = tick)));
              x0 = 1e18; y0 = 1e18; x1 = -1e18; y1 = -1e18; for (let i = 0; i < n; i++) { x0 = Math.min(x0, X[i] - hw[i]); x1 = Math.max(x1, X[i] + hw[i]); y0 = Math.min(y0, Y[i] - hh[i]); y1 = Math.max(y1, Y[i] + hh[i]); } }
            else S.forEach((x, i) => { X[x] = ox[i]; Y[x] = oy[i]; });
            S.forEach(addB); ks.forEach(addE); }
          return got; }
        // Bands and islands: everything beyond a line across the drawing (from each side and each corner, an outer sixth, a third or
        // half of the way in) moves inward as one block, the links across the line getting shorter. A class in the way is taken
        // along (the selection widens round it, as a lasso would) rather than blocking. Kept when nothing overlaps, every name
        // still fits, and the crossings, links through classes and links on links do not rise. Largest step first.
        let banded = 0, swung = 0; const BWHY = { name: 0, block: 0, lassoMax: 0, sweep: 0, cross: 0, thru: 0, line: 0, ok: 0 };
        function bands() { if (o.bands === false) return 0; let got = 0; const inB = new Int32Array(n); let bs = 0; const tb = _ogNow(), bms = o.bandMs ?? 40, late = () => _ogNow() - t0 > ms || _ogNow() - tb > bms;
          for (let dir = 0; dir < 8; dir++) { if (late()) break; const a = dir * Math.PI / 4, ux = Math.cos(a), uy = Math.sin(a);
            for (const f of o.bandF || [1 / 6, 1 / 3, 1 / 2]) { if (late()) break;
              let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += X[i] / n; cy += Y[i] / n; }
              let s0 = 1e18, s1 = -1e18; const s = new Float64Array(n); for (let i = 0; i < n; i++) { s[i] = (X[i] - cx) * ux + (Y[i] - cy) * uy; s0 = Math.min(s0, s[i]); s1 = Math.max(s1, s[i]); }
              const D = s1 - s0, cut = s1 - f * D; if (D < 40) continue;
              for (const g of o.bandG || [0.06, 0.02]) { const d = g * D; if (d < 4) continue;
                bs++; let S = []; for (let i = 0; i < n; i++) if (s[i] > cut && inB[i] !== bs) for (const w of carry[i]) if (inB[w] !== bs) { inB[w] = bs; S.push(w); }
                if (!S.length || S.length >= n - 1) continue;
                // one try of the band: -2 kept, else the class in the way (or -1)
                const tryBand = () => { let ok = false, blk = -1;
                  sp++; S.forEach((x) => (inS[x] = sp)); const ks = []; S.forEach((x) => adj[x].forEach((q) => { if (inK[q] !== sp) { inK[q] = sp; ks.push(q); } }));
                  S.forEach(delB); ks.forEach(delE); const ox = S.map((x) => X[x]), oy = S.map((x) => Y[x]), mv = (t) => S.forEach((x, i) => { X[x] = ox[i] - ux * t; Y[x] = oy[i] - uy * t; });
                  mv(d); _ogWorkN[5]++; // scored (cost) only once the cheap checks below pass
                  let bad = false; for (const k of ks) if ((inS[E[k][0]] === sp) !== (inS[E[k][1]] === sp) && clear(k) < need[k]) { bad = true; blk = inS[E[k][0]] === sp ? E[k][1] : E[k][0]; break; }
                  if (!bad) for (const u of S) { nearB(bB(u), (w) => { if (blk < 0 && Math.abs(X[u] - X[w]) < hw[u] + hw[w] + gap && Math.abs(Y[u] - Y[w]) < hh[u] + hh[w] + gap) blk = w; }); if (blk >= 0) break; }
                  if (bad) BWHY.name++; else if (blk >= 0) BWHY.block++; else if (o.bandSweep !== false && sweeps(S, ox, oy)) BWHY.sweep++; else { mv(0); const c0 = cost(S, ks, null, true); c0.push(onLines(ks)); mv(d); const c1 = cost(S, ks, c0, true), l1 = onLines(ks); if (c1[0] <= c0[0] && c1[1] <= c0[1] && l1 <= c0[2]) { ok = true; BWHY.ok++; } else { BWHY[c1[0] > c0[0] ? 'cross' : c1[1] > c0[1] ? 'thru' : 'line']++;
                    // a link across the line now running through a class: that class is taken along
                    if (c1[0] <= c0[0] && c1[1] > c0[1]) for (const k of ks) { if ((inS[E[k][0]] === sp) === (inS[E[k][1]] === sp)) continue; const bb = eB(k), pk = padK[k]; nearB([bb[0] - pk, bb[1] - pk, bb[2] + pk, bb[3] + pk], (w) => { if (blk < 0 && inS[w] !== sp && thru(k, w)) blk = w; }); if (blk >= 0) break; } } }
                  if (!ok) S.forEach((x, i) => { X[x] = ox[i]; Y[x] = oy[i]; });
                  S.forEach(addB); ks.forEach(addE); return ok ? -2 : blk; };
                // the part in the way, if it hangs from a class outside the band, first swings round that class into open space
                // inside the drawing (the drawing not growing, nothing new crossed or overlapped), clearing the band's way
                const swing = (blk) => { let h = blk; while (par[h] >= 0 && par[par[h]] >= 0) h = par[h]; if (par[h] < 0) return false;
                  const p = par[h], T = carry[h]; if (inB[p] === bs || T.length > Math.max(3, n / 4)) return false; for (const w of T) if (inB[w] === bs) return false;
                  sp++; T.forEach((x) => (inS[x] = sp)); const ks = []; T.forEach((x) => adj[x].forEach((q) => { if (inK[q] !== sp) { inK[q] = sp; ks.push(q); } }));
                  T.forEach(delB); ks.forEach(delE); const ox = T.map((x) => X[x]), oy = T.map((x) => Y[x]), c0 = cost(T, ks), l0 = onLines(ks), fits = [];
                  let a0 = 1e18, b0 = 1e18, a1 = -1e18, b1 = -1e18; for (let i = 0; i < n; i++) { a0 = Math.min(a0, X[i] - hw[i]); a1 = Math.max(a1, X[i] + hw[i]); b0 = Math.min(b0, Y[i] - hh[i]); b1 = Math.max(b1, Y[i] + hh[i]); }
                  for (let dg = 30; dg < 360; dg += 30) for (const sc of [1, 0.8]) { const an = dg * Math.PI / 180, cs = Math.cos(an) * sc, sn = Math.sin(an) * sc;
                    T.forEach((x, i) => { const dx = ox[i] - X[p], dy = oy[i] - Y[p]; X[x] = X[p] + dx * cs - dy * sn; Y[x] = Y[p] + dx * sn + dy * cs; });
                    let out = false; for (const w of T) if (X[w] - hw[w] < a0 || X[w] + hw[w] > a1 || Y[w] - hh[w] < b0 || Y[w] + hh[w] > b1) { out = true; break; } if (out) continue;
                    if (clash(T, ks) || (o.swingRoom !== false && crowded(T))) continue; const c1 = cost(T, ks, c0); if (c1[0] > c0[0] || c1[1] > c0[1] || onLines(ks) > l0) continue;
                    fits.push([T.map((x) => X[x]), T.map((x) => Y[x])]); }
                  T.forEach((x, i) => { X[x] = ox[i]; Y[x] = oy[i]; }); T.forEach(addB); ks.forEach(addE);
                  const put = (px, py) => { T.forEach(delB); ks.forEach(delE); T.forEach((x, i) => { X[x] = px[i]; Y[x] = py[i]; }); T.forEach(addB); ks.forEach(addE); };
                  for (const [px, py] of fits.slice(0, o.swingTries ?? 6)) { if (late()) break; put(px, py); if (tryBand() === -2) { swung++; return true; } put(ox, oy); }
                  return false; };
                let ok = false; for (let grow = 0; grow <= (o.lasso ?? 4); grow++) {
                  const blk = tryBand(); if (blk === -2) { ok = true; break; } if (blk < 0) break;
                  if (o.swing !== false && swing(blk)) { ok = true; break; }
                  // the lasso widens round the class in the way (with what hangs from it, or what it hangs from)
                  let r = blk; while (par[r] >= 0) r = par[r]; for (const w of carry[r]) if (inB[w] !== bs) { inB[w] = bs; S.push(w); } if (S.length >= n - 1) break; }
                if (ok) { got++; banded++; tick++; for (let i = 0; i < n; i++) s[i] = (X[i] - cx) * ux + (Y[i] - cy) * uy; break; } } } }
          if (got && typeof _ogTr !== 'undefined' && _ogTr) _ogTr.snap('compact', [...Array(n).keys()].map((i) => ({ x: X[i], y: Y[i] })));
          return got; }
        for (let b = 0; b < (o.bandRounds ?? 4) && bands(); b++);
        while (rounds < maxR && _ogNow() - t0 < ms) {
          const jg = relocate();
          rounds++; let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += X[i] / n; cy += Y[i] / n; }
          const order = [...Array(n).keys()].sort((a, b) => Math.hypot(X[b] - cx, Y[b] - cy) - Math.hypot(X[a] - cx, Y[a] - cy));
          let any = 0;
          for (const u of order) { if (_ogNow() - t0 > ms) break;
            if (failAt[u] >= 0 && touched(u) <= failAt[u]) continue;
            const S = carry[u]; sp++; S.forEach((w) => (inS[w] = sp)); const ks = []; S.forEach((w) => adj[w].forEach((k) => { if (inK[k] !== sp) { inK[k] = sp; ks.push(k); } }));
            const nb = adj[u].map((k) => other(k, u)).filter((w) => inS[w] !== sp); let bx = 0, by = 0; nb.forEach((w) => { bx += X[w] / nb.length; by += Y[w] / nb.length; });
            const cands = []; for (const f of o.fs || [0.3, 0.12]) { cands.push([(cx - X[u]) * f, (cy - Y[u]) * f]); if (nb.length) cands.push([(bx - X[u]) * f, (by - Y[u]) * f]); if (par[u] >= 0) cands.push([(X[par[u]] - X[u]) * f, (Y[par[u]] - Y[u]) * f]); if (o.axis !== false) { cands.push([0, (cy - Y[u]) * f]); cands.push([(cx - X[u]) * f, 0]); } }
            S.forEach(delB); ks.forEach(delE);
            const ox = S.map((w) => X[w]), oy = S.map((w) => Y[w]); let ok = false, c0 = null; // the count before, only once a try passes the quick checks
            for (const [mx, my] of cands) { if (Math.abs(mx) + Math.abs(my) < 3) continue;
              S.forEach((w, i) => { X[w] = ox[i] + mx; Y[w] = oy[i] + my; });
              const cl = clash(S, ks); if (cl) WHY[cl]++; else if (sweeps(S, ox, oy)) WHY.sweep++; else { if (!c0) { const nx = S.map((w) => X[w]), ny = S.map((w) => Y[w]); S.forEach((w, i) => { X[w] = ox[i]; Y[w] = oy[i]; }); c0 = cost(S, ks); c0.push(onLines(ks)); S.forEach((w, i) => { X[w] = nx[i]; Y[w] = ny[i]; }); } const c1 = cost(S, ks, c0); if (c1[0] <= c0[0] && c1[1] <= c0[1] && onLines(ks) <= c0[2]) { ok = true; break; } WHY[c1[0] > c0[0] ? 'cross' : c1[1] > c0[1] ? 'thru' : 'line']++; } }
            if (!ok) S.forEach((w, i) => { X[w] = ox[i]; Y[w] = oy[i]; });
            S.forEach(addB); ks.forEach(addE);
            if (ok) { any++; moves++; tick++; S.forEach((w, i) => cellsOf(Math.min(ox[i], X[w]) - 1, Math.min(oy[i], Y[w]) - 1, Math.max(ox[i], X[w]) + 1, Math.max(oy[i], Y[w]) + 1, (c) => (cell(c).t = tick))); failAt[u] = -1; }
            else failAt[u] = tick;
          }
          // whole groups (Louvain), each with what hangs from its classes, slide toward the middle as one block
          if (GRP) for (const g of GRP) { if (_ogNow() - t0 > ms) break; if (g.failAt != null && g.failAt === tick) continue; // nothing has moved since it last failed
            let gx = 0, gy = 0; g.forEach((w) => { gx += X[w] / g.length; gy += Y[w] / g.length; });
            sp++; const S = []; g.forEach((w) => carry[w].forEach((x) => { if (inS[x] !== sp) { inS[x] = sp; S.push(x); } }));
            const ks = []; S.forEach((w) => adj[w].forEach((k) => { if (inK[k] !== sp) { inK[k] = sp; ks.push(k); } }));
            S.forEach(delB); ks.forEach(delE);
            const ox = S.map((w) => X[w]), oy = S.map((w) => Y[w]); let ok = false, c0 = null; // the count before, only once a try passes the quick checks
            for (const f of [0.3, 0.15, 0.07]) { const mx = (cx - gx) * f, my = (cy - gy) * f; if (Math.abs(mx) + Math.abs(my) < 3) continue;
              S.forEach((w, i) => { X[w] = ox[i] + mx; Y[w] = oy[i] + my; });
              const cl = clash(S, ks); if (cl) WHY[cl]++; else if (sweeps(S, ox, oy)) WHY.sweep++; else { if (!c0) { const nx = S.map((w) => X[w]), ny = S.map((w) => Y[w]); S.forEach((w, i) => { X[w] = ox[i]; Y[w] = oy[i]; }); c0 = cost(S, ks); c0.push(onLines(ks)); S.forEach((w, i) => { X[w] = nx[i]; Y[w] = ny[i]; }); } const c1 = cost(S, ks, c0); if (c1[0] <= c0[0] && c1[1] <= c0[1] && onLines(ks) <= c0[2]) { ok = true; break; } WHY[c1[0] > c0[0] ? 'cross' : c1[1] > c0[1] ? 'thru' : 'line']++; } }
            if (!ok) S.forEach((w, i) => { X[w] = ox[i]; Y[w] = oy[i]; });
            S.forEach(addB); ks.forEach(addE);
            if (ok) { any++; moves++; tick++; g.failAt = null; S.forEach((w, i) => cellsOf(Math.min(ox[i], X[w]) - 1, Math.min(oy[i], Y[w]) - 1, Math.max(ox[i], X[w]) + 1, Math.max(oy[i], Y[w]) + 1, (c) => (cell(c).t = tick))); }
            else g.failAt = tick;
          }
          if (typeof _ogTr !== 'undefined' && _ogTr && any) _ogTr.snap('compact', [...Array(n).keys()].map((i) => ({ x: X[i], y: Y[i] })));
          if (!any && !jg) break;
        }
        // links on each other: the far end of one (with what hangs from it) turns round the shared class, a few degrees either way,
        // when that takes the two apart and adds no crossing, no link through a class and no other overlap
        let nudged = 0;
        if (lov) for (let k = 0; k < m; k++) for (const e of E[k]) for (const j of adj[e]) { if (j <= k || !onLine(k, j)) continue;
          let done = false;
          for (const kk of [k, j]) { if (done) break; const s = e, w = other(kk, s); if (carry[w].includes(s)) continue; const S = carry[w];
            sp++; S.forEach((x) => (inS[x] = sp)); const ks = []; S.forEach((x) => adj[x].forEach((q) => { if (inK[q] !== sp) { inK[q] = sp; ks.push(q); } }));
            S.forEach(delB); ks.forEach(delE); const ox = S.map((x) => X[x]), oy = S.map((x) => Y[x]), c0 = cost(S, ks), l0 = onLines(ks);
            for (const dg of [6, -6, 12, -12, 20, -20]) { const a = dg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
              S.forEach((x, i) => { const dx = ox[i] - X[s], dy = oy[i] - Y[s]; X[x] = X[s] + dx * cs - dy * sn; Y[x] = Y[s] + dx * sn + dy * cs; });
              if (clash(S, ks)) continue; const c1 = cost(S, ks, c0); if (c1[0] <= c0[0] && c1[1] <= c0[1] && onLines(ks) < l0) { done = true; break; } }
            if (!done) S.forEach((x, i) => { X[x] = ox[i]; Y[x] = oy[i]; }); else nudged++;
            S.forEach(addB); ks.forEach(addE); } }
        for (let b = 0; b < (o.bandRounds ?? 4) && bands(); b++);
        unThru(); _tmCompact.last = { why: WHY, moves, rounds, fixed, nudged, jumped, banded, swung, bwhy: BWHY, ms: _ogNow() - t0 };
        return [...Array(n).keys()].map((i) => ({ x: X[i], y: Y[i] }));
      }
      _tmBest.compact = _tmCompact;
      // How bad a link touching a class is: 3 = through the middle (red), 2 = clips a corner, the smaller piece cut off under 15% of the box (orange),
      // 1 = misses the box but runs within `pad` px of it (yellow), 0 = clear. Segment a-b relative to the class center, half sizes hw, hh.
      function _tmTouch(ax, ay, bx, by, hw, hh, pad) {
        const dx = bx - ax, dy = by - ay; let t0 = 0, t1 = 1;
        const clip = (p, q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
        const inBox = (w, h) => { t0 = 0; t1 = 1; return clip(-dx, ax + w) && clip(dx, w - ax) && clip(-dy, ay + h) && clip(dy, h - ay) && t0 <= t1; };
        if (!inBox(hw, hh)) return inBox(hw + pad, hh + pad) ? 1 : 0;
        if ((Math.abs(ax) < hw && Math.abs(ay) < hh) || (Math.abs(bx) < hw && Math.abs(by) < hh)) return 3; // ends behind the class
        const L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, c = nx * ax + ny * ay, C = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]], poly = [];
        for (let i = 0; i < 4; i++) { const p = C[i], q = C[(i + 1) % 4], sp = nx * p[0] + ny * p[1] - c, sq = nx * q[0] + ny * q[1] - c;
          if (sp <= 0) poly.push(p); if ((sp < 0) !== (sq < 0) && sp !== sq) { const t = sp / (sp - sq); poly.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); } }
        let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
        const f = Math.abs(a) / 2 / (4 * hw * hh); return Math.min(f, 1 - f) < 0.15 ? 2 : 3;
      }
      // Grades every link-class touch of a drawing: { red, orange, yellow, worst: per class 0-3, w: red + orange / 2 + yellow / 4 }.
      // polys: one polyline per link (null to skip), or straight lines from pos when left out.
      function _tmGrade(pos, boxes, links, polys, pad) {
        const n = pos.length, worst = new Array(n).fill(0), g = { red: 0, orange: 0, yellow: 0 }, pd = pad == null ? 9 : pad;
        links.forEach((e, k) => { if (e[0] === e[1]) return; const pl = polys ? polys[k] : [pos[e[0]], pos[e[1]]]; if (!pl) return;
          let x1 = 1e18, y1 = 1e18, x2 = -1e18, y2 = -1e18; pl.forEach((p) => { x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); });
          for (let v = 0; v < n; v++) { if (v === e[0] || v === e[1]) continue; const c = pos[v], hw = boxes[v].w / 2, hh = boxes[v].h / 2;
            if (x2 < c.x - hw - pd || x1 > c.x + hw + pd || y2 < c.y - hh - pd || y1 > c.y + hh + pd) continue;
            let s = 0; for (let i = 0; i < pl.length - 1 && s < 3; i++) s = Math.max(s, _tmTouch(pl[i].x - c.x, pl[i].y - c.y, pl[i + 1].x - c.x, pl[i + 1].y - c.y, hw, hh, pd));
            if (s) { g[['', 'yellow', 'orange', 'red'][s]]++; if (s > worst[v]) worst[v] = s; } } });
        return { ...g, worst, w: g.red + g.orange / 2 + g.yellow / 4 };
      }
      _tmBest.grade = _tmGrade;
      _tmBest.touch = _tmTouch;
      // Tidy Mycelium from start to finish: placement, the clean-up, empty space taken in. links [[s, t, kind, nameWidth?]];
      // opts { seed, prefer: 'fewer-problems' (default) | 'smaller' | 'faster', midNames: px (names drawn at the middle of each link,
      // this high: the take-in adds no name covering a class or another name) } -> { pos, algo: 'tidyMycelium' }
      function _ogTidyMycelium(boxes, links, opts) {
        const o = opts || {}, v = _TM_VAR[o.prefer] ? o.prefer : undefined, t0 = _ogNow();
        if (boxes.length < 2) return { pos: boxes.map(() => ({ x: 0, y: 0 })), algo: 'tidyMycelium' };
        const r = _ogClocked(() => _tmBest(boxes, links, { seed: o.seed || 1, variant: v }));
        const P = _ogLayoutCleanUp(r.pos, boxes, links, t0, false), cp = { ...(v ? _TM_VAR[v].cp : {}), ...(o.midNames ? { midNames: o.midNames } : {}) };
        return { pos: _ogClocked(() => _tmCompact(P, boxes, links, cp)), algo: 'tidyMycelium' };
      }
      // ── end of Tidy Mycelium ──

      // Names that do not fit: when a link's visible part (between the two class borders) is shorter than its name plus the arrowhead
      // zone, the name would cover the whole line. The protocol: stretch the whole drawing, every distance between class centers by
      // the same factor (the classes and the text keep their size), by the least factor that gives every name its length, up to
      // `max`. Along a straight link the visible length is s * D - c (D the distance of the centers, c what the two boxes take of
      // it, and the direction does not change with s), so each link's factor is closed-form: (need + c) / D. Links to a class from
      // itself and links without a name do not count. links with several names between one pair of classes need the room of them
      // together (half of each further name's width: the names stand on both sides and at different places along the link).
      // -> { scale, wanted (the factor every name asked for, before the cap), short (links still too short at `scale`) }
      function _ogFitNames(pos, boxes, links, o) {
        const arrow = (o.route && o.route.labelArrow != null ? o.route.labelArrow : 12), max = o.fitMax == null ? 1.6 : o.fitMax, gap = 4;
        const exit = (it, ux, uy) => { // from the center along (ux, uy) to the border of the class
          if (it.shape === "circle") return it.r || Math.min(it.w, it.h) / 2;
          if (it.shape === "ellipse") { const a = it.w / 2, b = it.h / 2; return 1 / Math.sqrt((ux * ux) / (a * a) + (uy * uy) / (b * b)); }
          return Math.min(it.w / 2 / Math.max(1e-9, Math.abs(ux)), it.h / 2 / Math.max(1e-9, Math.abs(uy))); };
        const group = new Map(); links.forEach((e, k) => { if (e[0] === e[1] || !(e[3] > 0)) return; const g = Math.min(e[0], e[1]) + "," + Math.max(e[0], e[1]); (group.get(g) || group.set(g, []).get(g)).push(k); });
        const need = []; // per link: [D, c, name room needed]
        for (const ks of group.values()) { const tot = ks.reduce((a, k) => a + links[k][3], 0);
          for (const k of ks) { const e = links[k], A = pos[e[0]], B = pos[e[1]], D = Math.hypot(B.x - A.x, B.y - A.y); if (D < 1e-6) continue;
            const ux = (B.x - A.x) / D, uy = (B.y - A.y) / D, c = exit(boxes[e[0]], ux, uy) + exit(boxes[e[1]], ux, uy);
            need.push({ D, c, n: e[3] + (tot - e[3]) / 2 + arrow + gap }); } }
        let want = 1; for (const q of need) want = Math.max(want, (q.n + q.c) / q.D);
        const scale = Math.min(want, max); let short = 0; for (const q of need) if (scale * q.D - q.c < q.n - 1e-6) short++;
        return { scale, wanted: want, short };
      }
      // The whole pipeline in one call: Tidy Mycelium (or another layout), the clean-up, the link routing, the groups and the paths to draw.
      // boxes [{w, h}] as drawn; links [[s, t, kind, nameWidth?]] (kind 2 for a subclass link, 1 otherwise);
      // opts (all optional; docs/DEVELOPER-GUIDE.md lists them with measured trade-offs):
      //   layout: "tidyMycelium" (default) | "auto" (Best Read) | "compact" (Tidy Stress) | "grouped" (Mycelium; "compact" under 8 classes) |
      //           "tree" (every subclass below its superclass; the clean-up keeps it so) | "given" (positions from opts.start)
      //   prefer: with Tidy Mycelium, "fewer-problems" (default) | "smaller" (smaller drawings, a few more problems) |
      //           "faster" (about 40% less time, a few more problems, larger drawings)
      //   midNames: with Tidy Mycelium, the height of link names drawn at the middle of each link: none is made to cover a class or name
      //   start: [{x, y}] positions from your own layout, used with layout "given" (or alone: start implies "given")
      //   cleanUp: false skips the clean-up (default true)
      //   timeLimit: ms of work for this call (default: the library's limit, 1000; see setTimeLimit)
      //   loopRoom: px kept free round a class with a link to itself, on every side, so its loop fits (default 36; 0 = none)
      //   fitNames: true stretches the drawing (every distance between classes, by one factor; classes and text keep their size) by
      //           the least factor that lets every link's name fit on the visible part of its link beside the arrowhead (default
      //           false); fitMax (default 1.6) caps the factor: the names still too long are listed in `fit.short`.
      //   seed, roomy, arrow (px, 0 = no arrowheads), route: options for _ogRouteLinks, keep / exact (keeping a drawing).
      // boxes may carry shape: "circle" | "ellipse" (and r for a circle): the paths then end on that shape, not the box.
      // -> { pos, routes, paths, groups, algo, fit? (with fitNames: { scale, wanted, short }) }. pos is the final position of every class: the link routing may push a class
      // off a link (settle), so draw the classes at pos, never at the layout's positions, or the paths will miss them.
      function _ogDraw(boxes, links, opts) {
        const o = opts || {};
        if (o.timeLimit) { const prev = _ogSetTimeLimit(o.timeLimit); try { return _ogDraw(boxes, links, { ...o, timeLimit: 0 }); } finally { _ogSetTimeLimit(prev); } }
        const t0 = _ogNow();
        // The placement sees each pair of linked classes once (the widest name and a subclass link win); the routing draws every
        // link. A model browsed as data can repeat a link between two classes a dozen times, which costs the placement time
        // and tells it nothing more.
        // nameRoom px are added to every name's width for the placement only (room for the arrowhead and a gap, so a name that is
        // as wide as its link is long does not hide the arrowhead); the routing keeps the real width.
        const pairAt = new Map(), lay1 = [], nameRoom = o.nameRoom == null ? 16 : o.nameRoom;
        for (const e of links) { const k = Math.min(e[0], e[1]) + "," + Math.max(e[0], e[1]), j = pairAt.get(k);
          if (j == null) { pairAt.set(k, lay1.length); const c = e.slice(); if (c[3] > 0 && c[0] !== c[1]) c[3] += nameRoom; lay1.push(c); continue; }
          const f = lay1[j]; if ((e[3] || 0) + nameRoom > (f[3] || 0)) f[3] = e[3] + nameRoom; if (e[2] === 2) f[2] = 2; }
        // A class with a link to itself needs room for the loop: the placement keeps loopRoom px more round it on every side
        // (the routing, which draws the loop in that room, sees the real box), and does not see the self-link itself. A class with
        // several loops gets 11 px more for each further one (up to three more): they stand one outside the other when the border
        // has no free arcs for them (_OG_LOOP.nestReach).
        const loopRoom = o.loopRoom == null ? 36 : o.loopRoom, nLoops = new Map(); for (const e of links) if (e[0] === e[1]) nLoops.set(e[0], (nLoops.get(e[0]) || 0) + 1);
        const hasLoop = new Set(nLoops.keys()), roomOf = (i) => loopRoom + _OG_LOOP.nestReach * Math.min(3, nLoops.get(i) - 1);
        const layBoxes = loopRoom > 0 && hasLoop.size ? boxes.map((b, i) => (hasLoop.has(i) ? { ...b, w: b.w + 2 * roomOf(i), h: b.h + 2 * roomOf(i) } : b)) : boxes;
        const layLinks = hasLoop.size ? lay1.filter((e) => e[0] !== e[1]) : lay1.length < links.length ? lay1 : links;
        // keep: an earlier drawing's positions (null for new classes). The new classes are placed round the old ones, then the
        // clean-up and the routing make local moves (old classes move a few percent of the drawing, a redraw about a third).
        // exact: true keeps every old class exactly where it was (no clean-up, the routing moves no class).
        const kind = o.layout || (o.start ? "given" : "tidyMycelium"), lo = { seed: o.seed, roomy: o.roomy };
        if (kind === "given" && !(o.start && o.start.length === boxes.length)) throw new Error('layout "given" needs start: one {x, y} per box');
        const ex = o.keep && o.exact, lay = o.keep ? { pos: _ogClocked(() => _ogPlaceNew(o.keep, layBoxes, layLinks)), algo: "keep" }
          : kind === "given" ? { pos: o.start.map((p) => ({ x: +p.x || 0, y: +p.y || 0 })), algo: "given" }
          : boxes.length < 2 ? { pos: boxes.map(() => ({ x: 0, y: 0 })), algo: "single" } // the layouts need two classes; an exploration starts from one
          : kind === "tree" ? { ..._ogClocked(() => _ogTreeLayout(layBoxes, layLinks, lo)), algo: "tree" }
          : kind === "compact" ? _ogCompactLayout(layBoxes, layLinks, lo)
          : kind === "grouped" ? (_ogGroupedLayout(layBoxes, layLinks, lo) || _ogCompactLayout(layBoxes, layLinks, lo))
          : kind === "auto" ? _ogAutoLayout(layBoxes, layLinks, lo)
          : _ogTidyMycelium(layBoxes, layLinks, { seed: o.seed, prefer: o.prefer, midNames: o.midNames });
        if (kind === "given") { const N = layBoxes.map((b) => ({ w: b.w + 16, h: b.h + 12 })); _ogClSeparate(lay.pos, N, 6, 200); } // your layout may let boxes touch
        const clean = ex || o.cleanUp === false || lay.algo === "tidyMycelium" ? lay.pos : _ogLayoutCleanUp(lay.pos, layBoxes, layLinks, t0, lay.algo === "tree");
        let place = clean, fit = null;
        if (o.fitNames && !ex && boxes.length > 1) { fit = _ogFitNames(clean, boxes, links, o);
          if (fit.scale > 1.0005) { let cx = 0, cy = 0; for (const p of clean) { cx += p.x; cy += p.y; } cx /= clean.length; cy /= clean.length;
            place = clean.map((p) => ({ x: cx + (p.x - cx) * fit.scale, y: cy + (p.y - cy) * fit.scale })); } }
        const rr = _ogRouteLinks(place, boxes, links, ex ? { settle: false, ...(o.route || {}) } : o.route);
        return { pos: rr.pos, routes: rr.routes, paths: _ogRoutePaths(rr.pos, boxes, links, rr.routes, { arrow: o.arrow || 0 }), groups: _ogGroups(boxes.length, links), algo: lay.algo, ...(fit ? { fit } : {}) };
      }
      // Where an app that draws each link's name at the middle of the link (midNames) puts the name. Links between the same two classes
      // share one middle, so their names would lie on each other: they are fanned apart instead, each name on its own arc (the middle
      // one straight when the count is odd). links [[s, t, kind?, nameWidth?]]; returns one { x, y, offset, nx, ny } per link (null for
      // a link from a class to itself). Draw the link as a curve whose middle lies `offset` px along the unit normal (nx, ny) from the
      // straight line (a quadratic curve's control point at twice the offset) and put the name's centre at (x, y), which may lie a little
      // along the link from that point so that wide names on a steep link do not touch.
      function _ogNameSpots(pos, boxes, links, o = {}) {
        const H = o.midNames || 14, step = Math.max(o.sep || 24, H + 10), by = new Map();
        links.forEach((l, k) => { if (l[0] === l[1]) return; const key = Math.min(l[0], l[1]) + ":" + Math.max(l[0], l[1]); if (!by.has(key)) by.set(key, []); by.get(key).push(k); });
        const out = links.map(() => null);
        for (const ks of by.values()) {
          const a = Math.min(links[ks[0]][0], links[ks[0]][1]), b = Math.max(links[ks[0]][0], links[ks[0]][1]), dx = pos[b].x - pos[a].x, dy = pos[b].y - pos[a].y, L = Math.hypot(dx, dy) || 1;
          const nx = -dy / L, ny = dx / L, ux = dx / L, uy = dy / L, w = Math.max(...ks.map((k) => links[k][3] || 0)) + 2;
          // the arcs are `step` apart across the link, which is not enough for wide names on a steep link: slide the names along it too, just far enough that neighbours do not touch
          let T = 0; while (T < 400 && Math.abs(step * nx + T * ux) < w && Math.abs(step * ny + T * uy) < H + 2) T++;
          ks.forEach((k, j) => { const c = j - (ks.length - 1) / 2, off = c * step;
            out[k] = { x: (pos[a].x + pos[b].x) / 2 + nx * off + ux * c * T, y: (pos[a].y + pos[b].y) / 2 + ny * off + uy * c * T, offset: off, nx, ny }; });
        }
        return out;
      }
      // ── Drawing a self-link as a curve ──
      // A path gives a loop as a polyline. An app that draws it as a smooth curve needs the curve itself (to aim an arrowhead, to
      // keep names off it), so the library works it out: two quadratic curves, start -> c1 -> mid and mid -> c2 -> end, mid halfway
      // between c1 and c2. That is SVG's "Q", a canvas's quadraticCurveTo and Cytoscape's self-loop. Each control point lies on the
      // line along which the path leaves the border (so the curve arrives as the path does), both at the same distance `dist` from
      // the class center, and `dist` is chosen so that the curve reaches exactly as far out as the path does (at least `minOut` px
      // beyond the middle of its ends). Nothing here moves a class or changes a route.
      const _ogQuadAt = (p0, p1, p2, t) => { const u = 1 - t; return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y }; };
      // how far a quadratic reaches along (ux, uy)
      const _ogQuadReach = (p0, p1, p2, ux, uy) => { const a = p0.x * ux + p0.y * uy, b = p1.x * ux + p1.y * uy, c = p2.x * ux + p2.y * uy, q = a - 2 * b + c, t = q ? Math.max(0, Math.min(1, (a - b) / q)) : 0, u = 1 - t; return Math.max(a, c, u * u * a + 2 * u * t * b + t * t * c); };
      // the curve as points at most about `step` px apart
      function _ogCurvePoints(c, step) {
        const out = [c.start];
        for (const [p0, p1, p2] of [[c.start, c.c1, c.mid], [c.mid, c.c2, c.end]]) {
          const n = Math.max(8, Math.min(400, Math.ceil((Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y)) / step)));
          for (let i = 1; i <= n; i++) out.push(_ogQuadAt(p0, p1, p2, i / n));
        }
        return out;
      }
      // path: a self-link's entry of draw().paths (or its points); center: the class's position; box: the class's Box (shape
      // "ellipse" or "circle": the ends are put on that shape). null for a path that is no loop (fewer than 3 points).
      function _ogLoopCurve(path, center, box, opts) {
        const o = opts || {}, minOut = o.minOut == null ? 14 : o.minOut;
        const raw = Array.isArray(path) ? path : path && path.points;
        if (!raw || raw.length < 3 || !center || !box) return null;
        const pts = raw.map((p) => ({ x: p.x - center.x, y: p.y - center.y })); // from here on relative to the class center
        if (!Array.isArray(path) && path.tip) { const t = { x: path.tip.x - center.x, y: path.tip.y - center.y }, z = pts[pts.length - 1]; if (Math.hypot(t.x - z.x, t.y - z.y) > 0.5) pts.push(t); } // a path cut short for an arrowhead still ends at its tip
        const onShape = (p) => {
          let k = 1;
          if (box.shape === "ellipse") k = Math.hypot(p.x / (box.w / 2), p.y / (box.h / 2)) || 1;
          else if (box.shape === "circle") k = Math.hypot(p.x, p.y) / (box.r || Math.min(box.w, box.h) / 2) || 1;
          return { x: p.x / k, y: p.y / k };
        };
        const n = pts.length, a = onShape(pts[0]), b = onShape(pts[n - 1]), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        // the way the path leaves the border at one of its ends
        const leg = (from, step) => { for (let i = from + step; i >= 0 && i < n; i += step) { const x = pts[i].x - pts[from].x, y = pts[i].y - pts[from].y, l = Math.hypot(x, y); if (l > 1e-6) return { x: x / l, y: y / l }; } return { x: 0, y: 0 }; };
        const da = leg(0, 1), db = leg(n - 1, -1);
        let gx = 0, gy = 0; for (const p of pts) { gx += p.x; gy += p.y; }
        const dir = Math.atan2(gy / n - my, gx / n - mx), ux = Math.cos(dir), uy = Math.sin(dir), base = mx * ux + my * uy; // from the middle of the ends toward the loop's body
        let far = base; for (const p of pts) far = Math.max(far, p.x * ux + p.y * uy);
        const want = Math.max(base + minOut, far);
        const onCircle = (p, d, R) => { const pd = p.x * d.x + p.y * d.y, k = -pd + Math.sqrt(Math.max(0, pd * pd - (p.x * p.x + p.y * p.y) + R * R)); return { x: p.x + d.x * k, y: p.y + d.y * k }; };
        const at = (R) => { const c1 = onCircle(a, da, R), c2 = onCircle(b, db, R), m = { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 }; return { c1, c2, m, reach: Math.max(_ogQuadReach(a, c1, m, ux, uy), _ogQuadReach(m, c2, b, ux, uy)) }; };
        let lo = Math.max(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y)) + 1, hi = lo + 600 + 4 * Math.abs(want);
        if (at(lo).reach >= want) hi = lo;
        else for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (at(m).reach < want) lo = m; else hi = m; }
        const s = at(hi), abs = (p) => ({ x: center.x + p.x, y: center.y + p.y });
        const start = abs(a), c1 = abs(s.c1), mid = abs(s.m), c2 = abs(s.c2), end = abs(b);
        const f = (p) => +p.x.toFixed(2) + " " + +p.y.toFixed(2);
        const curve = { start, c1, mid, c2, end, direction: dir, angle: Math.atan2(end.y - c2.y, end.x - c2.x), center: { x: center.x, y: center.y }, dist: hi,
          angle1: Math.atan2(s.c1.y, s.c1.x), angle2: Math.atan2(s.c2.y, s.c2.x),
          d: "M " + f(start) + " Q " + f(c1) + " " + f(mid) + " Q " + f(c2) + " " + f(end) };
        curve.points = _ogCurvePoints(curve, 4);
        return curve;
      }
      // Whether a name's rectangle (center x, y, size w x h, turned by angle; `pad` px round it) lies on a loop's curve.
      function _ogNameOnCurve(curve, name, pad) {
        const cs = Math.cos(name.angle || 0), sn = Math.sin(name.angle || 0), hw = name.w / 2 + pad, hh = name.h / 2 + pad;
        const q = _ogCurvePoints(curve, 2);
        for (let i = 1; i < q.length; i++) {
          // the segment in the name's own frame, clipped to the rectangle
          const ax = (q[i - 1].x - name.x) * cs + (q[i - 1].y - name.y) * sn, ay = (q[i - 1].y - name.y) * cs - (q[i - 1].x - name.x) * sn;
          const dx = (q[i].x - name.x) * cs + (q[i].y - name.y) * sn - ax, dy = (q[i].y - name.y) * cs - (q[i].x - name.x) * sn - ay;
          let t0 = 0, t1 = 1, hit = true;
          for (const [p, d] of [[-dx, ax + hw], [dx, hw - ax], [-dy, ay + hh], [dy, hh - ay]]) {
            if (!p) { if (d < 0) hit = false; continue; }
            const t = d / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
          }
          if (hit && t0 <= t1) return true;
        }
        return false;
      }
      // Where to draw a loop's name so that the curve does not cross it. name: {x, y, angle, w, h}, as in draw().routes[k].label.
      // It stays where it is when the curve is clear of it; otherwise it goes beyond the loop's tip, flat if it was flat, else
      // along the class's border. Only this loop is looked at, not other classes, links or names.
      // -> { x, y, angle, moved }
      function _ogLoopNameSpot(curve, name, opts) {
        const o = opts || {}, pad = o.pad == null ? 2 : o.pad, angle = name.angle || 0;
        if (!curve || !_ogNameOnCurve(curve, name, pad)) return { x: name.x, y: name.y, angle, moved: false };
        const mx = (curve.start.x + curve.end.x) / 2, my = (curve.start.y + curve.end.y) / 2;
        let nx = curve.mid.x - mx, ny = curve.mid.y - my; const l = Math.hypot(nx, ny);
        if (l > 1e-6) { nx /= l; ny /= l; } else { nx = Math.cos(curve.direction); ny = Math.sin(curve.direction); }
        let ux = 1, uy = 0; if (Math.abs(angle) > 0.05) { ux = -ny; uy = nx; if (ux < 0 || (ux === 0 && uy < 0)) { ux = -ux; uy = -uy; } }
        // the curve's farthest point along (nx, ny): with the whole name beyond it, the two cannot meet
        let beyond = 0; for (const [p0, p1, p2] of [[curve.start, curve.c1, curve.mid], [curve.mid, curve.c2, curve.end]]) beyond = Math.max(beyond, _ogQuadReach(p0, p1, p2, nx, ny) - (curve.mid.x * nx + curve.mid.y * ny));
        const far = beyond + Math.abs(nx * ux + ny * uy) * name.w / 2 + Math.abs(-nx * uy + ny * ux) * name.h / 2 + pad + 0.5;
        // ...but no farther than needed: out from the tip in small steps to the first place the curve is clear of it
        const spot = (ext) => ({ x: curve.mid.x + nx * ext, y: curve.mid.y + ny * ext, w: name.w, h: name.h, angle: Math.atan2(uy, ux) });
        let at = spot(far); for (let ext = 0; ext < far; ext += 1.5) { const q = spot(ext); if (!_ogNameOnCurve(curve, q, pad)) { at = q; break; } }
        return { x: at.x, y: at.y, angle: at.angle, moved: true };
      }
      // Loaded as a script, this is the library's one global; as a module, import it (see README, "Using the code").
      const OntologyLayouts = {
        draw: _ogDraw,                 // (boxes, links, { arrow, seed, keep, exact, route }) -> { pos, routes, paths, groups, algo }: everything below in one call
        placeNew: _ogPlaceNew,         // (keep, boxes, links) -> [{x, y}]: classes in keep stay, the others (null) are placed round them
        inline: _ogInline,             // (pos, boxes, links) -> [{x, y}]: boxes with between: [a, b] onto the line from a to b (cleanUp does this)
        tidyMycelium: _ogTidyMycelium, // (boxes, links, { seed, prefer }) -> { pos, algo }: placed, cleaned up and taken in (no cleanUp after it)
        bestRead: _ogAutoLayout,       // (boxes, links, { seed, roomy }) -> { pos, algo, ... }: the more readable of Tidy Stress and Mycelium
        tidyStress: _ogCompactLayout,  // same
        mycelium: _ogGroupedLayout,    // same, or null for fewer than 8 classes
        cleanUp: _ogLayoutCleanUp,     // (pos, boxes, links, startedAt) -> [{x, y}]; startedAt: now() read before the layout
        nameSpots: _ogNameSpots,       // (pos, boxes, links, { midNames, sep }) -> [{ x, y, offset, nx, ny }]: where to draw each link's name at its middle, parallel links fanned apart
        routeLinks: _ogRouteLinks,     // (pos, boxes, links, opts) -> { routes, pos, stats }: draw the classes at the returned pos
        routePaths: _ogRoutePaths,     // (pos, boxes, links, routes, { arrow }) -> [{ points, tip, angle }]
        loopCurve: _ogLoopCurve,       // (path, center, box, { minOut }) -> a self-link's loop as two quadratic curves: { start, c1, mid, c2, end, d, ... }
        loopNameSpot: _ogLoopNameSpot, // (curve, { x, y, angle, w, h }, { pad }) -> { x, y, angle, moved }: a loop's name clear of that curve
        groups: _ogGroups,             // (n, links) -> a group number per class
        routeMetrics: _ogRouteMetrics, // (pos, boxes, links, routes, pad = 9) -> { cross, thru, sharp, labelOver, labelCrossed, bends, area, ... }
        metrics: _ogPlacementMetrics,  // (pos, boxes, links as [{s, t}]) -> straight-line measures with a 3 px margin, as ranked
        score: _ogPlacementScore,      // (metrics) -> number, lower is more readable
        setTimeLimit: _ogSetTimeLimit, // (ms) -> previous limit; default 1000 (the routing keeps at least its time at 1500), on the work clock
        now: _ogNow,                   // () -> ms on the work clock
  tune: _OG_TUNE                 // settings for experiments and tests (wallCap: a larger wall-clock allowance, so a drawing is the same whatever this computer's load)
      };
      // ── end of the layouts ──
