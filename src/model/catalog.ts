import { INCH } from '../geometry/units';
import type { NewCutout } from './commands';

const item = (kind: NewCutout['kind'], name: string, width: number, depth: number, radius: number, setback?: number, oval = false): NewCutout => ({
  kind, name, width: width * INCH, depth: depth * INCH, radius: radius * INCH, oval, ...(setback !== undefined && { setback: setback * INCH }),
});

/** Common opening sizes, not any maker's. */
export const CATALOG: { group: string; items: NewCutout[] }[] = [
  {
    group: 'Sinks',
    items: [
      item('undermount', 'Large single sink', 30, 18, 0.75, 3),
      item('undermount', 'Medium single sink', 23, 18, 0.75, 3),
      item('undermount', 'Double sink', 31, 18, 2, 3),
      item('undermount', 'Bar sink', 15, 15, 0.75, 4),
      item('undermount', 'Oval vanity sink', 17, 14, 0, 4, true),
      item('undermount', 'Rectangular vanity sink', 18, 13, 1, 4),
      item('dropin', 'Drop-in sink', 32, 21, 1.5, 2.25),
      item('farmhouse', 'Farmhouse sink 33"', 32.5, 19, 0.5, 0),
    ],
  },
  {
    group: 'Cooktops',
    items: [item('cooktop', 'Cooktop 30"', 28.5, 19.5, 0.5, 3), item('cooktop', 'Cooktop 36"', 34.5, 19.5, 0.5, 3)],
  },
  {
    group: 'Holes',
    items: [item('faucet', 'Faucet hole', 1.375, 1.375, 0, 23), item('hole', 'Round hole 2"', 2, 2, 0, 23), item('hole', 'Outlet hole 3"', 3, 3, 0, 23)],
  },
];
