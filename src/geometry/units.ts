/** Lengths everywhere are whole numbers of 1/10000 mm, so 1/16" is exact. */
export const MM = 10_000;
export const INCH = 254_000;

export type Unit = 'in' | 'mm';

const GLYPHS: Record<string, string> = {
  '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
};

/** "25", "25.5", ".5", "1/2", "25 1/2" or "25-1/2". */
const NUMBER = String.raw`(?:(\d+)[ -]+)?(\d+)/(\d+)|(\d+\.?\d*|\.\d+)`;
const ONE = new RegExp(`^(?:${NUMBER})$`);

function parseNumber(text: string): number | null {
  const m = ONE.exec(text.trim());
  if (!m) return null;
  if (m[4] !== undefined) return Number(m[4]);
  const bottom = Number(m[3]);
  return bottom === 0 ? null : Number(m[1] ?? 0) + Number(m[2]) / bottom;
}

/** Reads what a person types. Returns null if it is not a length. */
export function parseLength(text: string, unit: Unit): number | null {
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[½¼¾⅛⅜⅝⅞]/g, (g) => ` ${GLYPHS[g]}`)
    .replace(/[’′]/g, "'")
    .replace(/[”″]|''/g, '"')
    .trim();

  const metric = /^(.*?)\s*(mm|cm)$/.exec(s);
  if (metric) {
    const n = parseNumber(metric[1]!);
    return n === null ? null : Math.round(n * (metric[2] === 'cm' ? 10 * MM : MM));
  }

  const feet = /^(.*?)\s*(?:'|ft)\s*(.*)$/.exec(s);
  const inchText = (feet ? feet[2]! : s).replace(/\s*(?:"|in)$/, '');
  if (feet) {
    const f = parseNumber(feet[1]!);
    const i = feet[2] === '' ? 0 : parseNumber(inchText);
    return f === null || i === null ? null : Math.round((f * 12 + i) * INCH);
  }

  const n = parseNumber(inchText);
  if (n === null) return null;
  const saidInches = inchText !== s;
  return Math.round(n * (unit === 'mm' && !saidInches ? MM : INCH));
}

function sixteenths(total: number): string {
  const whole = Math.floor(total / 16);
  let top = total % 16;
  let bottom = 16;
  while (top > 0 && top % 2 === 0) {
    top /= 2;
    bottom /= 2;
  }
  if (top === 0) return `${whole}"`;
  return whole === 0 ? `${top}/${bottom}"` : `${whole} ${top}/${bottom}"`;
}

export function formatLength(n: number, unit: Unit): string {
  if (unit === 'mm') return `${Math.round((n / MM) * 10) / 10} mm`;
  return sixteenths(Math.round((n * 16) / INCH));
}

/** For long runs: 11' 9 1/2" or 2.5 m. */
export function formatFeet(n: number, unit: Unit): string {
  if (unit === 'mm') return `${Math.round(n / MM / 10) / 100} m`;
  const total = Math.round((n * 16) / INCH);
  return `${Math.floor(total / 192)}' ${sixteenths(total % 192)}`;
}

export function formatArea(a: number, unit: Unit): string {
  if (unit === 'mm') return `${(a / (1000 * MM) ** 2).toFixed(2)} m²`;
  return `${(a / (12 * INCH) ** 2).toFixed(1)} sq ft`;
}
