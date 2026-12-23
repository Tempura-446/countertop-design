import { app, BrowserWindow, dialog, ipcMain, Menu, session, type MenuItemConstructorOptions } from 'electron';
import { readFile, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { AppCommand, OpenResult, SaveResult } from './api';
import { safeWrite } from './safeWrite';

const FILTERS = [{ name: 'Countertop design', extensions: ['ctop'] }];
const MAX_FILE = 200_000_000;

let win: BrowserWindow | null = null;
let currentPath: string | null = null;
let openedPath: string | null = null;
let dirty = false;

const recoveryPath = () => join(app.getPath('userData'), 'recovery.ctop');

/** One at a time, so a write still in progress cannot bring back a copy that was just cleared. */
let recoveryWork: Promise<unknown> = Promise.resolve();
function recovery(work: () => Promise<void>): Promise<void> {
  const next = recoveryWork.then(work);
  recoveryWork = next.catch(() => undefined);
  return next;
}
const clearRecovery = () => recovery(() => rm(recoveryPath(), { force: true }));

const send = (command: AppCommand) => win?.webContents.send('command', command);

function reason(e: unknown): string {
  const code = (e as NodeJS.ErrnoException).code;
  if (code === 'EACCES' || code === 'EPERM') return 'Windows did not allow it. The file may be read-only or open in another program.';
  if (code === 'EBUSY') return 'The file is open in another program.';
  if (code === 'ENOSPC') return 'The disk is full.';
  if (code === 'ENOENT') return 'The file or folder no longer exists.';
  return e instanceof Error ? e.message : String(e);
}

async function askUnsaved(): Promise<'save' | 'discard' | 'cancel'> {
  const { response } = await dialog.showMessageBox(win!, {
    type: 'warning',
    message: 'Save changes to this design?',
    detail: 'Changes since the last save will be lost if you don’t save them.',
    buttons: ['Save', 'Don’t save', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  return (['save', 'discard', 'cancel'] as const)[response] ?? 'cancel';
}

ipcMain.handle('open', async (): Promise<OpenResult> => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, { filters: FILTERS, properties: ['openFile'] });
  const path = filePaths[0];
  if (canceled || !path) return { status: 'cancelled' };
  try {
    if ((await stat(path)).size > MAX_FILE) return { status: 'failed', message: 'This file is too large to be a countertop design.' };
    const bytes = await readFile(path);
    openedPath = path;
    return { status: 'read', name: basename(path), bytes };
  } catch (e) {
    return { status: 'failed', message: reason(e) };
  }
});

ipcMain.handle('adoptOpened', () => {
  currentPath = openedPath;
});

ipcMain.handle('forgetFile', () => {
  currentPath = null;
});

ipcMain.handle('save', async (_event, bytes: Uint8Array, saveAs: boolean): Promise<SaveResult> => {
  let path = currentPath;
  if (!path || saveAs) {
    const chosen = await dialog.showSaveDialog(win!, { filters: FILTERS, defaultPath: path ?? 'Untitled.ctop' });
    if (chosen.canceled || !chosen.filePath) return { status: 'cancelled' };
    path = chosen.filePath;
  }
  try {
    await safeWrite(path, bytes);
    currentPath = path;
    return { status: 'saved', name: basename(path) };
  } catch (e) {
    return { status: 'failed', message: reason(e) };
  }
});

ipcMain.handle('savePicture', async (_event, png: Uint8Array): Promise<SaveResult> => {
  const name = currentPath ? basename(currentPath, '.ctop') : 'Countertop';
  const chosen = await dialog.showSaveDialog(win!, {
    filters: [{ name: 'PNG picture', extensions: ['png'] }],
    defaultPath: currentPath ? join(dirname(currentPath), `${name}.png`) : `${name}.png`,
  });
  if (chosen.canceled || !chosen.filePath) return { status: 'cancelled' };
  try {
    await safeWrite(chosen.filePath, png);
    return { status: 'saved', name: basename(chosen.filePath) };
  } catch (e) {
    return { status: 'failed', message: reason(e) };
  }
});

ipcMain.handle('setDirty', (_event, value: boolean) => {
  dirty = value;
});
ipcMain.handle('askUnsaved', askUnsaved);
ipcMain.handle('close', () => {
  dirty = false;
  void clearRecovery().finally(() => win?.close());
});
ipcMain.handle('readRecovery', () => readFile(recoveryPath()).catch(() => null));
ipcMain.handle('writeRecovery', (_event, bytes: Uint8Array) => recovery(() => safeWrite(recoveryPath(), bytes)));
ipcMain.handle('clearRecovery', clearRecovery);

function menu(): Menu {
  // The window handles the keys itself, so typing in a field is never hijacked. The menu only shows them.
  const item = (label: string, command: AppCommand, accelerator?: string): MenuItemConstructorOptions => ({
    label, accelerator, registerAccelerator: false, click: () => send(command),
  });
  return Menu.buildFromTemplate([
    {
      label: '&File',
      submenu: [
        item('&New', 'new', 'Ctrl+N'), item('&Open…', 'open', 'Ctrl+O'), { type: 'separator' },
        item('&Save', 'save', 'Ctrl+S'), item('Save &As…', 'saveAs', 'Ctrl+Shift+S'), { type: 'separator' },
        { label: 'E&xit', click: () => win?.close() },
      ],
    },
    {
      label: '&Edit',
      submenu: [
        item('&Undo', 'undo', 'Ctrl+Z'), item('&Redo', 'redo', 'Ctrl+Y'), { type: 'separator' },
        item('&Duplicate top', 'duplicate', 'Ctrl+D'), item('&Turn top', 'rotate', 'R'), item('&Mirror top', 'mirror', 'M'),
        item('De&lete top', 'delete', 'Delete'),
      ],
    },
    { label: '&View', submenu: [item('&Fit everything', 'fit', 'F'), { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]);
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400, height: 880, minWidth: 980, minHeight: 620, show: false, backgroundColor: '#eef0f1',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // After a crash the recovery copy is kept, so let the window close.
  win.webContents.on('render-process-gone', (_e, why) => {
    console.error(`The window stopped: ${why.reason}, code ${why.exitCode}`);
    dirty = false;
    dialog.showErrorBox('Countertop Design stopped working', 'Start it again to get your design back.');
    win?.destroy();
  });

  let asking = false;
  win.on('close', (e) => {
    if (!dirty) return;
    e.preventDefault();
    if (asking) return;
    asking = true;
    void askUnsaved()
      .then(async (answer) => {
        if (answer === 'save') send('saveAndClose');
        if (answer === 'discard') {
          await clearRecovery();
          win?.destroy();
        }
      })
      .finally(() => (asking = false));
  });
  win.on('closed', () => (win = null));
  void win.loadFile(join(__dirname, '../app/index.html'));
}

// The program works offline, so Chromium has no reason to fetch anything.
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
// 3D still works, slowly, on a PC without a usable graphics card. Only our own pages are ever loaded.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    session.defaultSession.setSpellCheckerLanguages([]);
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
    Menu.setApplicationMenu(menu());
    createWindow();
  });
}
