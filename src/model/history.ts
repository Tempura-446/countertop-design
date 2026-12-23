import type { Design } from './design';

export interface History {
  past: Design[];
  present: Design;
  future: Design[];
}

const LIMIT = 500;

export const start = (present: Design): History => ({ past: [], present, future: [] });

export const push = (h: History, present: Design): History => ({
  past: [...h.past, h.present].slice(-LIMIT), present, future: [],
});

export function undo(h: History): History {
  const present = h.past.at(-1);
  return present ? { past: h.past.slice(0, -1), present, future: [h.present, ...h.future] } : h;
}

export function redo(h: History): History {
  const [present, ...future] = h.future;
  return present ? { past: [...h.past, h.present], present, future } : h;
}
