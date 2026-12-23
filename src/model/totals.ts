import { BUILDS, layers, PROFILES } from '../geometry/edges';
import { area, lengthsOf, outlineOf } from '../geometry/outline';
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
  /** Stone in waterfall ends. */
  waterfall: number;
  /** Stone and length of backsplash. */
  splash: { area: number; length: number };
}

export function totals(design: Design): Totals {
  const t: Totals = { area: 0, byMaterial: new Map(), finished: 0, byEdge: [], strip: 0, apron: 0, waterfall: 0, splash: { area: 0, length: 0 } };
  const groups = new Map<string, number>();
  for (const top of design.tops) {
    const outline = outlineOf(top);
    const a = area(outline);
    t.area += a;
    t.byMaterial.set(top.material, (t.byMaterial.get(top.material) ?? 0) + a);
    lengthsOf(outline).forEach((whole, i) => {
      const e = top.edges[i]!;
      if (e.kind === 'wall' && e.splash > 0) {
        t.splash.length += whole;
        t.splash.area += whole * e.splash;
      }
      if (e.kind !== 'finished') return;
      // a farmhouse sink takes the place of its stretch of edge
      const length = top.cutouts.reduce((l, c) => (c.kind === 'farmhouse' && c.side === i ? l - c.width : l), whole);
      if (e.build === 'waterfall') t.waterfall += length * top.height;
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
