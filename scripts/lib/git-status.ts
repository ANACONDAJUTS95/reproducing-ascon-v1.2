/**
 * Git working-tree state for benchmark records, ignoring GENERATED outputs.
 *
 * WHY: the benchmark scripts write their own results (bench/results/**),
 * reports (reports/**) and build output (dist-bench/) while they run. The
 * old check ran `git status --porcelain` after writing raw.csv and
 * summary.csv, so it always saw the script's own fresh output and reported
 * "dirty": true, even right after a commit. Now only changes OUTSIDE the
 * generated paths count, and the remaining changed paths are listed.
 *
 * Parsing uses `git status --porcelain=v1 -z --untracked-files=all`:
 *   - "-z" separates entries with NUL and never quotes paths, so paths with
 *     spaces are safe;
 *   - "--untracked-files=all" lists every untracked FILE (without it, a new
 *     folder shows up only as "folder/", which hides what is inside).
 */

import { execFileSync } from "node:child_process";

/** Path prefixes (repo-relative, forward slashes) that are generated outputs. */
export const GENERATED_PATH_PREFIXES: readonly string[] = Object.freeze([
  "bench/results/",
  "bench/results-quick/",
  "reports/",
  "dist-bench/",
  "dist/",
]);

/** One changed path from `git status`. */
export interface StatusEntry {
  /** Two-character status code, e.g. " M", "??", "R ". */
  readonly code: string;
  /** Path (the NEW path for renames and copies). */
  readonly path: string;
}

/**
 * Parses the output of `git status --porcelain=v1 -z`.
 *
 * Each entry is "XY path\0". For renames/copies (X or Y is R or C), the
 * original path follows as a second NUL-terminated field, which is skipped.
 *
 * @param output - Raw command output.
 * @returns The entries.
 */
export function parsePorcelainZ(output: string): StatusEntry[] {
  const fields = output.split("\0");
  const entries: StatusEntry[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    if (field.length < 4) {
      continue; // empty trailing field
    }
    const code = field.slice(0, 2);
    entries.push({ code, path: field.slice(3) });
    if (code[0] === "R" || code[0] === "C" || code[1] === "R" || code[1] === "C") {
      i++; // skip the original path of a rename/copy
    }
  }
  return entries;
}

/**
 * True if a repo-relative path is a generated output.
 *
 * @param path - Path with forward slashes (backslashes are normalized).
 * @param prefixes - Generated path prefixes.
 * @returns Whether the path is ignored for the dirty check.
 */
export function isGeneratedPath(path: string, prefixes: readonly string[] = GENERATED_PATH_PREFIXES): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((prefix) => normalized.startsWith(prefix) || `${normalized}/` === prefix);
}

/**
 * Keeps only the changed paths that are NOT generated outputs.
 *
 * @param entries - Parsed status entries.
 * @param prefixes - Generated path prefixes.
 * @returns Remaining paths, sorted.
 */
export function filterDirtyPaths(entries: readonly StatusEntry[], prefixes: readonly string[] = GENERATED_PATH_PREFIXES): string[] {
  return entries
    .map((entry) => entry.path)
    .filter((path) => !isGeneratedPath(path, prefixes))
    .sort();
}

/** Repository state recorded with benchmark results. */
export interface RepoState {
  readonly commit: string;
  /** True if anything outside the generated paths is changed or untracked. */
  readonly dirty: boolean | null;
  /** The changed paths outside the generated paths. */
  readonly dirtyPaths: string[];
  /** Number of changed generated paths that were ignored. */
  readonly ignoredGeneratedChanges: number;
}

/**
 * Reads the current commit and the filtered dirty state.
 *
 * @param repoRoot - Repository root.
 * @returns The state (commit "unknown" and dirty null if git is unavailable).
 */
export function readRepoState(repoRoot: string): RepoState {
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    const output = execFileSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const entries = parsePorcelainZ(output);
    const dirtyPaths = filterDirtyPaths(entries);
    return {
      commit,
      dirty: dirtyPaths.length > 0,
      dirtyPaths,
      ignoredGeneratedChanges: entries.length - dirtyPaths.length,
    };
  } catch {
    return { commit: "unknown", dirty: null, dirtyPaths: [], ignoredGeneratedChanges: 0 };
  }
}
