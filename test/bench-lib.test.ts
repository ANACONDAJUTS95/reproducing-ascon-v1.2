/**
 * Tests for the benchmark helper modules:
 *  - scripts/lib/git-status.ts: dirty-flag path filtering (Milestone 4b fix)
 *  - scripts/lib/cluster.ts: fast/slow core split for the core probe
 */

import { describe, it, expect } from "vitest";
import { filterDirtyPaths, isGeneratedPath, parsePorcelainZ } from "../scripts/lib/git-status.js";
import { splitAtLargestGap } from "../scripts/lib/cluster.js";

describe("Dirty-flag filtering", () => {
  it("parses porcelain -z output, including paths with spaces and renames", () => {
    const output = " M src/aead.ts\0?? notes/my file.txt\0R  new/name.ts\0old/name.ts\0 D gone.ts\0";
    expect(parsePorcelainZ(output)).toEqual([
      { code: " M", path: "src/aead.ts" },
      { code: "??", path: "notes/my file.txt" },
      { code: "R ", path: "new/name.ts" },
      { code: " D", path: "gone.ts" },
    ]);
  });

  it("a tree whose only changes are generated outputs is clean", () => {
    const output = [
      " M bench/results/ts/raw.csv",
      " M bench/results/ts/summary.csv",
      " M bench/results/ts/environment.json",
      "?? bench/results/probe/windows.csv",
      " M reports/milestone-4.md",
      " M reports/kat-verification.md",
      "?? dist-bench/scripts/bench-ts.js",
    ].join("\0");
    expect(filterDirtyPaths(parsePorcelainZ(output))).toEqual([]);
  });

  it("changes outside the generated paths are kept and listed", () => {
    const output = [" M bench/results/ts/raw.csv", " M src/permutation.tuned.ts", "?? scripts/new.ts", " M bench/config.json"].join("\0");
    expect(filterDirtyPaths(parsePorcelainZ(output))).toEqual(["bench/config.json", "scripts/new.ts", "src/permutation.tuned.ts"]);
  });

  it("only real prefixes match: look-alike names are NOT ignored", () => {
    expect(isGeneratedPath("reports/milestone-4.md")).toBe(true);
    expect(isGeneratedPath("bench/results/c/environment.txt")).toBe(true);
    expect(isGeneratedPath("reports-old/notes.md")).toBe(false);
    expect(isGeneratedPath("bench/results.md")).toBe(false);
    expect(isGeneratedPath("src/reports/x.ts")).toBe(false);
    expect(isGeneratedPath("bench\\results\\ts\\raw.csv")).toBe(true); // Windows separators
  });

  it("empty output means clean", () => {
    expect(filterDirtyPaths(parsePorcelainZ(""))).toEqual([]);
  });
});

describe("Core-group split", () => {
  it("separates two clear clusters at the largest relative gap", () => {
    // 4 fast CPUs (~200 ns) and 4 slow CPUs (~330 ns), interleaved.
    const ns = [201, 330, 199, 335, 202, 328, 198, 331];
    const split = splitAtLargestGap(ns);
    expect(split.low).toEqual([0, 2, 4, 6]);
    expect(split.high).toEqual([1, 3, 5, 7]);
    expect(split.lowMax).toBe(202);
    expect(split.highMin).toBe(328);
    expect(split.gapRatio).toBeCloseTo(328 / 202, 10);
  });

  it("reports a small gap ratio when there are no real clusters", () => {
    const split = splitAtLargestGap([100, 101, 102, 103]);
    expect(split.gapRatio).toBeLessThan(1.02);
  });

  it("rejects too few or non-positive values", () => {
    expect(() => splitAtLargestGap([1])).toThrow(RangeError);
    expect(() => splitAtLargestGap([1, 0])).toThrow(RangeError);
  });
});
