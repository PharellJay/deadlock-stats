/** Wilson lower bound, so heroes with few matches don't top the list by luck. */
export function wilsonLower(wins: number, total: number, z = 1.96): number {
  if (!total) return 0;
  const p = wins / total;
  const denom = 1 + (z * z) / total;
  const centre = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return (centre - margin) / denom;
}
