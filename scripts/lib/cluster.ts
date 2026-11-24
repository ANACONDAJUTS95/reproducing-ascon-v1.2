/**
 * Splits one-dimensional measurements into two groups at the largest gap.
 *
 * Used by the core probe: on a hybrid CPU, the per-CPU times (or
 * frequencies) form two clusters, e.g. fast Zen 5 cores and slower Zen 5c
 * cores. Sorting the values and cutting at the biggest RELATIVE jump
 * between neighbours separates the clusters without choosing a threshold
 * by hand. The size of that jump (gapRatio) says how clear the split is:
 * close to 1 means there are no real clusters.
 */

/** Result of a two-way split. */
export interface TwoGroupSplit {
  /** Indices (into the input) of the group with the SMALLER values. */
  readonly low: number[];
  /** Indices of the group with the LARGER values. */
  readonly high: number[];
  /** Largest value of the low group. */
  readonly lowMax: number;
  /** Smallest value of the high group. */
  readonly highMin: number;
  /** highMin / lowMax: how big the jump between the groups is. */
  readonly gapRatio: number;
}

/**
 * Splits positive values into two groups at the largest relative gap.
 *
 * @param values - At least two positive, finite values.
 * @returns The split.
 * @throws RangeError for fewer than two values or non-positive values.
 */
export function splitAtLargestGap(values: readonly number[]): TwoGroupSplit {
  if (values.length < 2) {
    throw new RangeError("Need at least two values to split");
  }
  if (values.some((v) => !(Number.isFinite(v) && v > 0))) {
    throw new RangeError("Values must be positive and finite");
  }
  const order = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!);
  let bestCut = 1;
  let bestRatio = 0;
  for (let k = 1; k < order.length; k++) {
    const ratio = values[order[k]!]! / values[order[k - 1]!]!;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestCut = k;
    }
  }
  const low = order.slice(0, bestCut).sort((a, b) => a - b);
  const high = order.slice(bestCut).sort((a, b) => a - b);
  return {
    low,
    high,
    lowMax: values[order[bestCut - 1]!]!,
    highMin: values[order[bestCut]!]!,
    gapRatio: bestRatio,
  };
}
