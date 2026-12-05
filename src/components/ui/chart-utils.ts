export type Point = { x: number; y: number };

const compact = (value: number) => Math.round(value * 100) / 100;

/** Point on a circle. 0° is 12 o'clock, angles grow clockwise. */
export function pointOnCircle(cx: number, cy: number, r: number, angle: number): Point {
  const radians = (angle * Math.PI) / 180;
  return {
    x: cx + r * Math.sin(radians),
    y: cy - r * Math.cos(radians),
  };
}

/** Convert a gap measured in pixels into the matching angle on a circle. */
export function gapToDegrees(pixels: number, r: number) {
  return (pixels / r) * (180 / Math.PI);
}

/** SVG path for a clockwise arc between two angles. */
export function arcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = pointOnCircle(cx, cy, r, startAngle);
  const end = pointOnCircle(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${compact(start.x)} ${compact(start.y)}`,
    `A ${r} ${r} 0 ${largeArc} 1 ${compact(end.x)} ${compact(end.y)}`,
  ].join(' ');
}

/**
 * Whole-number shares that always add up to 100, using the largest-remainder
 * method so no category is silently lost to rounding.
 */
export function percentShares(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);

  const exact = values.map((value) => (value / total) * 100);
  const shares = exact.map(Math.floor);
  let remainder = 100 - shares.reduce((sum, value) => sum + value, 0);

  const byFraction = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);

  for (let step = 0; remainder > 0; step += 1) {
    shares[byFraction[step % byFraction.length].index] += 1;
    remainder -= 1;
  }

  return shares;
}
