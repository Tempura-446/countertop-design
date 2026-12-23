import { layers, profileCurve, STRIP, type Edge, type Pt } from './edges';
import { localOutline, type Dims, type Shape } from './outline';
import { INCH } from './units';

/**
 * A top as triangles, in inches: x along the back, z towards the front, y up,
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

interface Shaped {
  shape: Shape;
  dims: Dims;
  thickness: number;
  edges: Edge[];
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
function corner(c: Pt, a: Pt, xa: number, b: Pt, xb: number): Pt {
  const cos = a.x * b.x + a.y * b.y;
  const s = 1 - cos * cos;
  if (s < 1e-9) return { x: c.x + a.x * xa, y: c.y + a.y * xa };
  const ka = (xa - xb * cos) / s;
  const kb = (xb - xa * cos) / s;
  return { x: c.x + a.x * ka + b.x * kb || 0, y: c.y + a.y * ka + b.y * kb || 0 };
}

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
  /** Per level: distance in from the face, and distance travelled down the face. */
  x: number[];
  travel: number[];
  /** Per step between levels: outward normal at its start and end, as (inward, down). */
  smooth: [Pt, Pt][];
}

export function topSolid(top: Shaped): Solid {
  const outline = localOutline(top.shape, top.dims).map((p) => ({ x: p.x / INCH, y: p.y / INCH }));
  const n = outline.length;
  const t = top.thickness / INCH;
  const normals = inwardNormals(outline);

  const curves = top.edges.map((e): Pt[] =>
    e.kind === 'finished'
      ? profileCurve(e, top.thickness).map((p) => ({ x: p.x / INCH, y: p.y / INCH }))
      : [{ x: 0, y: 0 }, { x: 0, y: t }]);
  const backs = top.edges.map((e) =>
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
    return {
      inward: normals[i]!, height: c.at(-1)!.y, back: backs[i]! * fit, x,
      ...shading(levels, x, c.at(-1)!.y),
    };
  });

  const out: Solid = { positions: [], normals: [], uvs: [], indices: [], sideOf: [] };
  const slabEnd = levels.findIndex((l) => l.leaving && l.y >= t - 1e-7);
  const ringAt = (k: number) => outline.map((c, i) => {
    const before = sides[(i + n - 1) % n]!;
    const after = sides[i]!;
    return corner(c, before.inward, before.x[k]!, after.inward, after.x[k]!);
  });
  const start = ringAt(0);

  /** One step down one side, using its rounded shading. */
  const face = (i: number, k: number, a: Pt, b: Pt, a2: Pt, b2: Pt) => {
    const s = sides[i]!;
    const [n0, n1] = s.smooth[k]!;
    const world = (m: Pt): [number, number, number] => [s.inward.x * m.x, -m.y, s.inward.y * m.x];
    const uv = (p: Pt, j: number, end: number): [number, number] => {
      const from = start[(i + end) % n]!;
      // along the side as drawn, away from the surface by the distance travelled
      const along = (p.x - from.x) * s.inward.y - (p.y - from.y) * s.inward.x;
      return [
        from.x + along * s.inward.y - s.inward.x * s.travel[j]!,
        from.y - along * s.inward.x - s.inward.y * s.travel[j]!,
      ];
    };
    const y0 = levels[k]!.y;
    const y1 = levels[k + 1]!.y;
    const v = [
      vertex(out, a, y0, world(n0), uv(a, k, 0)), vertex(out, b, y0, world(n0), uv(b, k, 1)),
      vertex(out, a2, y1, world(n1), uv(a2, k + 1, 0)), vertex(out, b2, y1, world(n1), uv(b2, k + 1, 1)),
    ] as const;
    triangle(out, i, v[0], v[1], v[2]);
    triangle(out, i, v[1], v[3], v[2]);
  };

  // the slab itself
  cap(out, start, 0, true);
  let ring = start;
  for (let k = 0; k + 1 < slabEnd; k++) {
    const next = ringAt(k + 1);
    for (let i = 0; i < n; i++) face(i, k, ring[i]!, ring[(i + 1) % n]!, next[i]!, next[(i + 1) % n]!);
    ring = next;
  }
  cap(out, ring, t, false);

  // what hangs below it, one closed piece per side
  for (let i = 0; i < n; i++) {
    const s = sides[i]!;
    if (s.height <= t + 1e-7) continue;
    const prev = sides[(i + n - 1) % n]!;
    const next = sides[(i + 1) % n]!;
    const a = outline[i]!;
    const b = outline[(i + 1) % n]!;
    const last = levels.findIndex((l) => l.y >= s.height - 1e-7);
    const slice = (k: number): [Pt, Pt, Pt, Pt] => {
      const l = levels[k]!;
      // mitered into a neighbour that is just as deep here, square where the neighbour has stopped
      const deep = (o: Side) => (l.leaving ? o.height > l.y + 1e-7 : o.height > l.y - 1e-7) && o.height > t + 1e-7;
      const p = deep(prev);
      const q = deep(next);
      return [
        corner(a, prev.inward, p ? prev.x[k]! : 0, s.inward, s.x[k]!),
        corner(b, s.inward, s.x[k]!, next.inward, q ? next.x[k]! : 0),
        corner(b, s.inward, s.back, next.inward, q ? next.back : 0),
        corner(a, prev.inward, p ? prev.back : 0, s.inward, s.back),
      ];
    };
    let now = slice(slabEnd);
    cap(out, now, t, true);
    for (let k = slabEnd; k < last; k++) {
      const then = slice(k + 1);
      face(i, k, now[0], now[1], then[0], then[1]);
      for (let j = 1; j < 4; j++) {
        flat(out, now[j]!, now[(j + 1) % 4]!, then[j]!, then[(j + 1) % 4]!, levels[k]!.y, levels[k + 1]!.y);
      }
      now = then;
    }
    cap(out, now, s.height, false);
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

/** A plain upright or level piece, shaded flat. */
function flat(out: Solid, a: Pt, b: Pt, a2: Pt, b2: Pt, y0: number, y1: number): void {
  const p = [[a.x, -y0, a.y], [b.x, -y0, b.y], [a2.x, -y1, a2.y], [b2.x, -y1, b2.y]] as const;
  // the diagonals span the piece even when one end has shrunk to nothing
  const d1 = p[3].map((v, i) => v - p[0][i]!);
  const d2 = p[2].map((v, i) => v - p[1][i]!);
  const n = [d1[1]! * d2[2]! - d1[2]! * d2[1]!, d1[2]! * d2[0]! - d1[0]! * d2[2]!, d1[0]! * d2[1]! - d1[1]! * d2[0]!];
  const len = Math.hypot(...n);
  const normal: [number, number, number] = len < 1e-12 ? [0, 1, 0] : [n[0]! / len, n[1]! / len, n[2]! / len];
  const v = [vertex(out, a, y0, normal, [a.x, a.y]), vertex(out, b, y0, normal, [b.x, b.y]),
    vertex(out, a2, y1, normal, [a2.x, a2.y]), vertex(out, b2, y1, normal, [b2.x, b2.y])] as const;
  triangle(out, -1, v[0], v[1], v[2]);
  triangle(out, -1, v[1], v[3], v[2]);
}

function cap(out: Solid, ring: Pt[], down: number, up: boolean): void {
  const v = ring.map((p) => vertex(out, p, down, [0, up ? 1 : -1, 0], [p.x, p.y]));
  for (const [a, b, c] of triangulate(ring)) triangle(out, -1, v[a]!, v[up ? c : b]!, v[up ? b : c]!);
}

/** Cuts a clockwise outline into triangles, one ear at a time. */
export function triangulate(ring: Pt[]): [number, number, number][] {
  const left = ring.map((_, i) => i);
  const turn = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const found: [number, number, number][] = [];
  while (left.length > 3) {
    const m = left.length;
    const ear = left.findIndex((_, i) => {
      const [a, b, c] = [left[(i + m - 1) % m]!, left[i]!, left[(i + 1) % m]!];
      if (turn(ring[a]!, ring[b]!, ring[c]!) <= 1e-12) return false;
      return left.every((j) => {
        if (j === a || j === b || j === c) return true;
        const p = ring[j]!;
        return !(turn(ring[a]!, ring[b]!, p) >= 0 && turn(ring[b]!, ring[c]!, p) >= 0 && turn(ring[c]!, ring[a]!, p) >= 0);
      });
    });
    const i = ear < 0 ? 0 : ear;
    found.push([left[(i + m - 1) % m]!, left[i]!, left[(i + 1) % m]!]);
    left.splice(i, 1);
  }
  found.push([left[0]!, left[1]!, left[2]!]);
  return found;
}
