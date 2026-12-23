/** Everything the window may ask of the main process. No file paths cross this line. */
export type AppCommand =
  | 'new' | 'open' | 'save' | 'saveAs' | 'saveAndClose'
  | 'undo' | 'redo' | 'duplicate' | 'delete' | 'rotate' | 'mirror' | 'fit';

export type SaveResult = { status: 'saved'; name: string } | { status: 'cancelled' } | { status: 'failed'; message: string };
export type OpenResult = { status: 'read'; name: string; bytes: Uint8Array } | { status: 'cancelled' } | { status: 'failed'; message: string };

export interface DesktopApi {
  open(): Promise<OpenResult>;
  /** The file just read is good: from now on Save writes to it. */
  adoptOpened(): Promise<void>;
  save(bytes: Uint8Array, saveAs: boolean): Promise<SaveResult>;
  savePicture(png: Uint8Array): Promise<SaveResult>;
  forgetFile(): Promise<void>;
  setDirty(dirty: boolean): Promise<void>;
  askUnsaved(): Promise<'save' | 'discard' | 'cancel'>;
  close(): Promise<void>;
  readRecovery(): Promise<Uint8Array | null>;
  writeRecovery(bytes: Uint8Array): Promise<void>;
  clearRecovery(): Promise<void>;
  onCommand(run: (command: AppCommand) => void): void;
}
