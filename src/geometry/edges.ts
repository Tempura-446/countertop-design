import { INCH, MM } from './units';

export interface Pt {
  x: number;
  y: number;
}

export const BUILDS = {
  single: 'Single thickness',
  laminated2: 'Laminated, 2 layers',
  laminated3: 'Laminated, 3 layers',
  mitered: 'Mitered apron',
  waterfall: 'Waterfall to the floor',
} as const;
export type Build = keyof typeof BUILDS;

export const PROFILES = {
  eased: 'Eased',
  pencil: 'Pencil round',
  bevel: 'Bevel',
  halfBullnose: 'Half bullnose',
  fullBullnose: 'Full bullnose',
  ogee: 'Ogee',
  dupont: 'Dupont',
  stepped: 'Stepped',
} as const;
export type Profile = keyof typeof PROFILES;

export type EdgeKind = 'finished' | 'wall' | 'appliance';

/** Everything but kind and splash only counts while kind is 'finished'. */
export interface Edge {
  kind: EdgeKind;
  build: Build;
  profile: Profile;
  /** Finished height of a mitered apron. */
  apron: number;
  /** How far the stone reaches past the cabinet on this side. */
  overhang: number;
  /** Height of the backsplash; only counts while kind is 'wall'. 0 for none. */
  splash: number;
}

export const TWO_CM = 20 * MM;
export const THREE_CM = 30 * MM;
export const DEFAULT_APRON = 2.5 * INCH;
export const MAX_APRON = 48 * INCH;
export const DEFAULT_OVERHANG = 1.5 * INCH;
export const MAX_OVERHANG = 48 * INCH;
export const DEFAULT_SPLASH = 4 * INCH;
export const MAX_SPLASH = 60 * INCH;
/** Width of the strips glued under a laminated edge. */
export const STRIP = 2 * INCH;
const STEP_BACK = 0.375 * INCH;

export function layers(build: Build): number {
  return build === 'laminated2' ? 2 : build === 'laminated3' ? 3 : 1;
}

export function buildsFor(thickness: number): Build[] {
  return thickness === TWO_CM ? ['single', 'laminated2', 'laminated3', 'mitered', 'waterfall'] : ['single', 'mitered', 'waterfall'];
}

export function profilesFor(build: Build, thickness: number): Profile[] {
  const list: Profile[] = ['eased', 'pencil', 'bevel'];
  if (build === 'mitered' || build === 'waterfall') return list;
  list.push('halfBullnose', 'fullBullnose');
  if (layers(build) > 1 || thickness >= THREE_CM) list.push('ogee', 'dupont');
  if (layers(build) > 1) list.push('stepped');
  return list;
}

export function edgeHeight(edge: Edge, thickness: number): number {
  return edge.build === 'mitered' || edge.build === 'waterfall' ? edge.apron : thickness * layers(edge.build);
}

/** Points on a circle, angles in degrees with y pointing down. */
function arc(cx: number, cy: number, r: number, from: number, to: number): Pt[] {
  const steps = 16;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

const exact = (points: Pt[], first: Pt, last: Pt): Pt[] => [first, ...points.slice(1, -1), last];
const roundTop = (x: number, y: number, r: number) => exact(arc(x + r, y + r, r, 270, 180), { x: x + r, y }, { x, y: y + r });
const roundBottom = (x: number, y: number, r: number) => exact(arc(x + r, y - r, r, 180, 90), { x, y: y - r }, { x: x + r, y });

/**
 * The visible face, from the top surface down to the underside.
 * x is the distance in from the outermost face, y the distance down from the top.
 */
export function profileCurve(edge: Edge, thickness: number): Pt[] {
  const h = edgeHeight(edge, thickness);
  const ease = 1.5 * MM;
  switch (edge.profile) {
    case 'eased':
      return [...roundTop(0, 0, ease), ...roundBottom(0, h, ease)];
    case 'pencil':
      return [...roundTop(0, 0, 0.25 * INCH), ...roundBottom(0, h, ease)];
    case 'bevel':
      return [{ x: 0.25 * INCH, y: 0 }, { x: 0, y: 0.25 * INCH }, ...roundBottom(0, h, ease)];
    case 'halfBullnose':
      return [...roundTop(0, 0, h / 2), ...roundBottom(0, h, ease)];
    case 'fullBullnose':
      return [...roundTop(0, 0, h / 2), ...roundBottom(0, h, h / 2).slice(1)];
    case 'ogee': {
      const lip = 3 * MM;
      const r = 10 * MM;
      return [
        { x: 2 * r, y: 0 },
        ...exact(arc(r, lip, r, 0, 90), { x: 2 * r, y: lip }, { x: r, y: lip + r }),
        ...roundTop(0, lip + r, r).slice(1),
        ...roundBottom(0, h, ease),
      ];
    }
    case 'dupont': {
      const lip = 5 * MM;
      const r = 12 * MM;
      return [{ x: r + 3 * MM, y: 0 }, { x: r + 3 * MM, y: lip }, ...roundTop(0, lip, r), ...roundBottom(0, h, ease)];
    }
    case 'stepped':
      return Array.from({ length: layers(edge.build) }, (_, i) => [
        ...roundTop(i * STEP_BACK, i * thickness, ease),
        ...roundBottom(i * STEP_BACK, (i + 1) * thickness, ease),
      ]).flat();
  }
}

export interface Section {
  /** The cut stone, closed. */
  outline: Pt[];
  /** Joints between pieces. */
  glue: [Pt, Pt][];
  width: number;
  height: number;
}

/** A slice through the edge, for the properties panel and the drawings. */
export function edgeSection(edge: Edge, thickness: number): Section {
  const curve = profileCurve(edge, thickness);
  const height = edgeHeight(edge, thickness);
  const width = 3.5 * INCH;
  const n = layers(edge.build);
  const slab = [{ x: width, y: thickness }, { x: width, y: 0 }];
  const mitered = edge.build === 'mitered' || edge.build === 'waterfall';
  const back = mitered ? thickness : STRIP;
  const outline =
    height > thickness ? [...curve, { x: back, y: height }, { x: back, y: thickness }, ...slab] : [...curve, ...slab];

  const glue: [Pt, Pt][] = [];
  for (let i = 1; i < n; i++) {
    const y = i * thickness;
    const face = Math.max(...crossings(curve, y));
    glue.push([{ x: face, y }, { x: STRIP, y }]);
  }
  if (mitered && height > thickness) {
    glue.push([cornerPoint(curve), { x: thickness, y: thickness }]);
  }
  return { outline, glue, width, height };
}

/** Where the face crosses a height. */
function crossings(curve: Pt[], y: number): number[] {
  const found: number[] = [];
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!;
    const b = curve[i]!;
    if (a.y <= y && b.y >= y) found.push(b.y === a.y ? Math.max(a.x, b.x) : a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
  }
  return found;
}

/** Where a 45 degree miter line meets the rounded or bevelled corner. */
function cornerPoint(curve: Pt[]): Pt {
  return curve.slice(0, -1).reduce((best, p, i) => {
    const q = curve[i + 1]!;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    return Math.abs(mid.x - mid.y) < Math.abs(best.x - best.y) ? mid : best;
  }, { x: 0, y: Infinity });
}
