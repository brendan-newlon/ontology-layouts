# Self-links: the rule, what it costs, how it is checked

How `src/ontology-layouts.js` draws a link from a class to itself (a loop), why it is done this way, and the numbers it was judged on. Everything below can be reproduced with the tools named in [Measuring](#measuring).

## The rule

A loop is placed last, in `_ogRouteRun` step 2 (`_ogPlaceLoops`), when every other link is final, by a closed form:

1. **Collect.** Where every other link meets the class's border, as a distance along it (the port, or the point the line toward the link's first bend meets). The border is a closed path of length `per = 4 (w/2 + h/2)`; link ends are points on it, loops already placed are intervals.
2. **Arcs.** The free arcs between neighbors, widest first.
3. **Place.** The three widest arcs each get a candidate loop in their middle, sized to the arc: half-mouth `u = min(loopMouth, arc/2 - 4)`; a small round loop (reach `0.7 x loopReach`) when the arc is wide, a narrow taller one (up to `loopReach`) when it is tight. The two legs stand out along the line from the class center through their ends (so the arrowhead where the loop returns points at the center), at most `loopTilt` degrees from straight out and kept **between the directions the two links beside the arc leave in**, so the loop crosses neither. Leaning is allowed; the loop need not be symmetrical.
4. **Judge once.** Each candidate is judged once (`judge`): classes touched, links crossed, links close beside it, link ends beside its mouth, aim, and the visibility rules below. The best one that is clean (no class touched, no link crossed, visible, ranking penalty under `loopClean`) is kept.
5. **Hybrid.** Only when none is clean does a short search run (`loopSearch: 'local'`: four shapes at three places in each of the four widest arcs; `'full'`: places all along the border, as the earlier version did). Only when even that gives no loop that is visible and crosses no link does the guard's ladder run.

Measured against the earlier design (every place round the border times six shapes, per loop `places x shapes x (classes + links)` work), the closed form with the local search keeps every loop the search kept and draws far fewer crossings, because it also looks at the *direction* the neighbors leave in, which the search never did.

### Several loops on one class

Loops are placed one after another and each sees the earlier ones as blocks on the border. The widest arc takes the first loop in its middle; what is left on each side is two arcs, and so on: the loops share the free arcs by repeated halving and are always in different places. When no free arc is wide enough they **nest**: the next loop stands outside the earlier one at the same place, 6 px wider and 11 px taller (up to four to a place). If that is not clean either, the guard opens room (below). In the layout the class's reserved room grows by 11 px for each further loop (up to three more), so nested loops have room.

### Crowded classes and the visibility guard

**Visible**, for one loop, means all of:

| Rule | Value |
|---|---|
| Reach | the loop stands at least 12 px out of its class |
| Classes | it touches no other class (2 px) |
| Ends | its two ends are at least 4 px apart on the border, at least 2 px from every other link's end there, 3 px from another loop's |
| Covered | at most 40% of its length lies within 1.5 px of another link |
| Other loops | it does not cross another loop of the class (one inside the other is fine); its tip is at least 8 px from theirs |
| Aim | its arrowhead points within 55 degrees of the class center |

The guard is the same judgment applied to every candidate, so it costs nothing extra when the closed form is clean. When no candidate is clean, the ladder tries, in order, and stops at the first clean loop:

1. **Nest** round the class's loop with the fewest loops (`loopsNested`).
2. **Open room**: slide the neighboring link ends (and loops) along the border, order kept, at least 3 px between ends, until an arc of 24 px (then 18) opens, taking the widest arc that moves them least. Given up if the moved links get more than two crossings or links through classes more (`loopsRoom`).
3. **Squeeze** into the widest arc, however narrow (at least 9 px), as a narrow loop between two link ends (`loopsSqueezed`).
4. **Stand** where the fewest link ends lie under the mouth, a little taller (`loopsLeast`).

The least-violating candidate seen wins when none is visible (an offense against another loop weighs three times a link end under the mouth). `stats.loopsBad` counts the loops that still break a rule. This happens only when the class has more link ends than its border holds (about one per 3 px: 48 links on a 60 x 22 px box); even then the loops are distinct, stand out of the class and aim at the center, but may share a point with a link end.

What the guard does not do: move a class. The layout reserves `loopRoom` (36 px, plus 11 for each further loop) round every class with a loop in every layout (Tidy Mycelium, Best Read, Tidy Stress, Mycelium, tree, `given`/`start`, and the new classes of `keep`), so a loop has room unless the caller keeps a packed drawing (`keep` with `exact`) or the app moved the classes after the call. In `exact` mode on a drawing made without loops the loops found room in every case measured (27 of 27); a loop that finds no free side takes the one with the fewest problems.

## The curve an app draws

The routing's loop is a polyline (`routes[k].loop` with its ports, sampled into `paths[k].points`). `loopCurve(path, center, box)` turns one into the smooth curve an app draws: two quadratic curves joined halfway between control points `c1` and `c2`. The ends are the path's ends, put on the ellipse or circle for those shapes; each control point lies on the line along which the path leaves that end, both at one distance from the class center; that distance is solved so the curve's farthest point along the loop's direction equals the path's (at least 14 px beyond the middle of the ends). `loopNameSpot` then moves a name the curve would cross beyond the curve's farthest point, so the two cannot meet. Both only read a drawing: no position or route depends on them.

A curve solved as if it were one cubic (`ends/8 + 3 c/8`) and drawn as two quadratics reaches farther than the path, because the joined curve passes through `(c1 + c2) / 2`; the check has a broken fixture for it. Check 14 (`ONLY=curve`) draws loops on box, ellipse and circle classes and tries names of five widths and angles along every curve.

## Measured

Tools: `tools/layout-bench/loop-options.cjs` (quality and drawings), `loop-time.cjs` (time), `check_ontology_layout.mjs` (visibility). 20 bench and generated models, 208 loops (loops on about 13% of the classes, plus three on the busiest class), Tidy Mycelium, seed 1. "Before" is the search over places x shapes (commit `ca2c478`).

| | loops crossing a link | crossings | links within 8 px | mean reach (px) | mean aim error | worst aim error | mean size (px) |
|---|---|---|---|---|---|---|---|
| Before (search, six shapes) | 24 | 41 | 58 | 26 | 17° | 34° | 39 x 43 |
| Closed form only (`loopSearch: false`) | 2 | 4 | 60 | 23 | 6° | 24° | 31 x 31 |
| **Closed form, local search when not clean (default)** | 2 | 4 | 53 | 24 | 6° | 24° | 32 x 31 |
| Search along the whole border (`'full'`) | 2 | 4 | 54 | 24 | 6° | 24° | 31 x 31 |

Aim error: the angle between the arrowhead's direction and the direction to the class center. No loop touches a class in any of these runs.

34 held-out models (`HELD=1`, numbers only, never viewed or used to tune), 403 loops:

| | loops crossing a link | crossings | mean aim error | worst aim error | mean reach (px) |
|---|---|---|---|---|---|
| Before | 21 | 33 | 18° | 44° | 24 |
| Default | 1 | 2 | 7° | 33° | 24 |

The closed form is accepted for about three loops in four; a local search finishes about one in five, the ladder the rest (nesting, room, squeezing). On the bench models: of 198 loops, 149 closed form, 42 local search, 6 opened room, 1 nested, none squeezed or left to the last rung.

The named regression case, `tests/fixtures/self-loop-model.json` (a real 25-class model, one loop on the flat class Model, 110 x 24 px, crowded by links): the loop stands 29 px out, 45 x 18 px, and keeps 29 px from the nearest other link; the check fails if it is over 60 px across or within 8 px of a link.

### Time

`loop-time.cjs`: random linked models (60 to 230 x 24 to 84 px boxes, a spanning tree plus 0.6 extra links per class), loops on a share of the classes (a quarter of those with a second loop), minimum of three runs (two at 1,217 classes) on a shared computer, so read ratios, not absolute times. "Route" is `routeLinks` alone on the drawn positions, with settle off, with and without the loops; "per loop" is the difference over the number of loops. "Work ms" is the library's own work clock for the same step (what its time limit counts).

| Classes | Loops (share of classes) | Whole drawing without loops (ms) | Whole drawing with loops (ms) | Route step per loop, before (ms) | Route step per loop, now (ms) | Work clock per loop, now (ms) |
|---|---|---|---|---|---|---|
| 160 | 14 (7%) | 1,248 | 1,383 | 4.3 | about 0.2 | 0.12 |
| 160 | 37 (18%) | 1,235 | 1,228 | 5.9 | 0.24 | 0.13 |
| 510 | 60 (9%) | 1,929 | 1,960 | 7.5 | 0.25 | 0.48 |
| 510 | 180 (28%) | 1,817 | 2,019 | 8.4 | 0.49 | 0.50 |
| 1,217 | 155 (10%) | 4,983 | 5,332 | 16.4 | 1.6 | 1.57 |
| 1,217 | 373 (25%) | 4,920 | 5,672 | 16.8 | 1.3 | 1.61 |

Before the change a loop cost 4 to 17 ms in the route step, adding 4% to 106% to a drawing (3,757 ms against 1,828 ms at 510 classes with loops on 28%). Now it costs 0.2 to 1.6 ms, and a whole drawing with loops on a quarter of its classes takes 11 to 15% longer than the same model without (at 160 classes the difference is inside the run-to-run noise). Most of that remaining overhead is the 36 px of room each looped class reserves in the layout, not the loops. The work clock tracks the measured time at 510 and 1,217 classes and is about two times too low at 160 (work ms per loop 0.12 against 0.24 measured), which makes the time limit slightly generous on small drawings.

## Checks

`node tests/check_ontology_layout.mjs` (check 12, `ONLY=loops` runs it alone) draws, in every layout (Tidy Mycelium, Best Read, Tidy Stress, Mycelium, tree, `given`, and `keep` with `exact`): the captured model, two generated models with loops on a quarter of the classes and several on one, a hub with 24 links round a 70 x 20 box with three loops, a hub with 28 links on a 60 x 22 box with three loops on it and two classes round it with two each (crowded on all sides), five loops on one class in a chain, and a hub with 48 links (more ends than the border holds, where only the rules that can hold are checked). Each loop must be visible by the rules above, written out again in the check, independent of the library's own judgment; the loops' mean aim error must be under 15 degrees; the class with five loops keeps 69 px free round it. The `--self-test` fixtures break one thing each (loops flush against the class, through classes, aimed straight out, on the same place, hidden under link ends, no guard ladder, ignoring the neighbors' directions, no room for several loops) and each must be caught.

## Open

- Loops on classes drawn as circles or ellipses start at the border of the box and are cut at the shape; none of the checks draws circles.
- `nameSpots` does not know about loops. An app that draws its own links takes a loop's curve from `loopCurve`.
- `loopNameSpot` looks only at its own loop: a name moved beyond the tip can lie on a class, a link or another name.
- The local search tries four shapes; whether a better fixed set exists was not explored beyond the tables above.
