/**
 * Core-type probe (Milestone 4b): find a logical CPU that is a fast core on
 * both the Windows side (TypeScript benchmark) and the WSL side (C baseline).
 *
 * Run with: npm run bench:probe
 *
 * Windows side: for every logical CPU, a child node process is pinned to it
 * (the same `start /affinity` method bench-ts uses, verified via
 * PowerShell), warms up, and times the tuned p^12 for about 2 s. On a hybrid
 * CPU the medians should fall into two clusters (Zen 5 vs Zen 5c).
 *
 * WSL side: scripts/probe/freq-probe.sh measures the effective core GHz of
 * every logical CPU with a dependent add chain (scripts/probe/freq.c).
 *
 * The fast/slow split on each side is made from the data (largest relative
 * gap, scripts/lib/cluster.ts). A split only counts as "clear" if the gap is
 * at least 10 %. The chosen CPU is written to bench/config.json, which
 * bench:ts and bench:c read.
 *
 * Outputs: bench/results/probe/windows.csv, wsl.csv (+ objdump check),
 * summary.json, and bench/config.json.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { permuteTuned } from "../src/permutation.tuned.js";
import { quartiles } from "./lib/stats.js";
import { splitAtLargestGap } from "./lib/cluster.js";
import { CHILD_ENV, cpuMaskHex, pinMethod, readOwnAffinityMaskHex, reportChildStatus, runNodePinned } from "./lib/affinity.js";

const SCRIPT = fileURLToPath(import.meta.url);
/** A split between clusters only counts if the larger value is >= 10 % above the smaller. */
const CLEAR_GAP = 1.1;

/**
 * Finds the repository root (walks up to package.json).
 *
 * @returns Repo root path.
 */
function findRepoRoot(): string {
  let dir = dirname(SCRIPT);
  for (;;) {
    const candidate = join(dir, "package.json");
    if (existsSync(candidate) && readFileSync(candidate, "utf8").includes('"ascon-ts-reproduction"')) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error("repository root not found");
    }
    dir = parent;
  }
}
const REPO_ROOT = findRepoRoot();
const OUT_DIR = join(REPO_ROOT, "bench", "results", "probe");

/** One Windows measurement. */
interface WindowsRow {
  cpu: number;
  verifiedMaskHex: string | null;
  medianNs: number;
  q1Ns: number;
  q3Ns: number;
  samples: number;
}

/** One WSL measurement. */
interface WslRow {
  cpu: number;
  reportedCpu: number;
  medianGhz: number;
  minGhz: number;
  maxGhz: number;
}

/**
 * Child: pinned to one CPU, times the tuned p^12 and writes a JSON result.
 *
 * @param cpu - The CPU this child was pinned to.
 * @param resultFile - Where to write the result.
 */
function childMain(cpu: number, resultFile: string): void {
  const state = new Uint32Array(10);
  state[0] = 0x00400c00;
  state[1] = 0x00000100;
  let sink = 0;
  const batch = (n: number): number => {
    const start = process.hrtime.bigint();
    for (let i = 0; i < n; i++) {
      permuteTuned(state, 12);
    }
    sink ^= state[0]!;
    return Number(process.hrtime.bigint() - start);
  };
  // Warm-up ~0.5 s (JIT + boost clock).
  let warm = 0;
  while (warm < 0.5e9) {
    warm += batch(10_000);
  }
  // Calibrate to ~100 ms per sample, then 20 samples (~2 s).
  let n = 10_000;
  while (batch(n) < 100e6) {
    n *= 2;
  }
  const samples: number[] = [];
  for (let s = 0; s < 20; s++) {
    samples.push(batch(n) / n);
  }
  const q = quartiles(samples);
  const row: WindowsRow = { cpu, verifiedMaskHex: readOwnAffinityMaskHex(), medianNs: q.median, q1Ns: q.q1, q3Ns: q.q3, samples: samples.length };
  writeFileSync(resultFile, JSON.stringify({ ...row, sink }));
}

/**
 * Reads bench/results/probe/wsl.csv.
 *
 * @returns Parsed rows.
 */
function readWslCsv(): WslRow[] {
  const lines = readFileSync(join(OUT_DIR, "wsl.csv"), "utf8").trim().split(/\r?\n/).slice(1);
  return lines.map((line) => {
    const [cpu, reported, med, min, max] = line.split(",").map(Number);
    return { cpu: cpu!, reportedCpu: reported!, medianGhz: med!, minGhz: min!, maxGhz: max! };
  });
}

/**
 * Formats a list of CPU indices compactly.
 *
 * @param cpus - CPU indices.
 * @returns e.g. "2, 3, 6, 7".
 */
function list(cpus: readonly number[]): string {
  return cpus.join(", ");
}

/**
 * Parent: probes every CPU on both sides, chooses one, writes the outputs.
 */
function parentMain(): void {
  const logical = os.cpus().length;
  mkdirSync(OUT_DIR, { recursive: true });

  // --- Windows side ---
  const windows: WindowsRow[] = [];
  for (let cpu = 0; cpu < logical; cpu++) {
    const resultFile = join(os.tmpdir(), `ascon-core-probe-${process.pid}-${cpu}.json`);
    const code = runNodePinned(cpu, [SCRIPT, "--child", String(cpu), resultFile], {}, true);
    if (code !== 0 && !existsSync(resultFile)) {
      throw new Error(`probe child for CPU ${cpu} failed`);
    }
    const row = JSON.parse(readFileSync(resultFile, "utf8")) as WindowsRow;
    rmSync(resultFile, { force: true });
    if (row.verifiedMaskHex !== cpuMaskHex(cpu)) {
      throw new Error(`CPU ${cpu}: affinity not verified (mask ${row.verifiedMaskHex}, expected ${cpuMaskHex(cpu)})`);
    }
    windows.push(row);
    console.log(`[core-probe] Windows CPU ${String(cpu).padStart(2)}: p^12 tuned median ${row.medianNs.toFixed(1)} ns (mask 0x${row.verifiedMaskHex})`);
  }
  writeFileSync(
    join(OUT_DIR, "windows.csv"),
    ["cpu,verified_mask_hex,median_ns,q1_ns,q3_ns,samples", ...windows.map((r) => `${r.cpu},${r.verifiedMaskHex},${r.medianNs.toFixed(3)},${r.q1Ns.toFixed(3)},${r.q3Ns.toFixed(3)},${r.samples}`)].join("\n") + "\n",
  );

  // --- WSL side ---
  console.log("[core-probe] WSL side: scripts/probe/freq-probe.sh");
  const wslRun = spawnSync("wsl", ["-d", "Ubuntu", "--", "bash", "scripts/probe/freq-probe.sh"], { cwd: REPO_ROOT, stdio: "inherit" });
  if (wslRun.status !== 0) {
    throw new Error("WSL frequency probe failed");
  }
  const wsl = readWslCsv();

  // --- Clusters ---
  const winSplit = splitAtLargestGap(windows.map((r) => r.medianNs));
  const winClear = winSplit.gapRatio >= CLEAR_GAP;
  const winFast = winSplit.low.map((i) => windows[i]!.cpu); // lower ns = faster
  const winSlow = winSplit.high.map((i) => windows[i]!.cpu);
  const wslSplit = splitAtLargestGap(wsl.map((r) => r.medianGhz));
  const wslClear = wslSplit.gapRatio >= CLEAR_GAP;
  const wslFast = wslSplit.high.map((i) => wsl[i]!.cpu); // higher GHz = faster
  const wslAll = wsl.map((r) => r.cpu);
  const wslEligible = wslClear ? wslFast : wslAll;

  if (!winClear) {
    throw new Error(`No clear fast/slow split on Windows (gap ratio ${winSplit.gapRatio.toFixed(3)} < ${CLEAR_GAP}); not choosing a CPU.`);
  }
  let candidates = winFast.filter((cpu) => wslEligible.includes(cpu));
  // Logical CPUs 0 and 1 (physical core 0) handle many OS interrupts; avoid them if possible.
  const withoutCore0 = candidates.filter((cpu) => cpu > 1);
  if (withoutCore0.length > 0) {
    candidates = withoutCore0;
  }
  if (candidates.length === 0) {
    throw new Error("No logical CPU is in the fast group on both sides.");
  }
  // Prefer CPU 2 (the Milestone 4 choice) for comparability; otherwise the fastest Windows candidate.
  const byWindowsSpeed = [...candidates].sort((a, b) => windows[a]!.medianNs - windows[b]!.medianNs);
  const chosen = candidates.includes(2) ? 2 : byWindowsSpeed[0]!;
  const chosenWin = windows[chosen]!;
  const chosenWsl = wsl.find((r) => r.cpu === chosen)!;
  const fastNs = winFast.map((c) => windows[c]!.medianNs);
  const slowNs = winSlow.map((c) => windows[c]!.medianNs);
  const ghz = wsl.map((r) => r.medianGhz);

  const reason =
    `Logical CPU ${chosen}: on Windows it is in the fast group (tuned p^12 median ${chosenWin.medianNs.toFixed(1)} ns; ` +
    `fast group ${Math.min(...fastNs).toFixed(1)}-${Math.max(...fastNs).toFixed(1)} ns on CPUs ${list(winFast)}, ` +
    `slow group ${Math.min(...slowNs).toFixed(1)}-${Math.max(...slowNs).toFixed(1)} ns on CPUs ${list(winSlow)}, gap x${winSplit.gapRatio.toFixed(2)}). ` +
    (wslClear
      ? `In WSL it is in the fast group (${chosenWsl.medianGhz.toFixed(2)} GHz; gap x${wslSplit.gapRatio.toFixed(2)}).`
      : `In WSL all ${wsl.length} logical CPUs run at ${Math.min(...ghz).toFixed(2)}-${Math.max(...ghz).toFixed(2)} GHz with no clear split ` +
        `(gap x${wslSplit.gapRatio.toFixed(3)}), i.e. every WSL CPU behaved like a fast core; CPU ${chosen} measured ${chosenWsl.medianGhz.toFixed(2)} GHz.`) +
    (chosen === 2 ? " CPU 2 kept for comparability with the Milestone 4 runs." : "");

  const summary = {
    generatedBy: "scripts/core-probe.ts",
    timestamp: new Date().toISOString(),
    logicalCpus: logical,
    clearGapThreshold: CLEAR_GAP,
    windows: {
      method: `${pinMethod(0).replace(/ [0-9A-F]+$/, "")} <mask> (verified via PowerShell ProcessorAffinity)`,
      metric: "tuned p^12 median ns/call (lower = faster)",
      fastGroup: winFast,
      slowGroup: winSlow,
      gapRatio: winSplit.gapRatio,
      clear: winClear,
    },
    wsl: {
      method: "taskset -c <cpu> (scripts/probe/freq.c dependent add chain)",
      metric: "effective core GHz (higher = faster)",
      fastGroup: wslClear ? wslFast : null,
      gapRatio: wslSplit.gapRatio,
      clear: wslClear,
      minGhz: Math.min(...ghz),
      maxGhz: Math.max(...ghz),
    },
    chosen: { cpu: chosen, windowsMedianNs: chosenWin.medianNs, wslGhz: chosenWsl.medianGhz },
    candidates,
  };
  writeFileSync(join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  writeFileSync(
    join(REPO_ROOT, "bench", "config.json"),
    JSON.stringify(
      {
        cpu: chosen,
        reason,
        coreGhz: Number(chosenWsl.medianGhz.toFixed(4)),
        coreGhzSource: `bench/results/probe/wsl.csv (median effective GHz of logical CPU ${chosen} in WSL)`,
        probedAt: summary.timestamp,
        evidence: "bench/results/probe/summary.json, windows.csv, wsl.csv, freq-objdump.txt",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`[core-probe] chosen CPU ${chosen}`);
  console.log(`[core-probe] ${reason}`);
}

const argv = process.argv.slice(2);
if (argv[0] === "--child") {
  try {
    childMain(Number(argv[1]), argv[2]!);
    reportChildStatus(0);
  } catch (error) {
    console.error(error);
    reportChildStatus(1);
  }
} else if (process.env[CHILD_ENV] === "1") {
  throw new Error("core-probe parent must not run pinned");
} else {
  parentMain();
}
