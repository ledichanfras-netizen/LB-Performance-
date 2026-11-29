/**
 * Formats recorded assessment metrics without rounding away real decimal precision.
 * Removes IEEE-754 floating-point noise while preserving all recorded decimal digits.
 */
export function formatExactMetric(value: unknown, minDecimals = 0): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return value === undefined || value === null ? '' : String(value);
  }
  const clean = Number(value.toPrecision(12));
  const raw = Object.is(clean, -0) ? '0' : String(clean);
  if (minDecimals <= 0) return raw;
  const dotIndex = raw.indexOf('.');
  const currentDecimals = dotIndex === -1 ? 0 : raw.length - dotIndex - 1;
  return currentDecimals < minDecimals ? clean.toFixed(minDecimals) : raw;
}
