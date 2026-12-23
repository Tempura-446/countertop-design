import { useSyncExternalStore } from 'react';
import { CUTOUT_KINDS } from '../geometry/cutouts';
import type { NewCutout } from '../model/commands';

/** The person's own sink and cooktop sizes, kept on this computer for every design. */
const KEY = 'own-cutouts';

function load(): NewCutout[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(isCutout) : [];
  } catch {
    return [];
  }
}

function isCutout(v: Partial<NewCutout> | null): v is NewCutout {
  return typeof v === 'object' && v !== null && typeof v.kind === 'string' && Object.hasOwn(CUTOUT_KINDS, v.kind) && typeof v.name === 'string'
    && typeof v.oval === 'boolean' && (v.model === undefined || typeof v.model === 'string')
    && [v.width, v.depth, v.radius, v.setback ?? 0].every((n) => Number.isSafeInteger(n));
}

let own = load();
const listeners = new Set<() => void>();
export const useOwn = (): NewCutout[] => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => own);

/** Returns false when this computer would not keep them. */
function store(list: NewCutout[]): boolean {
  own = list;
  listeners.forEach((l) => l());
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** One size per name; keeping it again replaces it. */
export const keepOwn = (c: NewCutout): boolean => store([...own.filter((o) => o.name !== c.name), c]);
export const forgetOwn = (name: string): boolean => store(own.filter((o) => o.name !== name));
