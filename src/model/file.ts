import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Edge } from '../geometry/edges';
import { SHAPES, type Shape } from '../geometry/outline';
import { checkTop, MAX_TOPS, type Design, type Top } from './design';

const VERSION = 1;
const ENTRY = 'design.json';
const MAX_JSON = 20_000_000;

/** The message is written for the person opening the file. */
export class FileError extends Error {}

export function encode(design: Design): Uint8Array {
  return zipSync({ [ENTRY]: strToU8(JSON.stringify({ format: 'ctop', version: VERSION, design })) });
}

export function decode(bytes: Uint8Array): Design {
  const damaged = new FileError('This file is damaged or is not a countertop design.');
  let data: unknown;
  try {
    const entry = unzipSync(bytes, { filter: (f) => f.name === ENTRY && f.originalSize <= MAX_JSON })[ENTRY];
    if (!entry) throw damaged;
    data = JSON.parse(strFromU8(entry));
  } catch {
    throw damaged;
  }
  if (!isObject(data) || data.format !== 'ctop' || typeof data.version !== 'number') throw damaged;
  if (data.version > VERSION) throw new FileError('This design was made with a newer version of the program. Update to open it.');
  const design = readDesign(data.design);
  if (!design) throw damaged;
  return design;
}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

/** Copies only known fields, so nothing unexpected enters the program. */
function readDesign(v: unknown): Design | null {
  if (!isObject(v) || (v.unit !== 'in' && v.unit !== 'mm') || !isInt(v.nextId)) return null;
  if (!Array.isArray(v.tops) || v.tops.length > MAX_TOPS) return null;
  const tops = v.tops.map(readTop);
  if (!tops.every((t) => t !== null)) return null;
  const ids = tops.map((t) => t.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => id >= (v.nextId as number))) return null;
  return { unit: v.unit, nextId: v.nextId, tops };
}

function readTop(v: unknown): Top | null {
  if (!isObject(v) || !isObject(v.dims) || !Array.isArray(v.edges)) return null;
  if (typeof v.shape !== 'string' || !Object.hasOwn(SHAPES, v.shape)) return null;
  if (!isInt(v.id) || !isInt(v.x) || !isInt(v.y) || !isInt(v.thickness)) return null;
  if (typeof v.name !== 'string' || typeof v.mirrored !== 'boolean') return null;
  if (v.rotation !== 0 && v.rotation !== 90 && v.rotation !== 180 && v.rotation !== 270) return null;
  const edges: Edge[] = [];
  for (const e of v.edges as unknown[]) {
    if (!isObject(e) || (e.kind !== 'finished' && e.kind !== 'wall' && e.kind !== 'appliance')) return null;
    edges.push({ kind: e.kind, build: e.build as Edge['build'], profile: e.profile as Edge['profile'], apron: e.apron as number });
  }
  const dims = v.dims;
  const top: Top = {
    id: v.id, name: v.name.slice(0, 40), shape: v.shape as Shape,
    dims: Object.fromEntries(Object.keys(SHAPES[v.shape as Shape].dims).map((k) => [k, dims[k] as number])),
    rotation: v.rotation, mirrored: v.mirrored, x: v.x, y: v.y, thickness: v.thickness, edges,
  };
  return checkTop(top) === null ? top : null;
}
