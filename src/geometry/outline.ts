import type { Pt } from './edges';

export type Shape = 'straight' | 'l' | 'u' | 'island';
export type Dims = Record<string, number>;
export type Rotation = 0 | 90 | 180 | 270;

export interface Placed {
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
  sides: string[];
}

/** Side i runs from outline point i to point i + 1. */
export const SHAPES: Record<Shape, ShapeInfo> = {
  straight: { name: 'Straight', dims: { length: 'Length', depth: 'Depth' }, sides: ['Back', 'Right end', 'Front', 'Left end'] },
  l: {
    name: 'L-shape',
    dims: { lengthA: 'Back run length', depthA: 'Back run depth', lengthB: 'Side run length', depthB: 'Side run depth' },
    sides: ['Back', 'Back run end', 'Back run front', 'Side run front', 'Side run end', 'Side wall'],
  },
  u: {
    name: 'U-shape',
    dims: {
      width: 'Overall width', depthBack: 'Back run depth',
      leftLength: 'Left run length', leftDepth: 'Left run depth',
      rightLength: 'Right run length', rightDepth: 'Right run depth',
    },
    sides: ['Back', 'Right wall', 'Right run end', 'Right run front', 'Back run front', 'Left run front', 'Left run end', 'Left wall'],
  },
  island: { name: 'Island', dims: { length: 'Length', depth: 'Depth' }, sides: ['Back', 'Right end', 'Front', 'Left end'] },
};

export const sideNames = (shape: Shape): string[] => SHAPES[shape].sides;

const pts = (...flat: number[]): Pt[] => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[2 * i]!, y: flat[2 * i + 1]! }));

/** The top before it is turned or moved, back run along the top, clockwise. */
export function localOutline(shape: Shape, d: Dims): Pt[] {
  const v = (k: string) => d[k]!;
  switch (shape) {
    case 'straight':
    case 'island':
      return pts(0, 0, v('length'), 0, v('length'), v('depth'), 0, v('depth'));
    case 'l':
      return pts(0, 0, v('lengthA'), 0, v('lengthA'), v('depthA'), v('depthB'), v('depthA'), v('depthB'), v('lengthB'), 0, v('lengthB'));
    case 'u': {
      const inner = v('width') - v('rightDepth');
      return pts(
        0, 0, v('width'), 0, v('width'), v('rightLength'), inner, v('rightLength'),
        inner, v('depthBack'), v('leftDepth'), v('depthBack'), v('leftDepth'), v('leftLength'), 0, v('leftLength'),
      );
    }
  }
}

function placer(top: Placed): (p: Pt) => Pt {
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
  const turned = localOutline(top.shape, top.dims).map(turn);
  const dx = top.x - Math.min(...turned.map((p) => p.x));
  const dy = top.y - Math.min(...turned.map((p) => p.y));
  return (p) => {
    const t = turn(p);
    return { x: t.x + dx, y: t.y + dy };
  };
}

/** Where the unturned top's corner and its x and y directions end up on the plan. */
export function placement(top: Placed): { origin: Pt; right: Pt; front: Pt } {
  const at = placer(top);
  const origin = at({ x: 0, y: 0 });
  const way = (x: number, y: number) => {
    const p = at({ x, y });
    return { x: p.x - origin.x, y: p.y - origin.y };
  };
  return { origin, right: way(1, 0), front: way(0, 1) };
}

export function worldOutline(top: Placed): Pt[] {
  return localOutline(top.shape, top.dims).map(placer(top));
}

export function bounds(points: Pt[]): { x: number; y: number; w: number; h: number } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function area(points: Pt[]): number {
  const o = points[0]!;
  let twice = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    twice += (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y);
  });
  return Math.abs(twice) / 2;
}

export function sideLengths(shape: Shape, dims: Dims): number[] {
  const p = localOutline(shape, dims);
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length]!;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
}

export interface DimLine {
  dim: string;
  a: Pt;
  b: Pt;
  /** Direction to move the line clear of the stone; zero when it sits inside. */
  out: Pt;
}

/** Where each typed dimension is drawn on the plan. */
export function dimLines(top: Placed): DimLine[] {
  const p = localOutline(top.shape, top.dims);
  const at = placer(top);
  const o = at({ x: 0, y: 0 });
  const line = (dim: string, a: Pt, b: Pt, ox: number, oy: number): DimLine => {
    const q = at({ x: ox, y: oy });
    return { dim, a: at(a), b: at(b), out: { x: q.x - o.x || 0, y: q.y - o.y || 0 } };
  };
  switch (top.shape) {
    case 'straight':
    case 'island':
      return [line('length', p[0]!, p[1]!, 0, -1), line('depth', p[1]!, p[2]!, 1, 0)];
    case 'l':
      return [
        line('lengthA', p[0]!, p[1]!, 0, -1),
        line('depthA', p[1]!, p[2]!, 1, 0),
        line('depthB', p[4]!, p[5]!, 0, 1),
        line('lengthB', p[5]!, p[0]!, -1, 0),
      ];
    case 'u': {
      const mid = Math.round((p[4]!.x + p[5]!.x) / 2);
      return [
        line('width', p[0]!, p[1]!, 0, -1),
        line('rightLength', p[1]!, p[2]!, 1, 0),
        line('rightDepth', p[2]!, p[3]!, 0, 1),
        line('depthBack', { x: mid, y: 0 }, { x: mid, y: p[4]!.y }, 0, 0),
        line('leftDepth', p[6]!, p[7]!, 0, 1),
        line('leftLength', p[7]!, p[0]!, -1, 0),
      ];
    }
  }
}
