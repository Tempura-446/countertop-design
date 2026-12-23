import { buildsFor, layers, profilesFor, TWO_CM, type Edge } from '../geometry/edges';
import { bounds, worldOutline, type Rotation, type Shape } from '../geometry/outline';
import { INCH, type Unit } from '../geometry/units';
import { checkMaterial, checkTop, hasMaterial, makeTop, MAX_PHOTOS, MAX_TOPS, type Design, type PhotoMaterial, type Top } from './design';

export type Command =
  | { type: 'add'; shape: Shape }
  | { type: 'delete' | 'duplicate' | 'rotate' | 'mirror'; id: number }
  | { type: 'move'; id: number; x: number; y: number }
  | { type: 'rename'; id: number; name: string }
  | { type: 'setDim'; id: number; dim: string; value: number }
  | { type: 'setThickness'; id: number; thickness: number }
  | { type: 'setEdge'; id: number; side: number; edge: Partial<Edge> }
  | { type: 'setTop'; id: number; change: Partial<Pick<Top, 'height' | 'cabinets' | 'material' | 'finish' | 'grain'>> }
  | { type: 'materialToAll'; id: number }
  | { type: 'addMaterial'; name: string; width: number; height: number; photo: Uint8Array }
  | { type: 'setMaterial'; key: string; name?: string; width?: number }
  | { type: 'removeMaterial'; key: string }
  | { type: 'edgeToAll'; id: number; side: number }
  | { type: 'setUnit'; unit: Unit };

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
  return { ok: true, design: { ...design, tops: tops.map((t) => (t === top ? changed : t)) } };
}
