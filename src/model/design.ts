import { CUTOUT_KINDS, cutoutRing, seamLine, stoneOutline, tangent, type Cutout, type Seam } from '../geometry/cutouts';
import { buildsFor, BUILDS, DEFAULT_APRON, DEFAULT_OVERHANG, DEFAULT_SPLASH, MAX_APRON, MAX_OVERHANG, MAX_SPLASH, profilesFor, PROFILES, THREE_CM, TWO_CM, type Edge, type Pt } from '../geometry/edges';
import { frameOf, insideOf, isSimple, lengthsOf, outlineOf, ringGap, SHAPES, sideNames, type Dims, type Placed, type Shape } from '../geometry/outline';
import { roundedOutline } from '../geometry/solid';
import { INCH, type Unit } from '../geometry/units';

export interface Top extends Placed {
  id: number;
  name: string;
  thickness: number;
  /** One per side, in outline order. */
  edges: Edge[];
  /** Radius at each outline corner; only used between two finished sides. */
  radii: number[];
  cutouts: Cutout[];
  seams: Seam[];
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

export const MIN_ANGLE = 45;
export const MAX_ANGLE = 150;
export const MAX_POINTS = 40;
export const MAX_ITEMS = 60;

/** Shapes in the catalog. A free shape is always made from one of these. */
export type StartShape = Exclude<Shape, 'free'>;

const START: Record<StartShape, { dims: Dims; walls: number[] }> = {
  straight: { dims: { length: 96 * INCH, depth: DEPTH }, walls: [0] },
  l: { dims: { lengthA: 96 * INCH, depthA: DEPTH, lengthB: 72 * INCH, depthB: DEPTH }, walls: [0, 5] },
  u: {
    dims: { width: 120 * INCH, depthBack: DEPTH, leftLength: 72 * INCH, leftDepth: DEPTH, rightLength: 72 * INCH, rightDepth: DEPTH },
    walls: [0, 1, 7],
  },
  island: { dims: { length: 72 * INCH, depth: 36 * INCH }, walls: [] },
};

export function makeTop(shape: StartShape, id: number, name: string, x: number, y: number): Top {
  const { dims, walls } = START[shape];
  return {
    id, name, shape, dims: { ...dims }, angles: {}, rotation: 0, mirrored: false, x, y, thickness: THREE_CM,
    radii: SHAPES[shape].sides.map(() => 0), cutouts: [], seams: [],
    height: DEFAULT_HEIGHT, cabinets: true, material: 'white', finish: 'polished', grain: 0,
    edges: SHAPES[shape].sides.map((_, i) => ({
      kind: walls.includes(i) ? 'wall' : 'finished', build: 'single', profile: 'eased', apron: DEFAULT_APRON, overhang: DEFAULT_OVERHANG, splash: DEFAULT_SPLASH,
    })),
  };
}

const isLength = (v: unknown, from: number, to: number): v is number => Number.isSafeInteger(v) && (v as number) >= from && (v as number) <= to;

/** Says what is wrong with a top, or null. Used for every edit and every opened file. */
export function checkTop(top: Top): string | null {
  return checkShape(top) ?? checkEdges(top) ?? checkStone(top);
}

function checkShape(top: Top): string | null {
  const d = top.dims;
  for (const [key, label] of Object.entries(SHAPES[top.shape].dims)) {
    const v = d[key];
    if (typeof v !== 'number' || !Number.isSafeInteger(v)) return `${label} is missing.`;
    if (v < MIN_SIZE) return `${label} must be at least 1" (25.4 mm).`;
    if (v > MAX_SIZE) return `${label} must be 50 feet (15.24 m) or less.`;
  }
  for (const [key, label] of Object.entries(SHAPES[top.shape].angles)) {
    const a = top.angles?.[key] ?? 90;
    if (!(a >= MIN_ANGLE && a <= MAX_ANGLE)) return `${label} must be from ${MIN_ANGLE} to ${MAX_ANGLE} degrees.`;
  }
  const p = outlineOf(top);
  if (top.shape === 'free') {
    if (p.length < 3 || p.length > MAX_POINTS) return `A free shape needs from 3 to ${MAX_POINTS} corners.`;
    if (!p.every((q) => isLength(q.x, -MAX_SIZE, MAX_SIZE) && isLength(q.y, -MAX_SIZE, MAX_SIZE))) return 'That corner is too far away.';
  }
  if (top.shape === 'straight' || top.shape === 'island') {
    if (p[2]!.x - p[3]!.x < MIN_SIZE) return 'With these angles the two ends would meet.';
  }
  if (top.shape === 'l') {
    if (p[3]!.x >= p[1]!.x) return 'The back run must be longer than the side run is deep.';
    if (beyond(p, 5, p[3]!)) return 'The side run must be longer than the back run is deep.';
  }
  if (top.shape === 'u') {
    if (p[5]!.x >= p[4]!.x) return 'The overall width must be more than the two side runs together.';
    if (beyond(p, 7, p[5]!)) return 'The left run must be longer than the back run is deep.';
    const f = frameOf(p, 1);
    if ((p[4]!.x - f.start.x) * f.along.x + (p[4]!.y - f.start.y) * f.along.y >= f.length) return 'The right run must be longer than the back run is deep.';
  }
  if (lengthsOf(p).some((l) => l < MIN_SIZE / 2)) return 'Two corners would be too close together.';
  return isSimple(p) ? null : 'The outline would cross itself.';
}

/** Whether a point lies past the free end of a side that runs back to the corner. */
function beyond(p: Pt[], side: number, q: Pt): boolean {
  const f = frameOf(p, side);
  return (q.x - f.start.x) * f.along.x + (q.y - f.start.y) * f.along.y <= 0;
}

function checkEdges(top: Top): string | null {
  if (top.thickness !== TWO_CM && top.thickness !== THREE_CM) return 'Thickness must be 2 cm or 3 cm.';
  if (!Number.isSafeInteger(top.height) || top.height <= top.thickness + INCH) return 'The height from the floor is too low.';
  if (top.height > MAX_HEIGHT) return 'The height from the floor must be 10 feet (3 m) or less.';
  if (top.finish !== 'polished' && top.finish !== 'honed') return 'Choose polished or honed.';
  if (top.grain !== 0 && top.grain !== 90) return 'The pattern can run along or across the top.';
  const count = outlineOf(top).length;
  if (top.edges.length !== count || top.radii.length !== count) return 'The top has the wrong number of edges.';
  for (const e of top.edges) {
    if (!buildsFor(top.thickness).includes(e.build)) return `${BUILDS[e.build] ?? 'That edge'} is not available on this thickness.`;
    if (!profilesFor(e.build, top.thickness).includes(e.profile)) {
      return `${PROFILES[e.profile] ?? 'That profile'} is not available with ${BUILDS[e.build].toLowerCase()}.`;
    }
    if (!isLength(e.apron, 0, MAX_APRON)) return 'The apron must be 48" (1219 mm) or less.';
    if (!isLength(e.overhang, 0, MAX_OVERHANG)) return 'The overhang must be from 0 to 48" (1219 mm).';
    if (!isLength(e.splash, 0, MAX_SPLASH)) return 'The backsplash must be from 0 to 60" (1524 mm).';
    if (e.apron <= top.thickness) return 'The apron must be taller than the slab is thick.';
  }
  return null;
}

/** Nothing cut may break through to an edge or to another opening. */
const MIN_STONE = 0.25 * INCH;

function checkStone(top: Top): string | null {
  const plain = outlineOf(top);
  const names = sideNames(top.shape, plain.length);
  if (top.cutouts.length > MAX_ITEMS || top.seams.length > MAX_ITEMS) return `A top can have up to ${MAX_ITEMS} cutouts and seams.`;
  if (!top.radii.every((r) => isLength(r, 0, MAX_SIZE))) return 'The corner radius is too large.';
  for (const c of top.cutouts) {
    if (!Object.hasOwn(CUTOUT_KINDS, c.kind) || !names[c.side]) return 'That cutout is not known.';
    if (!isLength(c.width, 0.25 * INCH, MAX_SIZE) || !isLength(c.depth, 0.25 * INCH, MAX_SIZE)) return `${c.name}: the opening must be at least 1/4" (6 mm).`;
    if (!isLength(c.radius, 0, MAX_SIZE)) return `${c.name}: the corner radius is too large.`;
    if (!isLength(c.along, 0, MAX_SIZE) || !isLength(c.setback, 0, MAX_SIZE)) return `${c.name} would run off the stone.`;
    if (c.kind === 'farmhouse') {
      if (top.edges[c.side]!.kind !== 'finished') return `${c.name} needs a finished side.`;
      if (c.radius * 2 > Math.min(c.width, c.depth)) return `${c.name}: the corner radius is too large.`;
      const { length } = frameOf(plain, c.side);
      if (c.along - c.width / 2 < INCH || length - c.along - c.width / 2 < INCH) return `${c.name} does not fit on ${names[c.side]!.toLowerCase()}.`;
    }
  }
  const cut = stoneOutline(top);
  if (top.cutouts.some((c) => c.kind === 'farmhouse') && !isSimple(cut.points)) return 'The farmhouse sink does not fit there.';
  const frames = cut.points.map((_, i) => frameOf(cut.points, i));
  const n = frames.length;
  const used = frames.map((f, i) => tangent(frames[(i + n - 1) % n]!, f, cut.radii[i]!));
  for (let i = 0; i < n; i++) {
    if (used[i]! + used[(i + 1) % n]! > frames[i]!.length + 1) {
      const side = names[cut.sides[i]!];
      return side ? `The rounded corners do not fit on ${side.toLowerCase()}.` : 'The rounded corners do not fit in the farmhouse opening.';
    }
  }
  const outline = roundedOutline(cut.points, cut.radii).ring;
  const holes = top.cutouts.filter((c) => c.kind !== 'farmhouse').map((c) => ({ c, ring: cutoutRing(top, c) }));
  for (const [i, { c, ring }] of holes.entries()) {
    if (!insideOf(ring[0]!, outline) || ringGap(ring, outline) < MIN_STONE) return `${c.name} would run off the stone.`;
    for (const o of holes.slice(0, i)) {
      if (ringGap(ring, o.ring) < MIN_STONE || insideOf(ring[0]!, o.ring) || insideOf(o.ring[0]!, ring)) return `${c.name} and ${o.c.name} would overlap.`;
    }
  }
  for (const s of top.seams) {
    if (!names[s.side]) return 'That seam is not known.';
    const { length } = frameOf(plain, s.side);
    if (!Number.isSafeInteger(s.along) || s.along < INCH / 4 || s.along > length - INCH / 4) return `The seam must cross ${names[s.side]!.toLowerCase()}.`;
    if (!Number.isFinite(seamLine(top, s)[1].x)) return 'The seam does not cross the stone.';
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
