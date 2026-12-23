import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Pt } from '../geometry/edges';
import { localOutline, placement } from '../geometry/outline';
import { insetOutline, topSolid } from '../geometry/solid';
import { INCH } from '../geometry/units';
import type { Design, Top } from '../model/design';
import { photoTexture, stoneTexture } from './textures';

export const LOOKS = {
  corner: { name: 'Corner', from: [0.75, 0.75, 1] },
  front: { name: 'Front', from: [0, 0.35, 1] },
  left: { name: 'Left', from: [-1, 0.45, 0.35] },
  right: { name: 'Right', from: [1, 0.45, 0.35] },
  above: { name: 'Above', from: [0, 1, 0.001] },
} as const;
export type Look = keyof typeof LOOKS;

const TOE_HEIGHT = 4;
const TOE_DEPTH = 3 * INCH;
const BACKGROUND = '#d3d8da';
const PICK = '#0b6fb8';

interface Drawn {
  top: Top;
  group: THREE.Group;
  stone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  sideOf: number[];
}

/** Draws the design. It keeps no sizes: every change comes in through update(). */
export class Scene3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 20_000);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight('#ffffff', 1.9);
  private readonly drawn = new Map<number, Drawn>();
  private readonly materials = new Map<string, THREE.MeshPhysicalMaterial>();
  private readonly marks = new THREE.Group();
  private readonly cabinet = new THREE.MeshStandardMaterial({ color: '#8d9a94', roughness: 0.7 });
  private readonly toe = new THREE.MeshStandardMaterial({ color: '#4c5552', roughness: 0.9 });
  private readonly environment: THREE.WebGLRenderTarget;
  private look: Look = 'corner';
  private queued = 0;
  private press: { x: number; y: number } | null = null;

  /** Throws when the computer cannot show 3D. */
  constructor(private readonly box: HTMLElement, private readonly onPick: (top: number | null, side: number | null) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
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
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.3;
    this.sun.shadow.radius = 4;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40_000, 40_000), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor, this.sun, this.sun.target, this.marks);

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  update(design: Design, topId: number | null, side: number | null): void {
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
      d.stone.material = material;
    }
    for (const [key, m] of this.materials) {
      if (inUse.has(key)) continue;
      m.map?.dispose();
      m.dispose();
      this.materials.delete(key);
    }
    this.mark(topId === null ? undefined : this.drawn.get(topId), side);
    this.aimSun();
    this.draw();
  }

  lookFrom(look: Look = this.look): void {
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

  /** A clean picture, without the selection marks. */
  async picture(): Promise<Uint8Array> {
    const size = this.renderer.getSize(new THREE.Vector2());
    const width = 2400;
    const height = Math.round((width * size.y) / size.x);
    this.marks.visible = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
    const blob = new Promise<Blob | null>((done) => this.renderer.domElement.toBlob(done, 'image/png'));
    this.marks.visible = true;
    this.resize(size.x, size.y);
    const image = await blob;
    if (!image) throw new Error('The picture could not be made.');
    return new Uint8Array(await image.arrayBuffer());
  }

  dispose(): void {
    cancelAnimationFrame(this.queued);
    this.controls.dispose();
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

  private draw(): void {
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.renderer.render(this.scene, this.camera);
      this.box.dataset.drawn = String(this.drawn.size);
    });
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
    const stone = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial());
    stone.castShadow = stone.receiveShadow = true;
    group.add(stone);
    if (top.cabinets) this.addCabinets(group, top);
    group.traverse((o) => (o.userData.top = top.id));
    return { top, group, stone, sideOf: solid.sideOf };
  }

  private addCabinets(group: THREE.Group, top: Top): void {
    const outline = localOutline(top.shape, top.dims);
    const setBack = (more: number) => insetOutline(outline, top.edges.map((e) => (e.kind === 'finished' ? e.overhang + more : 0)));
    const block = (points: Pt[], from: number, to: number, material: THREE.Material) => {
      const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x / INCH, p.y / INCH)));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false });
      geometry.rotateX(Math.PI / 2);
      geometry.translate(0, -from, 0);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    };
    const floor = top.height / INCH;
    const under = top.thickness / INCH;
    const box = setBack(0);
    const kick = setBack(TOE_DEPTH);
    // a ledge too narrow for a cabinet simply has none
    if (!box || floor - under <= TOE_HEIGHT + 1) return;
    block(box, under, kick ? floor - TOE_HEIGHT : floor, this.cabinet);
    if (kick) block(kick, floor - TOE_HEIGHT, floor, this.toe);
  }

  private material(design: Design, top: Top): { key: string; material: THREE.MeshPhysicalMaterial } {
    const photo = design.materials.find((m) => m.key === top.material);
    const key = `${top.material} ${top.finish} ${photo ? `${photo.width}x${photo.height}` : ''}`;
    let material = this.materials.get(key);
    if (!material) {
      const polished = top.finish === 'polished';
      material = new THREE.MeshPhysicalMaterial({
        map: photo ? photoTexture(photo, INCH, () => this.draw()) : stoneTexture(top.material),
        roughness: polished ? 0.16 : 0.62,
        clearcoat: polished ? 0.35 : 0,
        clearcoatRoughness: 0.08,
      });
      this.materials.set(key, material);
    }
    return { key, material };
  }

  private mark(d: Drawn | undefined, side: number | null): void {
    for (const o of [...this.marks.children]) {
      this.marks.remove(o);
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry.dispose();
        o.material.dispose();
      }
    }
    if (!d) return;
    const outline = localOutline(d.top.shape, d.top.dims).map((p) => new THREE.Vector3(p.x / INCH, 0.06, p.y / INCH));
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline), new THREE.LineBasicMaterial({ color: PICK }));
    this.marks.add(line);
    if (side !== null) {
      const from = d.stone.geometry.index!.array;
      const picked: number[] = [];
      d.sideOf.forEach((s, i) => s === side && picked.push(from[3 * i]!, from[3 * i + 1]!, from[3 * i + 2]!));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', d.stone.geometry.getAttribute('position').clone());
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
      box.expandByObject(d.group);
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
  }

  private pick(e: PointerEvent): void {
    const b = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera);
    const hit = ray.intersectObjects([...this.drawn.values()].map((d) => d.group))[0];
    const d = hit && this.drawn.get(hit.object.userData.top as number);
    if (!hit || !d) return this.onPick(null, null);
    const side = hit.object === d.stone ? d.sideOf[hit.faceIndex!]! : -1;
    this.onPick(d.top.id, side < 0 ? null : side);
  }
}
