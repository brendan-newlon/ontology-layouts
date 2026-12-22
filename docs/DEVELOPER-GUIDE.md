# Developer guide: Ontology Layouts in your app

One function call lays out a graph and draws its links: `draw(boxes, links)` gives you a position for each node and a path for each link. Your app keeps its own rendering, node shapes, icons, colors, interaction and data model. The library has no dependencies, never touches the DOM, and gives the same drawing for the same input on any computer.

The library has two families of layouts. **Tidy Mycelium** is the default and the one to use: everything you need is in the first part of this guide. **Best Read and the earlier layouts** remain available; the second part covers only what is specific to them.

<!--tab:tidy-mycelium Tidy Mycelium-->
## Tidy Mycelium (the default)

Tidy Mycelium is what `draw(boxes, links)` uses when you give no `layout`. It places the dense core of the graph first, in closely linked groups with room round each hub, then puts the parts that hang off the core into the open space round them. Then it runs the clean-up and takes in the empty space: whole bands of the drawing move inward from each side and corner, taking along what is in their way, then class by class.

Contents: [Add it to your app](#add-it-to-your-app) · [Describe your graph](#describe-your-graph) · [Draw the result](#draw-the-result) · [Where it goes in your app](#where-it-goes-in-your-app) · [Options](#options) · [What to expect](#what-to-expect) · [Time and graph size](#time-and-graph-size) · [Step by step](#step-by-step) · [Good to know](#good-to-know)

### Add it to your app

The files to use are in `dist/`, built from `src/ontology-layouts.js` by `node tools/build_dist.mjs`:

| File | Use |
|---|---|
| `dist/ontology-layouts.mjs` | ES module: `import OntologyLayouts, { draw } from './ontology-layouts.mjs'` |
| `dist/ontology-layouts.js` | A `<script>` tag (defines `window.OntologyLayouts`), CommonJS `require()`, or AMD |
| `dist/ontology-layouts.d.ts` | TypeScript types for both, with every option documented |

Copy the files into your project, or load them from the repository. For example, `https://cdn.jsdelivr.net/gh/brendan-newlon/ontology-layouts@main/dist/ontology-layouts.mjs` serves the latest version; pin a commit instead of `main` in production. The library is plain JavaScript (ES2018) and runs in browsers, Web Workers and Node 16 or later. It needs only `performance.now()`.

```js
import { draw } from './ontology-layouts.mjs';

const boxes = [{ w: 90, h: 24 }, { w: 70, h: 24 }, { w: 110, h: 24 }];   // one per node: what you draw for it
const links = [[1, 0, 2], [2, 0, 2], [2, 1, 1, 48]];                     // [source, target, kind, nameWidth?]
const d = draw(boxes, links, { arrow: 8 });
// d.pos[i]: where to center node i;  d.paths[k].points: link k as a polyline, border to border
```

### Describe your graph

**Nodes are boxes.** Give each node the width and height of everything you draw for it: the shape, the icon and the label. Center the box on the point where links attach. The layout keeps that whole box clear of other nodes and of links. Nothing assumes boxes sized by text. Over the 51 test graphs, the layout was also measured with every box 60 × 40 and with boxes from 40 to 220 px wide and 20 to 90 px high; it stayed well ahead of d3-force in both cases (`tools/layout-bench/sizebench.mjs`).

| Your node | Box to pass |
|---|---|
| Label in a rounded rectangle | the rectangle: `{ w, h }` |
| Circle of radius r, label inside | `{ w: 2r, h: 2r, shape: 'circle', r }` |
| Circle of radius r, label underneath (common in graph browsers) | `{ w: max(2r, labelWidth), h: 2 × (r + gap + labelHeight), shape: 'circle', r }`. The box reaches as far above the circle as the label hangs below it, so it stays centered on the circle. |
| Icon with a caption | the icon and caption together, centered on the icon |
| Ellipse | `{ w, h, shape: 'ellipse' }` |

`shape` and `r` only change where the paths end: on the circle or ellipse instead of the box border. The layout still keeps the whole box clear. The Lab and the Playback have a **Nodes: Circles** setting that does exactly this, so you can see how circles with names underneath lay out.

**Links** are `[source, target, kind, nameWidth]`:

- `source` and `target` are node indexes.
- `kind` is `2` for a subclass link (source is a subclass of target) and `1` for any other link. Subclass links get slightly shorter target lengths.
- `nameWidth` (optional) is the width in px of the link's label, if you draw one. The layout leaves that much room along the link, and the routing places the label where it covers no node, no other label and as few links as possible. If your app draws each name at the middle of its link instead, see `midNames` under [Options](#options).

Repeated links between the same two nodes and self-links are fine. The layout counts each pair once; the routing draws every link, as side-by-side arcs and loops.

**Relationships drawn as nodes** (reification, association classes): give the box `between: [a, b]` and it is placed on the line between nodes `a` and `b`.

### Draw the result

```js
const d = draw(boxes, links, { arrow: 8 });
d.pos.forEach((p, i) => drawNode(i, p.x, p.y));           // center of node i
d.paths.forEach((p, k) => {
  drawPolyline(p.points);                                  // from border to border, curved where the routing bent it
  drawArrowhead(p.tip, p.angle);                           // only when you asked for arrow > 0
  const name = d.routes[k].label;                          // { x, y, w, h, angle }: where to center the link's name, and at what angle
  if (name) drawText(linkName[k], name.x, name.y, name.angle);
});
```

- **Draw nodes at `d.pos`.** The routing may push a node off a link that still ran through it, so the paths belong to these positions, not to the layout's earlier ones.
- **`paths`** are ready to draw. If your renderer draws its own curves, use **`routes`** instead:
  - `bends` are `{ t, d }`: `t` is the share of the way along the straight line from source to target, `d` the offset to its side in px. Draw a smooth curve through them, as `routePaths` does (Catmull-Rom).
  - `ports` are the offsets of the link ends from the node centers.
  - `loop` is a self-link's loop.
  - Renderers that place curve control points along the source–target line use the same idea as `bends`.
- **`d.groups`** is a group number for each node (closely linked nodes), if you want hulls or background areas.
- Coordinates are in px with y pointing down, centered roughly on 0. Fit your viewport to the boxes.

### Where it goes in your app

Find where your app computes node positions today (a force simulation, a layout call in a graph library, positions stored with the data) and replace that one step.

1. **Collect what is on screen.** For each visible node, take its index and box (measure the label, or use your fixed node size plus the label). For each visible edge, take `[sourceIndex, targetIndex, kind]`.
2. **Call `draw`**, in a Web Worker if your graphs can have hundreds of nodes (see [Time and graph size](#time-and-graph-size)).
3. **Apply `pos` to your nodes** and draw the edges from `paths` or `routes`. Animate from the old positions if you like.

Your styling, selection, menus, data and the rest of your rendering stay as they are. The other cases:

| Situation | Call |
|---|---|
| First drawing of a graph | `draw(boxes, links)` |
| The user added or removed a few nodes | `draw(boxes, links, { keep: oldPos })`, with `null` in `oldPos` for each new node: new nodes go round the old ones, and old nodes move 4–14% of the drawing (its tight packing leaves new nodes little room; a redraw moves about a third). Keeping costs some crossings, so offer a "tidy" button that redraws. |
| Exploring: a click adds a node's neighbors | `draw(boxes, links, { keep: oldPos, exact: true, route: { straight: true } })`: nothing already drawn moves, new nodes go on an arc on the clicked node's most open side, a few ms per click. A graph of one node works, so exploring can start from one. |
| The user arranged the nodes by hand | `routeLinks(pos, boxes, links, { settle: false })` (or `routePaths`): links only, no node moves |
| You have your own layout and want to keep it | `draw(boxes, links, { start: yourPos })`: see [Your own layout, our clean-up](#your-own-layout-our-clean-up) |
| A hierarchy that must read top-down | `draw(boxes, links, { layout: 'tree' })`: see [The tree](#the-tree) |

### Options

`draw(boxes, links, options)`. Every option is optional.

| Option | Default | What it does |
|---|---|---|
| `layout` | `'tidyMycelium'` | Tidy Mycelium: the core in closely linked groups, the parts hanging off it in the open space round them, the clean-up, then the empty space taken in. `'given'`: your positions, see `start`. The earlier layouts (`'auto'`, `'compact'`, `'grouped'`, `'tree'`) are described under [Best Read and the earlier layouts](#best-read-and-the-earlier-layouts). |
| `prefer` | `'fewer-problems'` | What matters most to you. `'fewer-problems'`: the fewest crossed links and links through nodes. `'smaller'`: drawings about a quarter smaller, with about 9% more problems. `'faster'`: about 40% less time, with about 6% more problems and drawings about a quarter larger. See [What to expect](#what-to-expect). |
| `nameRoom` | `16` | Px added to every name's width for the placement only, so a link is long enough for its name, the arrowhead and a gap. `0`: the width as given. |
| `fitNames` | `false` | Stretch the drawing (every distance between classes, by one factor; classes and text keep their size) by the least factor that gives every name room on the visible part of its link beside the arrowhead. `draw()` then returns `fit: { scale, wanted, short }`. It costs area: on 17 test drawings with a name of 6 to 23 letters on every link, a factor of 1.4 took names over a class from 22 to 1 and names on another link's line from 42 to 3, in drawings 1.8 times as large; it is not needed where the layout already has room (`docs/LINK-NAMES.md`). |
| `fitMax` | `1.6` | The most `fitNames` stretches. Names still too long after that are counted in `fit.short` and have `label.clear: false`. |
| `midNames` | none | If your app draws each link's name at the middle of the link (instead of where the routing places it), the name's height in px. The last step, which takes in the empty space, then never makes a name cover a node or another name. Give each link its `nameWidth` too: the layout leaves that much room along the link. Links between the same two nodes share one middle, so their names would lie on each other: place every name with `nameSpots(pos, boxes, links, { midNames })` (below), never at a bare midpoint. |
| `start` | none | Your own positions, one `{x, y}` per box. Implies `layout: 'given'`: overlaps are removed, then the clean-up and the routing run. |
| `cleanUp` | `true` | `false` skips the clean-up after your own positions (`start`) or a kept drawing (`keep`). Tidy Mycelium always runs its own clean-up. |
| `timeLimit` | `1000` | Work limit for this call, in ms of the reference laptop. See [Time and graph size](#time-and-graph-size). |
| `seed` | `1` | Random seed. Another seed gives another drawing of similar quality, for example for a "try another layout" button. |
| `arrow` | `0` | Paths stop this many px short of the target so an arrowhead fits. `tip` and `angle` give its point and direction. |
| `route` | see below | Options for the link drawing. |
| `loopRoom` | `36` | Px kept free round a node with a link to itself, on every side, so its loop fits, plus 11 for each further loop of that node (up to three more). `0`: none. See [Self-links](#self-links). |
| `keep`, `exact` | none | Keep an earlier drawing (see the table above). |

**Curved or straight links.** These are `route` options:

| Option | Default | What it does |
|---|---|---|
| `bends` | `true` | Bend a link round a node it would run through. `false`: no bends round nodes. |
| `crossBends` | `true` | Also bend a link when that removes crossings. |
| `straight` | `false` | `true`: no link curves round anything (bends and crossing bends off). Repeated links and self-links still get arcs and loops. Use this when curving links would confuse your readers. Links through nodes then stay wherever the layout could not avoid them. |
| `arcs` | `true` | Separate control for links that share both ends (a link and its reverse, or two relationships between the same nodes): drawn as arcs side by side. `false`: parallel straight lines, their ends spread across the two boxes. With `straight: true` and `arcs: false`, nothing curves except self-link loops. |
| `sep` | `24` | Space in px between parallel links. |
| `ports` | `3` | At nodes with at least this many links, spread the link ends along the box sides. Use `0` for circles, so links meet the center. |
| `labels` | `true` | Place link names (needs `nameWidth` on the links). |
| `labelSide` | `true` | A name may sit beside its link when it would cover something on it. |
| `labelRotate` | `false` | Names may also stand along their link (text drawn along the link, as most graph browsers do with `autorotate`): `label.angle` is then the text's angle in radians, between -π/2 and π/2, and `label.w` runs along it. `false`: names are flat (`angle` 0). Set it to `true` if you draw names along their links. |
| `labelArrow` | `12` | Length in px of the end of every link that no name may cover, so the arrowhead stays visible. |
| `settle` | `true` | Push a node off a link that still runs through it. `false`: no node moves, for drawings arranged by hand. |
| `pad` | `9` | Margin in px a link keeps from the nodes it passes. |
| `loopReach` | `25` | How far, in px, a self-link's loop stands out of its node. A small round loop in a wide free arc uses `loopSmall` of it; a loop in a tight arc is narrow and uses all of it. |
| `loopSmall` | `0.7` | Reach of a round loop in a wide free arc, as a fraction of `loopReach`. |
| `loopMouth` | `16` | Widest half-gap between a loop's two ends (px; at most 0.6 of the node's short side). |
| `loopAim`, `loopTilt`, `loopSplay` | `1`, `55`, `12` | Aim of a loop's legs at the node center (0 = straight out), the most a leg may lean from straight out (degrees), and the least half-angle between the two legs (degrees). |
| `loopBulge`, `loopRound` | `0`, `0` | Extra roundness (fraction of reach), for every loop and for round loops in wide arcs. Each point of roundness costs aim: the arrowhead no longer points at the center. |
| `loopNear`, `loopClean` | `12`, `1.5` | A loop is ranked down for another link closer than `loopNear` px beside it; the closed-form loop is kept without a search when its ranking penalty is under `loopClean`. |
| `loopSearch` | `'local'` | What runs when the closed-form loop is not clean enough: `'local'` tries more shapes and places round the widest arcs, `'full'` tries places all along the border, `false` does nothing more. |

### Self-links

A link from a node to itself is laid out as part of the node: the placement keeps `loopRoom` px free all round it. The routing then places the loop last, once every other link is where it will be drawn, by a closed form. It collects where the node's other links meet its border, finds the widest free arc between two of them, puts the loop in the middle of it and sizes it to the arc: small and round in a wide arc, narrow and taller in a tight one. The loop's legs aim at the node center, kept between the directions of the two links beside it so it crosses neither. That is three candidates, judged once each. Only when none of them is clean does a short search run, and only when no arc is wide enough does the guard take over (below). Time: about 0.2 to 0.5 ms a loop at 160 to 510 nodes and 1.3 to 1.6 ms at 1,217, against 4 to 17 ms for the earlier search over every place and shape (numbers and method in SELF-LOOPS.md).

Several loops on one node take the widest arcs in turn, each in the middle of what is left; when no free arc is left they stand one outside the other (nested, 6 px wider and 11 px taller each), and the node's reserved room grows by 11 px for each further loop.

**Every loop is visible, in every layout.** After placing a loop the routing checks it: it stands at least 12 px out of its node; it touches no other node (2 px); its two ends lie at least 4 px apart and at least 2 px from every other link's end on the border (3 px from another loop's); it is not covered by another link (under 40% of its length within 1.5 px of one); it does not cross another loop of the node (one inside the other is fine) and its tip is 8 px from theirs; and its arrowhead points within 55 degrees of the node center (about 6 degrees on average). A loop that fails goes down the guard: it nests round the node's loops, then the neighboring link ends (and loops) are slid along the border to open an arc, then it squeezes into the widest arc as a narrow loop, and last it stands where the fewest ends lie under its mouth. The least-violating candidate stays; `stats.loopsBad` counts the loops that still break a rule. Beyond what the border holds (more link ends than about one per 3 px, for example 48 links on a 60 x 22 box) the loops stay distinct, reach out and aim at the center, but may share a point with a link end. An exact `keep` of a crowded drawing cannot make room: the loop takes the freest side.

Each loop is `routes[k].loop` (the two points of its outer edge) and `routes[k].ports` (where it meets the border), drawn as a smooth curve through ports and loop points; `draw()` returns it in `paths`, ports first and last. The first and last segments follow the legs' directions, so an app that draws the loop as its own curve gets it from `loopCurve` (next) instead of working it out.

**Drawing a loop as a smooth curve**

```js
const d = draw(boxes, links);
links.forEach(([s, t], k) => {
  if (s !== t) return;
  const curve = loopCurve(d.paths[k], d.pos[s], boxes[s]);   // boxes[s].shape 'ellipse' or 'circle': the ends are put on it
  svgPath.setAttribute('d', curve.d);                        // "M start Q c1 mid Q c2 end"
  const label = d.routes[k].label;                           // when the link has a name width
  const at = label && loopNameSpot(curve, label);            // { x, y, angle, moved }: draw the name here
});
```

The curve is two quadratic curves joined halfway between the two control points: `start`, `c1`, `mid`, `c2`, `end`, in drawing coordinates (SVG `Q`, a canvas's `quadraticCurveTo`). It leaves and arrives along the path's end legs and reaches exactly as far out as the path, so it stays in the room the routing checked (at least 14 px beyond the middle of its ends; `minOut` changes that). `angle` is the arrowhead's direction at `end`, and `points` is the curve as points for your own hit tests. Pass the path with `arrow: 0` or not: a path cut short for an arrowhead still gives a curve that ends on the class.

`routes[k].label` is placed against the path, and a smooth curve differs from that polyline by a few px, so a name can end up under the drawn line. `loopNameSpot(curve, name, { pad: 2 })` takes `{ x, y, angle, w, h }` (the label fits as it is), returns it unmoved when the curve is clear of it, and otherwise puts it beyond the loop's tip, flat if it was flat and along the border if not. It looks at this one loop only, not at classes, links or other names.

Cytoscape.js draws a self-loop as exactly this curve. Its styles, with `c` the node's position and angles in radians: `source-endpoint` and `target-endpoint` = `start - c` and `end - c`; `loop-sweep` = `angle2 - angle1` (wrapped to between -180 and 180 degrees); `loop-direction` = `angle1 + sweep / 2` plus 90 degrees; `control-point-step-size` = `dist / 1.4`.

### Link names

Pass each link's name width as `nameWidth` (measure the text with the font you draw it in) and draw each name at `routes[k].label`: `{ x, y, w, h, angle }` is the center of the name, its size (`w` along the text) and the angle of the text in radians. The routing chooses the place: on the link when it fits there, or beside it. A name never covers the last 12 px of any link (`labelArrow`), so the arrowhead stays visible, and it is placed where it covers no node and no other name, and as few links as possible. Draw the name's background no larger than `w` x `h`; a name drawn at the middle of its link instead, on an opaque background, hides whatever lies there, including other links' arrowheads.

If you draw names along their links (the text turned to follow the link), pass `route: { labelRotate: true }`: names may then stand along the link, and `label.angle` says how to turn the text (between -90 and 90 degrees, so it is never upside down). `label.dx` and `label.dy` are the offset of the name's center from the middle of the visible link, for a drawing library that places a name from the middle of its link (a text offset in x and y). `label.clear` is `false` for the few names (about 3 in 100 in the tests) that fit nowhere because their link is shorter than the name: draw those smaller or shortened, or let them stand where they are; the arrowhead is still kept clear.

The layout keeps room for names: each name's width counts `nameRoom` (16) px wider when classes are placed, room for the arrowhead and a gap, so a link is not drawn shorter than its name. `midNames` stays what it was: the last step, which takes in empty space, never makes a name at the middle of its link cover a node or another name.

The name of a self-link stands flat just beyond the tip of its loop, never on the loop itself; with `labelRotate` it is turned along the class's border only when no flat place is clear.

Measured on 17 test drawings with names up to 130 px wide (1,105 links) in `docs/LINK-NAMES.md`, with the cost of `fitNames`.

### What to expect

Over 62 graphs and three seeds, with straight links and no link names, counting problems as crossed links, links through nodes and overlaps (total area in the units of the benchmark):

| Layout | Problems | Total area | Total time |
|---|---|---|---|
| **Tidy Mycelium** (`prefer: 'fewer-problems'`, the default) | 15,316 | 1,600 | 59 s |
| Tidy Mycelium, `prefer: 'smaller'` | 16,633 | 1,224 | 57 s |
| Tidy Mycelium, `prefer: 'faster'` | 16,310 | 2,010 | 33 s |
| Best Read, for comparison | 17,735 | 1,799 | 59 s |
| Mycelium, for comparison | 17,516 | 2,002 | 42 s |

With a name on every relationship (seed 1), Tidy Mycelium drew 5,325 problems with 52 covered names, in an area of 704, in 25 s; Best Read drew 6,191 with 183 covered names, in 647, in 22 s.

In the benchmarks against open-source layouts tuned for their best chance, Tidy Mycelium came first of 12 on the 15 development graphs: 402 crossed links and 54 links through nodes, 0.27 s at the median. Tuned Graphviz `neato` drew 960 and 81 in about 11 times the area; tuned WebCola 971 and 307. On 36 graphs never seen during development it drew 1,352 crossed links and 150 links through nodes, first of 12 again.

### Time and graph size

Every step stops on a work limit, not on the clock, so the same input and limit give the same drawing on any computer; a slower computer simply takes longer. Set it per call with `draw(..., { timeLimit })`, or for every later call with `setTimeLimit(ms)`, which returns the previous limit. Small graphs finish well before the limit: the limit bounds the large ones.

Times with Tidy Mycelium at the default limit, the clean-up and the routing included:

| Nodes | Time | Advice |
|---|---|---|
| up to 100 | about 0.15 to 0.3 s at the median, at most about 1 s; with `prefer: 'faster'`, at most about 0.6 s | Use `draw` as is. |
| 400 to 1,200 | about 1.5 to 1.7 s | Run it in a Web Worker so the page stays responsive. At 1,204 nodes it drew 4,248 problems where Best Read drew 6,747. |
| about 3,300 | about 16 s, with `prefer: 'faster'` too | Too slow for most apps. On the 3,335-class Cell Ontology it drew 72,011 problems; Best Read drew about 40% more (100,245) in 6.7 s. Above about 2,000 nodes, use a fast force layout (or show a subset, such as the neighborhood the user is exploring). Then `draw(..., { start })` can tidy the result if you can afford the time. |

A size switch in your code is enough:

```js
const d = boxes.length <= 2000 ? draw(boxes, links) : draw(boxes, links, { start: myForceLayout(boxes, links), timeLimit: 500 });
```

### Step by step

`draw` is these calls in order. Use them directly to run only part of the pipeline:

```js
import L from './ontology-layouts.mjs';
const lay = L.tidyMycelium(boxes, links, { seed: 1 });     // placed, cleaned up and taken in: no cleanUp after it
const r = L.routeLinks(lay.pos, boxes, links, { straight: false });
const paths = L.routePaths(r.pos, boxes, links, r.routes, { arrow: 8 });
const m = L.routeMetrics(r.pos, boxes, links, r.routes); // { cross, thru, sharp, labelOver, bends, area, ... }: for your own tests
```

`nameSpots(pos, boxes, links, { midNames })` is for apps that draw their own links with the name at the middle: it returns `{ x, y, offset, nx, ny }` per link, where links between the same two nodes are fanned apart (a link and its reverse, or two relationships). Draw each link as a curve whose middle lies `offset` px along the unit normal `(nx, ny)` from the straight line (for a quadratic curve, put the control point at twice the offset) and centre the name on `(x, y)`; the names then never lie on each other. (`draw` and `routeLinks` already place names this way.)

`tidyMycelium` takes the same `prefer` and `midNames` as `draw`. `routeMetrics` counts crossed links, links through nodes (within 9 px), sharp crossings and covered link names. It is useful in your app's tests to check that a change in your data or node sizes keeps drawings readable.

### Good to know

- **It runs synchronously.** For more than about 100 nodes, call it in a Web Worker: with `importScripts('ontology-layouts.js')`, `self.OntologyLayouts` is defined. Post boxes and links in, positions and paths out; everything is plain arrays.
- **Same input, same drawing.** The order of nodes and links is part of the input. Keep it stable between calls if you want stable drawings.
- **Disconnected parts and lone nodes** are placed apart from the main graph, out of its way.
- **One node, or none,** returns at once.
- **Labels inside nodes:** measure them with your font. The benchmarks used 6.6 px per character plus 10 px, 20 px high, but your box is what counts.
- **Try it before you integrate.** In the [Lab](https://brendan-newlon.github.io/ontology-layouts/#lab), open your ontology as a Turtle file (File, then Open a Turtle file). Switch Nodes to Circles to see your style, and export the drawing as SVG, PNG, JSON (positions, sizes and paths) or GraphML. The Playback, in the same page, shows each step's share of the time and lets you switch steps off.
- **Questions and changes:** the code is `src/ontology-layouts.js`. Its comments explain each step, and `tests/check_ontology_layout.mjs` checks the public entry points, including every `draw` option. Run `node tools/build_dist.mjs` after changing the source.
<!--/tab-->

<!--tab:best-read Best Read and the earlier layouts-->
## Best Read and the earlier layouts

Everything else (adding the library, describing your graph, drawing the result, the link routing, keeping a drawing, the shared options) is as described under [Tidy Mycelium (the default)](#tidy-mycelium-the-default). This part covers only what is specific to the earlier layouts.

Contents: [Choosing one](#choosing-an-earlier-layout) · [Options for these layouts](#options-for-these-layouts) · [Step by step with Best Read](#step-by-step-with-best-read) · [Time limit](#time-limit) · [Graph size](#graph-size) · [Your own layout, our clean-up](#your-own-layout-our-clean-up) · [The tree](#the-tree)

### Choosing an earlier layout

Pass `layout` to `draw`:

| `layout` | What it does |
|---|---|
| `'auto'` | Best Read, the default until November 2026. It runs Tidy Stress and Mycelium (for 8 or more nodes) and keeps the more readable drawing. |
| `'compact'` | Tidy Stress only: stress placement followed by tidy-up moves. Best for 10 to 30 nodes. |
| `'grouped'` | Mycelium only, which keeps closely linked groups together, with rings round hubs and fans of leaves; best for large or hub-heavy graphs. Falls back to Tidy Stress under 8 nodes. |
| `'tree'` | Every subclass below its superclass. See [The tree](#the-tree). |

The clean-up runs after each of them, as a separate step.

### Options for these layouts

| Option | Default | What it does |
|---|---|---|
| `cleanUp` | `true` | `false` skips the clean-up after the layout: about 0.14 s faster at the median with Best Read, with about two and a half times the links through nodes. |
| `roomy` | `false` | About 30% more space between nodes. |

When you keep a drawing (`keep`), old nodes move 0–10% of a Best Read drawing.

### Step by step with Best Read

```js
import L from './ontology-layouts.mjs';
const t0 = L.now();                                        // the clean-up gets what is left of the limit after the layout
const lay = L.bestRead(boxes, links, { seed: 1 });         // or tidyStress, mycelium (null under 8 nodes)
const pos = L.cleanUp(lay.pos, boxes, links, t0);
const r = L.routeLinks(pos, boxes, links, { straight: false });
const paths = L.routePaths(r.pos, boxes, links, r.routes, { arrow: 8 });
```

### Time limit

Measured with Best Read over the 51 test graphs and two seeds, with the clean-up and the routing (mean time on the laptop the limits are measured against). The link routing always gets at least its time at 1500 (about 25 ms): cutting it lost the most quality.

| Limit | Mean time | Measured | When |
|---|---|---|---|
| 500 | about 250 ms | against 1500: about 10% more crossed links and nearly three times the links through nodes | It must feel instant and some loss is acceptable |
| 750 | about 330 ms | against 1000: 2% more crossed links, 6% more links through nodes; lost two unseen graphs to tuned Graphviz `neato` | Tight budgets |
| **1000 (default)** | about 360 ms | had the fewest problems of all layouts tested on every test graph | Most apps |
| 1500 | about 460 ms | against 1000: about 5% fewer crossed links, about a quarter more links through nodes | No better overall; the default until 2026-11-12 |
| 3000 | about 650 ms, up to 2.9 s on the densest graph | against 1500: links through nodes 65 → 47, crossed links about the same | Dense graphs where every link through a node matters |

### Graph size

Measured with Best Read:

| Nodes | Time at the default limit | Advice |
|---|---|---|
| up to 100 | 0.1 to 0.5 s | Use `draw` as is. |
| 100 to 600 | 0.5 to 1.3 s | Run it in a Web Worker so the page stays responsive. |
| about 1,200 | 1.3 s | Fewer crossed links plus links through nodes than every open-source layout tested (Graphviz took 19 to 21 s). Use a Worker. |
| about 3,300 | 8 to 10 s | d3-force draws a fifth fewer crossings, in 6.4 s. Above about 2,000 nodes, use a fast force layout (or show a subset). |

### Your own layout, our clean-up

`draw(boxes, links, { start: yourPositions })` keeps your layout's arrangement and runs the clean-up and the link routing on it. Measured over the 51 test graphs and two seeds (102 drawings), counting crossed links plus links through nodes after the routing, against Best Read:

| Starting layout | Our routing only | Our clean-up and routing | Best Read |
|---|---|---|---|
| d3-force (as in our benchmark) | 12,564 | 7,792 (better on 98 drawings, never worse) | 3,752 |
| d3-force (stronger repulsion) | 11,508 | 6,328 (better on 96, never worse) | 3,752 |
| Random positions | 102,027 | 44,961 | 3,752 |

The clean-up never made a drawing worse in these 306 runs, and after a force layout it removed 38 to 45% of the problems left by the routing alone. It does not reach Best Read: from d3-force, about twice the problems remain, in a larger drawing. The clean-up takes 0.2 to 0.5 s after a foreign layout. Use `start` when your users know your layout's arrangement and you want it tidied, or for very large graphs. Use a layout of this library when you can choose. Graphviz and ELK starts were not measured.

### The tree

`layout: 'tree'` puts every subclass below its superclass; subclass links (`kind` 2) decide the levels. The tree itself has no crossings and no link through a node; only second superclasses and other relationships can cross it. Use it when the hierarchy is what readers look for. It costs crossings: on the SOSA/SSN ontology (36 classes) it draws 64 crossed links against Best Read's 11. A better top-down layout, with a third to a half of the crossings of tuned ELK layered, exists as an experiment in the benchmarks (`tools/layout-bench/engines3.js`). It is not yet part of the library.
<!--/tab-->
