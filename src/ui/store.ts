import { useSyncExternalStore } from 'react';
import type { AppCommand, DesktopApi } from '../desktop/api';
import { apply, type Command } from '../model/commands';
import { emptyDesign, type Design, type Top } from '../model/design';
import { decode, encode, FileError } from '../model/file';
import { push, redo, start, undo, type History } from '../model/history';

declare global {
  interface Window {
    desktop: DesktopApi;
  }
}

export interface State {
  history: History;
  /** The design as last saved or opened, to know whether anything changed. */
  saved: Design;
  fileName: string | null;
  topId: number | null;
  side: number | null;
  /** The selected cutout or seam. */
  item: number | null;
  message: string | null;
  /** A design left over from a crash, waiting for an answer. */
  recovery: Design | null;
  /** Goes up whenever the plan should zoom to show everything. */
  fit: number;
  view: View;
}

export type View = 'plan' | 'both' | '3d';

const blank = emptyDesign();
let state: State = {
  history: start(blank), saved: blank, fileName: null, topId: null, side: null, item: null, message: null, recovery: null, fit: 0, view: 'plan',
};
const listeners = new Set<() => void>();
const RECOVERY_DELAY = 1500;
let recoveryTimer: ReturnType<typeof setTimeout> | undefined;

function set(change: Partial<State>): void {
  const before = state;
  state = { ...state, ...change };
  const top = selectedTop(state);
  if (!top) state = { ...state, topId: null, side: null, item: null };
  else {
    if (state.side !== null && !top.edges[state.side]) state = { ...state, side: null };
    if (state.item !== null && ![...top.cutouts, ...top.seams].some((i) => i.id === state.item)) state = { ...state, item: null };
  }
  if (before.history.present !== state.history.present || before.saved !== state.saved) designChanged();
  listeners.forEach((l) => l());
}

export const useStore = (): State =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);

export const isDirty = (s: State = state): boolean => s.history.present !== s.saved;
export const selectedTop = (s: State = state): Top | null => s.history.present.tops.find((t) => t.id === s.topId) ?? null;

function designChanged(): void {
  const dirty = isDirty();
  void window.desktop.setDirty(dirty);
  document.title = `${dirty ? '• ' : ''}${state.fileName ?? 'Untitled'} - Countertop Design`;
  clearTimeout(recoveryTimer);
  // An unanswered recovery offer is still the only copy of that work.
  if (state.recovery) return;
  if (!dirty) void window.desktop.clearRecovery();
  else {
    recoveryTimer = setTimeout(() => {
      window.desktop.writeRecovery(encode(state.history.present)).catch(() => {
        set({ message: 'The recovery copy could not be written. Save your design to be safe.' });
      });
    }, RECOVERY_DELAY);
  }
}

/** Photos never change once added, so their bytes are left out. */
const fingerprint = (d: Design) => JSON.stringify(d, (key, value) => (key === 'photo' ? undefined : value));

/** Runs a change. Returns what was wrong, or null. */
export function run(command: Command): string | null {
  const r = apply(state.history.present, command);
  if (!r.ok) return r.error;
  const added = command.type === 'add' || command.type === 'duplicate';
  const placed = command.type === 'addCutout' || command.type === 'addSeam';
  const item = state.history.present.nextId;
  const renumbered = command.type === 'addPoint' || command.type === 'removePoint';
  if (fingerprint(r.design) === fingerprint(state.history.present)) return null;
  set({
    history: push(state.history, r.design),
    message: null,
    ...(added && { topId: r.design.tops.at(-1)!.id, side: null, item: null, fit: state.fit + 1 }),
    ...(placed && { topId: command.id, side: null, item }),
    ...(renumbered && { side: null }),
  });
  return null;
}

/** For actions with no field to show an error beside. */
export function runOrTell(command: Command): void {
  const error = run(command);
  if (error) set({ message: error });
}

export const select = (topId: number | null, side: number | null = null, item: number | null = null): void => set({ topId, side, item });
export const show = (view: View): void => set({ view });
export const tell = (message: string | null): void => set({ message });

/** Leaving a field commits it, so nothing half-typed is missed. */
export function commitTyping(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function load(design: Design, fileName: string | null, saved: Design): void {
  set({ history: start(design), saved, fileName, topId: null, side: null, item: null, message: null, fit: state.fit + 1 });
}

async function save(saveAs: boolean): Promise<boolean> {
  const design = state.history.present;
  const r = await window.desktop.save(encode(design), saveAs);
  if (r.status === 'failed') set({ message: `Not saved. ${r.message}` });
  if (r.status !== 'saved') return false;
  set({ fileName: r.name, saved: design, message: null });
  return true;
}

/** True when it is fine to replace the open design. */
async function mayReplace(): Promise<boolean> {
  if (!isDirty()) return true;
  const answer = await window.desktop.askUnsaved();
  return answer === 'discard' || (answer === 'save' && (await save(false)));
}

async function open(): Promise<void> {
  if (!(await mayReplace())) return;
  const r = await window.desktop.open();
  if (r.status === 'failed') set({ message: `Could not open the file. ${r.message}` });
  if (r.status !== 'read') return;
  try {
    const design = decode(new Uint8Array(r.bytes));
    await window.desktop.adoptOpened();
    load(design, r.name, design);
  } catch (e) {
    if (!(e instanceof FileError)) throw e;
    set({ message: `${r.name}: ${e.message}` });
  }
}

let busy = false;

export async function runApp(command: AppCommand): Promise<void> {
  commitTyping();
  const id = state.topId;
  switch (command) {
    case 'undo':
      return set({ history: undo(state.history), message: null });
    case 'redo':
      return set({ history: redo(state.history), message: null });
    case 'fit':
      return set({ fit: state.fit + 1 });
    case 'duplicate':
    case 'delete':
    case 'rotate':
    case 'mirror':
      if (id === null) return;
      // with a sink or seam selected, Delete means that and never the whole top
      if (command === 'delete' && state.item !== null) runOrTell({ type: 'removeItem', id, item: state.item });
      else runOrTell({ type: command, id });
      return;
  }
  if (busy) return;
  busy = true;
  try {
    if (command === 'save') await save(false);
    if (command === 'saveAs') await save(true);
    if (command === 'open') await open();
    if (command === 'new' && (await mayReplace())) {
      await window.desktop.forgetFile();
      const design = { ...emptyDesign(), unit: state.history.present.unit };
      load(design, null, design);
    }
    if (command === 'saveAndClose' && (await save(false))) await window.desktop.close();
  } finally {
    busy = false;
  }
}

export async function startUp(): Promise<void> {
  window.desktop.onCommand((c) => void runApp(c));
  const bytes = await window.desktop.readRecovery();
  if (!bytes) return;
  try {
    set({ recovery: decode(new Uint8Array(bytes)) });
  } catch {
    set({ message: 'A recovery copy was found, but it could not be read.' });
  }
}

export function answerRecovery(restore: boolean): void {
  const found = state.recovery;
  set({ recovery: null });
  if (restore && found) {
    void window.desktop.forgetFile();
    // Unsaved until the person saves it.
    load(found, null, emptyDesign());
  } else designChanged();
}
