import { CUTOUT_KINDS, cutoutRing, isRound, type Cutout } from '../geometry/cutouts';
import { buildsFor, layers, profilesFor, TWO_CM, type Edge } from '../geometry/edges';
import { bounds, frameOf, lengthsOf, outlineOf, ringGap, toPlan, worldOutline, type Rotation } from '../geometry/outline';
import { INCH, type Unit } from '../geometry/units';
import { checkMaterial, checkTop, hasMaterial, makeTop, MAX_PHOTOS, MAX_TOPS, type Design, type PhotoMaterial, type StartShape, type Top } from './design';

export type Command =
  | { type: 'add'; shape: StartShape }
  | { type: 'delete' | 'duplicate' | 'rotate' | 'mirror'; id: number }
  | { type: 'move'; id: number; x: number; y: number }
  | { type: 'rename'; id: number; name: string }
  | { type: 'setDim'; id: number; dim: string; value: number }
  | { type: 'setThickness'; id: number; thickness: number }
  | { type: 'setEdge'; id: number; side: number; edge: Partial<Edge> }
  | { type: 'setAngle'; id: number; angle: string; value: number }
  | { type: 'setRadius'; id: number; corner: number; value: number }
  | { type: 'addCutout'; id: number; cutout: NewCutout; side?: number }
  | { type: 'setCutout'; id: number; item: number; change: Partial<Omit<Cutout, 'id' | 'kind'>> }
  | { type: 'addSeam'; id: number; side?: number }
  | { type: 'setSeam'; id: number; item: number; along: number }
  | { type: 'removeItem'; id: number; item: number }
  | { type: 'toFree'; id: number }
  | { type: 'movePoint'; id: number; point: number; x: number; y: number }
  | { type: 'addPoint'; id: number; side: number }
  | { type: 'removePoint'; id: number; point: number }
  | { type: 'setSideLength'; id: number; side: number; value: number }
  | { type: 'setTop'; id: number; change: Partial<Pick<Top, 'height' | 'cabinets' | 'material' | 'finish' | 'grain'>> }
  | { type: 'materialToAll'; id: number }
  | { type: 'addMaterial'; name: string; width: number; height: number; photo: Uint8Array }
  | { type: 'setMaterial'; key: string; name?: string; width?: number }
  | { type: 'removeMaterial'; key: string }
  | { type: 'edgeToAll'; id: number; side: number }
  | { type: 'setUnit'; unit: Unit };

/** A cutout from the catalog, before it has a place. */
export type NewCutout = Pick<Cutout, 'kind' | 'name' | 'width' | 'depth' | 'radius' | 'oval'> & { setback?: number; model?: string };

export type Result = { ok: true; design: Design } | { ok: false; error: string };

/** Room for the sizes drawn between two tops. */
const GAP = 36 * INCH;
const MAX_POSITION = 100_000 * INCH;

function nextName(tops: Top[]): string {
  const used = new Set(tops.map((t) => t.name));
  for (let i = 0; ; i++) {
    const letter = String.fromCharCode(65 + (i % 26));
    const name = i < 26 ? letter : `${letter}${Math.floor(i / 26) + 1}`;
    if (!used.has(name)) return name;
  }
}

/** Clear space to the right of everything already drawn. */
function freeSpot(tops: Top[]): { x: number; y: number } {
  if (tops.length === 0) return { x: 0, y: 0 };
  const all = bounds(tops.flatMap(worldOutline));
  return { x: all.x + all.w + GAP, y: all.y };
}

/** Turns or flips around the middle, so the top stays where it is. */
function around(top: Top, change: Partial<Top>): Top {
  const before = bounds(worldOutline(top));
  const after = bounds(worldOutline({ ...top, ...change }));
  return {
    ...top, ...change,
    x: before.x + Math.trunc((before.w - after.w) / 2),
    y: before.y + Math.trunc((before.h - after.h) / 2),
  };
}

function withThickness(top: Top, thickness: number): Top {
  if (thickness === top.thickness) return top;
  const edges = top.edges.map((e): Edge => {
    let build = e.build;
    if (thickness === TWO_CM) {
      if (e.kind === 'finished' && build === 'single') build = 'laminated2';
    } else if (layers(build) > 1) build = 'single';
    return fitProfile({ ...e, build }, thickness);
  });
  return { ...top, thickness, edges };
}

const fitProfile = (e: Edge, thickness: number): Edge =>
  profilesFor(e.build, thickness).includes(e.profile) ? e : { ...e, profile: 'eased' };

function withEdge(top: Top, side: number, change: Partial<Edge>): Top {
  const edges = top.edges.map((old, i) => {
    if (i !== side) return old;
    let e: Edge = { ...old, ...change };
    // a side newly exposed on a 2 cm top follows the usual laminated edge
    if (change.kind === 'finished' && old.kind !== 'finished' && e.build === 'single' && top.thickness === TWO_CM) {
      e = { ...e, build: 'laminated2' };
    }
    return change.build && !change.profile && buildsFor(top.thickness).includes(e.build) ? fitProfile(e, top.thickness) : e;
  });
  return { ...top, edges };
}

function applyMaterial(design: Design, c: Extract<Command, { type: 'addMaterial' | 'setMaterial' | 'removeMaterial' }>): Result {
  const { materials } = design;
  if (c.type === 'addMaterial') {
    if (materials.length >= MAX_PHOTOS) return { ok: false, error: `A design can hold up to ${MAX_PHOTOS} photos.` };
    const { width, height, photo } = c;
    const m = { key: `photo-${design.nextId}`, name: c.name.trim().slice(0, 40), width, height, photo };
    const error = checkMaterial(m);
    return error ? { ok: false, error } : { ok: true, design: { ...design, nextId: design.nextId + 1, materials: [...materials, m] } };
  }
  const old = materials.find((m) => m.key === c.key);
  if (!old) return { ok: false, error: 'That material is no longer in the design.' };
  if (c.type === 'removeMaterial') {
    const user = design.tops.find((t) => t.material === c.key);
    if (user) return { ok: false, error: `Top ${user.name} still uses ${old.name}. Give it another material first.` };
    return { ok: true, design: { ...design, materials: materials.filter((m) => m !== old) } };
  }
  const changed: PhotoMaterial = { ...old, name: (c.name ?? old.name).trim().slice(0, 40) };
  if (c.width !== undefined) {
    // the photo keeps its shape
    changed.height = Math.round((old.height * c.width) / old.width);
    changed.width = c.width;
  }
  const error = checkMaterial(changed);
  return error ? { ok: false, error } : { ok: true, design: { ...design, materials: materials.map((m) => (m === old ? changed : m)) } };
}

/** Keeps the rest of the top still on the plan while one part of it changes. */
function still(top: Top, changed: Top): Top {
  const o = { x: 0, y: 0 };
  const before = toPlan(top)(o);
  const after = toPlan(changed)(o);
  return { ...changed, x: Math.round(changed.x + before.x - after.x), y: Math.round(changed.y + before.y - after.y) };
}

/** Sinks and seams do not go on the short end of a top just because that end is selected. */
const WORK_LENGTH = 40 * INCH;

/** The chosen side if there is room to work on it, otherwise the longest finished one, favouring the front. */
function workSide(top: Top, wanted?: number, finished = true): number {
  const lengths = lengthsOf(outlineOf(top));
  if (wanted !== undefined && (!finished || top.edges[wanted]?.kind === 'finished') && lengths[wanted]! >= Math.min(WORK_LENGTH, Math.max(...lengths))) return wanted;
  let best = -1;
  top.edges.forEach((e, i) => {
    if (e.kind === 'finished' && (best < 0 || lengths[i]! >= lengths[best]! - 1)) best = i;
  });
  return best < 0 ? 0 : best;
}

const FAUCET_GAP = 2.25 * INCH;
/** Space left between a new sink or cooktop and the ones already there. */
const CLEAR = 6 * INCH;

/** Puts a new cutout in the middle of a side, or as close to it as there is room. */
function placeCutout(top: Top, id: number, make: NewCutout, wanted?: number): Top | string {
  const side = workSide(top, wanted);
  const { length } = frameOf(outlineOf(top), side);
  const sink = make.kind !== 'faucet' ? undefined
    : [...top.cutouts].reverse().find((c) => (wanted === undefined || c.side === side) && (c.kind === 'undermount' || c.kind === 'dropin' || c.kind === 'farmhouse'));
  const cutout: Cutout = {
    ...make, id, model: make.model ?? '', template: false, side: sink?.side ?? side,
    along: sink?.along ?? Math.round(length / 2),
    setback: sink ? (sink.kind === 'farmhouse' ? 0 : sink.setback) + sink.depth + FAUCET_GAP : make.setback ?? (isRound(make as Cutout) ? 3 * INCH : 0),
  };
  const start = cutout.along;
  let first = '';
  // clear of the others if possible, and if not, wherever it fits
  for (const clear of [CLEAR, 0]) for (let step = 0; step * INCH <= length / 2; step++) {
    for (const along of step ? [start + step * INCH, start - step * INCH] : [start]) {
      const near = (o: Cutout) => !isRound(o) && ringGap(cutoutRing(top, o), cutoutRing(top, { ...cutout, along })) < clear;
      if (clear > 0 && !isRound(cutout) && top.cutouts.some(near)) continue;
      const changed = { ...top, cutouts: [...top.cutouts, { ...cutout, along }] };
      const error = checkTop(changed);
      if (!error) return changed;
      first ||= error;
    }
  }
  return `There is no room for it there. ${first}`;
}

const shiftItems = <T extends { side: number; along: number }>(items: T[], move: (item: T) => T): T[] => items.map(move);

function splitSide(top: Top, side: number): Top {
  const p = top.points!;
  const f = frameOf(p, side);
  const half = f.length / 2;
  const mid = { x: Math.round(f.start.x + f.along.x * half), y: Math.round(f.start.y + f.along.y * half) };
  // items are measured from the end of their side, which now belongs to the second half
  const move = <T extends { side: number; along: number }>(i: T): T => {
    if (i.side > side) return { ...i, side: i.side + 1 };
    if (i.side < side) return i;
    return i.along <= half ? { ...i, side: side + 1 } : { ...i, along: Math.round(i.along - half) };
  };
  return {
    ...top, points: p.toSpliced(side + 1, 0, mid), edges: top.edges.toSpliced(side + 1, 0, top.edges[side]!),
    radii: top.radii.toSpliced(side + 1, 0, 0), cutouts: shiftItems(top.cutouts, move), seams: shiftItems(top.seams, move),
  };
}

function mergeAt(top: Top, point: number): Top | string {
  const n = top.points!.length;
  const joined = [point, (point + n - 1) % n];
  if ([...top.cutouts, ...top.seams].some((i) => joined.includes(i.side))) return 'Remove the cutouts and seams on the sides beside this corner first.';
  const move = <T extends { side: number }>(i: T): T => (i.side > point ? { ...i, side: i.side - 1 } : i);
  return {
    ...top, points: top.points!.toSpliced(point, 1), edges: top.edges.toSpliced(point, 1), radii: top.radii.toSpliced(point, 1),
    cutouts: top.cutouts.map(move), seams: top.seams.map(move),
  };
}

const NOT_FREE = 'Turn this top into a free shape first.';

export function apply(design: Design, c: Command): Result {
  if (c.type === 'setUnit') return { ok: true, design: { ...design, unit: c.unit } };
  if (c.type === 'addMaterial' || c.type === 'setMaterial' || c.type === 'removeMaterial') return applyMaterial(design, c);
  const { tops, nextId } = design;

  const append = (top: Top): Result =>
    tops.length >= MAX_TOPS
      ? { ok: false, error: `A design can hold up to ${MAX_TOPS} tops.` }
      : { ok: true, design: { ...design, nextId: nextId + 1, tops: [...tops, top] } };

  if (c.type === 'add') {
    const at = freeSpot(tops);
    const last = tops.at(-1);
    const top = makeTop(c.shape, nextId, nextName(tops), at.x, at.y);
    return append(last ? { ...top, material: last.material, finish: last.finish } : top);
  }

  const top = tops.find((t) => t.id === c.id);
  if (!top) return { ok: false, error: 'That top is no longer in the design.' };
  if (c.type === 'delete') return { ok: true, design: { ...design, tops: tops.filter((t) => t !== top) } };
  if (c.type === 'duplicate') return append({ ...top, id: nextId, name: nextName(tops), ...freeSpot(tops) });

  if (c.type === 'materialToAll') {
    const { material, finish } = top;
    return { ok: true, design: { ...design, tops: tops.map((t) => ({ ...t, material, finish })) } };
  }

  let changed: Top;
  let used = 0;
  switch (c.type) {
    case 'move': {
      const x = Math.round(c.x);
      const y = Math.round(c.y);
      if (!(Math.abs(x) <= MAX_POSITION && Math.abs(y) <= MAX_POSITION)) return { ok: false, error: 'That is too far away.' };
      changed = { ...top, x, y };
      break;
    }
    case 'rename': {
      const name = c.name.trim().slice(0, 40);
      if (!name) return { ok: false, error: 'A top needs a name.' };
      if (tops.some((t) => t !== top && t.name === name)) return { ok: false, error: `Another top is already called ${name}.` };
      changed = { ...top, name };
      break;
    }
    case 'rotate':
      changed = around(top, { rotation: ((top.rotation + 90) % 360) as Rotation });
      break;
    case 'mirror':
      changed = around(top, { mirrored: !top.mirrored });
      break;
    case 'setDim':
      changed = { ...top, dims: { ...top.dims, [c.dim]: c.value } };
      break;
    case 'setAngle':
      changed = still(top, { ...top, angles: { ...top.angles, [c.angle]: Math.round(c.value * 100) / 100 } });
      break;
    case 'setRadius':
      changed = { ...top, radii: top.radii.map((r, i) => (i === c.corner ? c.value : r)) };
      break;
    case 'addCutout': {
      if (!Object.hasOwn(CUTOUT_KINDS, c.cutout.kind)) return { ok: false, error: 'That cutout is not known.' };
      const placed = placeCutout(top, nextId, c.cutout, c.side);
      if (typeof placed === 'string') return { ok: false, error: placed };
      changed = placed;
      used = 1;
      break;
    }
    case 'setCutout':
      changed = { ...top, cutouts: top.cutouts.map((o) => (o.id === c.item ? { ...o, ...c.change } : o)) };
      break;
    case 'addSeam': {
      const side = workSide(top, c.side, false);
      const along = Math.round(frameOf(outlineOf(top), side).length / 2);
      changed = { ...top, seams: [...top.seams, { id: nextId, side, along }] };
      used = 1;
      break;
    }
    case 'setSeam':
      changed = { ...top, seams: top.seams.map((s) => (s.id === c.item ? { ...s, along: c.along } : s)) };
      break;
    case 'removeItem':
      changed = { ...top, cutouts: top.cutouts.filter((o) => o.id !== c.item), seams: top.seams.filter((s) => s.id !== c.item) };
      break;
    case 'toFree': {
      if (top.shape === 'free') return { ok: true, design };
      const points = outlineOf(top).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
      changed = still(top, { ...top, shape: 'free', dims: {}, angles: {}, points });
      break;
    }
    case 'movePoint':
      if (!top.points) return { ok: false, error: NOT_FREE };
      changed = still(top, { ...top, points: top.points.map((p, i) => (i === c.point ? { x: Math.round(c.x), y: Math.round(c.y) } : p)) });
      break;
    case 'addPoint':
      if (!top.points?.[c.side]) return { ok: false, error: NOT_FREE };
      changed = still(top, splitSide(top, c.side));
      break;
    case 'removePoint': {
      if (!top.points?.[c.point]) return { ok: false, error: NOT_FREE };
      const merged = mergeAt(top, c.point);
      if (typeof merged === 'string') return { ok: false, error: merged };
      changed = still(top, merged);
      break;
    }
    case 'setSideLength': {
      if (!top.points?.[c.side]) return { ok: false, error: NOT_FREE };
      const f = frameOf(top.points, c.side);
      const end = (c.side + 1) % top.points.length;
      const to = { x: Math.round(f.start.x + f.along.x * c.value), y: Math.round(f.start.y + f.along.y * c.value) };
      changed = still(top, { ...top, points: top.points.map((p, i) => (i === end ? to : p)) });
      break;
    }
    case 'setTop':
      if (c.change.material !== undefined && !hasMaterial(design.materials, c.change.material)) {
        return { ok: false, error: 'That material is no longer in the design.' };
      }
      changed = { ...top, ...c.change };
      break;
    case 'setThickness':
      changed = withThickness(top, c.thickness);
      break;
    case 'setEdge':
      changed = withEdge(top, c.side, c.edge);
      break;
    case 'edgeToAll': {
      const from = top.edges[c.side];
      if (!from) return { ok: false, error: 'Choose a side first.' };
      changed = { ...top, edges: top.edges.map((e) => (e.kind === 'finished' ? { ...from, kind: 'finished' } : e)) };
      break;
    }
  }
  const error = checkTop(changed);
  if (error) return { ok: false, error };
  return { ok: true, design: { ...design, nextId: nextId + used, tops: tops.map((t) => (t === top ? changed : t)) } };
}
