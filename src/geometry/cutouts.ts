import { TWO_CM, type Edge, type Pt } from './edges';
import { frameOf, outlineOf, type Dims, type Extra, type Frame, type Shape } from './outline';

export const CUTOUT_KINDS = {
  undermount: 'Undermount sink',
  dropin: 'Drop-in sink',
  farmhouse: 'Farmhouse sink',
  cooktop: 'Cooktop',
  faucet: 'Faucet hole',
  hole: 'Hole',
} as const;
export type CutoutKind = keyof typeof CUTOUT_KINDS;

export interface Cutout {
  id: number;
  kind: CutoutKind;
  name: string;
  /** Make and model, if known. */
  model: string;
  /** The side it is measured from. */
  side: number;
  /** From the end of that side to the center. */
  along: number;
  /** From that side to the nearest edge of the opening, or to the center of a round hole. */
  setback: number;
  width: number;
  depth: number;
  radius: number;
  oval: boolean;
  /** Cut from the maker's template instead of these sizes. */
  template: boolean;
}

export interface Seam {
  id: number;
  side: number;
  /** From the end of that side. */
  along: number;
}

export interface Stone extends Extra {
  shape: Shape;
  dims: Dims;
  thickness: number;
  height: number;
  edges: Edge[];
  /** Radius at each outline corner. */
  radii: number[];
  cutouts: Cutout[];
  seams: Seam[];
}

export const isRound = (c: Cutout): boolean => c.kind === 'faucet' || c.kind === 'hole';

/** A corner is only rounded where both of its sides are finished. */
export function radiusAt(top: Stone, i: number): number {
  const n = top.edges.length;
  return top.edges[i]!.kind === 'finished' && top.edges[(i + n - 1) % n]!.kind === 'finished' ? top.radii[i]! : 0;
}

/** How much of each side a rounded corner uses up. */
export function tangent(before: Frame, after: Frame, radius: number): number {
  const cos = before.along.x * after.along.x + before.along.y * after.along.y;
  // tan of half the turn
  return radius * Math.sqrt(Math.max(0, (1 - cos) / Math.max(1 + cos, 1e-9)));
}

/** The outline as cut: farmhouse sinks open the side they sit in. */
export interface CutOutline {
  points: Pt[];
  edges: Edge[];
  /** Which side of the top each cut side came from; -1 inside an opening. */
  sides: number[];
  radii: number[];
}

export function stoneOutline(top: Stone): CutOutline {
  const plain = outlineOf(top);
  const out: CutOutline = { points: [], edges: [], sides: [], radii: [] };
  const add = (p: Pt, edge: Edge, side: number, radius: number) => {
    out.points.push(p);
    out.edges.push(edge);
    out.sides.push(side);
    out.radii.push(radius);
  };
  plain.forEach((p, i) => {
    const edge = top.edges[i]!;
    add(p, edge, i, radiusAt(top, i));
    const f = frameOf(plain, i);
    const raw: Edge = { ...edge, kind: 'wall', splash: 0 };
    const at = (s: number, deep: number) => ({
      x: f.start.x + f.along.x * s + f.inward.x * deep, y: f.start.y + f.along.y * s + f.inward.y * deep,
    });
    for (const c of top.cutouts.filter((c) => c.kind === 'farmhouse' && c.side === i).sort((a, b) => b.along - a.along)) {
      const from = f.length - c.along - c.width / 2;
      const to = from + c.width;
      add(at(from, 0), raw, -1, 0);
      add(at(from, c.depth), raw, -1, c.radius);
      add(at(to, c.depth), raw, -1, c.radius);
      add(at(to, 0), edge, i, 0);
    }
  });
  return out;
}

export interface RingPoint extends Pt {
  /** Unit direction from the opening into the stone. */
  nx: number;
  ny: number;
}

/** Center of a cutout on the unturned top, with the side it is measured from. */
export function cutoutCenter(top: Stone, c: Cutout): { center: Pt; frame: Frame } {
  const f = frameOf(outlineOf(top), c.side);
  const s = f.length - c.along;
  const deep = isRound(c) ? c.setback : c.kind === 'farmhouse' ? c.depth / 2 : c.setback + c.depth / 2;
  return {
    frame: f,
    center: { x: f.start.x + f.along.x * s + f.inward.x * deep, y: f.start.y + f.along.y * s + f.inward.y * deep },
  };
}

/** The opening, clockwise. `grow` makes it larger all round. */
export function cutoutRing(top: Stone, c: Cutout, grow = 0): RingPoint[] {
  const { center, frame } = cutoutCenter(top, c);
  const place = (u: number, v: number, nu: number, nv: number): RingPoint => ({
    x: center.x + frame.along.x * u + frame.inward.x * v, y: center.y + frame.along.y * u + frame.inward.y * v,
    nx: frame.along.x * nu + frame.inward.x * nv, ny: frame.along.y * nu + frame.inward.y * nv,
  });
  const w = c.width / 2 + grow;
  const d = (isRound(c) ? c.width : c.depth) / 2 + grow;
  if (c.oval || isRound(c)) {
    const steps = isRound(c) ? 28 : 56;
    return Array.from({ length: steps }, (_, i) => {
      const a = (i * 2 * Math.PI) / steps;
      const n = Math.hypot(Math.cos(a) / w, Math.sin(a) / d);
      return place(w * Math.cos(a), d * Math.sin(a), Math.cos(a) / w / n, Math.sin(a) / d / n);
    });
  }
  const r = Math.min(Math.max(c.radius + grow, 0), w, d);
  const ring: RingPoint[] = [];
  for (const [su, sv, from] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]] as const) {
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const a = ((from + (i * 90) / steps) * Math.PI) / 180;
      ring.push(place(su * (w - r) + r * Math.cos(a), sv * (d - r) + r * Math.sin(a), Math.cos(a), Math.sin(a)));
    }
  }
  return ring;
}

/** A seam runs square from its side to the far edge of the stone. */
export function seamLine(top: Stone, seam: Seam): [Pt, Pt] {
  const { points } = stoneOutline(top);
  const f = frameOf(outlineOf(top), seam.side);
  const s = f.length - seam.along;
  const a = { x: f.start.x + f.along.x * s, y: f.start.y + f.along.y * s };
  let reach = Infinity;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const cross = f.inward.x * ey - f.inward.y * ex;
    if (Math.abs(cross) < 1e-9 * Math.hypot(ex, ey)) return;
    const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / cross;
    const u = ((p.x - a.x) * f.inward.y - (p.y - a.y) * f.inward.x) / cross;
    if (t > 100 && u >= -1e-9 && u <= 1 + 1e-9) reach = Math.min(reach, t);
  });
  return [a, { x: a.x + f.inward.x * reach, y: a.y + f.inward.y * reach }];
}

export const SPLASH_THICKNESS = TWO_CM;

/** Backsplash pieces standing on the top, mitered where two meet. */
export function splashBlocks(top: Stone, corner: (c: Pt, a: Pt, xa: number, b: Pt, xb: number) => Pt): { side: number; ring: Pt[]; height: number }[] {
  const p = outlineOf(top);
  const n = p.length;
  const has = (i: number) => top.edges[i]!.kind === 'wall' && top.edges[i]!.splash > 0;
  return p.flatMap((_, i) => {
    if (!has(i)) return [];
    const t = SPLASH_THICKNESS;
    const before = (i + n - 1) % n;
    const after = (i + 1) % n;
    const inward = (k: number) => frameOf(p, k).inward;
    return [{
      side: i, height: top.edges[i]!.splash,
      ring: [p[i]!, p[after]!, corner(p[after]!, inward(i), t, inward(after), has(after) ? t : 0), corner(p[i]!, inward(before), has(before) ? t : 0, inward(i), t)],
    }];
  });
}
