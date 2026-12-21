# Self-links: what is built, what it costs, what is open

Status of the self-link (loop) handling in `src/ontology-layouts.js`, with the numbers it was judged on, so the next change can be compared against it.

## What is built

1. **Room.** `draw()` inflates the boxes of nodes with a self-link by `loopRoom` px (36) on every side for the layout and the clean-up, and leaves self-links out of the layout's link list. Routing uses the real boxes.
2. **Placement, last.** In `_ogRouteRun`, step 2b (after ports): every self-link is placed once all other links are final. Candidate places: every `per / (16..60)` px along the border. Cost per candidate: `W.thru` per node the loop touches (+2 within 12 px), `W.cross` per crossing with any final link or earlier loop, `W.near` for a link within `loopNear` px, up to 7 for another link's end within `u + 16` px of the loop's mouth along the border, `W.aim` per degree the arrowhead points away from the node center beyond 15, the shape's `pen`, and a small bonus for distance from any link end. Loops of one node: pass 0 skips places within `2u + 6` of an earlier loop of that node; pass 1 allows overlap only when nothing else is left.
3. **Shapes** (`loopShapes`): small round, small round leaning to either side, narrow, small narrow, medium. `_ogLoopAt` builds each from the border points `s ± u`, legs aimed along the line from the node center through the port (`loopAim`), at most `loopTilt` degrees from straight out and at least `2 * loopSplay` apart, with `loopBulge` for roundness.

## Measured (tools/layout-bench/loop-options.cjs)

20 bench and generated models, 208 loops (loops on about 13% of nodes, plus three on the busiest node), Tidy Mycelium, seed 1:

| | loops crossing a link | links within 8 px | mean aim error | mean size (px) |
|---|---|---|---|---|
| one narrow aimed shape, no nearness cost | 24 | 62 | 7 deg | 50 x 50 |
| one small round shape | 39 | 70 | 26 deg | 36 x 49 |
| six shapes (default) | 24 | 57 | 17 deg | 39 x 43 |

34 held-out models, 403 loops (numbers only): crossings 41 to 33, mean reach 39 to 24 px, mean aim error 7 to 18 deg, no loop through a node. The held-out graphs were not viewed and not used to tune.

## Time

The whole batch of 20 models takes 8 to 10 s with or without the shape search (about 0.4 s a model on average), but that is not a per-loop figure. The loop step costs `places x shapes x (nodes + links)` work per loop; with six shapes the search is six times the single-shape search. Where it matters, measure with `tools/layout-bench/loop-synth.cjs` (160, 510 and 1217 nodes were 1.2, 1.8 and 3.8 s without loops, +0 to +15% with 80 to 200 loop nodes, before the shape search).

## Open questions

- The fastest clean general rule. Is a search over places times shapes needed, or does a closed-form placement (the widest gap between link ends round the border, and a shape sized to the gap) give the same quality at a fraction of the cost?
- Several loops on one node, and nodes crowded on all sides, where no gap on the border is wide enough: what guarantees the loop stays visible (for example, make room in the layout by growing the node's inflated box with the number of loops and links, or push neighbors off in the clean-up)?
- A check that fails when any loop in any layout is not visible: reaches at least 12 px out, touches no node, is not hidden under a link, is distinct from other loops.
