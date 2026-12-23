import { describe, expect, test } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { INCH, MM } from '../src/geometry/units';
import { cutoutCenter } from '../src/geometry/cutouts';
import { worldOutline } from '../src/geometry/outline';
import { CATALOG } from '../src/model/catalog';
import { warnings } from '../src/model/warnings';
import { emptyDesign, type Design } from '../src/model/design';
import { apply, type Command } from '../src/model/commands';
import { push, redo, start, undo } from '../src/model/history';
import { totals } from '../src/model/totals';
import { decode, encode, FileError } from '../src/model/file';

function run(design: Design, ...commands: Command[]): Design {
  for (const c of commands) {
    const r = apply(design, c);
    if (!r.ok) throw new Error(r.error);
    design = r.design;
  }
  return design;
}
const withL = () => run(emptyDesign(), { type: 'add', shape: 'l' });
const FRONT = 2;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe('commands', () => {
  test('a new L has standard sizes, walls behind and finished fronts', () => {
    const top = withL().tops[0]!;
    expect(top.name).toBe('A');
    expect(top.dims).toEqual({ lengthA: 96 * INCH, depthA: 25.5 * INCH, lengthB: 72 * INCH, depthB: 25.5 * INCH });
    expect(top.thickness).toBe(30 * MM);
    expect(top.edges.map((e) => e.kind)).toEqual(['wall', 'finished', 'finished', 'finished', 'finished', 'wall']);
  });

  test('new tops do not land on each other, and names are not reused while taken', () => {
    let d = run(emptyDesign(), { type: 'add', shape: 'straight' }, { type: 'add', shape: 'island' }, { type: 'add', shape: 'u' });
    expect(d.tops.map((t) => t.name)).toEqual(['A', 'B', 'C']);
    expect(d.tops[1]!.x).toBeGreaterThan(d.tops[0]!.x + d.tops[0]!.dims.length!);
    d = run(d, { type: 'delete', id: d.tops[1]!.id }, { type: 'add', shape: 'straight' });
    expect(d.tops.map((t) => t.name)).toEqual(['A', 'C', 'B']);
    expect(new Set(d.tops.map((t) => t.id)).size).toBe(3);
  });

  test('impossible sizes are refused with a reason and change nothing', () => {
    const d = withL();
    const id = d.tops[0]!.id;
    for (const [dim, value] of [['lengthB', 20 * INCH], ['depthA', 80 * INCH], ['lengthA', 0], ['lengthA', 9000 * INCH]] as const) {
      const r = apply(d, { type: 'setDim', id, dim, value });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(10);
    }
    expect(d).toEqual(withL());
  });

  test('changing to 2 cm laminates finished sides only; back to 3 cm removes laminating', () => {
    let d = withL();
    const id = d.tops[0]!.id;
    d = run(d, { type: 'setThickness', id, thickness: 20 * MM });
    expect(d.tops[0]!.edges.map((e) => e.build)).toEqual(['single', 'laminated2', 'laminated2', 'laminated2', 'laminated2', 'single']);
    d = run(d, { type: 'setEdge', id, side: FRONT, edge: { profile: 'stepped' } }, { type: 'setThickness', id, thickness: 30 * MM });
    expect(d.tops[0]!.edges.every((e) => e.build === 'single')).toBe(true);
    expect(d.tops[0]!.edges[FRONT]!.profile).toBe('eased');
  });

  test('a profile the new build cannot take falls back to eased', () => {
    let d = withL();
    const id = d.tops[0]!.id;
    d = run(d, { type: 'setThickness', id, thickness: 20 * MM }, { type: 'setEdge', id, side: FRONT, edge: { profile: 'dupont' } });
    expect(d.tops[0]!.edges[FRONT]!.profile).toBe('dupont');
    d = run(d, { type: 'setEdge', id, side: FRONT, edge: { build: 'mitered' } });
    expect(d.tops[0]!.edges[FRONT]!.profile).toBe('eased');
    expect(apply(d, { type: 'setEdge', id, side: FRONT, edge: { profile: 'ogee' } }).ok).toBe(false);
    expect(apply(d, { type: 'setEdge', id, side: FRONT, edge: { apron: 10 * MM } }).ok).toBe(false);
  });

  test('a wall side turned finished on a 2 cm top is laminated like the rest', () => {
    let d = withL();
    const id = d.tops[0]!.id;
    d = run(d, { type: 'setThickness', id, thickness: 20 * MM }, { type: 'setEdge', id, side: 0, edge: { kind: 'finished' } });
    expect(d.tops[0]!.edges[0]).toMatchObject({ kind: 'finished', build: 'laminated2' });
  });

  test('an edge can be copied to every finished side', () => {
    let d = withL();
    const id = d.tops[0]!.id;
    d = run(d, { type: 'setEdge', id, side: FRONT, edge: { profile: 'ogee' } }, { type: 'edgeToAll', id, side: FRONT });
    expect(d.tops[0]!.edges.map((e) => (e.kind === 'finished' ? e.profile : e.kind))).toEqual(['wall', 'ogee', 'ogee', 'ogee', 'ogee', 'wall']);
  });

  test('turning four times returns to the start', () => {
    const d = withL();
    const t: Command = { type: 'rotate', id: d.tops[0]!.id };
    expect(run(d, t, t, t, t)).toEqual(d);
  });
});

test('undo and redo, and a new change drops redo', () => {
  const a = emptyDesign();
  const b = withL();
  let h = push(push(start(a), b), a);
  h = undo(undo(h));
  expect(h.present).toBe(a);
  expect(undo(h)).toBe(h);
  h = redo(h);
  expect(h.present).toBe(b);
  h = push(h, a);
  expect(redo(h)).toBe(h);
});

test('totals', () => {
  let d = withL();
  const id = d.tops[0]!.id;
  expect(totals(d).area).toBe(3633.75 * INCH ** 2);
  expect(totals(d).finished).toBe(168 * INCH);
  expect(totals(d).strip).toBe(0);
  d = run(d, { type: 'setThickness', id, thickness: 20 * MM }, { type: 'setEdge', id, side: FRONT, edge: { build: 'laminated3' } });
  // two extra layers on the 70.5" front, one on the other 97.5"
  expect(totals(d).strip).toBe((141 + 97.5) * INCH);
  d = run(d, { type: 'setEdge', id, side: FRONT, edge: { build: 'mitered' } });
  expect(totals(d)).toMatchObject({ strip: 97.5 * INCH, apron: 70.5 * INCH, finished: 168 * INCH });
  expect(totals(d).byEdge.map((g) => g.length).reduce((x, y) => x + y)).toBe(168 * INCH);
});

describe('files', () => {
  const zip = (json: unknown) => zipSync({ 'design.json': strToU8(JSON.stringify(json)) });

  test('a design survives a round trip exactly', () => {
    let d = withL();
    d = run(d, { type: 'setThickness', id: d.tops[0]!.id, thickness: 20 * MM }, { type: 'mirror', id: d.tops[0]!.id }, { type: 'add', shape: 'u' });
    expect(decode(encode(d))).toEqual(d);
  });

  test('foreign, damaged and newer files are refused', () => {
    const good = encode(withL());
    expect(() => decode(strToU8('hello'))).toThrow(FileError);
    expect(() => decode(new Uint8Array())).toThrow(FileError);
    expect(() => decode(good.slice(0, good.length / 2))).toThrow(FileError);
    expect(() => decode(zipSync({ 'a.txt': strToU8('x') }))).toThrow(FileError);
    expect(() => decode(zip({ format: 'ctop', version: 4, design: {} }))).toThrow(/newer version/);
  });

  test.each([
    ['a missing size', (t: any) => delete t.dims.lengthA],
    ['text for a size', (t: any) => (t.dims.lengthA = '96')],
    ['an impossible size', (t: any) => (t.dims.lengthB = 5)],
    ['too few edges', (t: any) => t.edges.pop()],
    ['an unknown profile', (t: any) => (t.edges[1].profile = 'zigzag')],
    ['laminating on 3 cm', (t: any) => (t.edges[1].build = 'laminated2')],
    ['an unknown shape', (t: any) => (t.shape = 'toString')],
    ['an odd rotation', (t: any) => (t.rotation = 45)],
  ])('a file with %s is refused', (_name, spoil) => {
    const d = structuredClone(withL());
    spoil(d.tops[0]);
    expect(() => decode(zip({ format: 'ctop', version: 3, design: d }))).toThrow(FileError);
  });

  test('a stage 1 file opens with the new settings filled in', () => {
    const d = withL();
    const old = {
      unit: d.unit, nextId: d.nextId,
      tops: d.tops.map(({ height, cabinets, material, finish, grain, edges, angles, radii, cutouts, seams, ...t }) => ({ ...t, edges: edges.map(({ overhang, splash, ...e }) => e) })),
    };
    expect(decode(zip({ format: 'ctop', version: 1, design: old }))).toEqual({ ...d, tops: d.tops.map((t) => ({ ...t, edges: t.edges.map((e) => ({ ...e, splash: 0 })) })) });
  });

  test('photos travel with the design, and a file missing one is refused', () => {
    let d = run(withL(), { type: 'addMaterial', name: 'Our slab', width: 120 * INCH, height: 60 * INCH, photo: JPEG });
    const key = d.materials[0]!.key;
    d = run(d, { type: 'setTop', id: d.tops[0]!.id, change: { material: key, finish: 'honed', grain: 90 } });
    expect(decode(encode(d))).toEqual(d);
    const { photo: _, ...bare } = d.materials[0]!;
    expect(() => decode(zip({ format: 'ctop', version: 3, design: { ...d, materials: [bare] } }))).toThrow(FileError);
    expect(() => decode(zip({ format: 'ctop', version: 3, design: { ...d, materials: [] } }))).toThrow(FileError);
  });
});

describe('materials and position', () => {
  test('new tops take the material of the last one, and start on cabinets at 36"', () => {
    let d = withL();
    expect(d.tops[0]).toMatchObject({ height: 36 * INCH, cabinets: true, material: 'white', finish: 'polished', grain: 0 });
    expect(d.tops[0]!.edges.map((e) => e.overhang / INCH)).toEqual(Array(6).fill(1.5));
    d = run(d, { type: 'setTop', id: d.tops[0]!.id, change: { material: 'black', finish: 'honed' } }, { type: 'add', shape: 'island' });
    expect(d.tops[1]).toMatchObject({ material: 'black', finish: 'honed' });
    d = run(d, { type: 'setTop', id: d.tops[1]!.id, change: { material: 'carrara' } }, { type: 'materialToAll', id: d.tops[1]!.id });
    expect(d.tops.map((t) => t.material)).toEqual(['carrara', 'carrara']);
  });

  test('a photo in use cannot be removed, and unknown materials are refused', () => {
    let d = run(withL(), { type: 'addMaterial', name: ' Slab ', width: 120 * INCH, height: 60 * INCH, photo: JPEG });
    const { key } = d.materials[0]!;
    const id = d.tops[0]!.id;
    expect(d.materials[0]!.name).toBe('Slab');
    d = run(d, { type: 'setTop', id, change: { material: key } });
    expect(apply(d, { type: 'removeMaterial', key })).toMatchObject({ ok: false });
    expect(apply(d, { type: 'setTop', id, change: { material: 'nope' } })).toMatchObject({ ok: false });
    d = run(d, { type: 'setMaterial', key, width: 100 * INCH });
    expect(d.materials[0]).toMatchObject({ width: 100 * INCH, height: 50 * INCH });
    d = run(d, { type: 'setTop', id, change: { material: 'white' } }, { type: 'removeMaterial', key });
    expect(d.materials).toEqual([]);
  });

  test('silly heights and overhangs are refused', () => {
    const d = withL();
    const id = d.tops[0]!.id;
    expect(apply(d, { type: 'setTop', id, change: { height: INCH } }).ok).toBe(false);
    expect(apply(d, { type: 'setEdge', id, side: 2, edge: { overhang: 60 * INCH } }).ok).toBe(false);
    expect(apply(d, { type: 'setEdge', id, side: 2, edge: { overhang: 0 } }).ok).toBe(true);
  });
});

describe('stage 3', () => {
  const sink = CATALOG[0]!.items[0]!;
  const farm = CATALOG[0]!.items.find((i) => i.kind === 'farmhouse')!;
  const faucet = CATALOG[2]!.items[0]!;
  const one = (shape: 'straight' | 'l' | 'u' | 'island' = 'straight') => run(emptyDesign(), { type: 'add', shape });
  const id = 1;

  test('everything in the catalog fits on a standard top', () => {
    for (const cutout of CATALOG.flatMap((g) => g.items)) {
      for (const shape of ['straight', 'l', 'u', 'island'] as const) {
        const d = run(one(shape), { type: 'addCutout', id, cutout });
        expect(d.tops[0]!.cutouts).toHaveLength(1);
        expect(decode(encode(d))).toEqual(d);
      }
    }
  });

  test('a sink goes in the middle of the front, and its faucet behind it', () => {
    const d = run(one(), { type: 'addCutout', id, cutout: sink }, { type: 'addCutout', id, cutout: faucet });
    const [s, f] = d.tops[0]!.cutouts;
    expect(s).toMatchObject({ side: 2, along: 48 * INCH, setback: 3 * INCH });
    expect(f).toMatchObject({ side: 2, along: 48 * INCH, setback: 23.25 * INCH });
    expect(s!.id).not.toBe(f!.id);
  });

  test('a second sink finds free space, and a full top says so', () => {
    let d = run(one(), { type: 'addCutout', id, cutout: sink }, { type: 'addCutout', id, cutout: sink });
    expect(d.tops[0]!.cutouts[1]!.along).not.toBe(48 * INCH);
    d = run(one(), { type: 'setDim', id, dim: 'length', value: 40 * INCH }, { type: 'addCutout', id, cutout: sink });
    expect(apply(d, { type: 'addCutout', id, cutout: sink })).toMatchObject({ ok: false });
  });

  test('a change that would push a sink off the stone is refused', () => {
    const d = run(one(), { type: 'addCutout', id, cutout: sink });
    const item = d.tops[0]!.cutouts[0]!.id;
    expect(apply(d, { type: 'setDim', id, dim: 'depth', value: 20 * INCH })).toEqual({ ok: false, error: 'Large single sink would run off the stone.' });
    expect(apply(d, { type: 'setCutout', id, item, change: { along: 5 * INCH } }).ok).toBe(false);
    expect(apply(d, { type: 'setCutout', id, item, change: { along: 20 * INCH } }).ok).toBe(true);
    expect(run(d, { type: 'removeItem', id, item }).tops[0]!.cutouts).toEqual([]);
  });

  test('a farmhouse sink opens the front and needs it finished', () => {
    const d = run(one(), { type: 'addCutout', id, cutout: farm });
    expect(totals(d).finished).toBe((96 + 25.5 * 2 - 32.5) * INCH);
    expect(apply(d, { type: 'setEdge', id, side: 2, edge: { kind: 'wall' } })).toMatchObject({ ok: false });
  });

  test('backsplash and waterfall are counted', () => {
    const d = run(one(), { type: 'setEdge', id, side: 1, edge: { build: 'waterfall' } });
    expect(totals(d).splash).toEqual({ length: 96 * INCH, area: 96 * 4 * INCH ** 2 });
    expect(totals(d).waterfall).toBe(25.5 * 36 * INCH ** 2);
  });

  test('corners round only as far as the sides allow', () => {
    const d = one('island');
    expect(apply(d, { type: 'setRadius', id, corner: 1, value: 6 * INCH }).ok).toBe(true);
    expect(apply(d, { type: 'setRadius', id, corner: 1, value: 40 * INCH }).ok).toBe(false);
    // a corner at a wall is never rounded, so any stored radius is harmless
    expect(run(one(), { type: 'setRadius', id, corner: 0, value: 6 * INCH }).tops[0]!.radii[0]).toBe(6 * INCH);
  });

  test('angles have limits', () => {
    expect(apply(one('l'), { type: 'setAngle', id, angle: 'corner', value: 95.5 }).ok).toBe(true);
    for (const value of [20, 170, NaN]) expect(apply(one('l'), { type: 'setAngle', id, angle: 'corner', value }).ok).toBe(false);
  });

  test('a free shape keeps its place while a corner moves, splits or goes', () => {
    let d = run(one(), { type: 'move', id, x: 10 * INCH, y: 20 * INCH }, { type: 'rotate', id }, { type: 'addCutout', id, cutout: sink }, { type: 'addSeam', id, side: 0 });
    const before = worldOutline(d.tops[0]!);
    d = run(d, { type: 'toFree', id });
    expect(worldOutline(d.tops[0]!)).toEqual(before);
    d = run(d, { type: 'movePoint', id, point: 1, x: 110 * INCH, y: -6 * INCH });
    const after = worldOutline(d.tops[0]!);
    expect([after[0], after[2], after[3]]).toEqual([before[0], before[2], before[3]]);

    const place = (x: Design) => cutoutCenter(x.tops[0]!, x.tops[0]!.cutouts[0]!).center;
    const at = place(d);
    d = run(d, { type: 'addPoint', id, side: 0 });
    expect(d.tops[0]!.edges).toHaveLength(5);
    expect(d.tops[0]!.cutouts[0]!.side).toBe(3);
    expect(place(d)).toEqual(at);
    expect(decode(encode(d))).toEqual(d);
    expect(apply(d, { type: 'removePoint', id, point: 1 })).toMatchObject({ ok: false });
    d = run(d, { type: 'removeItem', id, item: d.tops[0]!.seams[0]!.id }, { type: 'removePoint', id, point: 1 });
    expect(d.tops[0]!.edges).toHaveLength(4);
    expect(place(d)).toEqual(at);
    expect(apply(d, { type: 'movePoint', id, point: 0, x: 500 * INCH, y: 500 * INCH }).ok).toBe(false);
  });

  test('side lengths of a free shape can be typed', () => {
    const d = run(one(), { type: 'toFree', id }, { type: 'setSideLength', id, side: 0, value: 100 * INCH });
    expect(d.tops[0]!.points![1]).toEqual({ x: 100 * INCH, y: 0 });
    expect(apply(one(), { type: 'setSideLength', id, side: 0, value: 100 * INCH }).ok).toBe(false);
  });

  test('warnings', () => {
    const text = (d: Design) => warnings(d).map((w) => w.text).join(' ');
    let d = run(one(), { type: 'addCutout', id, cutout: sink });
    expect(text(d)).toBe('');
    d = run(d, { type: 'setCutout', id, item: d.tops[0]!.cutouts[0]!.id, change: { setback: INCH } });
    expect(text(d)).toContain('less than 2" of stone');
    const two = run(one(), { type: 'setDim', id, dim: 'length', value: 120 * INCH }, { type: 'addCutout', id, cutout: sink }, { type: 'addCutout', id, cutout: sink });
    const [a, b] = two.tops[0]!.cutouts;
    expect(Math.abs(a!.along - b!.along)).toBeGreaterThanOrEqual(36 * INCH);
    expect(text(two)).toBe('');
    expect(text(run(two, { type: 'setCutout', id, item: b!.id, change: { along: a!.along - 31 * INCH } }))).toContain('of stone between');
    d = run(d, { type: 'addSeam', id, side: 0 });
    expect(text(d)).toContain('less than 3" from large single sink');
    d = run(d, { type: 'setEdge', id, side: 2, edge: { overhang: 12 * INCH } });
    expect(text(d)).toContain('needs support');
    d = run(one(), { type: 'setDim', id, dim: 'length', value: 140 * INCH });
    expect(text(d)).toContain('Add a seam');
    expect(text(run(d, { type: 'addSeam', id }))).toBe('');
  });

  test('a stage 2 file opens without gaining a backsplash', () => {
    const d = one();
    const old = { ...d, tops: d.tops.map(({ angles, radii, cutouts, seams, edges, ...t }) => ({ ...t, edges: edges.map(({ splash, ...e }) => e) })) };
    const now = decode(zipSync({ 'design.json': strToU8(JSON.stringify({ format: 'ctop', version: 2, design: old })) }));
    expect(now.tops[0]!.edges.every((e) => e.splash === 0)).toBe(true);
    expect(now.tops[0]!.cutouts).toEqual([]);
  });
});
