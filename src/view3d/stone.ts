/** The built-in stones, painted by arithmetic so they need no picture files and never change between runs. */

type Rgb = [number, number, number];

interface Stone {
  name: string;
  /** Colour at a place on the slab, in inches. */
  at: (x: number, y: number) => Rgb;
}

/** Size of slab each painting covers, in inches. */
export const STONE_WIDTH = 126;
export const STONE_HEIGHT = 63;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth noise from -1 to 1. */
function noise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = ease(x - ix);
  const v = ease(y - iy);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return 2 * (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) - 1;
}

function cloud(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let size = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, seed + i) * size;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    size /= 2;
  }
  return sum;
}

/** 1 on a wandering line, falling to 0 beside it. Lines run diagonally across the slab. */
function vein(x: number, y: number, seed: number, spacing: number, width: number, wander: number): number {
  // broad bends plus a fine tremble; kept gentle enough that a line never folds back into a blot or a ring
  const bend = wander * noise(x / 48, y / 48, seed) + wander * 0.3 * noise(x / 17, y / 17, seed + 50);
  const tremble = 1.4 * noise(x / 4.5, y / 4.5, seed + 60) + 0.5 * noise(x / 1.7, y / 1.7, seed + 61);
  const across = (x * 0.5 + y * 0.87 + bend + tremble) / spacing;
  const line = Math.abs(across - Math.round(across)) * spacing;
  const w = width * (0.35 + 1.1 * Math.max(0, 0.5 + cloud(x / 14, y / 14, seed + 90, 3)));
  return Math.exp(-((line / w) ** 2));
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = Math.min(Math.max(t, 0), 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const shade = (c: Rgb, by: number): Rgb => [c[0] + by, c[1] + by, c[2] + by];

export const STONES: Record<string, Stone> = {
  white: {
    name: 'White quartz',
    at: (x, y) => shade([238, 236, 231], 5 * noise(x * 5, y * 5, 1) + 4 * noise(x * 2.3, y * 2.3, 2)),
  },
  calacatta: {
    name: 'White, bold veins',
    at: (x, y) => {
      const base = shade([242, 240, 235], 5 * cloud(x / 18, y / 18, 11, 4));
      const wide = vein(x, y, 12, 31, 1.6, 15);
      const halo = vein(x, y, 12, 31, 5.5, 15);
      const thin = vein(x * 0.4 + y, y * 0.5 - x, 15, 27, 0.4, 14);
      return mix(mix(mix(base, [205, 194, 174], halo * 0.35), [132, 130, 130], wide * 0.75), [150, 148, 146], thin * 0.45);
    },
  },
  carrara: {
    name: 'White, soft veins',
    at: (x, y) => {
      const base = shade([228, 230, 231], 14 * cloud(x / 12, y / 12, 21, 5));
      return mix(mix(base, [158, 164, 170], vein(x, y, 22, 13, 1.3, 12) * 0.5), [150, 156, 162], vein(x * 0.8 + y * 0.6, y * 0.8 - x * 0.6, 26, 9, 0.35, 10) * 0.35);
    },
  },
  cream: {
    name: 'Cream, flowing',
    at: (x, y) => {
      const flow = Math.sin((x * 0.35 + y * 0.94) / 5 + 7 * cloud(x / 34, y / 22, 31, 4));
      const base = mix([231, 220, 200], [204, 182, 150], 0.5 + 0.5 * flow);
      return mix(shade(base, 9 * cloud(x / 3, y / 3, 35, 3)), [150, 120, 88], vein(x, y, 37, 24, 0.4, 14) * 0.45);
    },
  },
  granite: {
    name: 'Grey granite',
    at: (x, y) => {
      const a = cloud(x * 2.6, y * 2.6, 41, 3);
      const b = cloud(x * 3.4, y * 3.4, 45, 2);
      if (a > 0.24) return [58, 58, 60];
      if (b > 0.26) return [226, 224, 219];
      return shade([164, 162, 159], 42 * b + 18 * a);
    },
  },
  black: {
    name: 'Black granite',
    at: (x, y) => {
      const fleck = cloud(x * 4.2, y * 4.2, 51, 2);
      return fleck > 0.42 ? [92, 94, 98] : shade([30, 31, 33], 12 * fleck);
    },
  },
  soapstone: {
    name: 'Charcoal, fine veins',
    at: (x, y) => {
      const base = shade([62, 68, 70], 12 * cloud(x / 9, y / 9, 61, 5));
      return mix(base, [176, 182, 182], vein(x, y, 62, 29, 0.32, 16) * 0.7);
    },
  },
  concrete: {
    name: 'Concrete grey',
    at: (x, y) => shade([156, 155, 151], 26 * cloud(x / 11, y / 11, 71, 5) + 5 * noise(x * 3, y * 3, 75)),
  },
};

/** RGBA pixels covering a width x height picture of the whole slab. */
export function paintStone(id: string, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const stone = STONES[id]!;
  const px = new Uint8ClampedArray(width * height * 4);
  for (let j = 0, k = 0; j < height; j++) {
    for (let i = 0; i < width; i++, k += 4) {
      const [r, g, b] = stone.at(((i + 0.5) * STONE_WIDTH) / width, ((j + 0.5) * STONE_HEIGHT) / height);
      px[k] = r;
      px[k + 1] = g;
      px[k + 2] = b;
      px[k + 3] = 255;
    }
  }
  return px;
}

export const FLOOR_SIZE = 96;
const PLANK = 6;

/** Oak planks, square. */
export function paintFloor(size: number): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(size * size * 4);
  for (let j = 0, k = 0; j < size; j++) {
    const y = ((j + 0.5) * FLOOR_SIZE) / size;
    const row = Math.floor(y / PLANK);
    const inRow = y - row * PLANK;
    for (let i = 0; i < size; i++, k += 4) {
      const x = ((i + 0.5) * FLOOR_SIZE) / size;
      const shifted = x + 60 * hash(row, 3, 81);
      const plank = Math.floor(shifted / 60);
      const along = shifted - plank * 60;
      const tone = 13 * (hash(plank, row, 82) - 0.5);
      const grain = 5 * noise(x / 14 + plank * 7, y * 1.3 + row * 13, 83) + 2.5 * noise(x / 6, y * 5, 84);
      const gap = Math.min(inRow, PLANK - inRow, along, 60 - along) < 0.04 ? -30 : 0;
      const by = tone + grain + gap;
      px[k] = 196 + by;
      px[k + 1] = 174 + by;
      px[k + 2] = 146 + by * 0.9;
      px[k + 3] = 255;
    }
  }
  return px;
}
