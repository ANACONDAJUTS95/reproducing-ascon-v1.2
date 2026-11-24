/**
 * Reads the benchmark CPU from bench/config.json (written by bench:probe).
 *
 * Precedence: environment variable ASCON_BENCH_CPU (override) ->
 * bench/config.json "cpu" -> default 2 (the Milestone 4 choice).
 * scripts/bench-c.sh follows the same rule (with CPU as an alias).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Where the CPU index came from. */
export interface BenchCpu {
  readonly cpu: number;
  readonly source: string;
}

/** Default when no config exists yet. */
export const DEFAULT_BENCH_CPU = 2;

/**
 * Determines the benchmark CPU.
 *
 * @param repoRoot - Repository root.
 * @returns CPU index and its source.
 * @throws Error if the override or config value is not a non-negative integer.
 */
export function readBenchCpu(repoRoot: string): BenchCpu {
  const override = process.env["ASCON_BENCH_CPU"];
  if (override !== undefined && override !== "") {
    return { cpu: validate(Number(override), "ASCON_BENCH_CPU"), source: "environment variable ASCON_BENCH_CPU" };
  }
  const path = join(repoRoot, "bench", "config.json");
  if (existsSync(path)) {
    const config = JSON.parse(readFileSync(path, "utf8")) as { cpu?: unknown };
    return { cpu: validate(Number(config.cpu), "bench/config.json cpu"), source: "bench/config.json" };
  }
  return { cpu: DEFAULT_BENCH_CPU, source: `default (${DEFAULT_BENCH_CPU}); bench/config.json not found` };
}

/**
 * Checks a CPU index.
 *
 * @param value - Candidate.
 * @param where - Source, for the error message.
 * @returns The value.
 */
function validate(value: number, where: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${where} must be a non-negative integer CPU index`);
  }
  return value;
}
