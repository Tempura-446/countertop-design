import { cutoutRing, isRound, seamLine, stoneOutline } from '../geometry/cutouts';
import { bounds, outlineOf, ringGap, segmentGap, sideNames } from '../geometry/outline';
import { roundedOutline } from '../geometry/solid';
import { INCH } from '../geometry/units';
import type { Design, Top } from './design';

export interface Warning {
  topId: number;
  item: number | null;
  text: string;
}

const SLAB = { long: 126 * INCH, short: 63 * INCH };
const SEAM_CLEAR = 3 * INCH;
const STRIP_CLEAR = 2 * INCH;
const SUPPORT = 10 * INCH;

/** Advice for the person drawing. None of it stops them. */
export const warnings = (design: Design): Warning[] => design.tops.flatMap(warningsFor);

function warningsFor(top: Top): Warning[] {
  const found: Warning[] = [];
  const say = (text: string, item: number | null = null) => found.push({ topId: top.id, item, text: `${top.name}: ${text}` });
  const outline = outlineOf(top);
  const names = sideNames(top.shape, outline.length);
  const { w, h } = bounds(outline);
  if ((Math.max(w, h) > SLAB.long || Math.min(w, h) > SLAB.short) && top.seams.length === 0) {
    say('larger than a typical 126 x 63" slab. Add a seam where you would like one.');
  }
  const cut = stoneOutline(top);
  const edge = roundedOutline(cut.points, cut.radii).ring;
  const rings = top.cutouts.filter((c) => c.kind !== 'farmhouse').map((c) => ({ c, ring: cutoutRing(top, c) }));
  for (const { c, ring } of rings) {
    // a point touching the limit is fine
    if (!isRound(c) && ringGap(ring, edge) < STRIP_CLEAR - 10) say(`less than 2" of stone beside ${c.name.toLowerCase()}. It may crack.`, c.id);
  }
  const large = top.cutouts.filter((c) => !isRound(c)).map((c) => ({ c, ring: cutoutRing(top, c) }));
  large.forEach(({ c, ring }, i) => {
    for (const o of large.slice(0, i)) {
      if (ringGap(ring, o.ring) < STRIP_CLEAR - 10) say(`less than 2" of stone between ${o.c.name.toLowerCase()} and ${c.name.toLowerCase()}. It may crack.`, c.id);
    }
  });
  top.seams.forEach((s) => {
    const [a, b] = seamLine(top, s);
    for (const { c, ring } of rings) {
      const gap = Math.min(...ring.map((p, i) => segmentGap(a, b, p, ring[(i + 1) % ring.length]!)));
      if (gap < SEAM_CLEAR - 10) say(`a seam is less than 3" from ${c.name.toLowerCase()}.`, s.id);
    }
    cut.points.forEach((p, i) => {
      if (cut.sides[i] === -1 && segmentGap(a, b, p, cut.points[(i + 1) % cut.points.length]!) < SEAM_CLEAR - 10) {
        if (!found.some((f) => f.item === s.id)) say('a seam is less than 3" from the farmhouse sink.', s.id);
      }
    });
  });
  top.edges.forEach((e, i) => {
    if (e.kind === 'finished' && e.build !== 'waterfall' && e.overhang > SUPPORT) say(`${names[i]!.toLowerCase()} hangs over more than 10". It needs support.`);
  });
  return found;
}
