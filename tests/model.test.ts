import { describe, expect, test } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { INCH, MM } from '../src/geometry/units';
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
    expect(() => decode(zip({ format: 'ctop', version: 2, design: {} }))).toThrow(/newer version/);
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
    expect(() => decode(zip({ format: 'ctop', version: 1, design: d }))).toThrow(FileError);
  });
});
