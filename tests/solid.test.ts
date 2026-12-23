import { describe, expect, test } from 'vitest';
import { buildsFor, profilesFor, THREE_CM, TWO_CM, type Edge } from '../src/geometry/edges';
import { localOutline, type Shape } from '../src/geometry/outline';
import { insetOutline, topSolid, type Solid } from '../src/geometry/solid';
import { INCH } from '../src/geometry/units';
import { BUILT_IN, makeTop, type Top } from '../src/model/design';
import { paintStone, STONES } from '../src/view3d/stone';

const top = (shape: Shape, thickness: number, edge: (i: number) => Partial<Edge>): Top => {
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

const SHAPES: Shape[] = ['straight', 'l', 'u', 'island'];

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
    expect(Math.max(...s.positions.filter((_, i) => i % 3 === 1))).toBe(0);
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
