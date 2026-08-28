import { AllocationError } from './errors';

/**
 * Deterministic largest-remainder allocation of an integer magnitude `total`
 * over `weights` non-negative **integer** weights.
 *
 * Guarantees (all BigInt-exact, no floats):
 *   - `sum(allocateMagnitude(total, weights)) === total` always.
 *   - proportions follow the weights as closely as the minor-unit resolution
 *     allows; the remainder (`total mod sum(weights)`) is distributed one unit
 *     at a time to the parts with the **largest** exact residual (Hare /
 *     largest-remainder), tie-broken by ascending weight index so the result is
 *     fully deterministic.
 *   - No minor unit is ever created or destroyed.
 *
 * `total` must be non-negative; the caller (Money) splits the magnitude and
 * applies the sign externally so negative totals are allocated symmetrically.
 */
export function allocateMagnitude(
  total: bigint,
  weights: ReadonlyArray<number | bigint>,
): bigint[] {
  if (total < 0n) throw new AllocationError('total must be non-negative');
  if (weights.length === 0) throw new AllocationError('at least one weight is required');

  const ws = weights.map(toNonNegativeIntegerWeight);
  const totalWeight = ws.reduce((a, b) => a + b, 0n);
  if (totalWeight === 0n) throw new AllocationError('sum of weights must be greater than zero');

  // Biggest units = floor(total * w_i / totalWeight), BigInt-exact.
  const shares = ws.map((w) => (total * w) / totalWeight);

  const distributed = shares.reduce((a, b) => a + b, 0n);
  // 0 <= leftover < weights.length (each fractional part is < 1)
  const leftover = total - distributed;

  if (leftover > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AllocationError('leftover exceed Number.MAX_SAFE_INTEGER');
  }

  // Rank parts by largest residual (total*w_i mod totalWeight), tie-break by index.
  const byResidual = ws
    .map((w, i) => ({ index: i, residual: (total * w) % totalWeight }))
    .sort((a, b) =>
      b.residual === a.residual ? a.index - b.index : b.residual > a.residual ? 1 : -1,
    );

  const count = Number(leftover);
  for (let k = 0; k < count; k++) {
    const part = byResidual[k];
    if (part === undefined) break; // unreachable; defensive under noUncheckedIndexedAccess
    shares[part.index] = (shares[part.index] ?? 0n) + 1n;
  }

  return shares;
}

function toNonNegativeIntegerWeight(value: number | bigint, index: number): bigint {
  if (typeof value === 'bigint') {
    if (value < 0n) throw new AllocationError(`weight[${index}] is negative`);
    return value;
  }
  if (Number.isInteger(value) && value >= 0) return BigInt(value);
  throw new AllocationError(`weight[${index}] must be a non-negative integer`);
}