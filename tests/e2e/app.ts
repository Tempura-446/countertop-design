import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decode } from '../../src/model/file';

/** On Windows the launched process is only a helper, so ask the app itself which process it is. */
export const pidOf = (app: ElectronApplication) => app.evaluate(() => process.pid);
export const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
export async function kill(pid: number): Promise<void> {
  if (alive(pid)) process.kill(pid, 'SIGKILL');
  await expect.poll(() => alive(pid)).toBe(false);
}

interface Fixtures {
  dir: string;
  start: () => Promise<{ app: ElectronApplication; page: Page }>;
}

export const test = base.extend<Fixtures>({
  dir: async ({}, use) => use(mkdtempSync(join(tmpdir(), 'ctop-'))),
  start: async ({ dir }, use) => {
    const running: number[] = [];
    await use(async () => {
      const app = await _electron.launch({ args: ['.', '--no-sandbox', `--user-data-dir=${join(dir, 'profile')}`] });
      app.on('console', (m) => {
        // says why, if the window itself crashes
        if (m.text().startsWith('The window stopped')) console.log(m.text());
      });
      running.push(await pidOf(app));
      const page = await app.firstWindow();
      page.on('pageerror', (e) => { throw e; });
      await page.getByRole('button', { name: 'Straight' }).waitFor();
      return { app, page };
    });
    for (const pid of running) await kill(pid);
  },
});

export const answerDialogs = (app: ElectronApplication, file: string, button = 2) =>
  app.evaluate(({ dialog }, { file, button }) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as never;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never;
    dialog.showMessageBox = (async () => ({ response: button })) as never;
  }, { file, button });

export const size = (page: Page, label: string) => page.getByLabel(label, { exact: true });
export const type = async (page: Page, label: string, text: string) => {
  await size(page, label).fill(text);
  await size(page, label).press('Enter');
};
export const add = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
export const totals = (page: Page) => page.getByLabel('Totals');
export const read = (file: string) => decode(new Uint8Array(readFileSync(file)));
export { expect };
