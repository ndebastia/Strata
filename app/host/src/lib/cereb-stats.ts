// Cereb (patch 0004): how the progression panel words a probability.

/** A probability as the panel shows it: two decimals, bounded below them, since it is never zero. */
export function pShown(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return 'p non calculé';
  return p < 0.01 ? 'p < 0,01' : `p = ${p.toFixed(2).replace('.', ',')}`;
}
