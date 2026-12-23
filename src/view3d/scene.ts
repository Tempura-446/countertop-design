import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { cutoutRing, seamLine, stoneOutline } from '../geometry/cutouts';
import { insideOf, placement } from '../geometry/outline';
import { roundedOutline, splashSolid, topSolid, type Solid } from '../geometry/solid';
import { INCH } from '../geometry/units';
import type { Design, Top } from '../model/design';
import { furnish, makeLooks } from './furniture';
import { drawnByProcessor, FRAMES, lit, Refiner, skyLight, sunLight, type Stage } from './refine';
import { FLOOR_SIZE } from './stone';
import { floorTexture, isFine, photoTexture, stoneTexture } from './textures';

export const LOOKS = {
  corner: { name: 'Corner', from: [0.75, 0.75, 1] },
  front: { name: 'Front', from: [0, 0.35, 1] },
  left: { name: 'Left', from: [-1, 0.45, 0.35] },
  right: { name: 'Right', from: [1, 0.45, 0.35] },
  above: { name: 'Above', from: [0, 1, 0.001] },
} as const;
export type Look = keyof typeof LOOKS;

const BACKGROUND = '#dde1e2';
/** How long the view must be still before the picture starts to refine. */
const STILL = 220;
/** A slow graphics card stops early with what it has. */
const PATIENCE = 20_000;
/** Frames this slow would make the whole program sluggish, so only saved pictures are refined then. */
const TOO_SLOW = 350;
const PICK = '#0b6fb8';

interface Drawn {
  top: Top;
  group: THREE.Group;
  stone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  splash: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  sideOf: Map<THREE.Object3D, number[]>;
  walls: THREE.Mesh | undefined;
}

/** Draws the design. It keeps no sizes: every change comes in through update(). */
export class Scene3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 20_000);
  private readonly controls: OrbitControls;
  private readonly sun = sunLight();
  private readonly sky = skyLight();
  private readonly ambient = { value: 1 };
  private readonly looks = makeLooks(this.ambient);
  private readonly floor: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;
  private readonly stage: Stage;
  private readonly refiner: Refiner;
  private readonly weak: boolean;
  private readonly drawn = new Map<number, Drawn>();
  private readonly materials = new Map<string, THREE.MeshPhysicalMaterial>();
  private readonly marks = new THREE.Group();
  private readonly environment: THREE.WebGLRenderTarget;
  private look: Look = 'corner';
  private showWalls = true;
  private queued = false;
  private frame = 0;
  /** Changes with every drawing, so older refining knows to stop. */
  private run = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private gone = false;
  /** While a picture is being made, changes wait here. */
  private waiting: (() => void)[] | null = null;
  private press: { x: number; y: number } | null = null;

  /** Throws when the computer cannot show 3D. */
  constructor(private readonly box: HTMLElement, private readonly onPick: (top: number | null, side: number | null, item: number | null) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    box.append(this.renderer.domElement);

    const room = new RoomEnvironment();
    const maker = new THREE.PMREMGenerator(this.renderer);
    this.environment = maker.fromScene(room, 0.03);
    maker.dispose();
    room.dispose();
    this.scene.background = new THREE.Color(BACKGROUND);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.55;
    this.sun.castShadow = true;
    this.weak = drawnByProcessor(this.renderer);
    this.sun.shadow.mapSize.setScalar(this.weak ? 1024 : 2048);
    this.sun.shadow.normalBias = 0.3;
    this.sun.shadow.radius = 4;

    this.sky.castShadow = true;
    this.sky.shadow.mapSize.setScalar(this.weak ? 512 : 1024);
    this.sky.shadow.normalBias = 0.5;
    this.sky.shadow.radius = 2;

    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 72), lit(new THREE.MeshStandardMaterial({
      map: floorTexture(() => this.draw()), alphaMap: fade(), transparent: true, depthWrite: false, roughness: 0.6,
    }), this.ambient));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor, this.sun, this.sun.target, this.sky, this.sky.target, this.marks);
    this.stage = { renderer: this.renderer, scene: this.scene, camera: this.camera, sun: this.sun, sky: this.sky, ambient: this.ambient };
    this.refiner = new Refiner(this.stage, 1, 1, !this.weak);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 6000;
    this.controls.addEventListener('change', () => this.draw());

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', (e) => (this.press = e.button === 0 ? { x: e.clientX, y: e.clientY } : null));
    canvas.addEventListener('pointerup', (e) => {
      if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < 4) this.pick(e);
      this.press = null;
    });
    canvas.addEventListener('webglcontextrestored', () => this.draw());
  }

  resize(width: number, height: number): void {
    if (this.wait(() => this.resize(width, height))) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const px = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.refiner.resize(px.x, px.y);
    this.draw();
  }

  setWalls(show: boolean): void {
    if (this.wait(() => this.setWalls(show))) return;
    this.showWalls = show;
    for (const d of this.drawn.values()) if (d.walls) d.walls.visible = show;
    this.draw();
  }

  update(design: Design, topId: number | null, side: number | null, item: number | null): void {
    if (this.wait(() => this.update(design, topId, side, item))) return;
    for (const [id, d] of this.drawn) {
      // tops are never changed in place, so the same object means the same shape
      if (design.tops.includes(d.top)) continue;
      this.scene.remove(d.group);
      d.group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      this.drawn.delete(id);
    }
    const inUse = new Set<string>();
    for (const top of design.tops) {
      let d = this.drawn.get(top.id);
      if (!d) {
        d = this.build(top);
        this.drawn.set(top.id, d);
        this.scene.add(d.group);
      }
      const { key, material } = this.material(design, top);
      inUse.add(key);
      d.stone.material = d.splash.material = material;
    }
    for (const [key, m] of this.materials) {
      if (inUse.has(key)) continue;
      m.map?.dispose();
      m.dispose();
      this.materials.delete(key);
    }
    this.mark(topId === null ? undefined : this.drawn.get(topId), side, item);
    this.aimSun();
    this.draw();
  }

  lookFrom(look: Look = this.look): void {
    if (this.wait(() => this.lookFrom(look))) return;
    this.look = look;
    const box = this.extent();
    if (box.isEmpty()) return;
    const middle = box.getCenter(new THREE.Vector3());
    const back = new THREE.Vector3(...LOOKS[look].from).normalize();
    this.camera.position.copy(middle).add(back);
    this.camera.lookAt(middle);
    this.camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    let distance = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(middle);
      const needed = Math.max(Math.abs(p.dot(right)) / (tan * this.camera.aspect), Math.abs(p.dot(up)) / tan);
      distance = Math.max(distance, p.dot(back) + needed);
    }
    this.controls.target.copy(middle);
    this.camera.position.copy(middle).addScaledVector(back, distance * 1.12);
    this.controls.update();
    this.draw();
  }

  /** A clean, fully refined picture, without the selection marks. */
  async picture(): Promise<Uint8Array> {
    const size = this.renderer.getSize(new THREE.Vector2());
    const width = 2400;
    const height = Math.round((width * size.y) / size.x);
    this.pause();
    this.waiting = [];
    this.controls.enabled = false;
    this.marks.visible = false;
    const refiner = new Refiner(this.stage, width, height);
    try {
      const end = performance.now() + PATIENCE;
      while (refiner.count < FRAMES && (refiner.count < 12 || performance.now() < end)) {
        refiner.addFrame();
        await refiner.finished();
        if (this.gone) throw new Error('The 3D view was closed.');
      }
      const ratio = this.renderer.getPixelRatio();
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      refiner.present(1);
      const blob = new Promise<Blob | null>((done) => this.renderer.domElement.toBlob(done, 'image/png'));
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(size.x, size.y);
      this.refiner.renderLive();
      const image = await blob;
      if (!image) throw new Error('The picture could not be made.');
      return new Uint8Array(await image.arrayBuffer());
    } finally {
      refiner.dispose();
      const later = this.waiting ?? [];
      this.waiting = null;
      this.controls.enabled = true;
      this.marks.visible = true;
      if (!this.gone) {
        later.forEach((run) => run());
        this.draw();
      }
    }
  }

  dispose(): void {
    this.gone = true;
    this.pause();
    this.controls.dispose();
    this.refiner.dispose();
    this.floor.material.map?.dispose();
    this.floor.material.alphaMap?.dispose();
    this.floor.material.dispose();
    Object.values(this.looks).forEach((m) => m.dispose());
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) o.geometry.dispose();
    });
    for (const m of this.materials.values()) {
      m.map?.dispose();
      m.dispose();
    }
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** Puts a change off while a picture is being made. */
  private wait(run: () => void): boolean {
    this.waiting?.push(run);
    return this.waiting !== null;
  }

  private pause(): void {
    this.run++;
    this.queued = false;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
  }

  /** Something changed: show it at once, then refine it once things are still. */
  private draw(): void {
    if (this.waiting || this.gone) return;
    this.run++;
    delete this.box.dataset.refined;
    if (this.queued) return;
    this.queued = true;
    clearTimeout(this.timer);
    const show = () => {
      if (this.refiner.busy()) {
        this.timer = setTimeout(show, 4);
        return;
      }
      this.queued = false;
      this.refiner.renderLive();
      this.box.dataset.drawn = String(this.drawn.size);
      const { run } = this;
      this.timer = setTimeout(() => void this.refine(run), STILL);
    };
    this.frame = requestAnimationFrame(show);
  }

  /** Stops as soon as anything else is drawn. */
  private async refine(run: number): Promise<void> {
    await this.refiner.finished();
    const started = performance.now();
    const enough = this.weak ? 1 : 3;
    for (let slow = 0; run === this.run; ) {
      const began = performance.now();
      this.refiner.addFrame();
      await this.refiner.finished();
      if (run !== this.run) return;
      const took = performance.now() - began;
      // the first frame also prepares things, so one slow frame proves nothing about a graphics card
      slow = took > TOO_SLOW ? slow + 1 : 0;
      const { count } = this.refiner;
      const done = count >= FRAMES || performance.now() - started > PATIENCE;
      if (slow < enough || count > 32) {
        // the first few frames alone look patchy, so they are blended in
        this.refiner.present(done ? 1 : THREE.MathUtils.smoothstep(count, 4, 32));
      }
      if (done || slow >= enough) {
        if (!done && count <= 32) this.refiner.present(0);
        if ([...this.drawn.values()].every((d) => isFine(d.top.material)) && isFine('floor')) this.box.dataset.refined = String(count);
        return;
      }
      // leave a slow computer half its time for everything else
      await new Promise((next) => (took < 40 ? requestAnimationFrame(next) : setTimeout(next, took)));
    }
  }

  private build(top: Top): Drawn {
    const group = new THREE.Group();
    const at = placement(top);
    group.matrixAutoUpdate = false;
    group.matrix.makeBasis(
      new THREE.Vector3(at.right.x, 0, at.right.y), new THREE.Vector3(0, 1, 0), new THREE.Vector3(at.front.x, 0, at.front.y),
    );
    group.matrix.setPosition(at.origin.x / INCH, top.height / INCH, at.origin.y / INCH);
    const solid = topSolid(top);
    const standing = splashSolid(top);
    const stone = this.stoneMesh(top, solid);
    const splash = this.stoneMesh(top, standing);
    const around = furnish(top, this.looks);
    group.add(stone, splash, ...around);
    group.traverse((o) => (o.userData.top = top.id));
    const walls = around.find((m) => m.material === this.looks.wall);
    if (walls) walls.visible = this.showWalls;
    return { top, group, stone, splash, walls, sideOf: new Map([[stone, solid.sideOf], [splash, standing.sideOf]]) };
  }

  private stoneMesh(top: Top, solid: Solid): THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial> {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(solid.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(solid.normals, 3));
    const uvs = new Float32Array(solid.uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      // a mirrored top is still cut from the front of the slab, so its pattern is not mirrored
      const u = solid.uvs[i]! * (top.mirrored ? -1 : 1);
      const v = solid.uvs[i + 1]!;
      uvs[i] = top.grain === 90 ? v : u;
      uvs[i + 1] = top.grain === 90 ? -u : v;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(solid.indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial());
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  private material(design: Design, top: Top): { key: string; material: THREE.MeshPhysicalMaterial } {
    const photo = design.materials.find((m) => m.key === top.material);
    const key = `${top.material} ${top.finish} ${photo ? `${photo.width}x${photo.height}` : ''}`;
    let material = this.materials.get(key);
    if (!material) {
      const polished = top.finish === 'polished';
      material = lit(new THREE.MeshPhysicalMaterial({
        map: photo ? photoTexture(photo, INCH, () => this.draw()) : stoneTexture(top.material, () => this.draw()),
        roughness: polished ? 0.16 : 0.62,
        clearcoat: polished ? 0.35 : 0,
        clearcoatRoughness: 0.08,
      }), this.ambient);
      this.materials.set(key, material);
    }
    return { key, material };
  }

  private mark(d: Drawn | undefined, side: number | null, item: number | null): void {
    for (const o of [...this.marks.children]) {
      this.marks.remove(o);
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry.dispose();
        o.material.dispose();
      }
    }
    if (!d) return;
    const loop = (ring: { x: number; y: number }[], y: number) => {
      const points = ring.map((p) => new THREE.Vector3(p.x / INCH, y, p.y / INCH));
      this.marks.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: PICK })));
    };
    const cut = stoneOutline(d.top);
    loop(roundedOutline(cut.points, cut.radii).ring, 0.06);
    const cutout = d.top.cutouts.find((c) => c.id === item);
    const seam = d.top.seams.find((s) => s.id === item);
    if (cutout) [0.9, 1, 1.1].forEach((grow) => loop(cutoutRing(d.top, cutout, grow * INCH), 0.32));
    if (seam) loop(seamLine(d.top, seam), 0.08);
    if (side !== null) for (const [mesh, sideOf] of d.sideOf) {
      const shape = (mesh as Drawn['stone']).geometry;
      const from = shape.index!.array;
      const picked: number[] = [];
      sideOf.forEach((s, i) => s === side && picked.push(from[3 * i]!, from[3 * i + 1]!, from[3 * i + 2]!));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', shape.getAttribute('position').clone());
      geometry.setIndex(picked);
      this.marks.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        color: PICK, transparent: true, opacity: 0.45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      })));
    }
    for (const o of this.marks.children) {
      o.matrixAutoUpdate = false;
      o.matrix.copy(d.group.matrix);
    }
  }

  private extent(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const d of this.drawn.values()) {
      d.group.updateMatrixWorld(true);
      box.expandByObject(d.stone);
      if (d.splash.geometry.index!.count) box.expandByObject(d.splash);
      if (d.top.cabinets) box.min.y = 0;
    }
    return box;
  }

  private aimSun(): void {
    const box = this.extent();
    if (box.isEmpty()) return;
    const middle = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2 + 40;
    this.sun.target.position.copy(middle);
    this.sun.position.copy(middle).add(new THREE.Vector3(0.45, 1.25, 0.8).normalize().multiplyScalar(r * 2));
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 4 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sky.target.position.copy(middle);
    this.sky.position.copy(this.sun.position);
    Object.assign(this.sky.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 4 });
    this.sky.shadow.camera.updateProjectionMatrix();
    const wide = Math.max(200, r * 2.6);
    this.floor.position.set(middle.x, 0, middle.z);
    this.floor.scale.setScalar(wide);
    this.floor.material.map!.repeat.set((2 * wide) / FLOOR_SIZE, (2 * wide) / FLOOR_SIZE);
  }

  private pick(e: PointerEvent): void {
    const b = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera);
    const solid = [...this.drawn.values()].flatMap((d) => d.group.children.filter((o) => o !== d.walls));
    const hit = ray.intersectObjects(solid, false)[0];
    const d = hit && this.drawn.get(hit.object.userData.top as number);
    if (!hit || !d) return this.onPick(null, null, null);
    // anything seen inside or on an opening belongs to that cutout
    const p = hit.point.clone().applyMatrix4(d.group.matrix.clone().invert());
    const at = { x: p.x * INCH, y: p.z * INCH };
    const cutout = d.sideOf.has(hit.object) || p.y > -14 ? d.top.cutouts.find((c) => insideOf(at, cutoutRing(d.top, c, INCH / 2))) : undefined;
    if (cutout) return this.onPick(d.top.id, null, cutout.id);
    const side = d.sideOf.get(hit.object)?.[hit.faceIndex!] ?? -1;
    this.onPick(d.top.id, side < 0 ? null : side, null);
  }
}

/** Fades the floor into the background, so it has no edge. */
function fade(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(128, 128, 40, 128, 128, 127);
  g.addColorStop(0, '#fff');
  g.addColorStop(1, '#000');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}
