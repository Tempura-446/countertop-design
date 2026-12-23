import { contextBridge, ipcRenderer } from 'electron';
import type { AppCommand, DesktopApi } from './api';

const api: DesktopApi = {
  open: () => ipcRenderer.invoke('open'),
  adoptOpened: () => ipcRenderer.invoke('adoptOpened'),
  save: (bytes, saveAs) => ipcRenderer.invoke('save', bytes, saveAs),
  savePicture: (png) => ipcRenderer.invoke('savePicture', png),
  forgetFile: () => ipcRenderer.invoke('forgetFile'),
  setDirty: (dirty) => ipcRenderer.invoke('setDirty', dirty),
  askUnsaved: () => ipcRenderer.invoke('askUnsaved'),
  close: () => ipcRenderer.invoke('close'),
  readRecovery: () => ipcRenderer.invoke('readRecovery'),
  writeRecovery: (bytes) => ipcRenderer.invoke('writeRecovery', bytes),
  clearRecovery: () => ipcRenderer.invoke('clearRecovery'),
  onCommand: (run) => void ipcRenderer.on('command', (_event, command: AppCommand) => run(command)),
};

contextBridge.exposeInMainWorld('desktop', api);
