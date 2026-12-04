export function roundToIncrement(value: number, increment: number): number {
  if (increment <= 0) throw new RangeError("increment must be positive");
  return Math.round(value / increment) * increment;
}
