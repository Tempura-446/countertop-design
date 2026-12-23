import * as THREE from 'three';
import type { PhotoMaterial } from '../model/design';
import { paintStone, STONE_HEIGHT, STONE_WIDTH } from './stone';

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

export function stoneTexture(id: string): THREE.Texture {
  return atRealSize(new THREE.CanvasTexture(painting(id, 1536)), STONE_WIDTH, STONE_HEIGHT);
}

export function photoTexture(m: PhotoMaterial, inch: number, ready: () => void): THREE.Texture {
  return atRealSize(new THREE.TextureLoader().load(photoUrl(m.photo), ready), m.width / inch, m.height / inch);
}
