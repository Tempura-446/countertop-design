import { buildsFor, BUILDS, DEFAULT_APRON, DEFAULT_OVERHANG, MAX_APRON, MAX_OVERHANG, profilesFor, PROFILES, THREE_CM, TWO_CM, type Edge } from '../geometry/edges';
import { SHAPES, type Dims, type Placed, type Shape } from '../geometry/outline';
import { INCH, type Unit } from '../geometry/units';

export interface Top extends Placed {
  id: number;
  name: string;
  thickness: number;
  /** One per side, in outline order. */
  edges: Edge[];
  /** Floor to the top surface. */
  height: number;
  /** Whether cabinets are shown under it. */
  cabinets: boolean;
  /** A built-in stone, or the key of a photo in the design. */
  material: string;
  finish: Finish;
  /** Turns the pattern on the top. */
  grain: 0 | 90;
}

export type Finish = 'polished' | 'honed';

export interface PhotoMaterial {
  key: string;
  name: string;
  /** Real size of what the photo shows. */
  width: number;
  height: number;
  /** A JPEG. */
  photo: Uint8Array;
}

export interface Design {
  unit: Unit;
  nextId: number;
  tops: Top[];
  materials: PhotoMaterial[];
}

export const emptyDesign = (): Design => ({ unit: 'in', nextId: 1, tops: [], materials: [] });

const DEPTH = 25.5 * INCH;
export const MIN_SIZE = INCH;
export const MAX_SIZE = 600 * INCH;
export const MAX_TOPS = 200;
export const MAX_PHOTOS = 40;
export const DEFAULT_HEIGHT = 36 * INCH;
export const MAX_HEIGHT = 120 * INCH;
export const BUILT_IN = ['white', 'calacatta', 'carrara', 'cream', 'granite', 'black', 'soapstone', 'concrete'];

export const hasMaterial = (materials: PhotoMaterial[], key: string): boolean =>
  BUILT_IN.includes(key) || materials.some((m) => m.key === key);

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
    height: DEFAULT_HEIGHT, cabinets: true, material: 'white', finish: 'polished', grain: 0,
    edges: SHAPES[shape].sides.map((_, i) => ({
      kind: walls.includes(i) ? 'wall' : 'finished', build: 'single', profile: 'eased', apron: DEFAULT_APRON, overhang: DEFAULT_OVERHANG,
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
  if (!Number.isSafeInteger(top.height) || top.height <= top.thickness + INCH) return 'The height from the floor is too low.';
  if (top.height > MAX_HEIGHT) return 'The height from the floor must be 10 feet (3 m) or less.';
  if (top.finish !== 'polished' && top.finish !== 'honed') return 'Choose polished or honed.';
  if (top.grain !== 0 && top.grain !== 90) return 'The pattern can run along or across the top.';
  if (top.edges.length !== SHAPES[top.shape].sides.length) return 'The top has the wrong number of edges.';
  for (const e of top.edges) {
    if (!buildsFor(top.thickness).includes(e.build)) return `${BUILDS[e.build] ?? 'That edge'} is not available on this thickness.`;
    if (!profilesFor(e.build, top.thickness).includes(e.profile)) {
      return `${PROFILES[e.profile] ?? 'That profile'} is not available with ${BUILDS[e.build].toLowerCase()}.`;
    }
    if (!Number.isSafeInteger(e.apron) || e.apron > MAX_APRON) return 'The apron must be 48" (1219 mm) or less.';
    if (!Number.isSafeInteger(e.overhang) || e.overhang < 0 || e.overhang > MAX_OVERHANG) return 'The overhang must be from 0 to 48" (1219 mm).';
    if (e.apron <= top.thickness) return 'The apron must be taller than the slab is thick.';
  }
  return null;
}

/** Says what is wrong with a photo material, or null. */
export function checkMaterial(m: PhotoMaterial): string | null {
  if (!m.name) return 'The material needs a name.';
  for (const v of [m.width, m.height]) {
    if (!Number.isSafeInteger(v) || v < MIN_SIZE || v > MAX_SIZE) return 'The photo must show between 1" and 50 feet of stone.';
  }
  if (m.photo[0] !== 0xff || m.photo[1] !== 0xd8) return 'The photo could not be read.';
  return null;
}
