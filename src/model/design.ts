import { buildsFor, BUILDS, DEFAULT_APRON, MAX_APRON, profilesFor, PROFILES, THREE_CM, TWO_CM, type Edge } from '../geometry/edges';
import { SHAPES, type Dims, type Placed, type Shape } from '../geometry/outline';
import { INCH, type Unit } from '../geometry/units';

export interface Top extends Placed {
  id: number;
  name: string;
  thickness: number;
  /** One per side, in outline order. */
  edges: Edge[];
}

export interface Design {
  unit: Unit;
  nextId: number;
  tops: Top[];
}

export const emptyDesign = (): Design => ({ unit: 'in', nextId: 1, tops: [] });

const DEPTH = 25.5 * INCH;
export const MIN_SIZE = INCH;
export const MAX_SIZE = 600 * INCH;
export const MAX_TOPS = 200;

const START: Record<Shape, { dims: Dims; walls: number[] }> = {
  straight: { dims: { length: 96 * INCH, depth: DEPTH }, walls: [0] },
  l: { dims: { lengthA: 96 * INCH, depthA: DEPTH, lengthB: 72 * INCH, depthB: DEPTH }, walls: [0, 5] },
  u: {
    dims: { width: 120 * INCH, depthBack: DEPTH, leftLength: 72 * INCH, leftDepth: DEPTH, rightLength: 72 * INCH, rightDepth: DEPTH },
    walls: [0, 1, 7],
  },
  island: { dims: { length: 72 * INCH, depth: 36 * INCH }, walls: [] },
};

export function makeTop(shape: Shape, id: number, name: string, x: number, y: number): Top {
  const { dims, walls } = START[shape];
  return {
    id, name, shape, dims: { ...dims }, rotation: 0, mirrored: false, x, y, thickness: THREE_CM,
    edges: SHAPES[shape].sides.map((_, i) => ({
      kind: walls.includes(i) ? 'wall' : 'finished', build: 'single', profile: 'eased', apron: DEFAULT_APRON,
    })),
  };
}

/** Says what is wrong with a top, or null. Used for every edit and every opened file. */
export function checkTop(top: Top): string | null {
  const d = top.dims;
  for (const [key, label] of Object.entries(SHAPES[top.shape].dims)) {
    const v = d[key];
    if (typeof v !== 'number' || !Number.isSafeInteger(v)) return `${label} is missing.`;
    if (v < MIN_SIZE) return `${label} must be at least 1" (25.4 mm).`;
    if (v > MAX_SIZE) return `${label} must be 50 feet (15.24 m) or less.`;
  }
  if (top.shape === 'l') {
    if (d.lengthA! <= d.depthB!) return 'The back run must be longer than the side run is deep.';
    if (d.lengthB! <= d.depthA!) return 'The side run must be longer than the back run is deep.';
  }
  if (top.shape === 'u') {
    if (d.width! <= d.leftDepth! + d.rightDepth!) return 'The overall width must be more than the two side runs together.';
    if (d.leftLength! <= d.depthBack!) return 'The left run must be longer than the back run is deep.';
    if (d.rightLength! <= d.depthBack!) return 'The right run must be longer than the back run is deep.';
  }
  if (top.thickness !== TWO_CM && top.thickness !== THREE_CM) return 'Thickness must be 2 cm or 3 cm.';
  if (top.edges.length !== SHAPES[top.shape].sides.length) return 'The top has the wrong number of edges.';
  for (const e of top.edges) {
    if (!buildsFor(top.thickness).includes(e.build)) return `${BUILDS[e.build] ?? 'That edge'} is not available on this thickness.`;
    if (!profilesFor(e.build, top.thickness).includes(e.profile)) {
      return `${PROFILES[e.profile] ?? 'That profile'} is not available with ${BUILDS[e.build].toLowerCase()}.`;
    }
    if (!Number.isSafeInteger(e.apron) || e.apron > MAX_APRON) return 'The apron must be 48" (1219 mm) or less.';
    if (e.apron <= top.thickness) return 'The apron must be taller than the slab is thick.';
  }
  return null;
}
