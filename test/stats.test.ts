/**
 * Tests for the benchmark statistics helpers (scripts/lib/stats.ts).
 *
 * Expected values are worked out by hand with the type-7 rule
 * (position h = (n - 1) * p, linear interpolation), the same rule as
 * R's default quantile() and NumPy's default percentile().
 */

import { describe, it, expect } from "vitest";
import { median, quantile, quartiles, sortedCopy } from "../scripts/lib/stats.js";

describe("Stats", () => {
  it("median of an odd count is the middle value", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([7])).toBe(7);
  });

  it("median of an even count is the average of the two middle values", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([10, 20])).toBe(15);
  });

  it("quartiles of 1..5: positions 1, 2, 3 -> exact values 2, 3, 4", () => {
    expect(quartiles([1, 2, 3, 4, 5])).toEqual({ q1: 2, median: 3, q3: 4, iqr: 2 });
  });

  it("quartiles of 1..4: positions 0.75 and 2.25 are interpolated", () => {
    // Q1: h = 3 * 0.25 = 0.75 -> 1 + 0.75 * (2 - 1) = 1.75
    // Q3: h = 3 * 0.75 = 2.25 -> 3 + 0.25 * (4 - 3) = 3.25
    expect(quartiles([4, 3, 2, 1])).toEqual({ q1: 1.75, median: 2.5, q3: 3.25, iqr: 1.5 });
  });

  it("an outlier moves the mean a lot but the median and quartiles very little", () => {
    const steady = [100, 101, 102, 103, 104, 105, 106, 107, 108];
    const withOutlier = [...steady.slice(0, 8), 10_000];
    expect(median(withOutlier)).toBe(104);
    expect(quartiles(withOutlier).q1).toBe(quartiles(steady).q1);
  });

  it("quantile endpoints are the minimum and maximum", () => {
    expect(quantile([3, 9, 1, 5], 0)).toBe(1);
    expect(quantile([3, 9, 1, 5], 1)).toBe(9);
  });

  it("all-equal samples give zero IQR", () => {
    expect(quartiles([2, 2, 2, 2, 2])).toEqual({ q1: 2, median: 2, q3: 2, iqr: 0 });
  });

  it("does not modify the input array", () => {
    const samples = [3, 1, 2];
    median(samples);
    quartiles(samples);
    expect(samples).toEqual([3, 1, 2]);
    expect(sortedCopy(samples)).toEqual([1, 2, 3]);
    expect(samples).toEqual([3, 1, 2]);
  });

  it("rejects empty samples, non-finite values and bad fractions", () => {
    expect(() => median([])).toThrow(RangeError);
    expect(() => median([1, Number.NaN])).toThrow(RangeError);
    expect(() => median([1, Number.POSITIVE_INFINITY])).toThrow(RangeError);
    expect(() => quantile([1, 2], 1.5)).toThrow(RangeError);
    expect(() => quantile([1, 2], -0.1)).toThrow(RangeError);
  });
});
