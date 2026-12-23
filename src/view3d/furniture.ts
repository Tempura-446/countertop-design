import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { cutoutCenter, cutoutRing, radiusAt, seamLine, tangent, type Cutout } from '../geometry/cutouts';
import type { Edge, Pt } from '../geometry/edges';
import { frameOf, lengthsOf, outlineOf, sideNames, type Frame } from '../geometry/outline';
import { insetOutline, roundedOutline } from '../geometry/solid';
import { INCH } from '../geometry/units';
import type { Top } from '../model/design';
import { lit } from './refine';

/** Everything around the stone, in inches, with the stone's surface at y = 0. */

const TOE_HEIGHT = 4;
const TOE_DEPTH = 3;
const DOOR = 18;
const DRAWER = 6;
const BOWL = 9;
/** How far a farmhouse sink's front reaches below the stone. */
const APRON = BOWL + 1;
const WALL = 96;
const WALL_PAST = 24;

export function makeLooks(ambient: { value: number }) {
  const m = (p: THREE.MeshStandardMaterialParameters) => lit(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...p }), ambient);
  return {
    cabinet: m({ color: '#8b9a93', roughness: 0.5 }),
    toe: m({ color: '#3c4341', roughness: 0.9 }),
    steel: m({ color: '#c3c7ca', roughness: 0.27, metalness: 1 }),
    sink: m({ color: '#d3d6d8', roughness: 0.42, metalness: 0.7 }),
    dark: m({ color: '#4a4e51', roughness: 0.35, metalness: 1 }),
    ceramic: m({ color: '#f3f2ee', roughness: 0.15 }),
    glass: m({ color: '#0d0e10', roughness: 0.06 }),
    ring: m({ color: '#6d7276', roughness: 0.4 }),
    seam: m({ color: '#6f6c68', roughness: 0.8, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    wall: m({ color: '#e8e5de', roughness: 0.95, side: THREE.FrontSide }),
  };
}
export type Looks = ReturnType<typeof makeLooks>;
type LookName = keyof Looks;

const inches = (p: Pt): Pt => ({ x: p.x / INCH, y: p.y / INCH });

/** Collects shapes so each material becomes a single mesh. */
class Parts {
  private readonly made = new Map<LookName, THREE.BufferGeometry[]>();

  add(look: LookName, geometry: THREE.BufferGeometry, place?: THREE.Matrix4): void {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (place) g.applyMatrix4(place);
    if (g.getAttribute('normal') === undefined) g = toCreasedNormals(g, 0.7);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    this.made.set(look, [...(this.made.get(look) ?? []), g]);
  }

  meshes(looks: Looks): THREE.Mesh[] {
    return [...this.made].map(([look, all]) => {
      const mesh = new THREE.Mesh(mergeGeometries(all), looks[look]);
      all.forEach((g) => g.dispose());
      mesh.receiveShadow = true;
      mesh.castShadow = look !== 'wall' && look !== 'seam';
      return mesh;
    });
  }
}

/**
 * Joins rings of equal length. Going up, the surface faces out; going down, it
 * faces in, so a sink runs up its outside, over the rim and down into the bowl.
 */
function loft(rings: { ring: Pt[]; y: number }[], close: boolean): THREE.BufferGeometry {
  const at: number[] = [];
  const put = (p: Pt, y: number) => at.push(p.x, y, p.y);
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k]!;
    const b = rings[k + 1]!;
    a.ring.forEach((p, i) => {
      const j = (i + 1) % a.ring.length;
      put(p, a.y); put(b.ring[i]!, b.y); put(a.ring[j]!, a.y);
      put(a.ring[j]!, a.y); put(b.ring[i]!, b.y); put(b.ring[j]!, b.y);
    });
  }
  if (close) {
    const { ring, y } = rings.at(-1)!;
    const c = { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length };
    ring.forEach((p, i) => { put(p, y); put(c, y); put(ring[(i + 1) % ring.length]!, y); });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  return g;
}

/** Stands something against a side: x runs along it, y up and z out of the stone. */
function against(f: Frame, along: number, y: number, out = 0): THREE.Matrix4 {
  const x = new THREE.Vector3(-f.along.x, 0, -f.along.y);
  const z = new THREE.Vector3(-f.inward.x, 0, -f.inward.y);
  return new THREE.Matrix4().makeBasis(x, new THREE.Vector3(0, 1, 0), z)
    .setPosition(f.start.x + f.along.x * along + z.x * out, y, f.start.y + f.along.y * along + z.z * out);
}

export function furnish(top: Top, looks: Looks): THREE.Mesh[] {
  const parts = new Parts();
  if (top.cabinets) cabinets(parts, top);
  top.cutouts.forEach((c) => fitting(parts, top, c));
  for (const s of top.seams) {
    const [a, b] = seamLine(top, s).map(inches) as [Pt, Pt];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = { x: (-(b.y - a.y) / len) * 0.04, y: ((b.x - a.x) / len) * 0.04 };
    const [p, q, r, t] = [[a, 1], [b, 1], [b, -1], [a, -1]].map(([o, k]) => [(o as Pt).x + n.x * (k as number), 0.01, (o as Pt).y + n.y * (k as number)]) as [number[], number[], number[], number[]];
    const line = new THREE.BufferGeometry();
    line.setAttribute('position', new THREE.Float32BufferAttribute([p, q, r, p, r, t].flat(), 3));
    parts.add('seam', line);
  }
  walls(parts, top);
  return parts.meshes(looks);
}

function cabinets(parts: Parts, top: Top): void {
  const plain = outlineOf(top);
  const hangs = (e: Edge) => e.build === 'mitered' || e.build === 'waterfall';
  const set = top.edges.map((e) => (e.kind !== 'finished' ? 0 : hangs(e) ? Math.max(e.overhang, top.thickness + INCH / 8) : e.overhang));
  const box = insetOutline(plain, set)?.map(inches);
  const kick = insetOutline(plain, set.map((s, i) => (top.edges[i]!.kind === 'finished' && top.edges[i]!.build !== 'waterfall' ? s + TOE_DEPTH * INCH : s)))?.map(inches);
  const floor = top.height / INCH;
  const under = top.thickness / INCH;
  // a ledge too narrow for a cabinet simply has none
  if (!box || floor - under <= TOE_HEIGHT + 1) return;
  const n = box.length;
  const radii = plain.map((_, i) => Math.max(0, (radiusAt(top, i) - Math.max(set[i]!, set[(i + n - 1) % n]!)) / INCH));
  const { ring } = roundedOutline(box, radii);
  const bottom = kick ? floor - TOE_HEIGHT : floor;
  // open at the top, so sinks can hang into it
  const sinks = box.map((_, i) => farmSinks(top, i, frameOf(box, i)));
  const low = sinks.some((s) => s.length > 0) ? under + APRON : under;
  parts.add('cabinet', loft([{ ring, y: -bottom }, { ring, y: -low }], false));
  if (low > under) {
    // beside a farmhouse sink the cabinet goes up to the stone; where the sink sits, it makes way
    const points: Pt[] = [];
    const round: number[] = [];
    box.forEach((p, i) => {
      points.push(p);
      round.push(radii[i]!);
      const f = frameOf(box, i);
      for (const { from, to, depth } of sinks[i]!) {
        for (const [s, d] of [[from, 0], [from, depth], [to, depth], [to, 0]] as const) {
          points.push({ x: f.start.x + f.along.x * s + f.inward.x * d, y: f.start.y + f.along.y * s + f.inward.y * d });
          round.push(0);
        }
      }
    });
    const upper = roundedOutline(points, round).ring;
    parts.add('cabinet', loft([{ ring: upper, y: -low }, { ring: upper, y: -under }], false));
  }
  if (kick) parts.add('toe', loft([{ ring: kick, y: -floor }, { ring: kick, y: -bottom }], false));

  const names = sideNames(top.shape, n);
  const lengths = lengthsOf(box);
  const longest = lengths.indexOf(Math.max(...lengths.map((l, i) => (top.edges[i]!.kind === 'finished' ? l : 0))));
  for (let i = 0; i < n; i++) {
    const e = top.edges[i]!;
    const front = top.shape === 'free' ? i === longest || lengths[i]! > 40 : /front/i.test(names[i]!);
    if (e.kind === 'finished' && e.build !== 'waterfall' && front) doors(parts, box, radii, i, -under - 0.3, -bottom + 0.2, sinks[i]!);
  }
}

/** The stretches of a cabinet front taken up by farmhouse sinks, in order along it. */
function farmSinks(top: Top, side: number, f: Frame): { from: number; to: number; depth: number }[] {
  return top.cutouts.filter((c) => c.kind === 'farmhouse' && c.side === side).map((c) => {
    const p = inches(cutoutCenter(top, c).center);
    const s = (p.x - f.start.x) * f.along.x + (p.y - f.start.y) * f.along.y;
    const half = c.width / INCH / 2 + 0.55;
    return { from: s - half, to: s + half, depth: c.depth / INCH };
  }).sort((a, b) => a.from - b.from);
}

function doors(parts: Parts, box: Pt[], radii: number[], side: number, top: number, to: number, sinks: { from: number; to: number }[]): void {
  const n = box.length;
  const f = frameOf(box, side);
  const room = (corner: number) => {
    const before = frameOf(box, (corner + n - 1) % n);
    const after = frameOf(box, corner);
    const outside = before.along.x * after.along.y - before.along.y * after.along.x > 0;
    // doors in an inside corner need space to open past each other
    return outside ? Math.max(0.4, tangent(before, after, radii[corner]!)) : 3;
  };
  const start = room(side);
  const end = f.length - room((side + 1) % n);
  let at = start;
  for (const s of sinks) {
    run(parts, f, at, s.from, top, to, true);
    run(parts, f, s.from, s.to, top - APRON + 0.2, to, false);
    at = s.to;
  }
  run(parts, f, at, end, top, to, true);
}

/** One stretch of doors, with drawers above if there is height for them. */
function run(parts: Parts, f: Frame, start: number, end: number, from: number, to: number, drawers: boolean): void {
  const wide = end - start;
  const count = Math.max(1, Math.round(wide / DOOR));
  const w = wide / count - 0.125;
  if (w < 6) return;
  const tall = from - to;
  const drawer = drawers && tall > 22 ? DRAWER : 0;
  for (let k = 0; k < count; k++) {
    const mid = start + ((k + 0.5) * wide) / count;
    if (drawer) {
      parts.add('cabinet', new THREE.BoxGeometry(w, drawer, 0.75), against(f, mid, from - drawer / 2, 0.375));
      handle(parts, against(f, mid, from - drawer / 2, 0.75), true);
    }
    const h = tall - (drawer ? drawer + 0.125 : 0);
    const y = to + h / 2;
    if (h < 6) continue;
    const rail = 2.4;
    const outer = new THREE.Shape([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([a, b]) => new THREE.Vector2(a, b)));
    if (w > 3 * rail) {
      const x = w / 2 - rail;
      const v = h / 2 - rail;
      outer.holes.push(new THREE.Path([[-x, -v], [-x, v], [x, v], [x, -v]].map(([a, b]) => new THREE.Vector2(a, b))));
    }
    parts.add('cabinet', new THREE.ExtrudeGeometry(outer, { depth: 0.75, bevelEnabled: false }), against(f, mid, y));
    parts.add('cabinet', new THREE.BoxGeometry(w - 1, h - 1, 0.4), against(f, mid, y, 0.2));
    // pairs open away from each other
    const hand = (k % 2 ? 1 : -1) * (w / 2 - rail / 2);
    handle(parts, against(f, mid + hand * (count > 1 ? -1 : 1), y + h / 2 - 5, 0.75), false);
  }
}

function handle(parts: Parts, place: THREE.Matrix4, level: boolean): void {
  const bar = new THREE.CylinderGeometry(0.2, 0.2, 5.5, 12).toNonIndexed();
  const posts = [-2, 2].map((y) => new THREE.CylinderGeometry(0.15, 0.15, 1, 8).rotateX(Math.PI / 2).translate(0, y, 0.5));
  for (const g of [bar.translate(0, 0, 1), ...posts]) parts.add('steel', level ? g.rotateZ(Math.PI / 2) : g, place);
}

/** What sits in an opening. */
function fitting(parts: Parts, top: Top, c: Cutout): void {
  const under = -top.thickness / INCH;
  const ring = (grow: number) => cutoutRing(top, c, grow * INCH).map(inches);
  const { center, frame } = cutoutCenter(top, c);
  const f: Frame = { ...frame, start: inches(center), length: 0 };
  const w = c.width / INCH;
  const d = c.depth / INCH;
  const bowl = (grow: number, y: number) => {
    const floor = under - Math.min(BOWL, Math.min(w, d) * 0.55);
    return [
      { ring: ring(grow), y }, { ring: ring(grow - 0.25), y: floor + 1 }, { ring: ring(grow - 0.55), y: floor + 0.3 },
      { ring: ring(grow - 1.2), y: floor },
    ];
  };
  const drain = () => {
    const floor = under - Math.min(BOWL, Math.min(w, d) * 0.55);
    parts.add('dark', new THREE.CylinderGeometry(1.6, 1.6, 0.1, 28).translate(f.start.x, floor + 0.05, f.start.y));
  };
  switch (c.kind) {
    case 'undermount':
      parts.add(c.oval ? 'ceramic' : 'sink', loft([{ ring: ring(1), y: under - 0.02 }, ...bowl(0.12, under - 0.02)], true));
      return drain();
    case 'dropin':
      parts.add('sink', loft([{ ring: ring(0.8), y: 0 }, { ring: ring(0.7), y: 0.22 }, { ring: ring(-0.1), y: 0.28 }, ...bowl(-0.35, 0.1)], true));
      return drain();
    case 'farmhouse':
      parts.add('ceramic', loft([{ ring: ring(0.5), y: under - APRON }, { ring: ring(0.5), y: under - 0.15 }, { ring: ring(0.35), y: under - 0.02 }, ...bowl(-0.7, under - 0.05)], true));
      return drain();
    case 'cooktop': {
      parts.add('glass', loft([{ ring: ring(0.75), y: 0 }, { ring: ring(0.75), y: 0.18 }, { ring: ring(0.68), y: 0.25 }], true));
      const spots: [number, number, number][] = [[-0.29, -0.23, 3.4], [-0.29, 0.23, 4.1], [0.29, -0.23, 4.1], [0.29, 0.23, 3.4]];
      if (w > 32) spots.push([0, 0, 5]);
      for (const [x, z, size] of spots) {
        const r = Math.min(size, w * 0.19, d * 0.21);
        for (const at of [r, r * 0.6]) parts.add('ring', new THREE.RingGeometry(at - 0.07, at, 48).rotateX(-Math.PI / 2).translate(x * w, 0.262, z * d), against(f, 0, 0));
      }
      return;
    }
    case 'faucet':
      return faucet(parts, f);
    case 'hole':
      return;
  }
}

/** Reaches towards the side it is measured from. */
function faucet(parts: Parts, f: Frame): void {
  const place = against(f, 0, 0);
  const path = new THREE.CatmullRomCurve3([[0, 0], [0, 5], [0, 10.5], [1, 13.2], [3.6, 14.4], [6.3, 13.2], [7.2, 10.8], [7.3, 9.3]].map(([z, y]) => new THREE.Vector3(0, y, z)));
  parts.add('steel', new THREE.TubeGeometry(path, 60, 0.48, 18), place);
  parts.add('steel', new THREE.CylinderGeometry(0.62, 0.62, 1.6, 24).translate(0, 8.7, 7.32), place);
  parts.add('steel', new THREE.CylinderGeometry(0.85, 1, 3.2, 28).translate(0, 1.6, 0), place);
  parts.add('steel', new THREE.CylinderGeometry(0.18, 0.22, 3.4, 14).rotateZ(-1.15).translate(2.1, 3, 0), place);
}

/** Room walls behind the sides that stand against one. They can only be seen from inside the room. */
function walls(parts: Parts, top: Top): void {
  const p = outlineOf(top).map(inches);
  const n = p.length;
  const isWall = (i: number) => top.edges[(i + n) % n]!.kind === 'wall';
  p.forEach((_, i) => {
    if (!isWall(i)) return;
    const f = frameOf(p, i);
    const from = isWall(i - 1) ? 0 : -WALL_PAST;
    const to = f.length + (isWall(i + 1) ? 0 : WALL_PAST);
    const floor = -top.height / INCH;
    const at = (s: number, y: number) => [f.start.x + f.along.x * s, y, f.start.y + f.along.y * s];
    const [a, b, c, d] = [at(from, floor), at(to, floor), at(to, floor + WALL), at(from, floor + WALL)] as const;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flat(), 3));
    parts.add('wall', g);
  });
}

