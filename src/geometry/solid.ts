import earcut from 'earcut';
import { cutoutRing, splashBlocks, stoneOutline, type RingPoint, type Stone } from './cutouts';
import { layers, profileCurve, STRIP, type Edge, type Pt } from './edges';
import { INCH } from './units';

/**
 * Stone as triangles, in inches: x along the back, z towards the front, y up,
 * with the top surface at y = 0.
 */
export interface Solid {
  positions: number[];
  normals: number[];
  /** Place on the slab in inches; edges continue the surface as if folded down. */
  uvs: number[];
  indices: number[];
  /** Which side each triangle belongs to, or -1. */
  sideOf: number[];
}

/** Pulls each side of a clockwise outline in by its own amount. Null when nothing is left. */
export function insetOutline(points: Pt[], insets: number[]): Pt[] | null {
  const n = points.length;
  const inward = inwardNormals(points);
  const moved = points.map((c, i) => corner(c, inward[(i + n - 1) % n]!, insets[(i + n - 1) % n]!, inward[i]!, insets[i]!));
  const kept = moved.every((a, i) => {
    const b = moved[(i + 1) % n]!;
    const d = inward[i]!;
    // still running the same way as before
    return (b.x - a.x) * d.y - (b.y - a.y) * d.x > 0;
  });
  return kept ? moved : null;
}

function inwardNormals(points: Pt[]): Pt[] {
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  });
}

/** Where two sides meet after moving in by xa and xb, at any corner angle. */
export function corner(c: Pt, a: Pt, xa: number, b: Pt, xb: number): Pt {
  const cos = a.x * b.x + a.y * b.y;
  const s = 1 - cos * cos;
  if (s < 1e-9) return { x: c.x + a.x * xa, y: c.y + a.y * xa };
  const ka = (xa - xb * cos) / s;
  const kb = (xb - xa * cos) / s;
  return { x: c.x + a.x * ka + b.x * kb || 0, y: c.y + a.y * ka + b.y * kb || 0 };
}

/** A point on the face, with the direction into the stone there. */
interface Face extends Pt {
  m: Pt;
}

/** Steps in a rounded corner; even, so it can be shared out between its two sides. */
const ARC = 12;

/**
 * A rounded corner after both sides moved in. The number of points never
 * changes, so a radius smaller than the profile simply closes to a point.
 */
function arc(c: Pt, a: Pt, xa: number, b: Pt, xb: number, radius: number): Face[] {
  const at = corner(c, a, xa, b, xb);
  const turn = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
  const outside = turn > 0;
  const r = Math.max(0, outside ? radius - (xa + xb) / 2 : radius + (xa + xb) / 2);
  const way = outside ? 1 : -1;
  const t = r * Math.tan(Math.abs(turn) / 2);
  // the side before runs along (a.y, -a.x)
  const center = { x: at.x - a.y * t + way * a.x * r, y: at.y + a.x * t + way * a.y * r };
  const from = Math.atan2(a.y, a.x);
  return Array.from({ length: ARC + 1 }, (_, i) => {
    const angle = from + (turn * i) / ARC;
    const m = i === 0 ? a : i === ARC ? b : { x: Math.cos(angle), y: Math.sin(angle) };
    return { x: center.x - way * m.x * r, y: center.y - way * m.y * r, m };
  });
}

/** The outline with its corners rounded, for drawing. In the same unit as the points. */
export function roundedOutline(points: Pt[], radii: number[]): { ring: Pt[]; sides: Pt[][] } {
  const n = points.length;
  const inward = inwardNormals(points);
  const corners = points.map((c, i): Pt[] =>
    radii[i]! > 0 ? arc(c, inward[(i + n - 1) % n]!, 0, inward[i]!, 0, radii[i]!) : [c]);
  return {
    ring: corners.flat(),
    sides: corners.map((c, i) => [...lastHalf(c), ...firstHalf(corners[(i + 1) % n]!)]),
  };
}

const lastHalf = <T>(c: T[]): T[] => c.slice((c.length - 1) / 2);
const firstHalf = <T>(c: T[]): T[] => c.slice(0, (c.length - 1) / 2 + 1);

interface Level {
  y: number;
  /** A flat ledge has two levels at one height: where the face arrives, then where it leaves. */
  leaving: boolean;
}

interface Side {
  inward: Pt;
  height: number;
  /** Depth of the strip or apron hanging below the slab. */
  back: number;
  /** Which side of the top it belongs to, or -1. */
  tag: number;
  /** Per level: distance in from the face, and distance travelled down the face. */
  x: number[];
  travel: number[];
  /** Per step between levels: outward normal at its start and end, as (inward, down). */
  smooth: [Pt, Pt][];
}

/** A waterfall end is a mitered apron that reaches the floor. */
export const asBuilt = (e: Edge, height: number): Edge => (e.build === 'waterfall' ? { ...e, build: 'mitered', apron: height } : e);

export function topSolid(top: Stone): Solid {
  const cut = stoneOutline(top);
  const outline = cut.points.map((p) => ({ x: p.x / INCH, y: p.y / INCH }));
  const radii = cut.radii.map((r) => r / INCH);
  const edges = cut.edges.map((e) => asBuilt(e, top.height));
  const n = outline.length;
  const t = top.thickness / INCH;
  const inward = inwardNormals(outline);

  const curves = edges.map((e): Pt[] =>
    e.kind === 'finished'
      ? profileCurve(e, top.thickness).map((p) => ({ x: p.x / INCH, y: p.y / INCH }))
      : [{ x: 0, y: 0 }, { x: 0, y: t }]);
  const backs = edges.map((e) =>
    e.kind !== 'finished' ? 0 : layers(e.build) > 1 ? STRIP / INCH : e.build === 'mitered' ? t : 0);

  // A strip of stone narrower than its own profile gets a smaller profile instead of a broken shape.
  const reach = curves.map((c, i) => Math.max(backs[i]!, ...c.map((p) => p.x)));
  const fit = Math.min(1, ...outline.map((a, i) => {
    const b = outline[(i + 1) % n]!;
    const taken = reach[(i + n - 1) % n]! + reach[(i + 1) % n]!;
    return taken > 0 ? (0.9 * Math.hypot(b.x - a.x, b.y - a.y)) / taken : 1;
  }));

  const heights: number[] = [];
  for (const y of [t, ...curves.flat().map((p) => p.y)].sort((a, b) => a - b)) {
    if (heights.length === 0 || y - heights.at(-1)! > 1e-7) heights.push(y);
  }
  const levels: Level[] = heights.flatMap((y) => [{ y, leaving: false }, { y, leaving: true }]);
  const sides = curves.map((c, i): Side => {
    const x = levels.map((l) => insetAt(c, l) * fit);
    return { inward: inward[i]!, height: c.at(-1)!.y, back: backs[i]! * fit, tag: cut.sides[i]!, x, ...shading(levels, x, c.at(-1)!.y) };
  });

  const out: Solid = { positions: [], normals: [], uvs: [], indices: [], sideOf: [] };
  const slabEnd = levels.findIndex((l) => l.leaving && l.y >= t - 1e-7);
  /** Every corner of the slab at a level, each a point or a rounded run of points. */
  const cornersAt = (k: number): Pt[][] => outline.map((c, i) => {
    const before = sides[(i + n - 1) % n]!;
    const after = sides[i]!;
    return radii[i]! > 0
      ? arc(c, before.inward, before.x[k]!, after.inward, after.x[k]!, radii[i]!)
      : [corner(c, before.inward, before.x[k]!, after.inward, after.x[k]!)];
  });
  const withNormal = (p: Pt, i: number): Face => ({ x: p.x, y: p.y, m: 'm' in p ? (p as Face).m : inward[i]! });
  const pathOf = (corners: Pt[][], i: number): Face[] =>
    [...lastHalf(corners[i]!), ...firstHalf(corners[(i + 1) % n]!)].map((p) => withNormal(p, i));

  /** One step down one side, using its rounded shading. */
  const face = (i: number, k: number, start: Face[], now: Face[], then: Face[]) => {
    const s = sides[i]!;
    const [n0, n1] = s.smooth[k]!;
    const put = (p: Face, from: Face, j: number, tilt: Pt) => {
      const { m } = p;
      // along the side as drawn, away from the surface by the distance travelled
      const along = (p.x - from.x) * m.y - (p.y - from.y) * m.x;
      return vertex(out, p, levels[j]!.y, [m.x * tilt.x, -tilt.y, m.y * tilt.x], [
        from.x + along * m.y - m.x * s.travel[j]!, from.y - along * m.x - m.y * s.travel[j]!,
      ]);
    };
    const a = now.map((p, j) => put(p, start[j]!, k, n0));
    const b = then.map((p, j) => put(p, start[j]!, k + 1, n1));
    for (let j = 0; j + 1 < a.length; j++) {
      triangle(out, s.tag, a[j]!, a[j + 1]!, b[j]!);
      triangle(out, s.tag, a[j + 1]!, b[j + 1]!, b[j]!);
    }
  };

  // the slab itself, with its openings
  const holes = top.cutouts.filter((c) => c.kind !== 'farmhouse')
    .map((c) => cutoutRing(top, c).map((p) => ({ ...p, x: p.x / INCH, y: p.y / INCH })));
  const first = cornersAt(0);
  cap(out, first.flat(), 0, true, holes);
  let corners = first;
  for (let k = 0; k + 1 < slabEnd; k++) {
    const next = cornersAt(k + 1);
    for (let i = 0; i < n; i++) face(i, k, pathOf(first, i), pathOf(corners, i), pathOf(next, i));
    corners = next;
  }
  cap(out, corners.flat(), t, false, holes);
  for (const h of holes) holeWall(out, h, t);

  // what hangs below it, one closed piece per side
  for (let i = 0; i < n; i++) {
    const s = sides[i]!;
    if (s.height <= t + 1e-7) continue;
    const j = (i + 1) % n;
    const prev = sides[(i + n - 1) % n]!;
    const next = sides[j]!;
    const last = levels.findIndex((l) => l.y >= s.height - 1e-7);
    const slice = (k: number): { outer: Face[]; ring: Pt[] } => {
      const l = levels[k]!;
      // mitered into a neighbour that is just as deep here, square where the neighbour has stopped
      const deep = (o: Side) => (l.leaving ? o.height > l.y + 1e-7 : o.height > l.y - 1e-7) && o.height > t + 1e-7;
      const p = deep(prev);
      const q = deep(next);
      // a rounded corner is shared: each side takes its half, cut square across the middle
      const begin = (x: number, other: number): Pt[] => radii[i]! > 0
        ? lastHalf(arc(outline[i]!, prev.inward, x, s.inward, x, radii[i]!))
        : [corner(outline[i]!, prev.inward, other, s.inward, x)];
      const end = (x: number, other: number): Pt[] => radii[j]! > 0
        ? firstHalf(arc(outline[j]!, s.inward, x, next.inward, x, radii[j]!))
        : [corner(outline[j]!, s.inward, x, next.inward, other)];
      const outer = [...begin(s.x[k]!, p ? prev.x[k]! : 0), ...end(s.x[k]!, q ? next.x[k]! : 0)].map((v) => withNormal(v, i));
      const inner = [...begin(s.back, p ? prev.back : 0), ...end(s.back, q ? next.back : 0)];
      return { outer, ring: [...outer, ...inner.reverse()] };
    };
    let now = slice(slabEnd);
    const start = pathOf(first, i);
    cap(out, now.ring, t, true);
    for (let k = slabEnd; k < last; k++) {
      const then = slice(k + 1);
      face(i, k, start, now.outer, then.outer);
      for (let v = now.outer.length - 1; v < now.ring.length; v++) {
        const w = (v + 1) % now.ring.length;
        flat(out, now.ring[v]!, now.ring[w]!, then.ring[v]!, then.ring[w]!, levels[k]!.y, levels[k + 1]!.y);
      }
      now = then;
    }
    cap(out, now.ring, s.height, false);
  }
  return out;
}

/** The backsplash pieces, sitting on the surface. */
export function splashSolid(top: Stone): Solid {
  const out: Solid = { positions: [], normals: [], uvs: [], indices: [], sideOf: [] };
  for (const b of splashBlocks(top, corner)) {
    const ring = b.ring.map((p) => ({ x: p.x / INCH, y: p.y / INCH }));
    const h = b.height / INCH;
    const from = out.sideOf.length;
    cap(out, ring, -h, true);
    ring.forEach((p, i) => flat(out, p, ring[(i + 1) % 4]!, p, ring[(i + 1) % 4]!, -h, 0));
    cap(out, ring, 0, false);
    out.sideOf.fill(b.side, from);
  }
  return out;
}

/** How far in the face is at a level. Below the end of a short face it keeps its last value. */
function insetAt(curve: Pt[], l: Level): number {
  const near = 1e-7;
  if (l.y >= curve.at(-1)!.y - near) return curve.at(-1)!.x;
  if (!l.leaving) {
    const i = curve.findIndex((p) => p.y >= l.y - near);
    return i === 0 ? curve[0]!.x : between(curve[i - 1]!, curve[i]!, l.y);
  }
  const i = curve.findLastIndex((p) => p.y <= l.y + near);
  return between(curve[i]!, curve[i + 1]!, l.y);
}

function between(a: Pt, b: Pt, y: number): number {
  if (Math.abs(a.y - y) < 1e-7) return a.x;
  if (Math.abs(b.y - y) < 1e-7) return b.x;
  return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
}

/** Rounds off the shading where the face bends gently, and keeps real corners crisp. */
function shading(levels: Level[], x: number[], height: number): { travel: number[]; smooth: [Pt, Pt][] } {
  const travel = [0];
  const steps: (Pt | null)[] = [];
  for (let k = 0; k + 1 < levels.length; k++) {
    const dx = x[k + 1]! - x[k]!;
    const dy = levels[k + 1]!.y - levels[k]!.y;
    const len = Math.hypot(dx, dy);
    travel.push(travel[k]! + len);
    steps.push(len < 1e-7 || levels[k + 1]!.y > height + 1e-7 ? null : { x: -dy / len, y: dx / len });
  }
  const blend = (own: Pt, other: Pt | null | undefined): Pt => {
    if (!other || own.x * other.x + own.y * other.y < 0.82) return own;
    const s = { x: own.x + other.x, y: own.y + other.y };
    const len = Math.hypot(s.x, s.y);
    return { x: s.x / len, y: s.y / len };
  };
  const smooth = steps.map((own, k): [Pt, Pt] => {
    const o = own ?? { x: -1, y: 0 };
    if (!own) return [o, o];
    return [blend(o, steps.slice(0, k).findLast((s) => s)), blend(o, steps.slice(k + 1).find((s) => s))];
  });
  return { travel, smooth };
}

function vertex(out: Solid, p: Pt, down: number, normal: [number, number, number], uv: [number, number]): number {
  out.positions.push(p.x, -down || 0, p.y);
  out.normals.push(...normal);
  out.uvs.push(...uv);
  return out.positions.length / 3 - 1;
}

function triangle(out: Solid, side: number, a: number, b: number, c: number): void {
  out.indices.push(a, b, c);
  out.sideOf.push(side);
}

/** The polished inside of an opening. */
function holeWall(out: Solid, ring: RingPoint[], t: number): void {
  const row = (down: number) => ring.map((p) => vertex(out, p, down, [-p.nx, 0, -p.ny], [p.x - p.nx * down, p.y - p.ny * down]));
  const a = row(0);
  const b = row(t);
  ring.forEach((_, i) => {
    const j = (i + 1) % ring.length;
    triangle(out, -1, a[i]!, b[i]!, a[j]!);
    triangle(out, -1, a[j]!, b[i]!, b[j]!);
  });
}

/** A plain upright or level piece, shaded flat. */
function flat(out: Solid, a: Pt, b: Pt, a2: Pt, b2: Pt, y0: number, y1: number): void {
  const p = [[a.x, -y0, a.y], [b.x, -y0, b.y], [a2.x, -y1, a2.y], [b2.x, -y1, b2.y]] as const;
  // the diagonals span the piece even when one end has shrunk to nothing
  const d1 = p[3].map((v, i) => v - p[0][i]!);
  const d2 = p[2].map((v, i) => v - p[1][i]!);
  const n = [d1[1]! * d2[2]! - d1[2]! * d2[1]!, d1[2]! * d2[0]! - d1[0]! * d2[2]!, d1[0]! * d2[1]! - d1[1]! * d2[0]!];
  const len = Math.hypot(...n);
  const normal: [number, number, number] = len < 1e-12 ? [0, 1, 0] : [n[0]! / len, n[1]! / len, n[2]! / len];
  // the pattern continues down the face
  const uv = (q: Pt, y: number): [number, number] => [q.x + normal[0] * y, q.y + normal[2] * y];
  const v = [vertex(out, a, y0, normal, uv(a, y0)), vertex(out, b, y0, normal, uv(b, y0)),
    vertex(out, a2, y1, normal, uv(a2, y1)), vertex(out, b2, y1, normal, uv(b2, y1))] as const;
  triangle(out, -1, v[0], v[1], v[2]);
  triangle(out, -1, v[1], v[3], v[2]);
}

function cap(out: Solid, ring: Pt[], down: number, up: boolean, holes: Pt[][] = []): void {
  const all = [ring, ...holes].flat();
  const starts: number[] = [];
  holes.reduce((at, h) => (starts.push(at), at + h.length), ring.length);
  const v = all.map((p) => vertex(out, p, down, [0, up ? 1 : -1, 0], [p.x, p.y]));
  const cuts = earcut(all.flatMap((p) => [p.x, p.y]), starts);
  for (let i = 0; i < cuts.length; i += 3) {
    const [a, b, c] = [cuts[i]!, cuts[i + 1]!, cuts[i + 2]!];
    const [p, q, r] = [all[a]!, all[b]!, all[c]!];
    const clockwise = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0;
    // seen from above, clockwise on the plan faces down
    if (clockwise === up) triangle(out, -1, v[a]!, v[c]!, v[b]!);
    else triangle(out, -1, v[a]!, v[b]!, v[c]!);
  }
}
