import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Cutout, Seam } from '../geometry/cutouts';
import { DEFAULT_OVERHANG, type Edge } from '../geometry/edges';
import { SHAPES, type Shape } from '../geometry/outline';
import { checkMaterial, checkTop, DEFAULT_HEIGHT, hasMaterial, MAX_PHOTOS, MAX_TOPS, type Design, type PhotoMaterial, type Top } from './design';

/** 1: tops and edges. 2: materials, finish, height and overhang. 3: cutouts, seams, corners and backsplash. */
const VERSION = 3;
const ENTRY = 'design.json';
const MAX_JSON = 20_000_000;
const MAX_PHOTO = 20_000_000;
const photoName = (key: string) => `photos/${key}.jpg`;

/** The message is written for the person opening the file. */
export class FileError extends Error {}

export function encode(design: Design): Uint8Array {
  const materials = design.materials.map(({ photo: _, ...m }) => m);
  return zipSync({
    [ENTRY]: strToU8(JSON.stringify({ format: 'ctop', version: VERSION, design: { ...design, materials } })),
    // photos are already compressed
    ...Object.fromEntries(design.materials.map((m) => [photoName(m.key), [m.photo, { level: 0 }] as const])),
  } as Parameters<typeof zipSync>[0]);
}

export function decode(bytes: Uint8Array): Design {
  const damaged = new FileError('This file is damaged or is not a countertop design.');
  let data: unknown;
  let files: Record<string, Uint8Array>;
  try {
    let photos = 0;
    files = unzipSync(bytes, {
      filter: (f) => (f.name === ENTRY && f.originalSize <= MAX_JSON)
        || (/^photos\/photo-\d+\.jpg$/.test(f.name) && f.originalSize <= MAX_PHOTO && ++photos <= MAX_PHOTOS),
    });
    const entry = files[ENTRY];
    if (!entry) throw damaged;
    data = JSON.parse(strFromU8(entry));
  } catch {
    throw damaged;
  }
  if (!isObject(data) || data.format !== 'ctop' || typeof data.version !== 'number') throw damaged;
  if (data.version > VERSION) throw new FileError('This design was made with a newer version of the program. Update to open it.');
  const design = readDesign(upgrade(data.design, data.version), files);
  if (!design) throw damaged;
  return design;
}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

/** Fills in what older files did not have yet. */
function upgrade(v: unknown, version: number): unknown {
  if (version < 2) v = fillIn(v, { height: DEFAULT_HEIGHT, cabinets: true, material: 'white', finish: 'polished', grain: 0 }, { overhang: DEFAULT_OVERHANG }, { materials: [] });
  // no backsplash appears on a design that was drawn without one
  if (version < 3) v = fillIn(v, { angles: {}, cutouts: [], seams: [] }, { splash: 0 }, {});
  return v;
}

function fillIn(v: unknown, top: Obj, edge: Obj, design: Obj): unknown {
  if (!isObject(v) || !Array.isArray(v.tops)) return v;
  const tops = v.tops.map((t: unknown) => !isObject(t) || !Array.isArray(t.edges) ? t : {
    radii: t.edges.map(() => 0), ...t, ...top, edges: t.edges.map((e: unknown) => (isObject(e) ? { ...e, ...edge } : e)),
  });
  return { ...v, tops, ...design };
}

/** Copies only known fields, so nothing unexpected enters the program. */
function readDesign(v: unknown, files: Record<string, Uint8Array>): Design | null {
  if (!isObject(v) || (v.unit !== 'in' && v.unit !== 'mm') || !isInt(v.nextId)) return null;
  if (!Array.isArray(v.tops) || v.tops.length > MAX_TOPS) return null;
  const tops = v.tops.map(readTop);
  if (!tops.every((t) => t !== null)) return null;
  if (!Array.isArray(v.materials) || v.materials.length > MAX_PHOTOS) return null;
  const materials = v.materials.map((m: unknown): PhotoMaterial | null => {
    if (!isObject(m) || typeof m.key !== 'string' || typeof m.name !== 'string') return null;
    const photo = files[photoName(m.key)];
    if (!photo) return null;
    const material = { key: m.key, name: m.name.slice(0, 40), width: m.width as number, height: m.height as number, photo };
    return checkMaterial(material) === null ? material : null;
  });
  if (!materials.every((m) => m !== null)) return null;
  const keys = materials.map((m) => Number(m.key.slice('photo-'.length)));
  if (new Set(keys).size !== keys.length || keys.some((k) => !(k < (v.nextId as number)))) return null;
  if (tops.some((t) => !hasMaterial(materials, t.material))) return null;
  const ids = tops.map((t) => t.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => id >= (v.nextId as number))) return null;
  return { unit: v.unit, nextId: v.nextId, tops, materials };
}

function readTop(v: unknown): Top | null {
  if (!isObject(v) || !isObject(v.dims) || !Array.isArray(v.edges)) return null;
  if (typeof v.shape !== 'string' || !Object.hasOwn(SHAPES, v.shape)) return null;
  if (!isInt(v.id) || !isInt(v.x) || !isInt(v.y) || !isInt(v.thickness)) return null;
  if (typeof v.cabinets !== 'boolean' || typeof v.material !== 'string') return null;
  if (typeof v.name !== 'string' || typeof v.mirrored !== 'boolean') return null;
  if (v.rotation !== 0 && v.rotation !== 90 && v.rotation !== 180 && v.rotation !== 270) return null;
  const edges: Edge[] = [];
  for (const e of v.edges as unknown[]) {
    if (!isObject(e) || (e.kind !== 'finished' && e.kind !== 'wall' && e.kind !== 'appliance')) return null;
    edges.push({ kind: e.kind, build: e.build as Edge['build'], profile: e.profile as Edge['profile'], apron: e.apron as number, overhang: e.overhang as number, splash: e.splash as number });
  }
  if (!isObject(v.angles) || !Array.isArray(v.radii) || !Array.isArray(v.cutouts) || !Array.isArray(v.seams)) return null;
  const cutouts = v.cutouts.map(readCutout);
  const seams = v.seams.map((s: unknown): Seam | null =>
    isObject(s) && isInt(s.id) && isInt(s.side) && isInt(s.along) ? { id: s.id, side: s.side, along: s.along } : null);
  if (!cutouts.every((c) => c !== null) || !seams.every((s) => s !== null)) return null;
  const items = [...cutouts, ...seams].map((i) => i.id);
  if (new Set(items).size !== items.length) return null;
  let points: { x: number; y: number }[] | undefined;
  if (v.shape === 'free') {
    if (!Array.isArray(v.points)) return null;
    points = v.points.map((p: unknown) => (isObject(p) ? { x: p.x as number, y: p.y as number } : { x: NaN, y: NaN }));
  }
  const angles = v.angles;
  const dims = v.dims;
  const top: Top = {
    id: v.id, name: v.name.slice(0, 40), shape: v.shape as Shape,
    dims: Object.fromEntries(Object.keys(SHAPES[v.shape as Shape].dims).map((k) => [k, dims[k] as number])),
    angles: Object.fromEntries(Object.keys(SHAPES[v.shape as Shape].angles).filter((k) => k in angles).map((k) => [k, angles[k] as number])),
    ...(points && { points }),
    radii: v.radii as number[], cutouts, seams,
    rotation: v.rotation, mirrored: v.mirrored, x: v.x, y: v.y, thickness: v.thickness, edges,
    height: v.height as number, cabinets: v.cabinets, material: v.material, finish: v.finish as Top['finish'], grain: v.grain as Top['grain'],
  };
  return checkTop(top) === null ? top : null;
}

function readCutout(v: unknown): Cutout | null {
  if (!isObject(v) || !isInt(v.id) || !isInt(v.side) || !isInt(v.along) || !isInt(v.setback)) return null;
  if (!isInt(v.width) || !isInt(v.depth) || !isInt(v.radius) || typeof v.oval !== 'boolean' || typeof v.template !== 'boolean') return null;
  if (typeof v.kind !== 'string' || typeof v.name !== 'string' || typeof v.model !== 'string') return null;
  return {
    id: v.id, kind: v.kind as Cutout['kind'], name: v.name.slice(0, 60), model: v.model.slice(0, 80), side: v.side, along: v.along,
    setback: v.setback, width: v.width, depth: v.depth, radius: v.radius, oval: v.oval, template: v.template,
  };
}
