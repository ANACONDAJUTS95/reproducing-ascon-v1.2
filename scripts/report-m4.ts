/**
 * Milestone 4 report: performance benchmarks.
 *
 * Run with: npm run report:m4
 *
 * Reads ONLY the result files written by the benchmark scripts:
 *   bench/results/c/environment.txt, bench/results/c/<alg>_<impl>_run<k>.txt
 *     (from scripts/bench-c.sh: ascon-c getcycles, rdtsc cycles)
 *   bench/results/ts/summary.csv, bench/results/ts/environment.json
 *     (from scripts/bench-ts.ts: TypeScript + Node built-in crypto)
 * and writes reports/milestone-4.md. Every measured number in the report is
 * computed from those files. The only hand-typed numbers are the paper's
 * Table 19 values, which are clearly labelled as such.
 *
 * No claims about constant-time behaviour or side-channel security are made.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { median } from "./lib/stats.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const C_DIR = join(REPO_ROOT, "bench", "results", "c");
const TS_DIR = join(REPO_ROOT, "bench", "results", "ts");
const REPORT_PATH = join(REPO_ROOT, "reports", "milestone-4.md");

/** getcycles message lengths; the last one (MAX_LEN = 2048) is "long". */
const C_SIZES = [1, 8, 16, 32, 64, 1536, 2048] as const;
const C_LONG = 2048;
const C_ALGS = [
  { id: "ascon128v12", name: "Ascon-128" },
  { id: "ascon128av12", name: "Ascon-128a" },
  { id: "asconhashv12", name: "Ascon-Hash" },
] as const;
const C_IMPLS = ["ref", "opt64"] as const;

/**
 * Table 19 of the paper (Intel i5-6300U), cycles/byte at 1, 8, 16, 32, 64,
 * 1536 bytes and "long" messages. Typed in from the task description:
 * FROM THE PAPER, TO BE VERIFIED AGAINST THE J. CRYPTOLOGY PDF.
 */
const PAPER_TABLE_19: Readonly<Record<string, readonly number[]>> = {
  "Ascon-128": [367, 58, 35, 23, 17.6, 11.9, 11.4],
  "Ascon-128a": [365, 47, 31, 19, 13.5, 8.0, 7.8],
};

// ---------------------------------------------------------------------------
// Reading the C results
// ---------------------------------------------------------------------------

/** Per-run cycles/byte from one getcycles output file. */
interface GetcyclesRun {
  readonly minCpb: Map<number, number>;
  readonly medianCpb: Map<number, number>;
}

/**
 * Parses the "cycles per byte (min,median):" block of a getcycles output.
 *
 * @param text - File contents.
 * @param file - File name (for error messages).
 * @returns min and median cycles/byte per message length.
 * @throws Error if the block is missing or incomplete.
 */
function parseGetcycles(text: string, file: string): GetcyclesRun {
  const minCpb = new Map<number, number>();
  const medianCpb = new Map<number, number>();
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith("cycles per byte (min,median)"));
  if (start === -1) {
    throw new Error(`${file}: no "cycles per byte (min,median)" block`);
  }
  for (const line of lines.slice(start + 1)) {
    const match = /^\s*(\d+):\s+([\d.]+)\s+([\d.]+)\s*$/.exec(line);
    if (match === null) {
      break;
    }
    minCpb.set(Number(match[1]), Number(match[2]));
    medianCpb.set(Number(match[1]), Number(match[3]));
  }
  for (const size of C_SIZES) {
    if (!medianCpb.has(size)) {
      throw new Error(`${file}: missing message length ${size}`);
    }
  }
  return { minCpb, medianCpb };
}

/** Aggregated C results for one algorithm x implementation. */
interface CResult {
  readonly runs: number;
  /** Median over runs of getcycles' per-run MEDIAN cycles/byte. */
  readonly medianOfMedians: Map<number, number>;
  /** Smallest and largest per-run median (run-to-run spread). */
  readonly spread: Map<number, [number, number]>;
  /** Median over runs of getcycles' per-run MINIMUM cycles/byte. */
  readonly medianOfMins: Map<number, number>;
}

/**
 * Reads all runs of one algorithm x implementation.
 *
 * @param alg - Algorithm id, e.g. "ascon128v12".
 * @param impl - "ref" or "opt64".
 * @returns Aggregated result.
 */
function readCResult(alg: string, impl: string): CResult {
  const prefix = `${alg}_${impl}_run`;
  const files = readdirSync(C_DIR).filter((f) => f.startsWith(prefix) && f.endsWith(".txt"));
  if (files.length === 0) {
    throw new Error(`No C result files ${prefix}*.txt in ${C_DIR}`);
  }
  const runs = files.map((f) => parseGetcycles(readFileSync(join(C_DIR, f), "utf8"), f));
  const medianOfMedians = new Map<number, number>();
  const spread = new Map<number, [number, number]>();
  const medianOfMins = new Map<number, number>();
  for (const size of C_SIZES) {
    const medians = runs.map((r) => r.medianCpb.get(size)!);
    medianOfMedians.set(size, median(medians));
    spread.set(size, [Math.min(...medians), Math.max(...medians)]);
    medianOfMins.set(size, median(runs.map((r) => r.minCpb.get(size)!)));
  }
  return { runs: runs.length, medianOfMedians, spread, medianOfMins };
}

/**
 * Parses KEY=VALUE lines of bench/results/c/environment.txt, plus the
 * free-text sections (compiler commands, uname, gcc, cmake, lscpu).
 *
 * @returns Keys and raw text.
 */
function readCEnvironment(): { keys: Map<string, string>; text: string } {
  const text = readFileSync(join(C_DIR, "environment.txt"), "utf8");
  const keys = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line);
    if (match !== null) {
      keys.set(match[1]!, match[2]!);
    }
  }
  return { keys, text };
}

/**
 * Returns the lines of a "## <title>" section of environment.txt.
 *
 * @param text - environment.txt contents.
 * @param title - Section title after "## ".
 * @returns The section's non-empty lines.
 */
function section(text: string, title: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `## ${title}`);
  if (start === -1) {
    return [];
  }
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) {
      break;
    }
    if (line.trim() !== "") {
      out.push(line);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reading the TypeScript results
// ---------------------------------------------------------------------------

/** One row of bench/results/ts/summary.csv. */
interface TsRow {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly size: number | null;
  readonly samples: number;
  readonly iterations: number;
  readonly medianNs: number;
  readonly q1Ns: number;
  readonly q3Ns: number;
  readonly nsPerByte: number | null;
  readonly cpb: number | null;
  readonly cpbQ1: number | null;
  readonly cpbQ3: number | null;
}

/**
 * Splits one CSV line (supports "quoted, fields" with "" escapes).
 *
 * @param line - CSV line.
 * @returns Field values.
 */
function splitCsv(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Reads bench/results/ts/summary.csv.
 *
 * @returns Parsed rows.
 */
function readTsSummary(): TsRow[] {
  const lines = readFileSync(join(TS_DIR, "summary.csv"), "utf8").trim().split(/\r?\n/);
  const header = splitCsv(lines[0]!);
  const col = (name: string): number => {
    const index = header.indexOf(name);
    if (index === -1) {
      throw new Error(`summary.csv has no column ${name}`);
    }
    return index;
  };
  const optional = (value: string): number | null => (value === "" ? null : Number(value));
  return lines.slice(1).map((line) => {
    const f = splitCsv(line);
    return {
      id: f[col("case_id")]!,
      label: f[col("label")]!,
      group: f[col("group")]!,
      size: optional(f[col("size_bytes")]!),
      samples: Number(f[col("samples")]),
      iterations: Number(f[col("iterations")]),
      medianNs: Number(f[col("median_ns")]),
      q1Ns: Number(f[col("q1_ns")]),
      q3Ns: Number(f[col("q3_ns")]),
      nsPerByte: optional(f[col("ns_per_byte")]!),
      cpb: optional(f[col("cycles_per_byte_tsc")]!),
      cpbQ1: optional(f[col("cycles_per_byte_tsc_q1")]!),
      cpbQ3: optional(f[col("cycles_per_byte_tsc_q3")]!),
    };
  });
}

/** The parts of bench/results/ts/environment.json used by the report. */
interface TsEnvironment {
  mode: string;
  node: string;
  v8: string;
  openssl: string;
  os: { platform: string; release: string; version: string; arch: string };
  cpu: { model: string; logicalCount: number };
  affinity: { requestedCpu: number | null; requestedMaskHex: string | null; method: string; verifiedMaskHex: string | null; pinnedAsRequested: boolean };
  timestamp: { iso: string; timezone: string; utcOffsetMinutes: number };
  git: { commit: string; dirty: boolean | null };
  settings: { sizes: number[]; samples: number; minSampleMs: number; warmup: string; timer: string; quantileMethod: string };
  tsc: { ghz: number | null; source: string };
  correctnessChecks: string[];
  sink: number;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/**
 * Formats a cycles/byte (or similar) value with sensible precision.
 *
 * @param value - Number, or null/undefined for "n/a".
 * @returns Text.
 */
function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  const abs = Math.abs(value);
  if (abs >= 100) {
    return value.toFixed(0);
  }
  if (abs >= 10) {
    return value.toFixed(1);
  }
  return value.toFixed(2);
}

/**
 * Formats a getcycles or paper cycles/byte value at the precision of its
 * source: getcycles prints cycles/byte with one decimal, and the paper's
 * Table 19 has at most one decimal, so showing more would be false precision.
 *
 * @param value - Number, or null/undefined for "n/a".
 * @returns Text with 0 decimals (>= 100) or 1 decimal.
 */
function fmtC(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  return Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1);
}

/**
 * Formats nanoseconds per call.
 *
 * @param ns - Nanoseconds.
 * @returns Text with thousands separators.
 */
function fmtNs(ns: number): string {
  return ns >= 1000 ? Math.round(ns).toLocaleString("en-US") : ns.toFixed(1);
}

/**
 * Formats a ratio as "12.3x".
 *
 * @param value - Ratio.
 * @returns Text.
 */
function fmtRatio(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "n/a" : `${fmt(value)}x`;
}

/**
 * Builds a Markdown table.
 *
 * @param header - Column titles.
 * @param rows - Cell texts.
 * @returns Lines of Markdown.
 */
function table(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  return [`| ${header.join(" | ")} |`, `|${header.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)];
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Reads all result files and writes reports/milestone-4.md.
 */
function main(): void {
  for (const required of [join(C_DIR, "environment.txt"), join(TS_DIR, "summary.csv"), join(TS_DIR, "environment.json")]) {
    if (!existsSync(required)) {
      throw new Error(`Missing ${required}. Run npm run bench:c and npm run bench:ts first.`);
    }
  }

  const cEnv = readCEnvironment();
  const cKey = (k: string): string => cEnv.keys.get(k) ?? "unknown";
  const tsEnv = JSON.parse(readFileSync(join(TS_DIR, "environment.json"), "utf8")) as TsEnvironment;
  const tsRows = readTsSummary();
  const c = new Map<string, CResult>();
  for (const alg of C_ALGS) {
    for (const impl of C_IMPLS) {
      c.set(`${alg.id}_${impl}`, readCResult(alg.id, impl));
    }
  }
  const cMed = (alg: string, impl: string, size: number): number => c.get(`${alg}_${impl}`)!.medianOfMedians.get(size)!;
  const ts = (id: string, size: number | null): TsRow | undefined => tsRows.find((r) => r.id === id && r.size === size);
  const tsCpb = (id: string, size: number): number | null => ts(id, size)?.cpb ?? null;

  const warnings: string[] = [];
  if (cKey("MODE") !== "full") {
    warnings.push(`The C results are from a "${cKey("MODE")}" run, not a full run.`);
  }
  if (tsEnv.mode !== "full") {
    warnings.push(`The TypeScript results are from a "${tsEnv.mode}" run, not a full run.`);
  }
  const cTscGhz = Number(cKey("TSC_MHZ")) / 1000;
  if (tsEnv.tsc.ghz === null || Math.abs(tsEnv.tsc.ghz - cTscGhz) > 1e-9) {
    warnings.push(`TSC frequency differs between the C run (${cTscGhz} GHz) and the TypeScript run (${tsEnv.tsc.ghz} GHz).`);
  }
  if (!tsEnv.affinity.pinnedAsRequested) {
    warnings.push(`The TypeScript run was not verified as pinned (method: ${tsEnv.affinity.method}).`);
  }

  const L: string[] = [];
  const now = new Date();
  L.push("# Milestone 4 report: performance benchmarks");
  L.push("");
  L.push(`Generated: ${now.toISOString()} (from the result files in \`bench/results/\`)`);
  L.push("");
  L.push(
    "All measured numbers below are read from `bench/results/c/*` (ascon-c `getcycles`) and `bench/results/ts/*` " +
      "(TypeScript and Node built-in crypto). The only hand-typed numbers are the paper's Table 19 values, labelled as such.",
  );
  L.push("");
  if (warnings.length > 0) {
    L.push("> **Warnings:**");
    for (const w of warnings) {
      L.push(`> - ${w}`);
    }
    L.push("");
  }

  // 1. Environment ----------------------------------------------------------
  const compileLines = section(cEnv.text, "Compiler commands (compile_commands.json)");
  const optLine = compileLines.find((l) => l.includes("ascon128v12/opt64/aead.c")) ?? compileLines[0] ?? "unknown";
  const flagText = optLine.replace(/-I\S+\s*/g, "").replace(/-o \S+/, "").replace(/-c \S+/, "").replace(/^\S+\s+/, "").trim();
  const gccVersion = section(cEnv.text, "gcc --version")[0] ?? "unknown";
  const cmakeVersion = section(cEnv.text, "cmake --version")[0] ?? "unknown";
  const uname = section(cEnv.text, "uname -a")[0] ?? "unknown";
  const lscpuModel = section(cEnv.text, "lscpu").find((l) => l.startsWith("Model name:"))?.replace(/^Model name:\s*/, "") ?? "unknown";

  L.push("## 1. Environment");
  L.push("");
  L.push("### C baseline (WSL2)");
  L.push("");
  L.push(
    ...table(
      ["Item", "Value"],
      [
        ["Timestamp", cKey("TIMESTAMP")],
        ["Kernel", `\`${uname}\``],
        ["CPU (lscpu)", lscpuModel],
        ["Compiler", gccVersion],
        ["CMake", cmakeVersion],
        ["ascon-c", `${cKey("ASCON_C_REPO")}, tag \`${cKey("ASCON_C_TAG")}\`, commit \`${cKey("ASCON_C_COMMIT")}\``],
        ["CMake options", `\`${cKey("CMAKE_OPTIONS")}\``],
        ["Compiler flags (opt64 aead.c)", `\`${flagText}\``],
        ["C correctness gate", `ascon-c genkat ctest (compares with the official KATs): ${cKey("C_KAT_GATE")}`],
        ["Pinning", `${cKey("PIN_METHOD")} (logical CPU ${cKey("PINNED_CPU")})`],
        ["Runs per binary", cKey("RUNS_PER_BINARY")],
        ["Timer", cKey("TIMER")],
        ["TSC frequency", `${cKey("TSC_MHZ")} MHz (source: ${cKey("TSC_SOURCE")})`],
      ],
    ),
  );
  L.push("");
  L.push(
    "Note on flags: CMake's Release defaults (`-O3 -DNDEBUG`) come first and ascon-c's own `REL_FLAGS` " +
      "(`-std=c99 -O2 -fomit-frame-pointer -march=native -mtune=native`) come after them. GCC uses the last `-O` option, " +
      "so the effective optimization level is `-O2`, as ascon-c intends.",
  );
  L.push("");
  L.push("### TypeScript and Node built-in crypto (Windows)");
  L.push("");
  const offsetH = tsEnv.timestamp.utcOffsetMinutes / 60;
  L.push(
    ...table(
      ["Item", "Value"],
      [
        ["Timestamp", `${tsEnv.timestamp.iso} (local time zone ${tsEnv.timestamp.timezone}, UTC${offsetH >= 0 ? "+" : ""}${offsetH})`],
        ["OS", `${tsEnv.os.version} ${tsEnv.os.release} (${tsEnv.os.platform} ${tsEnv.os.arch})`],
        ["CPU", `${tsEnv.cpu.model} (${tsEnv.cpu.logicalCount} logical CPUs)`],
        ["Node.js / V8 / OpenSSL", `${tsEnv.node} / ${tsEnv.v8} / ${tsEnv.openssl}`],
        ["Run under", "plain `node` on compiled JavaScript (`dist-bench/`, built by `tsc -p tsconfig.bench.json`), no TypeScript loader"],
        [
          "Pinning",
          `${tsEnv.affinity.method}; requested CPU ${tsEnv.affinity.requestedCpu} (mask 0x${tsEnv.affinity.requestedMaskHex}); ` +
            `verified mask 0x${tsEnv.affinity.verifiedMaskHex} (read back via PowerShell ProcessorAffinity): ${tsEnv.affinity.pinnedAsRequested ? "pinned as requested" : "NOT as requested"}`,
        ],
        ["Git commit", `\`${tsEnv.git.commit}\`${tsEnv.git.dirty ? " (working tree had uncommitted changes)" : ""}`],
        ["Samples", `${tsEnv.settings.samples} per case, each at least ${tsEnv.settings.minSampleMs} ms (batch size calibrated)`],
        ["Warm-up", tsEnv.settings.warmup],
        ["Timer", tsEnv.settings.timer],
        ["Statistics", `median and quartiles (${tsEnv.settings.quantileMethod})`],
        ["TSC GHz used for cycles/byte", `${tsEnv.tsc.ghz} (from ${tsEnv.tsc.source})`],
        ["Correctness checks before timing", tsEnv.correctnessChecks.join("; ")],
        ["Sink (proves results were consumed)", String(tsEnv.sink)],
      ],
    ),
  );
  L.push("");
  L.push("### Commands to reproduce");
  L.push("");
  L.push("```bash");
  L.push("npm install");
  L.push("npm run typecheck && npm test && npm run kat:verify   # correctness gate");
  L.push("npm run bench:c            # C baseline in WSL Ubuntu (clones/builds ascon-c under ~/ascon-bench)");
  L.push("npm run bench:ts           # TypeScript + Node crypto, pinned to logical CPU 2");
  L.push("npm run report:m4          # this report");
  L.push("```");
  L.push("");

  // 2. C results in Table 19 layout -----------------------------------------
  const sizeHeader = ["1", "8", "16", "32", "64", "1536", "long (2048)"];
  L.push("## 2. C baseline (ascon-c v1.2.8), cycles/byte, Table 19 layout");
  L.push("");
  L.push(
    "Each cell is the **median over the 5 runs** of getcycles' own per-run median (getcycles times 16 repetitions per length). " +
      "Cycles are **rdtsc reference cycles** at the TSC frequency above, not core clock cycles. " +
      `"long" is getcycles' largest length, ${C_LONG} bytes. AEAD = encryption only, empty associated data.`,
  );
  L.push("");
  const cRows: string[][] = [];
  for (const alg of C_ALGS) {
    for (const impl of C_IMPLS) {
      cRows.push([`${alg.name}`, impl, ...C_SIZES.map((s) => fmtC(cMed(alg.id, impl, s)))]);
    }
  }
  L.push(...table(["Algorithm", "Impl", ...sizeHeader], cRows));
  L.push("");
  L.push("Run-to-run spread (smallest - largest per-run median across the 5 runs):");
  L.push("");
  const spreadRows: string[][] = [];
  for (const alg of C_ALGS) {
    for (const impl of C_IMPLS) {
      const sp = c.get(`${alg.id}_${impl}`)!.spread;
      spreadRows.push([alg.name, impl, ...C_SIZES.map((s) => `${fmtC(sp.get(s)![0])}-${fmtC(sp.get(s)![1])}`)]);
    }
  }
  L.push(...table(["Algorithm", "Impl", ...sizeHeader], spreadRows));
  L.push("");
  L.push("For comparison, the same table using getcycles' per-run **minimum** (median over the 5 runs); ascon-c's own summary row uses the minimum:");
  L.push("");
  const minRows: string[][] = [];
  for (const alg of C_ALGS) {
    for (const impl of C_IMPLS) {
      const mins = c.get(`${alg.id}_${impl}`)!.medianOfMins;
      minRows.push([alg.name, impl, ...C_SIZES.map((s) => fmtC(mins.get(s)))]);
    }
  }
  L.push(...table(["Algorithm", "Impl", ...sizeHeader], minRows));
  L.push("");

  // 3. Paper values ---------------------------------------------------------
  L.push("## 3. Paper Table 19 (Intel i5-6300U)");
  L.push("");
  L.push("> **From the paper, to be verified against the J. Cryptology PDF.** These values were typed in, not measured here.");
  L.push("");
  L.push(
    ...table(
      ["Algorithm", "1", "8", "16", "32", "64", "1536", "long"],
      Object.entries(PAPER_TABLE_19).map(([name, values]) => [name, ...values.map((v) => fmtC(v))]),
    ),
  );
  L.push("");
  L.push(
    "Absolute cycle counts are not directly comparable: the paper used a different CPU (Skylake, 2015), and our cycles " +
      "are TSC reference cycles on a virtualized Zen 5 system where the cores run above the TSC frequency. " +
      "Ratios (next section) cancel most of this.",
  );
  L.push("");

  // 4. Ratios ---------------------------------------------------------------
  const p128 = PAPER_TABLE_19["Ascon-128"]!;
  const p128a = PAPER_TABLE_19["Ascon-128a"]!;
  const paperLong128 = p128[6]!;
  const paperLong128a = p128a[6]!;
  const ratioRows: string[][] = [];
  const tsLong = 16384;
  ratioRows.push([
    "(i) Ascon-128: 1 B cost / long cost",
    fmt(p128[0]! / paperLong128),
    fmt(cMed("ascon128v12", "opt64", 1) / cMed("ascon128v12", "opt64", C_LONG)),
    fmt(cMed("ascon128v12", "ref", 1) / cMed("ascon128v12", "ref", C_LONG)),
    fmt(ratioOrNull(tsCpb("ascon128-v12-encrypt", 1), tsCpb("ascon128-v12-encrypt", tsLong))),
  ]);
  ratioRows.push([
    "(i) Ascon-128a: 1 B cost / long cost",
    fmt(p128a[0]! / paperLong128a),
    fmt(cMed("ascon128av12", "opt64", 1) / cMed("ascon128av12", "opt64", C_LONG)),
    fmt(cMed("ascon128av12", "ref", 1) / cMed("ascon128av12", "ref", C_LONG)),
    fmt(ratioOrNull(tsCpb("ascon128a-v12-encrypt", 1), tsCpb("ascon128a-v12-encrypt", tsLong))),
  ]);
  ratioRows.push([
    "(ii) Ascon-128 long / Ascon-128a long",
    fmt(paperLong128 / paperLong128a),
    fmt(cMed("ascon128v12", "opt64", C_LONG) / cMed("ascon128av12", "opt64", C_LONG)),
    fmt(cMed("ascon128v12", "ref", C_LONG) / cMed("ascon128av12", "ref", C_LONG)),
    fmt(ratioOrNull(tsCpb("ascon128-v12-encrypt", tsLong), tsCpb("ascon128a-v12-encrypt", tsLong))),
  ]);
  ratioRows.push([
    "(iii) Ascon-Hash long / Ascon-128 long",
    "~2 (approx., verify)",
    fmt(cMed("asconhashv12", "opt64", C_LONG) / cMed("ascon128v12", "opt64", C_LONG)),
    fmt(cMed("asconhashv12", "ref", C_LONG) / cMed("ascon128v12", "ref", C_LONG)),
    fmt(ratioOrNull(tsCpb("asconhash-v12", tsLong), tsCpb("ascon128-v12-encrypt", tsLong))),
  ]);
  L.push("## 4. Paper vs measured: ratios (key table)");
  L.push("");
  L.push(
    `Ratios of cycles/byte. "long" = paper's long messages; C: ${C_LONG} B; TypeScript: ${tsLong} B. ` +
      "Ratios do not depend on the TSC frequency, so they are the fairest paper-vs-measured comparison.",
  );
  L.push("");
  L.push(...table(["Ratio", "Paper (Table 19)", "C opt64", "C ref", "TypeScript"], ratioRows));
  L.push("");

  // 5. TypeScript tables ----------------------------------------------------
  L.push("## 5. TypeScript and Node built-in crypto");
  L.push("");
  L.push(
    "ns/call = median over the samples, IQR = [Q1, Q3]. cycles/byte = ns/byte x TSC GHz " +
      `(${tsEnv.tsc.ghz} GHz), i.e. **TSC-equivalent** cycles, the same unit as the C table.`,
  );
  L.push("");

  // 5a. Permutation
  const pU = ts("p12-uint32", null);
  const pB = ts("p12-bigint", null);
  L.push("### 5a. Permutation p^12 only");
  L.push("");
  L.push(
    ...table(
      ["Implementation", "median ns/call", "IQR ns [Q1, Q3]", "TSC cycles/call"],
      [pU, pB]
        .filter((r): r is TsRow => r !== undefined)
        .map((r) => [r.label, fmtNs(r.medianNs), `[${fmtNs(r.q1Ns)}, ${fmtNs(r.q3Ns)}]`, fmt(r.medianNs * (tsEnv.tsc.ghz ?? Number.NaN))]),
    ),
  );
  L.push("");
  if (pU !== undefined && pB !== undefined) {
    L.push(`**Speedup of the Uint32Array version over BigInt: ${fmtRatio(pB.medianNs / pU.medianNs)}** (ratio of medians).`);
    L.push("");
  }

  // 5b/5c. Per-function tables
  L.push("### 5b. Full operations, every function and size");
  L.push("");
  const functionIds = [...new Set(tsRows.filter((r) => r.group !== "permutation").map((r) => r.id))];
  for (const id of functionIds) {
    const rows = tsRows.filter((r) => r.id === id).sort((a, b) => (a.size ?? 0) - (b.size ?? 0));
    L.push(`#### ${rows[0]!.label}`);
    L.push("");
    L.push(
      ...table(
        ["Size (B)", "median ns/call", "IQR ns [Q1, Q3]", "ns/byte", "cycles/byte (TSC)", "cycles/byte IQR"],
        rows.map((r) => [
          String(r.size),
          fmtNs(r.medianNs),
          `[${fmtNs(r.q1Ns)}, ${fmtNs(r.q3Ns)}]`,
          fmt(r.nsPerByte),
          fmt(r.cpb),
          r.cpbQ1 === null ? "n/a" : `[${fmt(r.cpbQ1)}, ${fmt(r.cpbQ3)}]`,
        ]),
      ),
    );
    L.push("");
  }

  // 5d. TS vs C
  L.push("### 5c. TypeScript vs C slowdown (cycles/byte, TS / C)");
  L.push("");
  L.push(`C has no ${tsLong} B measurement; for that column the C "long" (${C_LONG} B) value is used, as the per-byte cost has flattened out by then.`);
  L.push("");
  const pairs: [string, string, string][] = [
    ["Ascon-128 encrypt", "ascon128-v12-encrypt", "ascon128v12"],
    ["Ascon-128a encrypt", "ascon128a-v12-encrypt", "ascon128av12"],
    ["Ascon-Hash", "asconhash-v12", "asconhashv12"],
  ];
  const slowRows: string[][] = [];
  for (const [name, tsId, cAlg] of pairs) {
    for (const [tsSize, cSize] of [
      [64, 64],
      [1536, 1536],
      [tsLong, C_LONG],
    ] as const) {
      const tsValue = tsCpb(tsId, tsSize);
      slowRows.push([
        name,
        tsSize === tsLong ? `${tsLong} (C: ${C_LONG})` : String(tsSize),
        fmt(tsValue),
        fmtC(cMed(cAlg, "opt64", cSize)),
        fmtRatio(ratioOrNull(tsValue, cMed(cAlg, "opt64", cSize))),
        fmtC(cMed(cAlg, "ref", cSize)),
        fmtRatio(ratioOrNull(tsValue, cMed(cAlg, "ref", cSize))),
      ]);
    }
  }
  L.push(...table(["Function", "Size (B)", "TS cpb", "C opt64 cpb", "TS / opt64", "C ref cpb", "TS / ref"], slowRows));
  L.push("");

  // 5e. TS vs native AEAD
  L.push("### 5d. Ascon (TypeScript) vs Node native AES-128-GCM and ChaCha20-Poly1305");
  L.push("");
  L.push(
    "Node's ciphers are native OpenSSL code (AES uses AES-NI hardware instructions); each call includes `createCipheriv` setup. " +
      "Ratios > 1 mean the TypeScript Ascon call is slower.",
  );
  L.push("");
  const sizes = [...new Set(tsRows.filter((r) => r.size !== null).map((r) => r.size!))].sort((a, b) => a - b);
  const vsRows = sizes.map((size) => {
    const a128 = ts("ascon128-v12-encrypt", size)?.medianNs ?? null;
    const aSp = ts("asconaead128-sp800-232-encrypt", size)?.medianNs ?? null;
    const gcm = ts("node-aes-128-gcm-encrypt", size)?.medianNs ?? null;
    const cha = ts("node-chacha20-poly1305-encrypt", size)?.medianNs ?? null;
    const h256 = ts("asconhash256-sp800-232", size)?.medianNs ?? null;
    const sha = ts("node-sha256", size)?.medianNs ?? null;
    return [
      String(size),
      a128 === null ? "n/a" : fmtNs(a128),
      aSp === null ? "n/a" : fmtNs(aSp),
      gcm === null ? "n/a" : fmtNs(gcm),
      cha === null ? "n/a" : fmtNs(cha),
      fmtRatio(ratioOrNull(aSp, gcm)),
      fmtRatio(ratioOrNull(aSp, cha)),
      fmtRatio(ratioOrNull(h256, sha)),
    ];
  });
  L.push(
    ...table(
      ["Size (B)", "Ascon-128 ns", "Ascon-AEAD128 ns", "AES-128-GCM ns", "ChaCha20-Poly1305 ns", "AEAD128 / GCM", "AEAD128 / ChaCha", "Hash256 / SHA-256"],
      vsRows,
    ),
  );
  L.push("");

  // 6. Limitations ----------------------------------------------------------
  L.push("## 6. Limitations");
  L.push("");
  for (const item of [
    "**rdtsc reference cycles.** getcycles reads the time-stamp counter, which ticks at a constant reference frequency " +
      `(${cKey("TSC_MHZ")} MHz here), not at the actual core clock. With turbo boost the core runs faster than the TSC, ` +
      "so these \"cycles\" understate real core cycles. TypeScript cycles/byte are converted with the same TSC frequency, " +
      "so C and TypeScript use the same unit, but neither is a true core-cycle count.",
    "**Turbo boost was not disabled**, and the operating system controls the core frequency. Clock speed can differ between " +
      "runs and between the C and TypeScript runs.",
    "**Hybrid CPU.** The Ryzen AI 9 HX 370 mixes Zen 5 and Zen 5c cores. Whether logical CPU 2 is a Zen 5 or Zen 5c core is " +
      "unverified, and WSL's CPU numbering may not map to the same physical core as Windows' numbering, so the C and " +
      "TypeScript runs may not have used the same core even though both requested logical CPU 2.",
    "**WSL2 virtualization.** The C baseline runs inside a Hyper-V virtual machine (lscpu: hypervisor vendor Microsoft). " +
      "Scheduling and timer behaviour can differ from bare-metal Linux.",
    "**Windows background noise.** Other processes, power management and interrupts were not controlled. The IQR and the " +
      "C run-to-run spread show how large this noise was.",
    "**JIT warm-up.** TypeScript runs as JavaScript under V8's JIT. Results are for warmed-up, optimized code; cold-start " +
      "performance (first calls) is much slower and is not measured.",
    "**createCipheriv overhead.** Each Node AEAD call creates a new cipher object, which dominates for short messages. " +
      "That is how a one-message-at-a-time application would use the API, but it is not the raw cipher speed.",
    "**Node crypto is native code.** AES-128-GCM, ChaCha20-Poly1305 and SHA-256 run as OpenSSL C/assembly, and AES uses the " +
      "AES-NI hardware instructions. The comparison is \"TypeScript Ascon vs native library\", not \"Ascon vs AES as algorithms\".",
    `**Message lengths differ slightly.** getcycles' "long" is ${C_LONG} bytes; the TypeScript "long" is ${tsLong} bytes.`,
    "**Readability-first TypeScript.** The TypeScript implementation was written for clarity and correctness (Milestones 1-3) " +
      "and has not been performance-tuned; this benchmark measures it as it is.",
  ]) {
    L.push(`- ${item}`);
  }
  L.push("");

  // 7. Security note --------------------------------------------------------
  L.push("## 7. No security claims");
  L.push("");
  L.push(
    "These are speed measurements only. Nothing here claims or tests constant-time execution or resistance to timing, " +
      "power or other side-channel attacks. JavaScript cannot guarantee constant-time execution, and the TypeScript code " +
      "is for correctness checking and benchmarking only.",
  );
  L.push("");

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, L.join("\n"));
  console.log(`Wrote reports/milestone-4.md${warnings.length > 0 ? ` (with ${warnings.length} warning(s))` : ""}`);
}

/**
 * Divides two numbers, or returns null if either is missing.
 *
 * @param a - Numerator.
 * @param b - Denominator.
 * @returns a / b, or null.
 */
function ratioOrNull(a: number | null, b: number | null): number | null {
  return a === null || b === null || b === 0 ? null : a / b;
}

main();
