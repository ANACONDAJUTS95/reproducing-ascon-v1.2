/**
 * Small statistics helpers for the benchmarks: median and quartiles.
 *
 * WHY MEDIAN AND QUARTILES (not mean and standard deviation)? Timing
 * samples are skewed: most runs are close together, but now and then the
 * operating system interrupts the process, the garbage collector runs, or
 * the CPU changes frequency, and a sample becomes much slower. One such
 * outlier can drag the mean a long way, while the median (the middle value)
 * barely moves. The quartiles Q1 and Q3 (25% and 75% points) show the
 * spread of the "typical" samples; Q3 - Q1 is the interquartile range (IQR).
 *
 * QUANTILE METHOD: linear interpolation between the two closest ranks
 * (the "type 7" definition, which is the default in R, NumPy and
 * spreadsheet QUARTILE.INC). For sorted values s[0..n-1] and a fraction p,
 * the position is h = (n - 1) * p, and the result is
 *   s[floor(h)] + (h - floor(h)) * (s[floor(h) + 1] - s[floor(h)]).
 */

/** Median and quartiles of a set of samples. */
export interface Quartiles {
  /** 25th percentile. */
  readonly q1: number;
  /** 50th percentile (the median). */
  readonly median: number;
  /** 75th percentile. */
  readonly q3: number;
  /** Interquartile range, q3 - q1. */
  readonly iqr: number;
}

/**
 * Returns a sorted COPY of the values (ascending). The input is not modified.
 *
 * @param values - Finite numbers (at least one).
 * @returns New sorted array.
 * @throws RangeError if the array is empty or contains NaN / Infinity.
 */
export function sortedCopy(values: readonly number[]): number[] {
  if (values.length === 0) {
    throw new RangeError("Cannot compute statistics of an empty sample");
  }
  for (const value of values) {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Samples must be finite numbers, got ${value}`);
    }
  }
  return [...values].sort((a, b) => a - b);
}

/**
 * Computes the p-quantile with linear interpolation (type 7).
 *
 * @param values - Samples (any order; not modified).
 * @param p - Fraction between 0 and 1 (0.5 = median, 0.25 = Q1, 0.75 = Q3).
 * @returns The interpolated quantile.
 * @throws RangeError for an empty sample, non-finite values, or p outside [0, 1].
 */
export function quantile(values: readonly number[], p: number): number {
  if (!(p >= 0 && p <= 1)) {
    throw new RangeError(`Quantile fraction must be between 0 and 1, got ${p}`);
  }
  const sorted = sortedCopy(values);
  const position = (sorted.length - 1) * p;
  const lowerIndex = Math.floor(position);
  const fraction = position - lowerIndex;
  const lower = sorted[lowerIndex]!;
  if (fraction === 0) {
    return lower;
  }
  const upper = sorted[lowerIndex + 1]!;
  return lower + fraction * (upper - lower);
}

/**
 * Computes the median (middle value; average of the two middle values for
 * an even count).
 *
 * @param values - Samples (any order; not modified).
 * @returns The median.
 */
export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/**
 * Computes Q1, median, Q3 and the IQR in one call.
 *
 * @param values - Samples (any order; not modified).
 * @returns The quartiles.
 */
export function quartiles(values: readonly number[]): Quartiles {
  const q1 = quantile(values, 0.25);
  const q3 = quantile(values, 0.75);
  return { q1, median: median(values), q3, iqr: q3 - q1 };
}
