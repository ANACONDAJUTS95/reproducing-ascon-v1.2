/**
 * Performance diagnosis for the TypeScript implementation (Milestone 4b).
 *
 * Run with: npm run perf:diagnose
 * (compiled to dist-bench/ and run with plain node, pinned to the bench CPU)
 *
 * Writes:
 *   bench/results/perf/diagnosis.json  (all measurements)
 *   reports/perf-diagnosis.md          (causes, evidence, recommendations)
 *
 * Targets:
 *   p12-readable    permute(state, 12) from src/permutation.ts
 *   p12-tuned       permuteTuned(state, 12) from src/permutation.tuned.ts
 *   enc1536-*       Ascon-128a (v1.2) encrypt of 1536 bytes, empty AD, with
 *                   the readable, tuned, or a NO-OP permutation injected.
 *                   With the no-op permutation, only the mode layer (load/
 *                   store, padding, buffers, validation) is left, which
 *                   measures the mode layer's own cost directly.
 *
 * Evidence per target (each in a separate child process with V8 flags):
 *   - time:    median ns/call (pinned, warmed up, 15 samples of >= 100 ms)
 *   - alloc:   bytes allocated per call (--expose-gc, young generation
 *              enlarged so no GC runs while measuring; heapUsed delta / N)
 *   - gc:      scavenges (young-generation GCs) per 1000 calls (--trace-gc)
 *   - deopt:   number of deoptimizations (--trace-deopt)
 *   - profile: CPU profile (--cpu-prof), self time per function and per
 *              source file (permutation vs mode layer vs GC)
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { permute } from "../src/permutation.js";
import { permuteTuned } from "../src/permutation.tuned.js";
import { ROTATIONS } from "../src/constants.js";
import { encryptWithPermutation, type PermutationFn } from "../src/aead.js";
import { ASCON_128A_V12 } from "../src/variants.js";
import { median } from "./lib/stats.js";
import { CHILD_ENV, readOwnAffinityMaskHex, reportChildStatus, runNodePinned, pinMethod } from "./lib/affinity.js";
import { readBenchCpu } from "./lib/bench-config.js";
import { readRepoState } from "./lib/git-status.js";

const SCRIPT = fileURLToPath(import.meta.url);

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

// ---------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------

type TargetName = "p12-readable" | "p12-tuned" | "enc1536-readable" | "enc1536-tuned" | "enc1536-noperm";
const TARGETS: readonly TargetName[] = ["p12-readable", "p12-tuned", "enc1536-readable", "enc1536-tuned", "enc1536-noperm"];

/** Permutation stand-in that does nothing (leaves only the mode layer). */
const noPermutation: PermutationFn = () => undefined;

/**
 * Builds the function to run for a target (inputs allocated once).
 *
 * @param name - Target name.
 * @returns A function returning one byte of the result (consumed by the caller).
 */
function makeTarget(name: TargetName): () => number {
  if (name === "p12-readable" || name === "p12-tuned") {
    const state = new Uint32Array(10);
    state[0] = 0x00400c00;
    state[1] = 0x00000100;
    const p = name === "p12-readable" ? permute : permuteTuned;
    return () => {
      p(state, 12);
      return state[0]! & 0xff;
    };
  }
  const key = Uint8Array.from({ length: 16 }, (_, i) => i);
  const nonce = Uint8Array.from({ length: 16 }, (_, i) => 0x10 + i);
  const empty = new Uint8Array(0);
  const message = Uint8Array.from({ length: 1536 }, (_, i) => (i * 7 + 3) & 0xff);
  const p = name === "enc1536-readable" ? permute : name === "enc1536-tuned" ? permuteTuned : noPermutation;
  return () => {
    const out = encryptWithPermutation(ASCON_128A_V12, key, nonce, empty, message, p);
    return out[out.length - 1]!;
  };
}

/** Message sizes for the mode-layer share table. */
const MODE_SHARE_SIZES = [0, 16, 64, 256, 1536, 16384] as const;

/**
 * Builds an Ascon-128a encryption of `size` bytes with a given permutation.
 *
 * @param size - Message length in bytes.
 * @param p - Permutation to inject.
 * @returns A function returning one byte of the result.
 */
function makeEncrypt(size: number, p: PermutationFn): () => number {
  const key = Uint8Array.from({ length: 16 }, (_, i) => i);
  const nonce = Uint8Array.from({ length: 16 }, (_, i) => 0x10 + i);
  const empty = new Uint8Array(0);
  const message = Uint8Array.from({ length: size }, (_, i) => (i * 7 + 3) & 0xff);
  return () => {
    const out = encryptWithPermutation(ASCON_128A_V12, key, nonce, empty, message, p);
    return out[out.length - 1]!;
  };
}

/** Calls per allocation measurement (keeps total allocation well below the enlarged young generation). */
const ALLOC_CALLS: Readonly<Record<TargetName, number>> = {
  "p12-readable": 20_000,
  "p12-tuned": 20_000,
  "enc1536-readable": 200,
  "enc1536-tuned": 200,
  "enc1536-noperm": 200,
};

let sink = 0;

/**
 * Runs fn n times; returns elapsed ns.
 *
 * @param fn - Function.
 * @param n - Calls.
 * @returns Nanoseconds.
 */
function timeBatch(fn: () => number, n: number): number {
  let local = 0;
  const start = process.hrtime.bigint();
  for (let i = 0; i < n; i++) {
    local ^= fn();
  }
  const elapsed = Number(process.hrtime.bigint() - start);
  sink ^= local;
  return elapsed;
}

/**
 * Runs fn for about `ns` nanoseconds.
 *
 * @param fn - Function.
 * @param ns - Duration.
 */
function runFor(fn: () => number, ns: number): void {
  let elapsed = 0;
  let batch = 1;
  while (elapsed < ns) {
    elapsed += timeBatch(fn, batch);
    batch = Math.min(batch * 2, 1000);
  }
}

/**
 * Median ns/call after warm-up (15 samples of at least 100 ms).
 *
 * @param fn - Function.
 * @returns Median ns per call.
 */
function medianNsPerCall(fn: () => number): number {
  runFor(fn, 1e9);
  let n = 1;
  while (timeBatch(fn, n) < 100e6) {
    n *= 2;
  }
  const samples: number[] = [];
  for (let s = 0; s < 15; s++) {
    samples.push(timeBatch(fn, n) / n);
  }
  return median(samples);
}

// ---------------------------------------------------------------------------
// Child modes (run with V8 flags in a separate process)
// ---------------------------------------------------------------------------

/**
 * Child process entry: one measurement for one target; prints a JSON line.
 *
 * @param mode - "alloc" | "gc" | "deopt" | "profile".
 * @param target - Target name.
 * @param calls - For gc mode: number of measured calls (0 = baseline).
 */
function childMain(mode: string, target: TargetName, calls: number): void {
  const fn = makeTarget(target);
  if (mode === "alloc") {
    const gc = (globalThis as { gc?: () => void }).gc;
    if (gc === undefined) {
      throw new Error("alloc mode needs --expose-gc");
    }
    runFor(fn, 0.3e9);
    const n = ALLOC_CALLS[target];
    gc();
    const before = process.memoryUsage().heapUsed;
    timeBatch(fn, n);
    const after = process.memoryUsage().heapUsed;
    console.log(JSON.stringify({ bytesPerCall: (after - before) / n, calls: n, heapDelta: after - before }));
  } else if (mode === "gc") {
    runFor(fn, 0.3e9);
    timeBatch(fn, calls);
  } else if (mode === "deopt") {
    runFor(fn, 1e9);
  } else if (mode === "profile") {
    runFor(fn, 0.5e9);
    runFor(fn, 2e9);
  }
}

/**
 * Runs this script as a child with V8 flags (inherits the parent's CPU pin).
 *
 * @param flags - Node/V8 flags.
 * @param mode - Child mode.
 * @param target - Target.
 * @param calls - Extra numeric argument.
 * @returns Child stdout.
 */
function runChild(flags: readonly string[], mode: string, target: TargetName, calls = 0): string {
  const result = spawnSync(process.execPath, [...flags, SCRIPT, "--child", mode, target, String(calls)], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, [CHILD_ENV]: "1" },
  });
  if (result.status !== 0) {
    throw new Error(`child ${mode} ${target} failed: ${result.stderr}`);
  }
  return result.stdout;
}

// ---------------------------------------------------------------------------
// CPU profile parsing
// ---------------------------------------------------------------------------

/** Minimal .cpuprofile structure. */
interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }[];
  samples: number[];
}

/** Self-time share of one function or category. */
interface Share {
  readonly name: string;
  readonly percent: number;
}

/**
 * Classifies a profile frame by source file.
 *
 * @param functionName - Function name.
 * @param url - Script URL.
 * @returns Category.
 */
function categorize(functionName: string, url: string): string {
  const file = basename(url);
  if (functionName === "(garbage collector)") {
    return "garbage collector";
  }
  if (file === "permutation.js" || file === "permutation.tuned.js" || file === "constants.js") {
    return "permutation";
  }
  if (file === "aead.js" || file === "version-helpers.js" || file === "hex.js" || file === "variants.js") {
    return "mode layer";
  }
  if (file === "perf-diagnose.js") {
    return "benchmark harness";
  }
  if (functionName === "(program)" || functionName === "(idle)") {
    return "V8/runtime (program, idle)";
  }
  return "other (V8 builtins, Node internals)";
}

/**
 * Profiles a target and returns the top functions and category shares.
 *
 * @param target - Target name.
 * @returns Top functions and categories by self-time percent.
 */
function profileTarget(target: TargetName): { topFunctions: Share[]; categories: Share[]; samples: number } {
  const dir = mkdtempSync(join(os.tmpdir(), "ascon-cpuprof-"));
  try {
    runChild(["--cpu-prof", `--cpu-prof-dir=${dir}`, "--cpu-prof-interval=200"], "profile", target);
    const file = readdirSync(dir).find((f) => f.endsWith(".cpuprofile"));
    if (file === undefined) {
      throw new Error("no .cpuprofile written");
    }
    const profile = JSON.parse(readFileSync(join(dir, file), "utf8")) as CpuProfile;
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const perFunction = new Map<string, number>();
    const perCategory = new Map<string, number>();
    for (const id of profile.samples) {
      const node = byId.get(id)!;
      const fn = node.callFrame.functionName || "(anonymous)";
      const file = basename(node.callFrame.url);
      const key = file === "" ? fn : `${fn} (${file})`;
      perFunction.set(key, (perFunction.get(key) ?? 0) + 1);
      const category = categorize(fn, node.callFrame.url);
      perCategory.set(category, (perCategory.get(category) ?? 0) + 1);
    }
    const total = profile.samples.length;
    const toShares = (map: Map<string, number>): Share[] =>
      [...map.entries()].map(([name, count]) => ({ name, percent: (100 * count) / total })).sort((a, b) => b.percent - a.percent);
    return { topFunctions: toShares(perFunction).slice(0, 12), categories: toShares(perCategory), samples: total };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Micro-probe: frozen vs plain tuple destructuring (the readable linear layer)
// ---------------------------------------------------------------------------

/**
 * Times 60 destructurings (one p^12's worth: 12 rounds x 5 words) from the
 * frozen ROTATIONS table vs an identical plain array.
 *
 * @returns Median ns for 60 destructurings, both ways.
 */
function destructuringProbe(): { frozenNs: number; plainNs: number } {
  const plain: [number, number][] = ROTATIONS.map(([a, b]) => [a, b]);
  let x = 0;
  const viaFrozen = (): number => {
    for (let r = 0; r < 12; r++) {
      for (let i = 0; i < 5; i++) {
        const [a, b] = ROTATIONS[i]!;
        x ^= a ^ b;
      }
    }
    return x & 1;
  };
  const viaPlain = (): number => {
    for (let r = 0; r < 12; r++) {
      for (let i = 0; i < 5; i++) {
        const [a, b] = plain[i]!;
        x ^= a ^ b;
      }
    }
    return x & 1;
  };
  return { frozenNs: medianNsPerCall(viaFrozen), plainNs: medianNsPerCall(viaPlain) };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/** Everything measured for one target. */
interface TargetResult {
  medianNs: number;
  bytesPerCall: number;
  scavengesPer1000Calls: number;
  /** Deoptimizations of functions in src/ (the code under test). */
  deopts: number;
  /** Every deoptimization seen, with the function and V8's reason. */
  deoptDetails: { function: string; reason: string; inSource: boolean }[];
  profile: { topFunctions: Share[]; categories: Share[]; samples: number };
}

/** Functions of the benchmark harness itself (deopts there are not about src/). */
const HARNESS_FUNCTIONS = new Set(["", "timeBatch", "runFor", "childMain", "makeTarget", "medianNsPerCall", "parentMain"]);

/**
 * Parses --trace-deopt output into (function, reason) pairs.
 *
 * Lines look like: "[bailout (kind: ..., reason: <reason>): begin. deoptimizing
 * 0x... <JSFunction <name> (sfi = ...)>, ...". An empty name means an
 * anonymous function (for example a module's top-level code).
 *
 * @param output - Child stdout.
 * @returns Parsed deopts.
 */
function parseDeopts(output: string): { function: string; reason: string; inSource: boolean }[] {
  const deopts: { function: string; reason: string; inSource: boolean }[] = [];
  for (const match of output.matchAll(/reason: (.*?)\): begin\. deoptimizing \S+ <JSFunction ([^\s(>]*)/g)) {
    const name = match[2] ?? "";
    deopts.push({ function: name === "" ? "(anonymous)" : name, reason: match[1] ?? "", inSource: !HARNESS_FUNCTIONS.has(name) });
  }
  return deopts;
}

/**
 * Self-time percent of one function in a profile (0 if absent).
 *
 * @param t - Target result.
 * @param key - "name (file)" as in topFunctions.
 * @returns Percent.
 */
function fnShare(t: TargetResult, key: string): number {
  return t.profile.topFunctions.find((s) => s.name === key)?.percent ?? 0;
}

/**
 * Parent entry (runs pinned): measures every target and writes the outputs.
 */
function parentMain(): void {
  const cpu = readBenchCpu(REPO_ROOT);
  const affinity = { cpu: cpu.cpu, method: pinMethod(cpu.cpu), verifiedMaskHex: readOwnAffinityMaskHex() };
  console.log(`[perf-diagnose] pinned: ${affinity.method}, verified mask ${affinity.verifiedMaskHex}`);

  const results = {} as Record<TargetName, TargetResult>;
  for (const target of TARGETS) {
    console.log(`[perf-diagnose] ${target}`);
    const medianNs = medianNsPerCall(makeTarget(target));
    const alloc = JSON.parse(
      runChild(["--expose-gc", "--max-semi-space-size=256"], "alloc", target).trim().split(/\r?\n/).pop()!,
    ) as { bytesPerCall: number };
    const gcCalls = target.startsWith("p12") ? 100_000 : 2_000;
    const scavenges = (out: string): number => (out.match(/Scavenge/g) ?? []).length;
    const withCalls = scavenges(runChild(["--trace-gc"], "gc", target, gcCalls));
    const baseline = scavenges(runChild(["--trace-gc"], "gc", target, 0));
    const deoptDetails = parseDeopts(runChild(["--trace-deopt"], "deopt", target));
    const deopts = deoptDetails.filter((d) => d.inSource).length;
    results[target] = {
      medianNs,
      bytesPerCall: alloc.bytesPerCall,
      scavengesPer1000Calls: (1000 * Math.max(0, withCalls - baseline)) / gcCalls,
      deopts,
      deoptDetails,
      profile: profileTarget(target),
    };
    console.log(
      `  ${medianNs.toFixed(1)} ns/call, ${alloc.bytesPerCall.toFixed(0)} B/call, ` +
        `${results[target].scavengesPer1000Calls.toFixed(2)} scavenges/1000 calls, ` +
        `${deopts} deopts in src (${deoptDetails.length - deopts} in the harness)`,
    );
  }
  console.log("[perf-diagnose] destructuring probe");
  const destructuring = destructuringProbe();

  // Mode-layer share across message sizes (tuned vs no-op permutation).
  console.log("[perf-diagnose] mode-layer share by message size");
  const modeShareBySize: { size: number; tunedNs: number; modeOnlyNs: number; modeSharePercent: number }[] = [];
  for (const size of MODE_SHARE_SIZES) {
    const tunedNs = medianNsPerCall(makeEncrypt(size, permuteTuned));
    const modeOnlyNs = medianNsPerCall(makeEncrypt(size, noPermutation));
    modeShareBySize.push({ size, tunedNs, modeOnlyNs, modeSharePercent: (100 * modeOnlyNs) / tunedNs });
    console.log(`  ${String(size).padStart(5)} B: tuned ${tunedNs.toFixed(1)} ns, mode layer only ${modeOnlyNs.toFixed(1)} ns`);
  }

  const repo = readRepoState(REPO_ROOT);
  const data = {
    generatedBy: "scripts/perf-diagnose.ts",
    timestamp: new Date().toISOString(),
    node: process.version,
    v8: process.versions.v8,
    cpuModel: os.cpus()[0]?.model.trim() ?? "unknown",
    affinity,
    git: repo,
    permutationCallsPerEncrypt: { "p^12": 2, "p^8": 1536 / 16, note: "Ascon-128a, 1536 B, empty AD: 2 x p^12 + 96 x p^8" },
    results,
    destructuringProbe: destructuring,
    modeShareBySize,
    sink,
  };
  const outDir = join(REPO_ROOT, "bench", "results", "perf");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "diagnosis.json"), JSON.stringify(data, null, 2) + "\n");
  writeFileSync(join(REPO_ROOT, "reports", "perf-diagnosis.md"), buildMarkdown(data.results, destructuring, data, modeShareBySize));
  console.log("[perf-diagnose] wrote bench/results/perf/diagnosis.json and reports/perf-diagnosis.md");
}

/**
 * Formats a number with a given number of decimals.
 *
 * @param v - Value.
 * @param d - Decimals.
 * @returns Text.
 */
function f(v: number, d = 1): string {
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

/**
 * Returns the percent of one category in a profile (0 if absent).
 *
 * @param r - Target result.
 * @param category - Category name.
 * @returns Percent.
 */
function share(r: TargetResult, category: string): number {
  return r.profile.categories.find((c) => c.name === category)?.percent ?? 0;
}

/**
 * Builds reports/perf-diagnosis.md from the measurements.
 *
 * @param r - Results per target.
 * @param d - Destructuring probe.
 * @param meta - Run metadata.
 * @param bySize - Mode-layer share at several message sizes (tuned permutation).
 * @returns Markdown.
 */
function buildMarkdown(
  r: Record<TargetName, TargetResult>,
  d: { frozenNs: number; plainNs: number },
  meta: { timestamp: string; node: string; v8: string; cpuModel: string; affinity: { cpu: number; method: string; verifiedMaskHex: string | null }; git: { commit: string; dirty: boolean | null } },
  bySize: readonly { size: number; tunedNs: number; modeOnlyNs: number; modeSharePercent: number }[],
): string {
  const pr = r["p12-readable"];
  const pt = r["p12-tuned"];
  const er = r["enc1536-readable"];
  const et = r["enc1536-tuned"];
  const en = r["enc1536-noperm"];
  const modeShareReadable = (100 * en.medianNs) / er.medianNs;
  const modeShareTuned = (100 * en.medianNs) / et.medianNs;
  const fnTable = (t: TargetResult): string[] => [
    "| Function (file) | Self time % |",
    "|---|---|",
    ...t.profile.topFunctions.map((s) => `| \`${s.name}\` | ${f(s.percent)} |`),
  ];
  const catTable = (rows: [string, TargetResult][]): string[] => {
    const cats = ["permutation", "mode layer", "garbage collector", "other (V8 builtins, Node internals)", "benchmark harness", "V8/runtime (program, idle)"];
    return [
      `| Category | ${rows.map(([n]) => n).join(" | ")} |`,
      `|---|${rows.map(() => "---").join("|")}|`,
      ...cats.map((c) => `| ${c} | ${rows.map(([, t]) => `${f(share(t, c))} %`).join(" | ")} |`),
    ];
  };
  const L: string[] = [];
  L.push("# Performance diagnosis: why the readable TypeScript permutation is slow");
  L.push("");
  L.push(
    `Generated by \`npm run perf:diagnose\` (scripts/perf-diagnose.ts) at ${meta.timestamp}. Node ${meta.node}, V8 ${meta.v8}, ` +
      `${meta.cpuModel}, pinned with ${meta.affinity.method} (verified mask 0x${meta.affinity.verifiedMaskHex}). ` +
      `Commit \`${meta.git.commit}\`${meta.git.dirty ? " (with uncommitted source changes)" : ""}. ` +
      "All numbers below are from `bench/results/perf/diagnosis.json`.",
  );
  L.push("");
  L.push("## Summary");
  L.push("");
  L.push("| Target | median ns/call | bytes allocated per call | scavenges per 1000 calls | deopts |");
  L.push("|---|---|---|---|---|");
  const rows: [string, TargetResult][] = [
    ["p^12, readable (`permute`)", pr],
    ["p^12, tuned (`permuteTuned`)", pt],
    ["Ascon-128a encrypt 1536 B, readable permutation", er],
    ["Ascon-128a encrypt 1536 B, tuned permutation", et],
    ["Ascon-128a encrypt 1536 B, NO-OP permutation (mode layer only)", en],
  ];
  for (const [name, t] of rows) {
    L.push(`| ${name} | ${f(t.medianNs)} | ${f(t.bytesPerCall, 0)} | ${f(t.scavengesPer1000Calls, 2)} | ${t.deopts} |`);
  }
  L.push("");
  L.push(
    `**p^12 speedup, tuned vs readable: ${f(pr.medianNs / pt.medianNs, 1)}x.** ` +
      `**Ascon-128a encrypt (1536 B) speedup from the tuned permutation alone: ${f(er.medianNs / et.medianNs, 1)}x.**`,
  );
  L.push("");

  const linear = fnShare(pr, "linearLayer (permutation.js)");
  const consts = fnShare(pr, "constantsForRounds (constants.js)");
  const sboxHost = fnShare(pr, "permuteWithConstants (permutation.js)");
  const gcShare = share(pr, "garbage collector");
  const frozenShareOfP12 = (100 * d.frozenNs) / pr.medianNs;
  const harnessDeopts = (t: TargetResult): number => t.deoptDetails.length - t.deopts;
  L.push("## Root causes (readable permutation), ranked by measured share");
  L.push("");
  L.push(`### 1. The linear layer: ${f(linear)} % of readable p^12 self time`);
  L.push("");
  L.push(
    `In the CPU profile, \`linearLayer\` alone accounts for **${f(linear)} %** of the readable p^12 self time. ` +
      "V8's optimizing compiler inlines `rotr64` into `linearLayer` (confirmed with `node --trace-turbo-inlining`), " +
      "so the rotations' cost is counted here. By contrast, the whole S-box layer (`substitutionLayerHalf`, inlined " +
      `into \`permuteWithConstants\`) is inside that function's **${f(sboxHost)} %**. Two things make the linear layer slow:`,
  );
  L.push("");
  L.push(
    "- **Rotation amounts are destructured from frozen tuples.** `linearLayer` does `const [r1, r2] = ROTATIONS[i]` " +
      "60 times per p^12, and `ROTATIONS` is built from `Object.freeze`d arrays. Array destructuring uses the iterator " +
      "protocol, and V8's fast path does not cover frozen arrays. Micro-probe, 60 destructurings: " +
      `**${f(d.frozenNs)} ns from the frozen table vs ${f(d.plainNs)} ns from an identical plain array (${f(d.frozenNs / d.plainNs, 1)}x)**. ` +
      `That alone is about **${f(frozenShareOfP12)} % of the whole readable p^12** (${f(d.frozenNs)} of ${f(pr.medianNs)} ns).`,
  );
  L.push(
    "- **The rotation amounts are runtime values.** Because `n` is read from the table, `rotr64` must branch on " +
      "`n < 32` and compute `32 - n` at run time for every rotation. The tuned version writes each rotation with its " +
      "shift amounts as constants, so there is no branch and no table lookup.",
  );
  L.push("");
  L.push(`### 2. Per-call setup in \`permute()\`: ${f(consts)} % (\`constantsForRounds\`)`);
  L.push("");
  L.push(
    "Every `permute()` call validates the round count and builds a fresh array of round constants with " +
      "`ROUND_CONSTANTS.slice(...)`, where `ROUND_CONSTANTS` is again a frozen array. " +
      `The profile puts **${f(consts)} %** of the readable p^12 time in \`constantsForRounds\`. ` +
      "The tuned version computes each constant as `((15 - i) << 4) | i` inside the loop.",
  );
  L.push("");
  L.push(`### 3. Allocation and GC: a minor cost (${f(gcShare)} %), NOT the main cause`);
  L.push("");
  L.push(
    "`rotr64` returns a new `[hi, lo]` array, 120 times per p^12, which looked like the obvious culprit. The measurement " +
      `says otherwise: the readable p^12 allocates only **${f(pr.bytesPerCall, 0)} bytes per call** (tuned: ${f(pt.bytesPerCall, 0)}), ` +
      "because V8's escape analysis replaces those short-lived arrays with plain values once `rotr64` is inlined. What " +
      `remains costs ${f(pr.scavengesPer1000Calls, 2)} young-generation GCs per 1000 calls and **${f(gcShare)} %** of the time in the profile. ` +
      "(Correction to the Milestone 4 summary, which named these arrays as a main cause before this measurement.)",
  );
  L.push("");
  L.push("### 4. Not a cause: deoptimizations, BigInt, megamorphic calls");
  L.push("");
  L.push(
    `--trace-deopt found **${pr.deopts}** deoptimization(s) of src/ functions for the readable p^12 and **${pt.deopts}** for the tuned one ` +
      `(plus ${harnessDeopts(pr)} and ${harnessDeopts(pt)} in the benchmark harness's own top-level loop, e.g. "prepare for on stack ` +
      "replacement (OSR)\", which are unrelated to the code under test). V8 optimizes the readable code and keeps it optimized; " +
      "it is slow because of the work the optimized code still does. Neither version uses BigInt, and every call site always " +
      "sees the same function and argument types (monomorphic).",
  );
  L.push("");
  L.push("### Profiles");
  L.push("");
  L.push("Readable p^12 (top functions by self time):");
  L.push("");
  L.push(...fnTable(pr));
  L.push("");
  L.push("Tuned p^12:");
  L.push("");
  L.push(...fnTable(pt));
  L.push("");

  L.push("## Permutation vs mode layer (Ascon-128a encrypt, 1536 B)");
  L.push("");
  L.push(
    "One encryption of 1536 bytes with empty AD makes 2 calls of p^12 and 96 calls of p^8. Two independent ways to split " +
      "the time between the permutation and the mode layer (load/store of words, padding copies, output buffers, input validation):",
  );
  L.push("");
  L.push(
    `1. **No-op permutation injected:** the mode layer alone takes ${f(en.medianNs)} ns per call. That is ` +
      `**${f(modeShareReadable)} % of the readable total** (${f(er.medianNs)} ns) and **${f(modeShareTuned)} % of the tuned total** (${f(et.medianNs)} ns).`,
  );
  L.push("2. **CPU-profile attribution** (self time by source file):");
  L.push("");
  L.push(...catTable([["readable", er], ["tuned", et], ["no-op permutation", en]]));
  L.push("");
  L.push("Mode layer, top functions (no-op permutation run):");
  L.push("");
  L.push(...fnTable(en));
  L.push("");
  L.push(
    `Measured: the mode layer allocates **${f(en.bytesPerCall, 0)} bytes of JS heap** per 1536-byte encryption, even with no permutation. ` +
      "(Typed-array data larger than 64 bytes is stored outside the JS heap, so the big buffers below are only partly " +
      "included in that number.) Allocation sites visible in the code: `pad()` copies the whole message into a new padded " +
      "buffer; the ciphertext is first written into a second padded buffer and then copied into the output array; and " +
      "`load64` returns a `[hi, lo]` pair for every 64-bit word (V8 may remove some of these, as it does in the permutation). " +
      "The top mode-layer function is `xorBlockIntoRate`, which calls `load64` for every data word.",
  );
  L.push("");
  L.push("### Mode-layer share by message size (tuned permutation)");
  L.push("");
  L.push(
    "Same method as point 1 above (no-op permutation injected), for Ascon-128a encryption with empty AD at several sizes:",
  );
  L.push("");
  L.push("| Message size (B) | full encrypt, tuned permutation (ns) | mode layer only (ns) | mode-layer share |");
  L.push("|---|---|---|---|");
  for (const row of bySize) {
    L.push(`| ${row.size} | ${f(row.tunedNs)} | ${f(row.modeOnlyNs)} | ${f(row.modeSharePercent)} % |`);
  }
  L.push("");
  const over50 = bySize.filter((row) => row.modeSharePercent > 50);
  const maxShare = Math.max(...bySize.map((row) => row.modeSharePercent));

  L.push("## Recommendation");
  L.push("");
  if (over50.length > 0) {
    L.push(
      `**With the tuned permutation in, the mode layer is more than 50 % of the time for ${over50.map((row) => `${row.size} B (${f(row.modeSharePercent)} %)`).join(", ")}** ` +
        `(up to ${f(maxShare)} %). As agreed, the mode layer was NOT rewritten in this milestone; this is reported as a ` +
        "recommendation. Short messages pay mostly fixed per-call costs (input validation, parsing the IV from hex with a " +
        "regular expression in `parseWordHex`, variant checks, key/nonce loading, allocating the padded buffers and the " +
        "output), while long messages pay per-block costs in `xorBlockIntoRate`/`load64` (a `[hi, lo]` pair per 64-bit word), " +
        "the padded copy of the whole message in `pad()`, and the second padded ciphertext buffer. A tuned mode layer would " +
        "read and write words with plain shifts into locals, pre-parse the IV once per variant, absorb full blocks straight " +
        "from the input, pad only the last block, and write ciphertext directly into the output. Such a change touches " +
        "src/aead.ts and src/hash.ts and should be its own tested milestone, verified against all 5,317 KATs like the tuned permutation.",
    );
  } else if (modeShareTuned > 50) {
    L.push(
      `**With the tuned permutation, the mode layer is ${f(modeShareTuned)} % of the time (more than 50 %).** As agreed, the mode ` +
        "layer was NOT rewritten in this milestone. The next step for speed would be a tuned mode layer: read and write words " +
        "with plain shifts into locals (no `[hi, lo]` arrays), absorb full blocks directly from the input instead of copying it " +
        "into a padded buffer, write ciphertext straight into the output, and pad only the last block. This would change " +
        "src/aead.ts and src/hash.ts, so it should be a separate, tested change.",
    );
  } else {
    L.push(
      `With the tuned permutation, the mode layer is **${f(modeShareTuned)} %** of the time for a 1536-byte Ascon-128a encryption: ` +
        "below the 50 % threshold agreed for a rewrite, so the permutation is still the larger cost and the mode layer was " +
        "not changed. It is, however, the next bottleneck. If more speed is wanted later, the measurements point to: " +
        "`xorBlockIntoRate`/`load64` (read words with plain shifts into locals instead of `[hi, lo]` pairs), the padded copy " +
        "of the whole message in `pad()` (pad only the last block), and the second padded ciphertext buffer (write straight " +
        "into the output). For short messages, per-call work such as input validation and parsing the IV from hex " +
        "(`parseWordHex`, a regular expression, visible in the profile) weighs more; bench-ts measures the mode layer at " +
        "every message size (case `*-noperm`). Any such change touches src/aead.ts and src/hash.ts and should be its own " +
        "tested milestone.",
    );
  }
  L.push("");
  L.push(
    "The readable implementation (src/permutation.ts) is kept unchanged as the specification-following reference; " +
      "src/permutation.tuned.ts is verified against it (10,000 random states per round count) and against all 5,317 official KATs.",
  );
  L.push("");
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
if (argv[0] === "--child") {
  childMain(argv[1]!, argv[2] as TargetName, Number(argv[3] ?? 0));
} else if (process.env[CHILD_ENV] !== "1") {
  // Relaunch pinned to the bench CPU; inner children inherit the affinity.
  const cpu = readBenchCpu(REPO_ROOT).cpu;
  console.log(`[perf-diagnose] relaunching pinned to CPU ${cpu} (${pinMethod(cpu)})`);
  process.exitCode = runNodePinned(cpu, [SCRIPT, ...argv]);
} else {
  try {
    parentMain();
    reportChildStatus(0);
  } catch (error) {
    console.error(error instanceof Error ? error.stack : error);
    reportChildStatus(1);
  }
}
