import { BUILDS, layers, PROFILES } from '../geometry/edges';
import { area, localOutline, sideLengths } from '../geometry/outline';
import type { Design } from './design';

export interface Totals {
  area: number;
  /** Area of each material, by its key. */
  byMaterial: Map<string, number>;
  /** Length of all finished edge. */
  finished: number;
  byEdge: { label: string; length: number }[];
  /** Extra layers to glue under laminated edges, end to end. */
  strip: number;
  /** Length of mitered apron. */
  apron: number;
}

export function totals(design: Design): Totals {
  const t: Totals = { area: 0, byMaterial: new Map(), finished: 0, byEdge: [], strip: 0, apron: 0 };
  const groups = new Map<string, number>();
  for (const top of design.tops) {
    const a = area(localOutline(top.shape, top.dims));
    t.area += a;
    t.byMaterial.set(top.material, (t.byMaterial.get(top.material) ?? 0) + a);
    sideLengths(top.shape, top.dims).forEach((length, i) => {
      const e = top.edges[i]!;
      if (e.kind !== 'finished') return;
      t.finished += length;
      t.strip += length * (layers(e.build) - 1);
      if (e.build === 'mitered') t.apron += length;
      const label = `${PROFILES[e.profile]}, ${BUILDS[e.build].toLowerCase()}`;
      groups.set(label, (groups.get(label) ?? 0) + length);
    });
  }
  t.byEdge = [...groups].map(([label, length]) => ({ label, length }));
  return t;
}
