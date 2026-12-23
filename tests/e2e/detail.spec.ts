import { join } from 'node:path';
import { INCH } from '../../src/geometry/units';
import { add, answerDialogs, expect, read, size, test, totals, type } from './app';

test('put a sink and faucet in, drag the sink, and delete only the sink', async ({ start, dir }) => {
  const file = join(dir, 's.ctop');
  const { app, page } = await start();
  await answerDialogs(app, file);
  await expect(page.getByRole('button', { name: 'Large single sink' })).toBeDisabled();
  await add(page, 'Straight');
  await add(page, 'Large single sink');
  await expect(size(page, 'Center from left end')).toHaveValue('48"');
  await type(page, 'Center from left end', '5');
  await expect(page.getByRole('alert')).toContainText('would run off the stone');
  await type(page, 'Make and model', 'Acme 30');

  const plan = (await page.locator('.plan').boundingBox())!;
  const k = Math.min((plan.width - 200) / 96, (plan.height - 200) / 25.5, 9);
  const at = { x: plan.x + plan.width / 2 - 8 * k, y: plan.y + plan.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 6 * k, at.y, { steps: 5 });
  await page.mouse.move(at.x - 12 * k, at.y, { steps: 5 });
  await page.mouse.up();
  await expect(size(page, 'Center from left end')).toHaveValue('36"');
  await expect(size(page, 'Opening from front')).toHaveValue('3"');

  await page.getByText('Holes', { exact: true }).click();
  await add(page, 'Faucet hole');
  await expect(size(page, 'Center from left end')).toHaveValue('36"');
  await page.screenshot({ path: 'test-results/sink.png' });
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('s.ctop - Countertop Design');
  const top = read(file).tops[0]!;
  // the top itself has not moved
  expect([top.x, top.y]).toEqual([0, 0]);
  expect(top.cutouts.map((c) => [c.kind, c.model, c.along / INCH])).toEqual([['undermount', 'Acme 30', 36], ['faucet', '', 36]]);

  await page.locator('.properties').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Delete');
  await expect(size(page, 'Length')).toHaveValue('96"');
  await expect(page.locator('.properties').getByRole('button', { name: 'Faucet hole' })).toHaveCount(0);
  await expect(page.locator('.properties').getByRole('button', { name: 'Large single sink' })).toBeVisible();
});

test('own sizes are kept for the next time', async ({ start }) => {
  const first = await start();
  await add(first.page, 'Island');
  await add(first.page, 'Bar sink');
  await type(first.page, 'Name', 'Prep sink');
  await type(first.page, 'Opening width', '14');
  await first.page.getByRole('button', { name: 'Keep this size' }).click();
  await expect(first.page.getByRole('button', { name: 'Forget Prep sink' })).toBeVisible();
  await first.page.evaluate(() => window.desktop.setDirty(false));
  await first.app.close();
  const { page } = await start();
  await page.getByRole('button', { name: /Discard/ }).click({ timeout: 2000 }).catch(() => undefined);
  await add(page, 'Straight');
  await add(page, 'Prep sink');
  await expect(size(page, 'Opening width')).toHaveValue('14"');
  await page.getByRole('button', { name: 'Forget Prep sink' }).click();
  await expect(page.getByText('Your sizes')).toHaveCount(0);
});

test('angles, radius, waterfall, backsplash and warnings', async ({ start }) => {
  const { page } = await start();
  await add(page, 'L-shape');
  await type(page, 'Corner angle', '20');
  await expect(page.getByRole('alert')).toContainText('from 45 to 150');
  await type(page, 'Corner angle', '100');
  await expect(size(page, 'Corner angle')).toHaveValue('100°');
  await type(page, 'Back run end / back run front', '3');
  await expect(size(page, 'Back run end / back run front')).toHaveValue('3"');
  await expect(totals(page)).toContainText('Backsplash');
  await page.getByRole('button', { name: /^Back\b.*Against wall/ }).click();
  await type(page, 'Backsplash height', '18');
  await page.getByRole('button', { name: /^Side run end/ }).click();
  await page.getByLabel('Build').selectOption('waterfall');
  await expect(totals(page)).toContainText('Waterfall');
  await type(page, 'Back run length', '140');
  await expect(page.getByLabel('Worth checking')).toContainText('Add a seam');
  await page.locator('.catalog').getByRole('button', { name: 'Seam' }).click();
  await expect(page.getByRole('heading', { name: 'Seam', exact: true })).toBeVisible();
  await expect(page.getByLabel('Worth checking')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/detail.png' });
});

test('pick a sink in 3D', async ({ start }) => {
  test.setTimeout(90_000);
  const { page } = await start();
  await add(page, 'Island');
  await add(page, 'Large single sink');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const canvas = page.locator('.canvas');
  await expect(canvas).toHaveAttribute('data-drawn', '1');
  await page.getByRole('button', { name: 'Above' }).click();
  const b = (await canvas.boundingBox())!;
  await page.mouse.click(b.x + 20, b.y + b.height - 20);
  await expect(page.getByText('Whole design')).toBeVisible();
  // the sink sits a little in front of the middle
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2 + 20);
  await expect(page.getByRole('heading', { name: 'Undermount sink' })).toBeVisible();
});

test('turn a top into a free shape and drag a corner', async ({ start, dir }) => {
  const file = join(dir, 'free.ctop');
  const { app, page } = await start();
  await answerDialogs(app, file);
  await add(page, 'Straight');
  await page.getByRole('button', { name: 'Turn into a free shape' }).click();
  const plan = (await page.locator('.plan').boundingBox())!;
  const k = Math.min((plan.width - 200) / 96, (plan.height - 200) / 25.5, 9);
  const at = { x: plan.x + plan.width / 2 + 48 * k, y: plan.y + plan.height / 2 + 12.75 * k };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 5 * k, at.y + 5 * k, { steps: 4 });
  await page.mouse.move(at.x - 10 * k, at.y + 10.5 * k, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: /^Side 1/ }).click();
  await page.getByRole('button', { name: 'Add a corner in the middle' }).click();
  await expect(page.getByRole('button', { name: 'Remove corner 5' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove corner 2' }).click();
  await expect(page.getByRole('button', { name: 'Remove corner 5' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/free.png' });
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('free.ctop - Countertop Design');
  const top = read(file).tops[0]!;
  expect(top.points!.map((p) => [p.x / INCH, p.y / INCH])).toEqual([[0, 0], [96, 0], [86, 36], [0, 25.5]]);
  expect([top.x, top.y]).toEqual([0, 0]);
});
