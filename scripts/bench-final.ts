/**
 * The final, clean benchmark run (Milestone 4b).
 *
 * Run with: npm run bench:final
 *
 *   1. Refuses to start if the git working tree has changes OUTSIDE the
 *      generated output paths (bench/results/**, reports/**, dist-bench/, ...),
 *      so the recorded commit hash really describes the code that was run.
 *   2. Correctness gate: npm run typecheck, npm test.
 *   3. npm run bench:ts, then npm run bench:c, then npm run report:m4.
 *   4. Prints the dirty flag recorded by bench-ts and the current state.
 *
 * Stops at the first failing step (non-zero exit code).
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readRepoState } from "./lib/git-status.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Runs `npm run <script>` with live output; exits the process on failure.
 *
 * @param script - npm script name.
 */
function npmRun(script: string): void {
  console.log(`\n[bench:final] npm run ${script}`);
  const result = spawnSync("npm", ["run", script], { cwd: REPO_ROOT, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`[bench:final] "npm run ${script}" failed (exit ${result.status}); stopping.`);
    process.exit(result.status ?? 1);
  }
}

const before = readRepoState(REPO_ROOT);
console.log(`[bench:final] commit ${before.commit}`);
if (before.dirty !== false) {
  console.error(
    before.dirty === null
      ? "[bench:final] could not read the git state; refusing to run."
      : `[bench:final] working tree has uncommitted changes outside generated outputs; commit them first:\n  ${before.dirtyPaths.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(`[bench:final] working tree clean (ignoring ${before.ignoredGeneratedChanges} changed generated output path(s))`);

npmRun("typecheck");
npmRun("test");
npmRun("bench:ts");
npmRun("bench:c");
npmRun("report:m4");

const environment = JSON.parse(readFileSync(join(REPO_ROOT, "bench", "results", "ts", "environment.json"), "utf8")) as {
  git: { commit: string; dirty: boolean | null; dirtyPaths?: string[] };
};
const after = readRepoState(REPO_ROOT);
console.log("\n[bench:final] done.");
console.log(`[bench:final] recorded by bench-ts: commit ${environment.git.commit}, dirty = ${String(environment.git.dirty)}`);
console.log(
  `[bench:final] now: dirty = ${String(after.dirty)}${after.dirtyPaths.length > 0 ? ` (${after.dirtyPaths.join(", ")})` : ""}; ` +
    `${after.ignoredGeneratedChanges} generated output path(s) changed (expected: the new results and reports)`,
);
