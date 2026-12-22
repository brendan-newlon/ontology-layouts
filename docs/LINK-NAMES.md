# Link names: what hid lines and arrowheads, and what the library does now

## Finding

Drawn with Tidy Mycelium and link routing, with every name at the middle of its link, turned along it, on an almost opaque background, a 26-class model with 49 relationship names (names 30 to 105 px wide) showed lines cut off, names over classes and over other links, and hidden arrowheads. Measured on that drawing (a name is a rectangle 14 px high, turned along its link, centered on the middle of the visible link):

| Where the name is drawn | over a class | on another link's line | on another name | arrowhead under a name |
|---|---|---|---|---|
| At the middle of its link (as drawn) | 7 | 7 | 6 | 21 |
| Library before, `routes[k].label` | 2 | 8 | 0 | 3 |
| Library now, flat | 1 | 11 | 0 | 0 |
| Library now, along the link (`labelRotate`) | 1 | 4 | 0 | 0 |

Cells are counts of the 49 links. 21 of the 49 links are shorter than their name plus 20 px between the class borders (`currentlyOnAircraft`: link 71 px, name 105 px), and the parallel links between the same two classes run 10 to 13 px apart, closer than a name is high plus its gap: wherever a name sits on its link it lies on a neighbor's line or name.

The same measure over 17 drawings (the captured model and 16 bench models whose links carry names of 6 to 24 letters; 1,105 links; boxes 110 px wide and 24 to 90 px high):

| | over a class | on another link's line | on another name | arrowhead under a name |
|---|---|---|---|---|
| Name at the middle of its link, along it | 114 | 225 | 57 | 140 |
| Library before: `routes[k].label` | 19 | 103 | 0 | 48 |
| Library now, flat | 22 | 104 | 1 | 0 |
| Library now, along the link | 22 | 42 | 1 | 0 |

## Cause

Four things, three in the library and one in how the names were drawn.

1. **The library placed names only flat, and did not know about arrowheads.** `routes[k].label` was a flat rectangle placed on the center-to-center path, so on a short link the name could lie on the arrowhead (48 of 1,105 names), and it could not describe a name turned along its link.
2. **`midNames` did not model the names as drawn.** It protected names that are flat and centered on the midpoint of the two class centers; names drawn along the link at the middle of its visible part lie elsewhere and turned, so the guard did not protect them.
3. **No room was kept for a name together with its arrowhead.** The layout asked for a link as long as the name's width, with nothing for the arrowhead and a gap; links came out a few px shorter than their names.
4. **The names were drawn where the library did not put them.** The drawing used the middle of each link, never `routes[k].label`, which is where the routing found room.

## What the library does now

- Every name has a place (`routes[k].label`: center, size, angle) that covers no node, no other name and no arrowhead (the last `labelArrow` = 12 px of any link); on the visible link or beside it, flat or, with `labelRotate`, along the link. It covers as few other links as can be, and the label says (`clear`) whether it found a place that covers no node and no other name.
- The layout counts every name `nameRoom` = 16 px wider when it places the classes.
- The placement works on the visible part of each link (between the class borders), not on the line between the centers, and looks only at what lies near each candidate.

What an app does: pass the measured text width of each name as `nameWidth`, set `route.labelRotate` if it turns names along their links, and draw each name at `routes[k].label` (`x`, `y`, `angle`). Names that have `clear: false` (about 3 in 100 here) belong to links shorter than the name: draw them smaller, shortened or without the background.

## Names of loops

The name of a self-link used to lie on the middle of its loop and hide it. It now stands flat just beyond the loop's tip (with `labelRotate`, turned along the class's border only when no flat place is clear), on the side that covers least, and is judged like the other names (no class, no other name, no arrowhead) plus: no name on its own loop (check 13).

## Names that do not fit: `fitNames`

A name wider than the visible part of its link (minus the 12 px arrowhead zone and a 4 px gap) cannot stand on it without covering a class corner or the arrowhead. The layout already counts each name 16 px wider and keeps room for it, so on ordinary models this is rare (about 3 names in 100 with a name on every link). For the rest the library can stretch the whole drawing: `fitNames: true` multiplies every distance between class centers by one factor, the least one that gives every name its length, up to `fitMax` (default 1.6). Boxes and text keep their size. Along a straight link the visible length is `s·D − c` (D the distance of the centers, c what the two boxes take of it; c does not change with s), so the factor is closed-form per link and costs nothing; several names between one pair of classes count half of each further name's width. `draw()` returns `fit: { scale, wanted, short }`.

The same 17 drawings (names of 6 to 23 letters on every link, along the links):

| `fitMax` | names over a class | on another link's line | names not clear | area of the drawings |
|---|---|---|---|---|
| off (default) | 22 | 42 | 26 | 1.00 |
| 1.2 | 7 | 12 | 8 | 1.42 |
| 1.4 | 1 | 3 | 2 | 1.78 |
| 1.6 | 1 | 3 | 1 | 2.00 |
| 3 | 0 | 3 | 0 | 2.12 |

Area is the bounding box of the classes, summed over the drawings; a factor of 1.4 is a 1.4 times wider and taller drawing. The 17 drawings are the harshest case (every link named, many names wider than the links the layout would otherwise draw). On a 26-class model with about a third of its names stretched to 150–260 px, the layout alone leaves every name clear and fitNames only adds ×1.6 for no gain: the option is for models where the layout cannot make room. It is off by default so drawings stay as they were.

Time: the stretch itself is one pass over the links. With it the name step is faster (more room): 2.0 / 10.5 / 177 ms at 160 / 510 / 1,217 classes against 2.8 / 37 / 269 ms without; whole drawings 1,145 / 1,535 / 4,849 ms against 1,094 / 1,565 / 4,939 ms.

## Time

`tools/layout-bench/name-time.cjs`: random linked models (boxes 110 to 230 px wide, names 40 to 130 px) on a shared computer, minimum of three runs (two at 1,217 classes). The name step is the route step with names minus without names.

| Classes | Links | Name step before (ms) | Name step now, flat (ms) | Name step now, along (ms) | Per name before / flat / along (µs) | Whole drawing without names / with names, before (ms) | Whole drawing without names / with names, now (ms) |
|---|---|---|---|---|---|---|---|
| 160 | 254 | 3.2 | 4.3 | 4.6 | 13 / 17 / 18 | 1,268 / 1,259 | 1,093 / 1,106 |
| 510 | 815 | 94.9 | 26.1 | 36.6 | 116 / 32 / 45 | 1,918 / 1,832 | 1,827 / 1,530 |
| 1,217 | 1,947 | 551.6 | 152.4 | 231.0 | 283 / 78 / 119 | 4,433 / 6,055 | 4,087 / 4,973 |

At 1,217 classes the name step takes a quarter to a third of what it took (flat 152 ms against 552 ms); at 160 classes it costs about the same and is below 5 ms. The library's own work clock reads 132 and 227 ms for the 152 and 231 ms measured at 1,217 classes (it read 689 against 552 before: the old step was over-counted, the new one is counted close to its time). A drawing with names takes 22% longer than the same drawing without names at 1,217 classes (it took 37% longer); at 160 and 510 classes the difference is inside the run-to-run noise of a shared computer.

## Checks

Check 13 of `tests/check_ontology_layout.mjs` (`ONLY=names`) draws the captured model (`tests/fixtures/long-names-model.json`) and two generated models with names of 30 to 125 px in Tidy Mycelium, Best Read and given positions, flat and along the links, and judges each name's place by the rules written out again in the check: no arrowhead (the last 10 px of any link) under any name; no two names on each other in Tidy Mycelium (at most 4% elsewhere); a name marked clear touches no class and no clear name; at most 8% of the names over a class and 20% on another link's line; the angle is 0 for flat names and between -90 and 90 degrees along; names along their links lie on other links' lines at most 90% as often as flat names. Six deliberately broken fixtures (names allowed over arrowheads, on each other, over classes, marked clear whatever they cover, always flat, and no room kept in the layout) each fail it.

## Open

- A name wider than its link is long cannot be drawn clear of the classes at the ends and of the arrowhead at once; the arrowhead wins and the name covers a corner of a class (about 3 in 100 names with a name on every link). `fitNames` makes room at the price of area; what an app does with a name that stays unclear (`label.clear: false`, `fit.short`) is its choice: show it shortened or smaller, or in full on hover.
- One factor for the whole drawing means one outlier name stretches everything up to `fitMax`. A cheaper rule (stretch to the 95th percentile, put the outliers beside their links) is not built.
- `midNames` still describes flat names at the midpoint of the class centers; an app that draws every name at the middle of its link should use `routes[k].label` instead.
