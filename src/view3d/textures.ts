import * as THREE from 'three';
import type { PhotoMaterial } from '../model/design';
import Painter from './painter?worker&inline';
import { FLOOR_SIZE, paintStone, STONE_HEIGHT, STONE_WIDTH } from './stone';

const paintings = new Map<string, HTMLCanvasElement>();
const urls = new WeakMap<Uint8Array, string>();

function painting(id: string, width: number): HTMLCanvasElement {
  const key = `${id} ${width}`;
  let canvas = paintings.get(key);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = width / 2;
    canvas.getContext('2d')!.putImageData(new ImageData(paintStone(id, width, width / 2), width, width / 2), 0, 0);
    paintings.set(key, canvas);
  }
  return canvas;
}

export function photoUrl(photo: Uint8Array): string {
  let url = urls.get(photo);
  if (!url) {
    url = URL.createObjectURL(new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }));
    urls.set(photo, url);
  }
  return url;
}

const swatches = new Map<string, string>();
export function swatchUrl(id: string): string {
  let url = swatches.get(id);
  if (!url) swatches.set(id, (url = painting(id, 128).toDataURL()));
  return url;
}

/** A picture laid out at its real size: one unit of texture is one inch. */
function atRealSize(texture: THREE.Texture, width: number, height: number): THREE.Texture {
  texture.colorSpace = THREE.SRGBColorSpace;
  // turned over at each end of the slab, so the repeat has no hard line
  texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
  texture.repeat.set(1 / width, -1 / height);
  texture.offset.set(0, 1);
  texture.anisotropy = 8;
  return texture;
}

/** What the background painter has finished, and who is waiting for something finer. */
const painted = new Map<string, { best: HTMLCanvasElement | null; done: boolean; last: number; waiting: Set<(c: HTMLCanvasElement) => void> }>();
let painter: Worker | undefined;

/** Calls back with each finer painting as it is ready. */
function whenPainted(id: string, widths: number[], use: (c: HTMLCanvasElement) => void): void {
  let p = painted.get(id);
  if (!p) {
    painted.set(id, (p = { best: null, done: false, last: widths.at(-1)!, waiting: new Set() }));
    if (!painter) {
      painter = new Painter();
      painter.onmessage = (e: MessageEvent<{ id: string; width: number; px: Uint8ClampedArray<ArrayBuffer> }>) => {
        const { px, width } = e.data;
        const entry = painted.get(e.data.id)!;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = px.length / 4 / width;
        canvas.getContext('2d')!.putImageData(new ImageData(px, width), 0, 0);
        entry.best = canvas;
        entry.done = width === entry.last;
        entry.waiting.forEach((w) => w(canvas));
        if (entry.done) entry.waiting.clear();
      };
    }
    for (const width of widths) painter.postMessage({ id, width });
  }
  if (p.best) use(p.best);
  if (!p.done) p.waiting.add(use);
}

const FINEST = 4096;

function refineLater(texture: THREE.Texture, id: string, widths: number[], ready: () => void): THREE.Texture {
  whenPainted(id, widths, (canvas) => {
    // the graphics card's copy has a fixed size, so a finer one needs a new copy
    texture.dispose();
    texture.image = canvas;
    texture.needsUpdate = true;
    ready();
  });
  return texture;
}

/** Usable at once, and finer a moment later. */
export function stoneTexture(id: string, ready: () => void): THREE.Texture {
  const texture = atRealSize(new THREE.CanvasTexture(painting(id, 256)), STONE_WIDTH, STONE_HEIGHT);
  return refineLater(texture, id, [1024, FINEST], ready);
}

export const isFine = (id: string): boolean => painted.get(id)?.done ?? true;

export function floorTexture(ready: () => void): THREE.Texture {
  const blank = document.createElement('canvas');
  blank.width = blank.height = 4;
  const c = blank.getContext('2d')!;
  c.fillStyle = 'rgb(196 174 146)';
  c.fillRect(0, 0, 4, 4);
  return refineLater(atRealSize(new THREE.CanvasTexture(blank), FLOOR_SIZE, FLOOR_SIZE), 'floor', [1536], ready);
}

export function photoTexture(m: PhotoMaterial, inch: number, ready: () => void): THREE.Texture {
  return atRealSize(new THREE.TextureLoader().load(photoUrl(m.photo), ready), m.width / inch, m.height / inch);
}
