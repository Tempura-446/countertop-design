import { edgeSection, type Edge } from '../geometry/edges';
import { formatLength, INCH, type Unit } from '../geometry/units';

const path = (points: { x: number; y: number }[]) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x / 1e4} ${p.y / 1e4}`).join('') + 'Z';

/** A slice through the edge. The unit makes it full size with the height marked. */
export function SectionView({ edge, thickness, unit }: { edge: Edge; thickness: number; unit?: Unit }) {
  const s = edgeSection(edge, thickness);
  const mm = (n: number) => n / 1e4;
  // a tall apron is cut short, so the profile stays readable
  const height = Math.min(s.height, 4 * INCH);
  const width = unit ? s.width : 2.6 * INCH;
  const left = unit ? 36 : 2;
  return (
    <svg
      className={unit ? 'section' : 'thumb'}
      viewBox={`${-left} -3 ${mm(width) + left} ${unit ? Math.max(mm(height), 40) + 6 : 46}`}
      role="img"
      aria-label={unit ? `Edge section, ${formatLength(s.height, unit)} high` : undefined}
      aria-hidden={!unit}
    >
      <path className="stone" d={path(s.outline)} />
      {s.glue.map(([a, b], i) => <line key={i} className="glue" x1={mm(a.x)} y1={mm(a.y)} x2={mm(b.x)} y2={mm(b.y)} />)}
      {unit && (
        <g className="mark">
          <path d={`M-5 0H-9M-5 ${mm(height)}H-9M-7 0V${mm(height)}`} />
          <text x={-10} y={mm(height) / 2 + 2} textAnchor="end">{formatLength(s.height, unit).replace(' mm', '')}</text>
        </g>
      )}
    </svg>
  );
}
