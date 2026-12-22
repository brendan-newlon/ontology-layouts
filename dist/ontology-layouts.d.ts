// Types for dist/ontology-layouts.js and dist/ontology-layouts.mjs. Written by hand; see docs/DEVELOPER-GUIDE.md.

/** A point in the drawing's coordinates (px; y grows downward). */
export interface Point { x: number; y: number; }

/**
 * What the layout must keep clear for one class: the bounding box of everything you draw for it (shape, icon, label),
 * centered on the point where its links meet it. Draw the class centered on the position you get back.
 */
export interface Box {
  w: number;
  h: number;
  /** Where paths end: on the box (default), or on a circle or ellipse drawn inside it. The layout still keeps the whole box clear. */
  shape?: 'box' | 'circle' | 'ellipse';
  /** Radius of the circle when shape is 'circle' (default: half the smaller side). */
  r?: number;
  /** A relationship drawn as a class (reification): keep it on the line between these two classes. */
  between?: [number, number];
}

/** [source, target, kind, nameWidth?]. kind 2: source is a subclass of target; 1: any other link. nameWidth: px reserved for the link's name. */
export type Link = [number, number, 1 | 2, number?];

export interface RouteOptions {
  /** Bend links round classes they would run through (default true). */
  bends?: boolean;
  /** Also bend a link when that removes crossings (default true). */
  crossBends?: boolean;
  /** No bends round classes; parallel links stay arcs and self-links loops (default false). */
  straight?: boolean;
  /** Repeated and reciprocal links between two classes as arcs side by side (default true); false: parallel straight lines. */
  arcs?: boolean;
  /** Spacing of parallel links in px (default 24). */
  sep?: number;
  /** Spread link ends along the sides of classes with at least this many links (default 3; 0 = off, best for circles: ends then meet the center). */
  ports?: number;
  /** Place link names (default true; needs nameWidth on the links). */
  labels?: boolean;
  /** Names may go beside their link when they would cover something on it (default true). */
  labelSide?: boolean;
  /** Names may also stand along their link (default false: flat). label.angle is the angle to draw the text at. */
  labelRotate?: boolean;
  /** Length in px of the end of every link that no name may cover, so the arrowhead stays visible (default 12). */
  labelArrow?: number;
  /** Push a class off a link that still runs through it (default true). false keeps every class where it is. */
  settle?: boolean;
  /** Margin in px a link keeps from classes it passes (default 9). */
  pad?: number;
  /** How far a self-link's loop stands out of its class, in px (default 25). A small round loop in a wide free arc uses loopSmall of it. */
  loopReach?: number;
  /** Reach of a round loop in a wide free arc, as a fraction of loopReach (default 0.7); a loop in a tight arc is narrow and uses all of loopReach. */
  loopSmall?: number;
  /** Widest half-gap between a loop's two ends in px (default 16; at most 0.6 of the class's short side). */
  loopMouth?: number;
  /** Extra roundness of a loop, as a fraction of its reach (default 0; the arrowhead then points a little away from the class center). */
  loopBulge?: number;
  /** How much a round loop in a wide arc is rounded further (default 0). */
  loopRound?: number;
  /** Aim of a loop's legs at the class center (default 1; 0 = straight out). */
  loopAim?: number;
  /** Most a loop's leg may lean from straight out, in degrees (default 55). */
  loopTilt?: number;
  /** Least angle between a loop's legs, in degrees (default 12 each side of the middle). */
  loopSplay?: number;
  /** A loop is ranked down for a link running closer than this beside it, in px (default 12; 0 = off). */
  loopNear?: number;
  /** A loop in the middle of the widest arc is kept without a search when its ranking penalty is under this (default 1.5). */
  loopClean?: number;
  /** What runs when the closed-form loop is not clean: 'local' (default: more shapes and places round the widest arcs), 'full' (all along the border) or false (nothing). */
  loopSearch?: 'local' | 'full' | false;
}

export interface Route {
  /** Bends as (t along the straight line, d to the side), drawn as a smooth curve through them. */
  bends: { t: number; d: number }[];
  /** Offsets of the two link ends from the class centers, or null. */
  ports: [Point | null, Point | null] | null;
  /** A self-link's loop: the two points of its outer edge, relative to the class center (the ends are in ports), or null. Where the layout left room, every loop stands at least 12 px out of its class, touches no other class, aims at the class center and is distinct from the class's other loops. */
  loop: Point[] | null;
  /**
   * Where to draw the link's name, when names are placed: the center, the size (w along the text, h across), the angle of the text in
   * radians (0 = flat; with labelRotate along the link, between -PI/2 and PI/2), clear (false when no place was found where the name
   * covers no class and no other name: it is then drawn where it covers least, and the arrowhead is still kept clear), at (the place
   * along the visible link, 0 to 1), side (0 on the link, 1 or -1 beside it) and dx, dy (the center's offset from the middle of the visible link).
   */
  label?: { x: number; y: number; w: number; h: number; angle: number; clear: boolean; at: number; side: number; dx: number; dy: number } | null;
}

export interface Path {
  /** From the start class's border to the end class's border (or arrowhead base), as a polyline. */
  points: Point[];
  /** Where an arrowhead's point touches the end class. */
  tip: Point;
  /** The arrowhead's direction in radians. */
  angle: number;
}

/** A self-link's loop as two quadratic curves: start -> c1 -> mid and mid -> c2 -> end, in the drawing's coordinates. */
export interface LoopCurve {
  start: Point;
  c1: Point;
  /** Halfway between c1 and c2: where the two curves meet. */
  mid: Point;
  c2: Point;
  end: Point;
  /** SVG path data: "M start Q c1 mid Q c2 end". */
  d: string;
  /** The curve as points a few px apart. */
  points: Point[];
  /** The way the loop stands out of its class, in radians. */
  direction: number;
  /** An arrowhead's direction at end, in radians. */
  angle: number;
  /** The class center given, the distance of c1 and c2 from it, and their directions from it in radians. */
  center: Point;
  dist: number;
  angle1: number;
  angle2: number;
}

export interface DrawOptions {
  /**
   * Which layout places the classes. 'tidyMycelium' (default): Tidy Mycelium, the core in groups, the parts hanging off it in
   * the open space round them, the clean-up, then the empty space taken in. 'auto': Best Read, the more readable of Tidy
   * Stress and Mycelium. 'compact': Tidy Stress. 'grouped': Mycelium (falls back to Tidy Stress under 8 classes). 'tree': every subclass below
   * its superclass. 'given': your positions (start), then the clean-up and the routing.
   */
  layout?: 'tidyMycelium' | 'auto' | 'compact' | 'grouped' | 'tree' | 'given';
  /**
   * With Tidy Mycelium, what matters most: 'fewer-problems' (default), 'smaller' (drawings about a quarter smaller, about 9%
   * more problems) or 'faster' (about 40% less time, about 6% more problems, drawings about a quarter larger).
   */
  prefer?: 'fewer-problems' | 'smaller' | 'faster';
  /** With Tidy Mycelium: if you draw each link's name at the middle of the link, the name's height in px (none is made to cover a class or another name). */
  midNames?: number;
  /** Px added to every name's width for the layout only, room for the arrowhead and a gap (default 16). */
  nameRoom?: number;
  /**
   * Stretch the drawing (every distance between classes by one factor; classes and text keep their size) by the least factor that
   * gives every link's name room on the visible part of its link beside the arrowhead (default false). The result carries `fit`.
   * It costs drawing area: about 1.8 times with every link named by 6 to 23 letters and a factor of 1.4.
   */
  fitNames?: boolean;
  /** The most fitNames stretches (default 1.6); names still too long are counted in fit.short and have label.clear false. */
  fitMax?: number;
  /** Positions from your own layout, one per box; implies layout 'given'. */
  start?: Point[];
  /** Run the clean-up after the layout (default true; Tidy Mycelium always runs its own). */
  cleanUp?: boolean;
  /** Work limit for this call in ms of the reference laptop (default: setTimeLimit's, 1000). Same input and limit: same drawing anywhere. */
  timeLimit?: number;
  /** Random seed (default 1). */
  seed?: number;
  /** About 30% more room between classes. */
  roomy?: boolean;
  /** Stop paths this many px short of the end class for an arrowhead (default 0). */
  arrow?: number;
  /** Options for the link routing. */
  route?: RouteOptions;
  /** An earlier drawing's positions (null for each new class): new classes are placed round the old ones. */
  keep?: (Point | null)[];
  /** With keep: no old class moves at all (no clean-up; the routing moves no class). */
  exact?: boolean;
  /** Px kept free round a class with a self-link, on every side, so its loop fits (default 36, plus 11 for each further loop of the class, up to three more; 0 = none). */
  loopRoom?: number;
}

export interface Drawing {
  /** Where to draw each class (final: the routing may have moved a class off a link). */
  pos: Point[];
  routes: Route[];
  /** One path per link, ready to draw. */
  paths: Path[];
  /** A group number per class (closely linked classes), for hulls or background areas. */
  groups: number[];
  /** Which layout drew it: 'tidyMycelium', 'compact', 'grouped', 'tree', 'given', 'keep' or 'single'. */
  algo: string;
  /** With fitNames: the factor the drawing was stretched by, the factor the names asked for before the cap, and the links still too short at that factor. */
  fit?: { scale: number; wanted: number; short: number };
}

export interface Measures {
  cross: number; thru: number; sharp: number; labelOver: number; labelCrossed: number; bends: number; area: number; [k: string]: number;
}

export interface OntologyLayouts {
  /** Everything in one call: layout, clean-up, link routing, paths and groups. */
  draw(boxes: Box[], links: Link[], opts?: DrawOptions): Drawing;
  /** Classes with a position in keep stay; each null is placed round the classes it links to. */
  placeNew(keep: (Point | null)[], boxes: Box[], links: Link[]): Point[];
  /** Boxes with between: [a, b] onto the line from a to b. */
  inline(pos: Point[], boxes: Box[], links: Link[]): Point[];
  /**
   * Tidy Mycelium, the default layout: placement, clean-up and empty space taken in, in one call (no cleanUp after it).
   * midNames: if your app draws each link's name at the middle of the link, the name's height in px; the take-in then never makes a name cover a class or another name.
   */
  tidyMycelium(boxes: Box[], links: Link[], opts?: { seed?: number; prefer?: 'fewer-problems' | 'smaller' | 'faster'; midNames?: number }): { pos: Point[]; algo: string };
  /** Best Read, the default until November 2026: the more readable of Tidy Stress and Mycelium. Run cleanUp after it. */
  bestRead(boxes: Box[], links: Link[], opts?: { seed?: number; roomy?: boolean }): { pos: Point[]; algo: string };
  tidyStress(boxes: Box[], links: Link[], opts?: { seed?: number; roomy?: boolean }): { pos: Point[]; algo: string };
  /** null under 8 classes. */
  mycelium(boxes: Box[], links: Link[], opts?: { seed?: number; roomy?: boolean }): { pos: Point[]; algo: string } | null;
  /** startedAt: now() read before your layout ran (the clean-up gets what is left of the limit, at most a third of it). topDown: keep subclasses below. */
  cleanUp(pos: Point[], boxes: Box[], links: Link[], startedAt: number, topDown?: boolean): Point[];
  /** Where to draw each link's name at the middle of the link: links between the same two classes are fanned apart (offset px along the unit normal nx, ny from the straight line; draw the link as a curve through that point). null for a link from a class to itself. */
  nameSpots(pos: Point[], boxes: Box[], links: Link[], opts?: { midNames?: number; sep?: number }): ({ x: number; y: number; offset: number; nx: number; ny: number } | null)[];
  routeLinks(pos: Point[], boxes: Box[], links: Link[], opts?: RouteOptions): { routes: Route[]; pos: Point[]; stats: Record<string, unknown> };
  routePaths(pos: Point[], boxes: Box[], links: Link[], routes: Route[] | null, opts?: { arrow?: number; samples?: number }): Path[];
  /**
   * A self-link's loop as a smooth curve that leaves and arrives as its path does and reaches exactly as far out (at least
   * minOut px beyond the middle of its ends, default 14). path: draw().paths[k] or its points; center: draw().pos[i]; box: the
   * class's Box (with shape 'ellipse' or 'circle' the ends are put on that shape). null when the path is no loop.
   */
  loopCurve(path: Path | Point[], center: Point, box: Box, opts?: { minOut?: number }): LoopCurve | null;
  /**
   * Where to draw a loop's name so the curve does not cross it: where it is (moved false) when already clear, else beyond the
   * loop's tip. name: draw().routes[k].label, or {x, y, angle, w, h}. pad: px kept between name and curve (default 2).
   */
  loopNameSpot(curve: LoopCurve | null, name: { x: number; y: number; angle?: number; w: number; h: number }, opts?: { pad?: number }): { x: number; y: number; angle: number; moved: boolean };
  groups(n: number, links: Link[]): number[];
  routeMetrics(pos: Point[], boxes: Box[], links: Link[], routes: Route[] | null, pad?: number): Measures;
  metrics(pos: Point[], boxes: Box[], links: { s: number; t: number }[]): Record<string, number>;
  score(metrics: Record<string, number>): number;
  /** Sets the default work limit (ms of the reference laptop) and returns the previous one. */
  setTimeLimit(ms: number): number;
  /** ms on the work clock. */
  now(): number;
}

declare const OntologyLayouts: OntologyLayouts;
export default OntologyLayouts;
export const draw: OntologyLayouts['draw'];
export const placeNew: OntologyLayouts['placeNew'];
export const inline: OntologyLayouts['inline'];
export const bestRead: OntologyLayouts['bestRead'];
export const tidyStress: OntologyLayouts['tidyStress'];
export const mycelium: OntologyLayouts['mycelium'];
export const cleanUp: OntologyLayouts['cleanUp'];
export const nameSpots: OntologyLayouts['nameSpots'];
export const routeLinks: OntologyLayouts['routeLinks'];
export const routePaths: OntologyLayouts['routePaths'];
export const loopCurve: OntologyLayouts['loopCurve'];
export const loopNameSpot: OntologyLayouts['loopNameSpot'];
export const groups: OntologyLayouts['groups'];
export const routeMetrics: OntologyLayouts['routeMetrics'];
export const metrics: OntologyLayouts['metrics'];
export const score: OntologyLayouts['score'];
export const setTimeLimit: OntologyLayouts['setTimeLimit'];
export const now: OntologyLayouts['now'];
