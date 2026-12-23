import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INCH, MM } from '../../src/geometry/units';
import { decode } from '../../src/model/file';

/** On Windows the launched process is only a helper, so ask the app itself which process it is. */
const pidOf = (app: ElectronApplication) => app.evaluate(() => process.pid);
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
async function kill(pid: number): Promise<void> {
  if (alive(pid)) process.kill(pid, 'SIGKILL');
  await expect.poll(() => alive(pid)).toBe(false);
}

interface Fixtures {
  dir: string;
  start: () => Promise<{ app: ElectronApplication; page: Page }>;
}

const test = base.extend<Fixtures>({
  dir: async ({}, use) => use(mkdtempSync(join(tmpdir(), 'ctop-'))),
  start: async ({ dir }, use) => {
    const running: number[] = [];
    await use(async () => {
      const app = await _electron.launch({ args: ['.', '--no-sandbox', `--user-data-dir=${join(dir, 'profile')}`] });
      running.push(await pidOf(app));
      const page = await app.firstWindow();
      page.on('pageerror', (e) => { throw e; });
      await page.getByRole('button', { name: 'Straight' }).waitFor();
      return { app, page };
    });
    for (const pid of running) await kill(pid);
  },
});

const answerDialogs = (app: ElectronApplication, file: string, button = 2) =>
  app.evaluate(({ dialog }, { file, button }) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as never;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never;
    dialog.showMessageBox = (async () => ({ response: button })) as never;
  }, { file, button });

const size = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const type = async (page: Page, label: string, text: string) => {
  await size(page, label).fill(text);
  await size(page, label).press('Enter');
};
const add = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const totals = (page: Page) => page.getByLabel('Totals');
const read = (file: string) => decode(new Uint8Array(readFileSync(file)));

test('draw an L, laminate it, save and open it again', async ({ start, dir }) => {
  const file = join(dir, 'smith.ctop');
  const { app, page } = await start();
  await answerDialogs(app, file);

  await add(page, 'L-shape');
  await expect(totals(page)).toContainText(`25.2 sq ft`);
  await expect(totals(page)).toContainText(`14' 0"`);
  await type(page, 'Back run length', "10' 2 1/2");
  await expect(size(page, 'Back run length')).toHaveValue('122 1/2"');

  await page.getByRole('button', { name: '2 cm' }).click();
  await expect(totals(page)).toContainText('Laminated strip');
  await page.getByRole('button', { name: /^Back run front/ }).click();
  await expect(page.getByRole('img', { name: /Edge section/ })).toHaveAttribute('aria-label', 'Edge section, 1 9/16" high');
  await page.getByRole('button', { name: 'Ogee' }).click();
  await page.getByRole('button', { name: 'Use on every finished side' }).click();
  // the whole height must be readable, not just its fraction
  const mark = (await page.locator('.section .mark text').boundingBox())!;
  const drawing = (await page.locator('svg.section').boundingBox())!;
  expect(mark.x).toBeGreaterThanOrEqual(drawing.x);
  await page.screenshot({ path: 'test-results/laminated.png' });

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveTitle('smith.ctop - Countertop Design');
  const top = read(file).tops[0]!;
  expect(top.dims.lengthA).toBe(122.5 * INCH);
  expect(top.edges.filter((e) => e.kind === 'finished').map((e) => `${e.build} ${e.profile}`)).toEqual(Array(4).fill('laminated2 ogee'));

  await page.getByRole('button', { name: 'New' }).click();
  await expect(page.getByText('Add a top to start')).toBeVisible();
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveTitle('smith.ctop - Countertop Design');
  await expect(totals(page)).toContainText('Laminated strip');
});

test('looking at a size never changes it, and typing then Ctrl+S keeps it', async ({ start, dir }) => {
  const file = join(dir, 'a.ctop');
  const { app, page } = await start();
  await answerDialogs(app, file);
  await add(page, 'Straight');
  await type(page, 'Length', '2001mm');
  await size(page, 'Length').focus();
  await size(page, 'Depth').focus();
  await size(page, 'Depth').fill('26');
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('a.ctop - Countertop Design');
  expect(read(file).tops[0]!.dims).toEqual({ length: 2001 * MM, depth: 26 * INCH });
});

test('bad sizes are explained and the old size stays', async ({ start }) => {
  const { page } = await start();
  await add(page, 'L-shape');
  await type(page, 'Side run length', 'abc');
  await expect(page.getByRole('alert')).toContainText('not a size');
  await expect(size(page, 'Side run length')).toHaveValue('72"');
  await type(page, 'Side run length', '20');
  await expect(page.getByRole('alert')).toContainText('must be longer');
  await expect(size(page, 'Side run length')).toHaveValue('72"');
});

test('undo by key, also straight after typing a size', async ({ start }) => {
  const { page } = await start();
  await add(page, 'Island');
  await type(page, 'Length', '80');
  await page.keyboard.press('Control+z');
  await expect(size(page, 'Length')).toHaveValue('72"');
  await page.keyboard.press('Control+y');
  await expect(size(page, 'Length')).toHaveValue('80"');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Add a top to start')).toBeVisible();
});

test('work on the plan: type on a dimension, pick a side, drag', async ({ start, dir }) => {
  const file = join(dir, 'p.ctop');
  const { app, page } = await start();
  await answerDialogs(app, file);
  await add(page, 'Straight');
  const plan = (await page.locator('.plan').boundingBox())!;
  const cx = plan.x + plan.width / 2;
  const cy = plan.y + plan.height / 2;
  const k = Math.min((plan.width - 200) / 96, (plan.height - 200) / 25.5, 9);

  await page.mouse.click(cx, cy - 12.75 * k - 30);
  const box = page.locator('.on-plan input');
  await expect(box).toBeFocused();
  await box.fill('90');
  await box.press('Enter');
  await expect(box).toHaveCount(0);
  await expect(size(page, 'Length')).toHaveValue('90"');

  await page.mouse.click(cx - 48 * k + 100, cy + 12.75 * k);
  await expect(page.getByRole('heading', { name: 'Front' })).toBeVisible();

  const from = { x: cx - 48 * k + 60, y: cy + 5 * k };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 5 * k, from.y + 2 * k, { steps: 5 });
  await page.mouse.move(from.x + 10 * k, from.y + 4 * k, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('p.ctop - Countertop Design');
  const top = read(file).tops[0]!;
  expect([top.x / INCH, top.y / INCH]).toEqual([10, 4]);

  await page.mouse.click(plan.x + 15, plan.y + plan.height - 15);
  await expect(page.getByText('Whole design')).toBeVisible();
});

test('a damaged file leaves the open design and its file alone', async ({ start, dir }) => {
  const good = join(dir, 'good.ctop');
  const bad = join(dir, 'bad.ctop');
  writeFileSync(bad, 'not a design');
  const { app, page } = await start();
  await answerDialogs(app, good);
  await add(page, 'Island');
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('good.ctop - Countertop Design');
  await answerDialogs(app, bad);
  await page.keyboard.press('Control+o');
  await expect(page.getByRole('alert')).toContainText('bad.ctop: This file is damaged');
  await page.locator('.catalog').getByRole('button', { name: 'Straight' }).click();
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('good.ctop - Countertop Design');
  expect(readFileSync(bad, 'utf8')).toBe('not a design');
  expect(read(good).tops).toHaveLength(2);
});

test('work survives a crash', async ({ start, dir }) => {
  const copy = join(dir, 'profile', 'recovery.ctop');
  const first = await start();
  await add(first.page, 'U-shape');
  await expect.poll(() => existsSync(copy)).toBe(true);
  await kill(await pidOf(first.app));

  const { app, page } = await start();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page).toHaveTitle('• Untitled - Countertop Design');
  await answerDialogs(app, join(dir, 'back.ctop'));
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('back.ctop - Countertop Design');
  expect(read(join(dir, 'back.ctop')).tops[0]!.shape).toBe('u');
  await expect.poll(() => existsSync(copy)).toBe(false);
});

test('closing with unsaved work asks first', async ({ start, dir }) => {
  const file = join(dir, 'closing.ctop');
  const { app, page } = await start();
  await add(page, 'Island');
  await answerDialogs(app, file, 2);
  const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await close();
  await expect(size(page, 'Length')).toBeVisible();
  expect(existsSync(file)).toBe(false);
  await answerDialogs(app, file, 0);
  const pid = await pidOf(app);
  await close().catch(() => undefined);
  await expect.poll(() => alive(pid)).toBe(false);
  expect(read(file).tops).toHaveLength(1);
});
