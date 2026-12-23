import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { add, answerDialogs, expect, read, size, test, type as typeIn } from './app';

const pngSize = (file: string) => {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString()).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

// without a graphics card, as on the build machines, everything in 3D takes longer
test.describe.configure({ timeout: 90_000 });

test('see an L in 3D, pick an edge there, and save a picture', async ({ start, dir }) => {
  // a saved picture averages many frames, which is slow without a graphics card
  test.setTimeout(150_000);
  const picture = join(dir, 'kitchen.png');
  const { app, page } = await start();
  await answerDialogs(app, picture);
  await add(page, 'L-shape');
  await page.getByRole('button', { name: '2 cm' }).click();
  await page.getByRole('button', { name: 'White, bold veins' }).click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const canvas = page.locator('.canvas');
  await expect(canvas).toHaveAttribute('data-drawn', '1');

  // seen from the front, the middle of the front edge sits in line with the top
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  const b = (await canvas.boundingBox())!;
  let found = false;
  // from the middle outwards, because each click redraws
  for (let i = 0; i < 70 && !found; i++) {
    const y = 0.42 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.008;
    await page.mouse.click(b.x + b.width * 0.62, b.y + b.height * y);
    found = await page.getByRole('heading', { name: 'Back run front' }).isVisible();
  }
  expect(found).toBe(true);
  await page.getByRole('button', { name: 'Corner', exact: true }).click();
  await page.screenshot({ path: 'test-results/three.png' });

  await page.getByRole('button', { name: 'Save picture' }).click();
  await expect(page.getByRole('button', { name: 'Making picture…' })).toBeDisabled();
  await expect.poll(() => { try { return pngSize(picture)[0]; } catch { return 0; } }, { timeout: 90_000 }).toBe(2400);
  await expect(page.getByRole('button', { name: 'Save picture' })).toBeEnabled();

  await page.mouse.click(b.x + 20, b.y + b.height - 20);
  await expect(page.getByText('Whole design')).toBeVisible();
});

test('plan and 3D side by side follow the same model', async ({ start }) => {
  const { page } = await start();
  await page.getByRole('button', { name: 'Both' }).click();
  await add(page, 'U-shape');
  await add(page, 'Island');
  await expect(page.locator('.canvas')).toHaveAttribute('data-drawn', '2');
  await page.getByRole('button', { name: 'Charcoal, fine veins' }).click();
  await typeIn(page, 'Height from floor', '42');
  await page.getByRole('button', { name: /^Front/ }).last().click();
  await typeIn(page, 'Overhang', '12');
  await expect(size(page, 'Overhang')).toHaveValue('12"');
  await page.screenshot({ path: 'test-results/both.png' });
  await page.keyboard.press('Control+z');
  await expect(size(page, 'Overhang')).toHaveValue('1 1/2"');
});

test('a photo becomes a material and is saved in the design', async ({ start, dir }) => {
  const file = join(dir, 'photo.ctop');
  const { app, page } = await start();
  await answerDialogs(app, file);
  await add(page, 'Island');
  const png = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 200;
    const x = c.getContext('2d')!;
    x.fillStyle = '#7a5';
    x.fillRect(0, 0, 400, 200);
    return c.toDataURL('image/png').split(',')[1]!;
  }), 'base64');
  await page.getByLabel('Photo file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByRole('alert')).toContainText('notes.txt could not be read');
  await page.getByLabel('Photo file').setInputFiles({ name: 'Slab 12.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('button', { name: 'Slab 12' })).toHaveAttribute('aria-pressed', 'true');
  await typeIn(page, 'Photo shows a width of', '100');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('.canvas')).toHaveAttribute('data-drawn', '1');
  await page.keyboard.press('Control+s');
  await expect(page).toHaveTitle('photo.ctop - Countertop Design', { timeout: 20_000 });
  const d = read(file);
  expect(d.materials[0]).toMatchObject({ name: 'Slab 12', width: 100 * 254000, height: 50 * 254000 });
  expect(d.tops[0]!.material).toBe(d.materials[0]!.key);
});
