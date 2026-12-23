import { describe, expect, test } from 'vitest';
import { buildsFor, profilesFor, THREE_CM, TWO_CM, type Edge } from '../src/geometry/edges';
import { localOutline } from '../src/geometry/outline';
import { insetOutline, splashSolid, topSolid, type Solid } from '../src/geometry/solid';
import { INCH } from '../src/geometry/units';
import { BUILT_IN, emptyDesign, makeTop, type Design, type StartShape, type Top } from '../src/model/design';
import { CATALOG } from '../src/model/catalog';
import { apply, type Command } from '../src/model/commands';
import { paintStone, STONES } from '../src/view3d/stone';

const top = (shape: StartShape, thickness: number, edge: (i: number) => Partial<Edge>): Top => {
  const t = makeTop(shape, 1, 'A', 0, 0);
  return { ...t, thickness, edges: t.edges.map((e, i) => ({ ...e, ...edge(i) })) };
};

type V = [number, number, number];
const at = (s: Solid, i: number): V => [s.positions[3 * i]!, s.positions[3 * i + 1]!, s.positions[3 * i + 2]!];
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function volume(s: Solid): number {
  let v = 0;
  for (let i = 0; i < s.indices.length; i += 3) v += dot(at(s, s.indices[i]!), cross(at(s, s.indices[i + 1]!), at(s, s.indices[i + 2]!))) / 6;
  return v;
}

/** Edges used by only one triangle, matching corners by position. */
function openEdges(s: Solid): number {
  const seen = new Map<string, number>();
  const key = (i: number) => at(s, i).map((n) => Math.round(n * 1e4) + 0).join();
  for (let i = 0; i < s.indices.length; i += 3) {
    const k = [0, 1, 2].map((j) => key(s.indices[i + j]!));
    for (let j = 0; j < 3; j++) {
      const a = k[j]!;
      const b = k[(j + 1) % 3]!;
      if (a === b) continue;
      seen.set(`${a}|${b}`, (seen.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const [k, n] of seen) {
    const [a, b] = k.split('|');
    if ((seen.get(`${b}|${a}`) ?? 0) !== n) open++;
  }
  return open;
}

function checkNormals(s: Solid) {
  for (let i = 0; i < s.indices.length; i += 3) {
    const [a, b, c] = [s.indices[i]!, s.indices[i + 1]!, s.indices[i + 2]!];
    const face = cross(minus(at(s, b), at(s, a)), minus(at(s, c), at(s, a)));
    if (Math.hypot(...face) < 1e-9) continue;
    for (const v of [a, b, c]) {
      const n: V = [s.normals[3 * v]!, s.normals[3 * v + 1]!, s.normals[3 * v + 2]!];
      expect(Math.hypot(...n)).toBeCloseTo(1, 3);
      expect(dot(n, face)).toBeGreaterThan(0);
    }
  }
}

const SHAPES: StartShape[] = ['straight', 'l', 'u', 'island'];

describe('solid', () => {
  test.each(SHAPES)('a square-edged %s is closed and holds area x thickness', (shape) => {
    const s = topSolid(top(shape, THREE_CM, () => ({ kind: 'wall' })));
    const o = localOutline(shape, makeTop(shape, 1, 'A', 0, 0).dims);
    let twice = 0;
    o.forEach((p, i) => { const q = o[(i + 1) % o.length]!; twice += p.x * q.y - q.x * p.y; });
    expect(volume(s)).toBeCloseTo((Math.abs(twice) / 2 / INCH ** 2) * (THREE_CM / INCH), 2);
    expect(openEdges(s)).toBe(0);
  });

  const cases = SHAPES.flatMap((shape) => [TWO_CM, THREE_CM].flatMap((t) =>
    buildsFor(t).flatMap((build) => profilesFor(build, t).map((profile) => [shape, t / 10000, build, profile] as const))));

  test.each(cases)('%s %i mm %s %s is closed, faces outward and keeps its size', (shape, mm, build, profile) => {
    const t = top(shape, mm * 10000, () => ({ build, profile }));
    const s = topSolid(t);
    expect(s.positions.every(Number.isFinite)).toBe(true);
    expect(volume(s)).toBeGreaterThan(0);
    expect(openEdges(s)).toBe(0);
    checkNormals(s);
    const xs = s.positions.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(0, 3);
    expect(Math.max(...xs)).toBeCloseTo(Object.values(t.dims)[0]! / INCH, 3);
    expect(s.positions.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), -99)).toBe(0);
  });

  test('different edges meeting at every corner stay closed', () => {
    const mix: Partial<Edge>[] = [
      { kind: 'finished', build: 'laminated3', profile: 'stepped' }, { kind: 'finished', build: 'single', profile: 'bevel' },
      { kind: 'finished', build: 'laminated2', profile: 'dupont' }, { kind: 'wall' },
      { kind: 'finished', build: 'mitered', profile: 'eased' }, { kind: 'finished', build: 'laminated2', profile: 'fullBullnose' },
      { kind: 'appliance' }, { kind: 'finished', build: 'laminated2', profile: 'ogee' },
    ];
    for (let turn = 0; turn < 8; turn++) {
      const s = topSolid(top('u', TWO_CM, (i) => mix[(i + turn) % 8]!));
      expect(openEdges(s)).toBe(0);
      checkNormals(s);
    }
  });

  test('every side can be picked', () => {
    const s = topSolid(top('l', TWO_CM, () => ({ kind: 'finished', build: 'laminated2' })));
    expect(new Set(s.sideOf)).toEqual(new Set([-1, 0, 1, 2, 3, 4, 5]));
    expect(s.sideOf).toHaveLength(s.indices.length / 3);
  });

  test('a strip narrower than its profile does not turn inside out', () => {
    const t = { ...top('straight', TWO_CM, () => ({ kind: 'finished', build: 'laminated3', profile: 'fullBullnose' })), dims: { length: 40 * INCH, depth: INCH } };
    const s = topSolid(t);
    expect(volume(s)).toBeGreaterThan(0);
    checkNormals(s);
  });

  const added = (t: Top, ...commands: Command[]): Top => {
    let d: Design = { ...emptyDesign(), nextId: 2, tops: [t] };
    for (const c of commands) {
      const r = apply(d, c);
      if (!r.ok) throw new Error(r.error);
      d = r.design;
    }
    return d.tops[0]!;
  };
  const radius = (...corners: number[]): Command[] => corners.map((corner) => ({ type: 'setRadius', id: 1, corner, value: (corner === 3 ? 0.5 : 4) * INCH }));

  test.each(cases.filter(([shape]) => shape === 'l'))('rounded %s %i mm %s %s is closed and faces outward', (shape, mm, build, profile) => {
    const t = top(shape, mm * 10000, (i) => ({ build, profile, kind: i === 0 || i === 5 ? 'wall' : 'finished' }));
    const s = topSolid(added(t, ...radius(2, 3, 4)));
    expect(s.positions.every(Number.isFinite)).toBe(true);
    expect(openEdges(s)).toBe(0);
    checkNormals(s);
    expect(volume(s)).toBeGreaterThan(0);
  });

  test('a radius smaller than the profile closes to a point, and mixed neighbours stay closed', () => {
    const builds = [{ build: 'laminated3', profile: 'fullBullnose' }, { build: 'single', profile: 'eased' }, { build: 'mitered', profile: 'bevel' }, { build: 'waterfall', profile: 'eased' }] as const;
    const t = { ...top('island', TWO_CM, (i) => builds[i]!), radii: [0.25, 3, 1, 5].map((r) => r * INCH) };
    const s = topSolid(t);
    expect(openEdges(s)).toBe(0);
    expect(volume(s)).toBeGreaterThan(0);
    expect(s.positions.reduce((m, v, i) => (i % 3 === 1 ? Math.min(m, v) : m), 0)).toBeCloseTo(-36, 5);
  });

  test('openings go right through and take their stone with them', () => {
    const t = top('straight', THREE_CM, () => ({ kind: 'wall' }));
    const whole = volume(topSolid(t));
    const s = topSolid(added(t, { type: 'addCutout', id: 1, cutout: { kind: 'cooktop', name: 'x', width: 28 * INCH, depth: 19 * INCH, radius: 0, oval: false, setback: 3 * INCH } }));
    expect(openEdges(s)).toBe(0);
    checkNormals(s);
    expect(whole - volume(s)).toBeCloseTo((28 * 19 * THREE_CM) / INCH, 2);
  });

  test('every catalog cutout, angled corner and free shape stays closed', () => {
    for (const cutout of CATALOG.flatMap((g) => g.items)) {
      const s = topSolid(added(top('l', TWO_CM, (i) => (i % 5 ? { build: 'laminated2', profile: 'ogee' } : {})), { type: 'addCutout', id: 1, cutout }));
      expect(openEdges(s)).toBe(0);
      checkNormals(s);
    }
    for (const value of [60, 77.5, 135]) {
      const s = topSolid(added(top('l', TWO_CM, (i) => (i % 5 ? { build: 'laminated2' } : {})), { type: 'setAngle', id: 1, angle: 'corner', value }, ...radius(2, 3)));
      expect(openEdges(s)).toBe(0);
      checkNormals(s);
    }
    const free = added(top('island', THREE_CM, () => ({})), { type: 'toFree', id: 1 }, { type: 'addPoint', id: 1, side: 2 }, { type: 'movePoint', id: 1, point: 3, x: 36 * INCH, y: 50 * INCH });
    expect(openEdges(topSolid(free))).toBe(0);
  });

  test('backsplash pieces stand on the top and meet in the corner', () => {
    const s = splashSolid(makeTop('l', 1, 'A', 0, 0));
    expect(openEdges(s)).toBe(0);
    checkNormals(s);
    const t = 20 / 25.4;
    expect(volume(s)).toBeCloseTo((96 + 72 - t) * t * 4, 4);
  });

  test('insetting pulls each side in by its own amount, or gives up when nothing is left', () => {
    const o = localOutline('straight', { length: 96 * INCH, depth: 24 * INCH });
    expect(insetOutline(o, [0, 1, 2, 3].map((n) => n * INCH))!.map((p) => [p.x / INCH, p.y / INCH])).toEqual([[3, 0], [95, 0], [95, 22], [3, 22]]);
    expect(insetOutline(o, [12 * INCH, 0, 12 * INCH, 0])).toBeNull();
  });
});

test('the stones on offer are the ones that can be painted', () => {
  expect(Object.keys(STONES)).toEqual(BUILT_IN);
});

test.each(Object.keys(STONES))('%s paints the same every time and is not flat', (id) => {
  const a = paintStone(id, 64, 32);
  expect(a).toHaveLength(64 * 32 * 4);
  expect(paintStone(id, 64, 32)).toEqual(a);
  expect(new Set(a.filter((_, i) => i % 4 === 0)).size).toBeGreaterThan(3);
  expect(a.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
});
