import type { Pt } from './edges';

export type Shape = 'straight' | 'l' | 'u' | 'island' | 'free';
export type Dims = Record<string, number>;
export type Rotation = 0 | 90 | 180 | 270;

/** What a shape needs beyond its sizes. */
export interface Extra {
  /** Corner angles in degrees; 90 when left out. */
  angles?: Record<string, number>;
  /** The corners of a free shape, clockwise on the plan. */
  points?: Pt[];
}

export interface Placed extends Extra {
  shape: Shape;
  dims: Dims;
  rotation: Rotation;
  mirrored: boolean;
  /** Top left corner of the space the turned top takes up on the plan. */
  x: number;
  y: number;
}

interface ShapeInfo {
  name: string;
  dims: Record<string, string>;
  angles: Record<string, string>;
  sides: string[];
}

const ENDS = { leftAngle: 'Left end angle', rightAngle: 'Right end angle' };

/** Side i runs from outline point i to point i + 1. */
export const SHAPES: Record<Shape, ShapeInfo> = {
  straight: { name: 'Straight', dims: { length: 'Length', depth: 'Depth' }, angles: ENDS, sides: ['Back', 'Right end', 'Front', 'Left end'] },
  l: {
    name: 'L-shape',
    dims: { lengthA: 'Back run length', depthA: 'Back run depth', lengthB: 'Side run length', depthB: 'Side run depth' },
    angles: { corner: 'Corner angle' },
    sides: ['Back', 'Back run end', 'Back run front', 'Side run front', 'Side run end', 'Side wall'],
  },
  u: {
    name: 'U-shape',
    dims: {
      width: 'Overall width', depthBack: 'Back run depth',
      leftLength: 'Left run length', leftDepth: 'Left run depth',
      rightLength: 'Right run length', rightDepth: 'Right run depth',
    },
    angles: { leftCorner: 'Left corner angle', rightCorner: 'Right corner angle' },
    sides: ['Back', 'Right wall', 'Right run end', 'Right run front', 'Back run front', 'Left run front', 'Left run end', 'Left wall'],
  },
  island: { name: 'Island', dims: { length: 'Length', depth: 'Depth' }, angles: ENDS, sides: ['Back', 'Right end', 'Front', 'Left end'] },
  free: { name: 'Free shape', dims: {}, angles: {}, sides: [] },
};

export function sideNames(shape: Shape, count = 0): string[] {
  return shape === 'free' ? Array.from({ length: count }, (_, i) => `Side ${i + 1}`) : SHAPES[shape].sides;
}

/** Exact at right angles, so square tops stay exact. */
function cosSin(degrees: number): [number, number] {
  if (degrees === 90) return [0, 1];
  const a = (degrees * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a)];
}

/** The top before it is turned or moved, back run along the top, clockwise. */
export function localOutline(shape: Shape, d: Dims, extra: Extra = {}): Pt[] {
  const v = (k: string) => d[k]!;
  const angle = (k: string) => cosSin(extra.angles?.[k] ?? 90);
  switch (shape) {
    case 'free':
      return extra.points ?? [];
    case 'straight':
    case 'island': {
      const [cl, sl] = angle('leftAngle');
      const [cr, sr] = angle('rightAngle');
      return [
        { x: 0, y: 0 }, { x: v('length'), y: 0 },
        { x: v('length') - (v('depth') * cr) / sr, y: v('depth') }, { x: (v('depth') * cl) / sl, y: v('depth') },
      ];
    }
    case 'l': {
      const [c, s] = angle('corner');
      const run = v('lengthB');
      const deep = v('depthB');
      return [
        { x: 0, y: 0 }, { x: v('lengthA'), y: 0 }, { x: v('lengthA'), y: v('depthA') },
        { x: (deep + v('depthA') * c) / s, y: v('depthA') },
        { x: run * c + deep * s, y: run * s - deep * c }, { x: run * c, y: run * s },
      ];
    }
    case 'u': {
      const [cl, sl] = angle('leftCorner');
      const [cr, sr] = angle('rightCorner');
      const w = v('width');
      const back = v('depthBack');
      const [ll, ld, rl, rd] = [v('leftLength'), v('leftDepth'), v('rightLength'), v('rightDepth')];
      return [
        { x: 0, y: 0 }, { x: w, y: 0 },
        { x: w - rl * cr, y: rl * sr }, { x: w - rl * cr - rd * sr, y: rl * sr - rd * cr },
        { x: w - (rd + back * cr) / sr, y: back }, { x: (ld + back * cl) / sl, y: back },
        { x: ll * cl + ld * sl, y: ll * sl - ld * cl }, { x: ll * cl, y: ll * sl },
      ];
    }
  }
}

type Bare = Extra & { shape: Shape; dims: Dims };
export const outlineOf = (top: Bare): Pt[] => localOutline(top.shape, top.dims, top);

/** Turns a place on the unturned top into a place on the plan. */
export function toPlan(top: Placed): (p: Pt) => Pt {
  const turn = (p: Pt): Pt => {
    const x = top.mirrored ? -p.x : p.x;
    const y = p.y;
    switch (top.rotation) {
      case 0: return { x, y };
      case 90: return { x: -y, y: x };
      case 180: return { x: -x, y: -y };
      case 270: return { x: y, y: -x };
    }
  };
  const turned = outlineOf(top).map(turn);
  const dx = top.x - Math.min(...turned.map((p) => p.x));
  const dy = top.y - Math.min(...turned.map((p) => p.y));
  return (p) => {
    const t = turn(p);
    return { x: t.x + dx, y: t.y + dy };
  };
}

/** Where the unturned top's corner and its x and y directions end up on the plan. */
export function placement(top: Placed): { origin: Pt; right: Pt; front: Pt } {
  const at = toPlan(top);
  const origin = at({ x: 0, y: 0 });
  const way = (x: number, y: number) => {
    const p = at({ x: x * 1e6, y: y * 1e6 });
    return { x: Math.round((p.x - origin.x) / 1e6), y: Math.round((p.y - origin.y) / 1e6) };
  };
  return { origin, right: way(1, 0), front: way(0, 1) };
}

export function worldOutline(top: Placed): Pt[] {
  return outlineOf(top).map(toPlan(top));
}

export function bounds(points: Pt[]): { x: number; y: number; w: number; h: number } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Twice the area; positive when the points run clockwise on the plan. */
export function turning(points: Pt[]): number {
  const o = points[0]!;
  let twice = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    twice += (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y);
  });
  return twice;
}

export const area = (points: Pt[]): number => Math.abs(turning(points)) / 2;

export function lengthsOf(p: Pt[]): number[] {
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length]!;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
}

/** One side as a frame to measure from: its direction and the way into the stone. */
export interface Frame {
  start: Pt;
  length: number;
  along: Pt;
  inward: Pt;
}

export function frameOf(points: Pt[], side: number): Frame {
  const start = points[side]!;
  const end = points[(side + 1) % points.length]!;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const along = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  return { start, length, along, inward: { x: -along.y || 0, y: along.x } };
}

export interface DimLine {
  /** Name of the size, or the side number on a free shape. */
  dim: string;
  a: Pt;
  b: Pt;
  /** Direction to move the line clear of the stone; zero when it sits inside. */
  out: Pt;
}

/** Where each typed dimension is drawn on the plan. */
export function dimLines(top: Placed): DimLine[] {
  const p = outlineOf(top);
  const at = toPlan(top);
  const o = at({ x: 0, y: 0 });
  const line = (dim: string, a: Pt, b: Pt, ox: number, oy: number): DimLine => {
    // far enough out that adding it to a large position loses nothing that shows
    const q = at({ x: ox * 1e6, y: oy * 1e6 });
    return { dim, a: at(a), b: at(b), out: { x: (q.x - o.x) / 1e6 || 0, y: (q.y - o.y) / 1e6 || 0 } };
  };
  /** Beside a whole side. */
  const beside = (dim: string, side: number) => {
    const f = frameOf(p, side);
    return line(dim, p[side]!, p[(side + 1) % p.length]!, -f.inward.x, -f.inward.y);
  };
  switch (top.shape) {
    case 'free':
      return p.map((_, i) => beside(String(i), i));
    case 'straight':
    case 'island': {
      const x = Math.max(p[1]!.x, p[2]!.x);
      return [beside('length', 0), line('depth', { x, y: 0 }, { x, y: p[2]!.y }, 1, 0)];
    }
    case 'l':
      return [beside('lengthA', 0), beside('depthA', 1), beside('depthB', 4), beside('lengthB', 5)];
    case 'u': {
      const mid = Math.round((p[4]!.x + p[5]!.x) / 2);
      return [
        beside('width', 0), beside('rightLength', 1), beside('rightDepth', 2),
        line('depthBack', { x: mid, y: 0 }, { x: mid, y: p[4]!.y }, 0, 0),
        beside('leftDepth', 6), beside('leftLength', 7),
      ];
    }
  }
}

export function insideOf(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) inside = !inside;
  });
  return inside;
}

function pointToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Shortest distance between two stretches, 0 when they cross. */
export function segmentGap(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
}

export function ringGap(p: Pt[], q: Pt[]): number {
  let gap = Infinity;
  p.forEach((a, i) => q.forEach((c, j) => {
    gap = Math.min(gap, segmentGap(a, p[(i + 1) % p.length]!, c, q[(j + 1) % q.length]!));
  }));
  return gap;
}

/** Whether an outline runs clockwise without touching itself. */
export function isSimple(p: Pt[]): boolean {
  if (p.length < 3 || turning(p) <= 0) return false;
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      if (segmentGap(p[i]!, p[i + 1]!, p[j]!, p[(j + 1) % p.length]!) < 1) return false;
    }
  }
  return true;
}
