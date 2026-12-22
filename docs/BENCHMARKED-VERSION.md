# The benchmarked version, and what has changed since

## Which code the benchmarks measured

The tables in `docs/ONTOLOGY-LAYOUT-ALGORITHMS.md` and the recorded results in `tools/layout-bench/results_*.json` were measured with the library as it stood at commit `0c948e3` (2026-11-15, Tidy Mycelium becomes the default layout). That code is kept unchanged in [`benchmarked/`](../benchmarked) (`ontology-layouts.js`, `.mjs`, `.d.ts`: the `dist/` files of that commit). The latest code is `src/ontology-layouts.js` and `dist/`.

## What changed since

| Change | Affects | Where |
|---|---|---|
| `midNames`, `nameSpots`: room for names drawn at the middle of a link | Drawings with name widths and `midNames` | `d065408`, `86993a3` |
| Self-links: closed-form placement of loops in the widest free arc, a visibility guard, room kept round a class with loops (`loopRoom`), loop names beyond the loop | Drawings with self-links | `docs/SELF-LOOPS.md` |
| Link names: a place for every name that keeps arrowheads, classes and other names clear (flat or along the link), `nameRoom` (16 px added to each name's width in the layout) | Drawings with name widths | `docs/LINK-NAMES.md` |
| `fitNames`, `fitMax`: stretching the drawing so names fit (off by default) | Only when asked for | `docs/LINK-NAMES.md` |
| `loopCurve`, `loopNameSpot`: a self-link's loop as a smooth curve, and its name kept off that curve (new functions; `draw` does not call them) | Only apps that call them | `docs/SELF-LOOPS.md` |

No layout, clean-up or routing step changed for a drawing without names and without self-links.

## What was measured on the drift

`tools/layout-bench/drift.cjs` draws the 28 development graphs (boxes 110 px wide and up, 36 px high, seed 1) with an older and a newer library and compares the positions of the classes and the routed links:

| Compared | Names | Same positions | Same bends and ports |
|---|---|---|---|
| Benchmarked (`0c948e3`) with the latest | none | 27 of 28 | 27 of 28 |
| Main before the loop and name work (`5872cd7`) with the latest | none | 27 of 28 | 27 of 28 |
| Main before the loop and name work with the latest, `nameRoom: 0` | on every link | 28 of 28 | 28 of 28 |
| Main before the loop and name work with the latest, default `nameRoom` | on every link | 7 of 28 | 8 of 28 |

The one graph that differs without names is `huge` (537 classes): it runs into the time limit, and two runs of the benchmarked version on the same input also differ from each other (up to 187 px). With a time limit large enough to finish, the benchmarked and the latest version give the same positions there too.

Time over the 28 graphs without names: 13.1 s benchmarked, 13.4 s latest (within the noise of a shared computer). With names on every link `nameRoom` 16 gave 4.6% less drawing area than `nameRoom` 0 on 17 test drawings (45.2 against 47.4 million px²) and fewer names over classes and lines (22 / 42 against 30 / 49).

## What has not been re-run

The full benchmark (62 graphs, three seeds, the held-out and the public graphs, the open-source comparisons) was not repeated on the latest code. For drawings without names and without self-links the positions are the benchmarked ones, so the recorded tables stand. Drawings with name widths (`nameRoom`) or self-links (`loopRoom`) are laid out with more room round the classes concerned than the benchmarked version gave them; their numbers are in `docs/LINK-NAMES.md` and `docs/SELF-LOOPS.md`, not in the benchmark tables.

## Reproducing

```
node tools/layout-bench/drift.cjs benchmarked/ontology-layouts.js dist/ontology-layouts.js '{}' 0
node tools/layout-bench/drift.cjs benchmarked/ontology-layouts.js dist/ontology-layouts.js '{}' 1
```

The last argument is 1 to give every link a name width.
