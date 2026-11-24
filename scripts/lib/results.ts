/**
 * Read-only access to the COMMITTED benchmark results, for the paper
 * figures and tables (scripts/figures.ts).
 *
 * Everything here is derived from files under bench/results/ and
 * bench/config.json, using the same rules as scripts/report-m4.ts, so the
 * paper tables match reports/milestone-4.md. The only hand-typed numbers
 * are the paper's Table 19 values (PAPER_TABLE_19), labelled as such.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { median } from "./stats.js";

/** getcycles message lengths; the last one (MAX_LEN = 2048) is "long". */
export const C_SIZES = [1, 8, 16, 32, 64, 1536, 2048] as const;
export const C_LONG = 2048;
/** The TypeScript "long" message length. */
export const TS_LONG = 16384;
export const C_ALGS = [
  { id: "ascon128v12", name: "Ascon-128" },
  { id: "ascon128av12", name: "Ascon-128a" },
  { id: "asconhashv12", name: "Ascon-Hash" },
] as const;
export const C_IMPLS = ["opt64", "ref"] as const;

/**
 * Table 19 of the paper (Intel i5-6300U), cycles/byte at 1, 8, 16, 32, 64,
 * 1536 bytes and "long" messages. FROM THE PAPER (hand-typed, to be verified
 * against the J. Cryptology PDF). These are the only hand-typed numbers.
 */
export const PAPER_TABLE_19: Readonly<Record<"Ascon-128" | "Ascon-128a", readonly number[]>> = {
  "Ascon-128": [367, 58, 35, 23, 17.6, 11.9, 11.4],
  "Ascon-128a": [365, 47, 31, 19, 13.5, 8.0, 7.8],
};
/** Table 19 values exactly as typed (so "58" is not shown as "58.0", and "8.0" keeps its digit). */
export const PAPER_TABLE_19_TEXT: Readonly<Record<"Ascon-128" | "Ascon-128a", readonly string[]>> = {
  "Ascon-128": ["367", "58", "35", "23", "17.6", "11.9", "11.4"],
  "Ascon-128a": ["365", "47", "31", "19", "13.5", "8.0", "7.8"],
};
/** The paper's Ascon-Hash long / Ascon-128 long ratio, approximate ("~2"). */
export const PAPER_HASH_RATIO_APPROX = 2;

/** Power settings during the runs, as stated by the operator (same text as report-m4). */
export const POWER_SETTINGS =
  "plugged in; G-Helper Turbo; iGPU only; Windows Energy Saver off; Windows power mode Best performance (as stated by the operator, not measured)";

// ---------------------------------------------------------------------------
// Formatting (identical to scripts/report-m4.ts)
// ---------------------------------------------------------------------------

/**
 * General number format: 0 decimals at >= 100, 1 at >= 10, else 2.
 *
 * @param value - Number or null.
 * @returns Text ("n/a" for null).
 */
export function fmt(value: number | null | undefined): string {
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
 * getcycles / paper cycles-per-byte format (source precision: 1 decimal).
 *
 * @param value - Number or null.
 * @returns Text.
 */
export function fmtC(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  return Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1);
}

/**
 * Nanoseconds per call, with thousands separators at >= 1000.
 *
 * @param ns - Nanoseconds.
 * @returns Text.
 */
export function fmtNs(ns: number): string {
  return ns >= 1000 ? Math.round(ns).toLocaleString("en-US") : ns.toFixed(1);
}

// ---------------------------------------------------------------------------
// C results
// ---------------------------------------------------------------------------

/** One getcycles output file. */
export interface GetcyclesRun {
  /** Per-run MEDIAN cycles/byte as printed (1 decimal). */
  readonly medianCpb: Map<number, number>;
  /** Per-run MINIMUM cycles/byte as printed. */
  readonly minCpb: Map<number, number>;
  /** "sorted cycles" block: cycles per MESSAGE (integers), 16 per length. */
  readonly cyclesPerMessage: Map<number, number[]>;
}

/**
 * Parses one getcycles output file.
 *
 * @param text - File contents.
 * @param file - File name for errors.
 * @returns The parsed run.
 */
export function parseGetcycles(text: string, file: string): GetcyclesRun {
  const lines = text.split(/\r?\n/);
  const medianCpb = new Map<number, number>();
  const minCpb = new Map<number, number>();
  const cyclesPerMessage = new Map<number, number[]>();
  const sortedStart = lines.findIndex((l) => l.startsWith("sorted cycles"));
  const cpbStart = lines.findIndex((l) => l.startsWith("cycles per byte (min,median)"));
  if (sortedStart === -1 || cpbStart === -1) {
    throw new Error(`${file}: not a getcycles output`);
  }
  for (const line of lines.slice(sortedStart + 1)) {
    const m = /^\s*(\d+):\s+([\d\s]+)$/.exec(line);
    if (m === null) {
      break;
    }
    cyclesPerMessage.set(Number(m[1]), m[2]!.trim().split(/\s+/).map(Number));
  }
  for (const line of lines.slice(cpbStart + 1)) {
    const m = /^\s*(\d+):\s+([\d.]+)\s+([\d.]+)\s*$/.exec(line);
    if (m === null) {
      break;
    }
    minCpb.set(Number(m[1]), Number(m[2]));
    medianCpb.set(Number(m[1]), Number(m[3]));
  }
  for (const size of C_SIZES) {
    if (!medianCpb.has(size) || !cyclesPerMessage.has(size)) {
      throw new Error(`${file}: missing length ${size}`);
    }
  }
  return { medianCpb, minCpb, cyclesPerMessage };
}

/** All results the paper needs. */
export interface Results {
  readonly repoRoot: string;
  /** KEY=VALUE pairs of bench/results/c/environment.txt. */
  readonly cEnv: ReadonlyMap<string, string>;
  /** Raw environment.txt text (for its "## ..." sections). */
  readonly cEnvText: string;
  /** Runs per "alg_impl", e.g. "ascon128v12_opt64". */
  readonly cRuns: ReadonlyMap<string, readonly GetcyclesRun[]>;
  readonly tsRows: readonly TsRow[];
  readonly tsEnv: TsEnvironment;
  readonly config: { cpu: number; reason: string; coreGhz: number; coreGhzSource: string };
  readonly probeSummary: ProbeSummary;
  /** TSC GHz recorded by the C run (TSC_MHZ / 1000). */
  readonly tscGhzC: number;
  /** core GHz / TSC GHz, the factor used for "estimated core cycles/byte". */
  readonly coreFactor: number;
}

/** One row of bench/results/ts/summary.csv. */
export interface TsRow {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly size: number | null;
  readonly medianNs: number;
  readonly q1Ns: number;
  readonly q3Ns: number;
  readonly nsPerByte: number | null;
  readonly cpb: number | null;
}

/** The parts of bench/results/ts/environment.json used here. */
export interface TsEnvironment {
  mode: string;
  node: string;
  v8: string;
  openssl: string;
  os: { platform: string; release: string; version: string; arch: string };
  cpu: { model: string; logicalCount: number };
  affinity: { requestedCpu: number | null; method: string; verifiedMaskHex: string | null; pinnedAsRequested: boolean };
  timestamp: { iso: string; timezone: string };
  git: { commit: string; dirty: boolean | null; dirtyPaths?: string[] };
  settings: { samples: number; minSampleMs: number; warmup: string };
  tsc: { ghz: number | null; source: string };
}

/** The parts of bench/results/probe/summary.json used here. */
export interface ProbeSummary {
  windows: { fastGroup: number[]; slowGroup: number[]; gapRatio: number };
  wsl: { clear: boolean; gapRatio: number; minGhz: number; maxGhz: number };
}

/**
 * Splits one CSV line (supports quoted fields with "" escapes).
 *
 * @param line - CSV line.
 * @returns Fields.
 */
export function splitCsv(line: string): string[] {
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
 * Loads every committed result file.
 *
 * @param repoRoot - Repository root.
 * @returns The results.
 */
export function loadResults(repoRoot: string): Results {
  const resultsDir = join(repoRoot, "bench", "results");
  const cDir = join(resultsDir, "c");
  const cEnvText = readFileSync(join(cDir, "environment.txt"), "utf8");
  const cEnv = new Map<string, string>();
  for (const line of cEnvText.split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (m !== null) {
      cEnv.set(m[1]!, m[2]!);
    }
  }
  const cRuns = new Map<string, GetcyclesRun[]>();
  for (const alg of C_ALGS) {
    for (const impl of C_IMPLS) {
      const prefix = `${alg.id}_${impl}_run`;
      const files = readdirSync(cDir)
        .filter((f) => f.startsWith(prefix) && f.endsWith(".txt"))
        .sort();
      if (files.length === 0) {
        throw new Error(`no C results for ${alg.id} ${impl}`);
      }
      cRuns.set(`${alg.id}_${impl}`, files.map((f) => parseGetcycles(readFileSync(join(cDir, f), "utf8"), f)));
    }
  }

  const lines = readFileSync(join(resultsDir, "ts", "summary.csv"), "utf8").trim().split(/\r?\n/);
  const header = splitCsv(lines[0]!);
  const col = (name: string): number => {
    const i = header.indexOf(name);
    if (i === -1) {
      throw new Error(`summary.csv: no column ${name}`);
    }
    return i;
  };
  const opt = (v: string): number | null => (v === "" ? null : Number(v));
  const tsRows: TsRow[] = lines.slice(1).map((line) => {
    const f = splitCsv(line);
    return {
      id: f[col("case_id")]!,
      label: f[col("label")]!,
      group: f[col("group")]!,
      size: opt(f[col("size_bytes")]!),
      medianNs: Number(f[col("median_ns")]),
      q1Ns: Number(f[col("q1_ns")]),
      q3Ns: Number(f[col("q3_ns")]),
      nsPerByte: opt(f[col("ns_per_byte")]!),
      cpb: opt(f[col("cycles_per_byte_tsc")]!),
    };
  });
  const tsEnv = JSON.parse(readFileSync(join(resultsDir, "ts", "environment.json"), "utf8")) as TsEnvironment;
  const configPath = join(repoRoot, "bench", "config.json");
  const probePath = join(resultsDir, "probe", "summary.json");
  if (!existsSync(configPath) || !existsSync(probePath)) {
    throw new Error("bench/config.json or bench/results/probe/summary.json missing");
  }
  const config = JSON.parse(readFileSync(configPath, "utf8")) as Results["config"];
  const probeSummary = JSON.parse(readFileSync(probePath, "utf8")) as ProbeSummary;
  const tscGhzC = Number(cEnv.get("TSC_MHZ")) / 1000;
  return {
    repoRoot,
    cEnv,
    cEnvText,
    cRuns,
    tsRows,
    tsEnv,
    config,
    probeSummary,
    tscGhzC,
    coreFactor: config.coreGhz / tscGhzC,
  };
}

/**
 * C cycles/byte (TSC): median over runs of getcycles' per-run median, as in report-m4.
 *
 * @param r - Results.
 * @param alg - e.g. "ascon128v12".
 * @param impl - "opt64" or "ref".
 * @param size - Message length.
 * @returns TSC cycles/byte.
 */
export function cCpb(r: Results, alg: string, impl: string, size: number): number {
  const runs = r.cRuns.get(`${alg}_${impl}`);
  if (runs === undefined) {
    throw new Error(`no C runs for ${alg} ${impl}`);
  }
  return median(runs.map((run) => run.medianCpb.get(size)!));
}

/**
 * C cycles/byte computed from getcycles' integer cycles-per-message counts
 * (median of the 16 per run, then median over runs, divided by the length).
 * Avoids the 1-decimal rounding of the printed cycles/byte.
 *
 * @param r - Results.
 * @param alg - Algorithm id.
 * @param impl - Implementation.
 * @param size - Message length.
 * @returns TSC cycles/byte, unrounded.
 */
export function cCpbPrecise(r: Results, alg: string, impl: string, size: number): number {
  const runs = r.cRuns.get(`${alg}_${impl}`)!;
  return median(runs.map((run) => median(run.cyclesPerMessage.get(size)!))) / size;
}

/**
 * Looks up a TypeScript summary row.
 *
 * @param r - Results.
 * @param id - case_id.
 * @param size - Size in bytes (null for the permutation cases).
 * @returns The row.
 * @throws Error if absent.
 */
export function tsRow(r: Results, id: string, size: number | null): TsRow {
  const row = r.tsRows.find((x) => x.id === id && x.size === size);
  if (row === undefined) {
    throw new Error(`summary.csv has no row ${id} @ ${String(size)}`);
  }
  return row;
}

/** One row of the section-4 ratio table. */
export interface RatioRow {
  readonly key: string;
  readonly label: string;
  readonly paper: number;
  readonly paperApprox: boolean;
  readonly cOpt64: number;
  readonly cRef: number;
  readonly tsReadable: number;
  readonly tsTuned: number;
}

/**
 * The four ratios of reports/milestone-4.md section 4.
 *
 * @param r - Results.
 * @returns Rows in report order.
 */
export function ratioRows(r: Results): RatioRow[] {
  const p128 = PAPER_TABLE_19["Ascon-128"];
  const p128a = PAPER_TABLE_19["Ascon-128a"];
  const c = (alg: string, impl: string, s: number): number => cCpb(r, alg, impl, s);
  const t = (id: string, s: number): number => tsRow(r, id, s).cpb!;
  return [
    {
      key: "i-128",
      label: "(i) Ascon-128: 1 B cost / long cost",
      paper: p128[0]! / p128[6]!,
      paperApprox: false,
      cOpt64: c("ascon128v12", "opt64", 1) / c("ascon128v12", "opt64", C_LONG),
      cRef: c("ascon128v12", "ref", 1) / c("ascon128v12", "ref", C_LONG),
      tsReadable: t("ascon128-v12-encrypt", 1) / t("ascon128-v12-encrypt", TS_LONG),
      tsTuned: t("ascon128-v12-encrypt-tuned", 1) / t("ascon128-v12-encrypt-tuned", TS_LONG),
    },
    {
      key: "i-128a",
      label: "(i) Ascon-128a: 1 B cost / long cost",
      paper: p128a[0]! / p128a[6]!,
      paperApprox: false,
      cOpt64: c("ascon128av12", "opt64", 1) / c("ascon128av12", "opt64", C_LONG),
      cRef: c("ascon128av12", "ref", 1) / c("ascon128av12", "ref", C_LONG),
      tsReadable: t("ascon128a-v12-encrypt", 1) / t("ascon128a-v12-encrypt", TS_LONG),
      tsTuned: t("ascon128a-v12-encrypt-tuned", 1) / t("ascon128a-v12-encrypt-tuned", TS_LONG),
    },
    {
      key: "ii",
      label: "(ii) Ascon-128 long / Ascon-128a long",
      paper: p128[6]! / p128a[6]!,
      paperApprox: false,
      cOpt64: c("ascon128v12", "opt64", C_LONG) / c("ascon128av12", "opt64", C_LONG),
      cRef: c("ascon128v12", "ref", C_LONG) / c("ascon128av12", "ref", C_LONG),
      tsReadable: t("ascon128-v12-encrypt", TS_LONG) / t("ascon128a-v12-encrypt", TS_LONG),
      tsTuned: t("ascon128-v12-encrypt-tuned", TS_LONG) / t("ascon128a-v12-encrypt-tuned", TS_LONG),
    },
    {
      key: "iii",
      label: "(iii) Ascon-Hash long / Ascon-128 long",
      paper: PAPER_HASH_RATIO_APPROX,
      paperApprox: true,
      cOpt64: c("asconhashv12", "opt64", C_LONG) / c("ascon128v12", "opt64", C_LONG),
      cRef: c("asconhashv12", "ref", C_LONG) / c("ascon128v12", "ref", C_LONG),
      tsReadable: t("asconhash-v12", TS_LONG) / t("ascon128-v12-encrypt", TS_LONG),
      tsTuned: t("asconhash-v12-tuned", TS_LONG) / t("ascon128-v12-encrypt-tuned", TS_LONG),
    },
  ];
}

/**
 * Returns the lines of a "## <title>" section of the C environment file.
 *
 * @param r - Results.
 * @param title - Section title.
 * @returns Non-empty lines.
 */
export function cEnvSection(r: Results, title: string): string[] {
  const lines = r.cEnvText.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `## ${title}`);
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
