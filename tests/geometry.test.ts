import { describe, expect, test } from 'vitest';
import { formatFeet, formatLength, INCH, MM, parseLength } from '../src/geometry/units';
import { buildsFor, edgeHeight, edgeSection, PROFILES, profileCurve, profilesFor, type Edge } from '../src/geometry/edges';
import { area, dimLines, isSimple, lengthsOf, localOutline, sideNames, worldOutline } from '../src/geometry/outline';

const TWO = 20 * MM;
const THREE = 30 * MM;

describe('lengths', () => {
  test.each([
    ['25 1/2', 25.5], ['25.5', 25.5], ['25-1/2"', 25.5], ['25 1/2 in', 25.5], ["2' 1 1/2", 25.5], ["2'1.5\"", 25.5],
    ["8'", 96], ['8 ft', 96], ['.5', 0.5], ['3/16', 0.1875], ['1/16', 0.0625], [' 96 ', 96], ['25½', 25.5],
  ])('reads %s as inches', (text, inches) => {
    expect(parseLength(text, 'in')).toBe(inches * INCH);
  });

  test('reads metric in either mode, and bare numbers in the current unit', () => {
    expect(parseLength('650mm', 'in')).toBe(650 * MM);
    expect(parseLength('65 cm', 'in')).toBe(650 * MM);
    expect(parseLength('650', 'mm')).toBe(650 * MM);
    expect(parseLength('25 1/2"', 'mm')).toBe(25.5 * INCH);
  });

  test.each(['', 'abc', '1/0', '-5', '5 5', '1 2 3', '25 3/2x', "'", '1e5', 'NaN', '1/2/3'])('refuses %j', (text) => {
    expect(parseLength(text, 'in')).toBeNull();
  });

  test('shows the nearest 1/16 and carries over', () => {
    expect(formatLength(25.5 * INCH, 'in')).toBe('25 1/2"');
    expect(formatLength(96 * INCH, 'in')).toBe('96"');
    expect(formatLength(INCH / 16, 'in')).toBe('1/16"');
    expect(formatLength(Math.round(25.99 * INCH), 'in')).toBe('26"');
    expect(formatLength(650 * MM, 'mm')).toBe('650 mm');
    expect(formatLength(25.5 * INCH, 'mm')).toBe('647.7 mm');
  });

  test('shows long runs in feet', () => {
    expect(formatFeet(168 * INCH, 'in')).toBe(`14' 0"`);
    expect(formatFeet(141.5 * INCH, 'in')).toBe(`11' 9 1/2"`);
    expect(formatFeet(Math.round(11.99 * INCH), 'in')).toBe(`1' 0"`);
    expect(formatFeet(2500 * MM, 'mm')).toBe('2.5 m');
  });

  test('1/16 inch steps are exact', () => {
    let n = 0;
    for (let i = 0; i < 16; i++) n += parseLength('1/16', 'in')!;
    expect(n).toBe(INCH);
  });
});

describe('edges', () => {
  const edge = (e: Partial<Edge>): Edge => ({ kind: 'finished', build: 'single', profile: 'eased', apron: 2.5 * INCH, overhang: 0, splash: 0, ...e });

  test('finished heights', () => {
    expect(edgeHeight(edge({}), TWO)).toBe(20 * MM);
    expect(edgeHeight(edge({ build: 'laminated2' }), TWO)).toBe(40 * MM);
    expect(edgeHeight(edge({ build: 'laminated3' }), TWO)).toBe(60 * MM);
    expect(edgeHeight(edge({ build: 'mitered' }), TWO)).toBe(2.5 * INCH);
  });

  test('laminated builds are for 2 cm only', () => {
    expect(buildsFor(TWO)).toEqual(['single', 'laminated2', 'laminated3', 'mitered', 'waterfall']);
    expect(buildsFor(THREE)).toEqual(['single', 'mitered', 'waterfall']);
  });

  test('profiles depend on the build', () => {
    expect(profilesFor('laminated2', TWO)).toEqual(['eased', 'pencil', 'bevel', 'halfBullnose', 'fullBullnose', 'ogee', 'dupont', 'stepped']);
    expect(profilesFor('single', TWO)).toEqual(['eased', 'pencil', 'bevel', 'halfBullnose', 'fullBullnose']);
    expect(profilesFor('single', THREE)).toContain('ogee');
    expect(profilesFor('single', THREE)).not.toContain('stepped');
    expect(profilesFor('mitered', TWO)).toEqual(['eased', 'pencil', 'bevel']);
  });

  const every = [TWO, THREE].flatMap((t) =>
    buildsFor(t).flatMap((build) => profilesFor(build, t).map((profile) => [t / MM, build, profile] as const)));

  test.each(every)('%i mm %s %s runs from top to bottom and touches the face', (mm, build, profile) => {
    const e = edge({ build, profile });
    const curve = profileCurve(e, mm * MM);
    expect(curve[0]!.y).toBe(0);
    expect(curve.at(-1)!.y).toBeCloseTo(edgeHeight(e, mm * MM), 3);
    expect(Math.min(...curve.map((p) => p.x))).toBeCloseTo(0, 3);
    for (let i = 1; i < curve.length; i++) expect(curve[i]!.y).toBeGreaterThanOrEqual(curve[i - 1]!.y - 1e-6);
    expect(curve.every((p) => Number.isFinite(p.x) && p.x < 45 * MM)).toBe(true);
  });

  test('sections show one glue line per joint', () => {
    expect(edgeSection(edge({}), TWO).glue).toHaveLength(0);
    expect(edgeSection(edge({ build: 'laminated2' }), TWO).glue).toHaveLength(1);
    expect(edgeSection(edge({ build: 'laminated3' }), TWO).glue).toHaveLength(2);
    expect(edgeSection(edge({ build: 'mitered' }), TWO).glue).toHaveLength(1);
  });

  test('every profile has a name', () => {
    for (const name of Object.values(PROFILES)) expect(name).toBeTruthy();
  });
});

describe('outlines', () => {
  const L = { lengthA: 96 * INCH, depthA: 25.5 * INCH, lengthB: 72 * INCH, depthB: 25.5 * INCH };
  const U = { width: 120 * INCH, depthBack: 25.5 * INCH, leftLength: 80 * INCH, leftDepth: 25.5 * INCH, rightLength: 60 * INCH, rightDepth: 30 * INCH };

  test('areas are exact', () => {
    expect(area(localOutline('straight', { length: 96 * INCH, depth: 25.5 * INCH }))).toBe(96 * 25.5 * INCH ** 2);
    expect(area(localOutline('l', L))).toBe(3633.75 * INCH ** 2);
    expect(area(localOutline('u', U))).toBe((120 * 25.5 + 54.5 * 25.5 + 34.5 * 30) * INCH ** 2);
  });

  test('angled corners keep typed lengths and depths', () => {
    const o = localOutline('l', L, { angles: { corner: 100 } });
    const len = (i: number) => Math.hypot(o[(i + 1) % 6]!.x - o[i]!.x, o[(i + 1) % 6]!.y - o[i]!.y) / INCH;
    expect([len(0), len(1), len(4), len(5)].map((n) => Math.round(n * 1e4) / 1e4)).toEqual([96, 25.5, 25.5, 72]);
    // the side wall leans out, away from the stone
    expect(o[5]!.x).toBeLessThan(0);
    const s = localOutline('straight', { length: 60 * INCH, depth: 20 * INCH }, { angles: { rightAngle: 135 } });
    expect(s[2]!.x / INCH).toBeCloseTo(80, 6);
    expect(isSimple(localOutline('u', U, { angles: { leftCorner: 80, rightCorner: 110 } }))).toBe(true);
  });

  test('every side has a name and a length', () => {
    expect(sideNames('l')).toHaveLength(localOutline('l', L).length);
    expect(sideNames('u')).toHaveLength(localOutline('u', U).length);
    expect(lengthsOf(localOutline('l', L)).map((n) => n / INCH)).toEqual([96, 25.5, 70.5, 46.5, 25.5, 72]);
  });

  test.each([0, 90, 180, 270] as const)('turning %i keeps size and position', (rotation) => {
    for (const mirrored of [false, true]) {
      const w = worldOutline({ shape: 'l', dims: L, rotation, mirrored, x: 7, y: -9 });
      expect(area(w)).toBe(3633.75 * INCH ** 2);
      expect(Math.min(...w.map((p) => p.x))).toBe(7);
      expect(Math.min(...w.map((p) => p.y))).toBe(-9);
      // side 0 stays the back run however the top is turned
      expect(Math.hypot(w[1]!.x - w[0]!.x, w[1]!.y - w[0]!.y)).toBe(96 * INCH);
    }
  });

  test('each typed dimension has a line of that length on the plan', () => {
    for (const [shape, dims] of [['l', L], ['u', U]] as const) {
      const lines = dimLines({ shape, dims, rotation: 90, mirrored: true, x: 0, y: 0 });
      expect(lines.map((l) => l.dim).sort()).toEqual(Object.keys(dims).sort());
      for (const l of lines) expect(Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y)).toBe((dims as Record<string, number>)[l.dim]);
    }
  });
});
