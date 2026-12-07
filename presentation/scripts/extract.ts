/**
 * Build-time data extraction: reads the repository's result files and
 * returns everything the slides show, as one SiteData object.
 *
 * Read-only: this module never writes into the repository. scripts/prebuild.ts
 * writes the result to presentation/data/ (gitignored).
 *
 * Every extractor throws if the source file has changed shape, so a build
 * can never silently show a stale or missing number.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { parseKat } from "../../test/helpers/kat";
import type {
  AesRow,
  KatSubsetFile,
  KatVariantResult,
  ModeShareRow,
  Num,
  ProfileRow,
  RatioRow,
  SiteData,
  SlowdownRow,
  Table19Row,
  TierRow,
  VariantKey,
} from "../lib/data-types";

const here = path.dirname(fileURLToPath(import.meta.url));

/** presentation/ */
export const PRESENTATION_ROOT = path.resolve(here, "..");
/** The repository root (parent of presentation/). */
export const REPO_ROOT = path.resolve(PRESENTATION_ROOT, "..");
/** Committed fallback for numbers that live only in git history. */
export const HISTORY_SNAPSHOT = path.join(PRESENTATION_ROOT, "content", "history-snapshot.json");

/** Records per KAT file in the browser subset. */
export const KAT_SUBSET_PER_FILE = 20;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Reads a repository file as text with LF line endings. */
export function readRepo(rel: string): string {
  return readFileSync(path.join(REPO_ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");
}

function fail(message: string): never {
  throw new Error(`[presentation data] ${message}`);
}

/** Removes Markdown emphasis and code marks from a table cell. */
export function clean(cell: string): string {
  return cell.replace(/\*\*/g, "").replace(/`/g, "").trim();
}

/** Parses a number as written in a report ("12,455", "26.1x", "71.9 %", "~2 (approx., verify)"). */
export function num(raw: string): Num {
  const text = clean(raw);
  const match = /-?\d[\d,]*(?:\.\d+)?/.exec(text);
  if (match === null) {
    fail(`not a number: "${raw}"`);
  }
  const value = Number(match[0].replace(/,/g, ""));
  if (!Number.isFinite(value)) {
    fail(`not a finite number: "${raw}"`);
  }
  return text.startsWith("~") ? { text, value, approx: true } : { text, value };
}

/** Builds a Num for a value computed here from other repository numbers. */
function computed(value: number, digits: number, suffix = ""): Num {
  return { text: `${value.toFixed(digits)}${suffix}`, value };
}

export interface MdTable {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Splits one Markdown table line into its cells. */
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split("|").map((c) => c.trim());
}

/** All pipe tables in a Markdown text, in order. */
export function mdTables(md: string): MdTable[] {
  const lines = md.split("\n");
  const tables: MdTable[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i] as string;
    const next = lines[i + 1] as string;
    if (line.trim().startsWith("|") && /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(next)) {
      const header = cells(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && (lines[j] as string).trim().startsWith("|")) {
        rows.push(cells(lines[j] as string));
        j++;
      }
      tables.push({ header, rows });
      i = j - 1;
    }
  }
  return tables;
}

/** The first table that appears after the first line matching `marker`. */
export function tableAfter(md: string, marker: string | RegExp, nth = 0): MdTable {
  const lines = md.split("\n");
  const index = lines.findIndex((l) => (typeof marker === "string" ? l.includes(marker) : marker.test(l)));
  if (index === -1) {
    fail(`marker not found: ${String(marker)}`);
  }
  const tables = mdTables(lines.slice(index + 1).join("\n"));
  const table = tables[nth];
  if (table === undefined) {
    fail(`no table #${nth} after marker ${String(marker)}`);
  }
  return table;
}

function col(table: MdTable, row: readonly string[], name: string): string {
  const i = table.header.findIndex((h) => clean(h) === name);
  if (i === -1) {
    fail(`column "${name}" not found in [${table.header.join(" | ")}]`);
  }
  const value = row[i];
  if (value === undefined) {
    fail(`row has no column "${name}": [${row.join(" | ")}]`);
  }
  return value;
}

function must(re: RegExp, text: string, what: string): RegExpExecArray {
  const m = re.exec(text);
  if (m === null) {
    fail(`${what}: pattern ${String(re)} not found`);
  }
  return m;
}

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .replace(/\r\n/g, "\n")
      .trim();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Extractors
// ---------------------------------------------------------------------------

const VARIANT_KEYS: Readonly<Record<string, VariantKey>> = {
  "Ascon-128": "ASCON_128_V12",
  "Ascon-128a": "ASCON_128A_V12",
  "Ascon-Hash": "ASCON_HASH_V12",
  "Ascon-AEAD128": "ASCON_AEAD128_SP800_232",
  "Ascon-Hash256": "ASCON_HASH256_SP800_232",
};

export function extractKat(): SiteData["kat"] {
  const t1 = readRepo("paper/tables/t1-kat-results.md");
  const table = tableAfter(t1, "# T1.");
  const variants: KatVariantResult[] = table.rows.map((row) => ({
    variant: clean(col(table, row, "Variant")),
    spec: clean(col(table, row, "Specification")),
    file: clean(col(table, row, "KAT file (test/kat/...)")),
    records: num(col(table, row, "Records")),
    passed: num(col(table, row, "Passed")),
    failed: num(col(table, row, "Failed")),
    shaMatch: clean(col(table, row, "SHA-256 match")),
    lineEndings: clean(col(table, row, "Line endings")),
  }));
  if (variants.length !== 5) {
    fail(`expected 5 KAT variants in T1, found ${variants.length}`);
  }

  // The total row of the Milestone 3 report must agree with the sum of T1.
  const m3 = tableAfter(readRepo("reports/milestone-3.md"), "## Official KAT results");
  const totalRow = m3.rows.find((r) => clean(r[0] ?? "") === "Total");
  if (totalRow === undefined) {
    fail("no Total row in reports/milestone-3.md");
  }
  const total = {
    records: num(col(m3, totalRow, "Records")),
    passed: num(col(m3, totalRow, "Passed")),
    failed: num(col(m3, totalRow, "Failed")),
  };
  const sum = (pick: (v: KatVariantResult) => Num): number => variants.reduce((s, v) => s + pick(v).value, 0);
  if (sum((v) => v.records) !== total.records.value || sum((v) => v.passed) !== total.passed.value) {
    fail("KAT totals in milestone-3.md do not match paper/tables/t1-kat-results.md");
  }

  const v12 = readRepo("test/kat/v1.2/SOURCE.md");
  const sp = readRepo("test/kat/sp800-232/SOURCE.md");
  return {
    variants,
    total,
    sources: "paper/tables/t1-kat-results.md, reports/milestone-3.md",
    v12Source: must(/^Source: (.+)$/m, v12, "v1.2 SOURCE.md")[1] as string,
    sp800Source: must(/^Source: (.+)$/m, sp, "SP 800-232 SOURCE.md")[1] as string,
    sp800PinNote: must(/^(Pinned to an exact commit[^\n]*)$/m, sp, "SP 800-232 pin note")[1] as string,
  };
}

/**
 * Deterministic subset of each official KAT file: KAT_SUBSET_PER_FILE
 * records evenly spaced over the file, always including Count 1 and the
 * last record.
 */
export function extractKatSubset(kat: SiteData["kat"]): SiteData["katSubset"] {
  const files: KatSubsetFile[] = kat.variants.map((v) => {
    const rel = `test/kat/${v.file}`;
    const all = parseKat(readRepo(rel));
    if (all.length !== v.records.value) {
      fail(`${rel}: ${all.length} records, T1 says ${v.records.text}`);
    }
    const picks = new Set<number>();
    for (let i = 0; i < KAT_SUBSET_PER_FILE; i++) {
      picks.add(Math.round((i * (all.length - 1)) / (KAT_SUBSET_PER_FILE - 1)));
    }
    const variantKey = VARIANT_KEYS[v.variant];
    if (variantKey === undefined) {
      fail(`unknown variant ${v.variant}`);
    }
    return {
      variant: v.variant,
      variantKey,
      kind: v.file.includes("HASH") ? "hash" : "aead",
      spec: v.spec,
      path: rel,
      totalRecords: all.length,
      records: [...picks].sort((a, b) => a - b).map((i) => all[i] as (typeof all)[number]),
    };
  });
  return {
    perFile: KAT_SUBSET_PER_FILE,
    method: `${KAT_SUBSET_PER_FILE} records per file, evenly spaced (index round(i*(N-1)/${KAT_SUBSET_PER_FILE - 1})), including Count 1 and the last record`,
    files,
  };
}

export function extractSelftest(): SiteData["selftest"] {
  const src = readRepo("scripts/selftest.ts");
  const words = (name: string): string[] => {
    const block = must(new RegExp(`const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\];`), src, `selftest ${name}`)[1] as string;
    const list = [...block.matchAll(/"([0-9a-f]{16})"/g)].map((m) => m[1] as string);
    if (list.length !== 5) {
      fail(`selftest ${name}: expected 5 words`);
    }
    return list;
  };
  return { input: words("INPUT"), expected: words("EXPECTED"), source: "scripts/selftest.ts (the paper's p^12 test vector)" };
}

export function extractTable19(): SiteData["table19"] {
  const md = readRepo("paper/tables/t2-table19-comparison.md");
  const table = tableAfter(md, "# T2.");
  const sizes = table.header.slice(2).map(clean);
  const rows: Table19Row[] = table.rows.map((row) => ({
    algorithm: clean(row[0] ?? ""),
    source: clean(row[1] ?? ""),
    values: row.slice(2).map(num),
  }));
  const paperRow = rows.find((r) => r.source.startsWith("Paper Table 19"));
  if (paperRow === undefined) {
    fail("T2 has no paper row");
  }
  const note = must(/^- (TSC cycles:.*est\. core = .*)$/m, md, "T2 core-cycle note")[1] as string;
  const factor = must(/= TSC x ([\d.]+) \/ ([\d.]+) = TSC x ([\d.]+)/, note, "T2 factor");
  return {
    sizes,
    rows,
    paperCpu: must(/(i\d-\w+)/, paperRow.source, "paper CPU")[1] as string,
    coreFactorNote: note,
    coreGhz: num(factor[1] as string),
    tscGhz: num(factor[2] as string),
    coreFactor: num(factor[3] as string),
    source: "paper/tables/t2-table19-comparison.md",
  };
}

export function extractRatios(): SiteData["ratios"] {
  const t3 = tableAfter(readRepo("paper/tables/t3-ratios.md"), "# T3.");
  const rows: RatioRow[] = t3.rows.map((row) => ({
    label: clean(col(t3, row, "Ratio")),
    paper: num(col(t3, row, "Paper (Table 19)")),
    cOpt64: num(col(t3, row, "C opt64")),
    cRef: num(col(t3, row, "C ref")),
    tsReadable: num(col(t3, row, "TypeScript (readable)")),
    tsTuned: num(col(t3, row, "TypeScript (tuned)")),
  }));
  const t2b = tableAfter(readRepo("paper/tables/t2b-c-precision.md"), "## Effect on the opt64 ratios");
  const precision = t2b.rows.map((row) => ({
    ratio: clean(col(t2b, row, "Ratio")),
    printed: num(col(t2b, row, "from printed values")),
    unrounded: num(col(t2b, row, "from cycles per message")),
  }));
  return { rows, precision, source: "paper/tables/t3-ratios.md, paper/tables/t2b-c-precision.md" };
}

function slowdown(md: string, heading: string, ratioCol: string): SlowdownRow[] {
  const t = tableAfter(md, heading);
  return t.rows.map((row) => ({
    fn: clean(col(t, row, "Function")),
    size: clean(col(t, row, "Size (B)")),
    tsCpb: num(row[2] as string),
    cOpt64Cpb: num(col(t, row, "C opt64 cpb")),
    ratio: num(col(t, row, ratioCol)),
  }));
}

export function extractTs(): SiteData["ts"] {
  const t4 = tableAfter(readRepo("paper/tables/t4-ts-summary.md"), "## p^12 permutation, time per call");
  const tiers: TierRow[] = t4.rows.map((row) => ({
    implementation: clean(col(t4, row, "Implementation")),
    medianNs: num(col(t4, row, "median ns")),
    iqr: clean(col(t4, row, "IQR ns [Q1, Q3]")),
    speedupVsBigInt: clean(col(t4, row, "speedup vs BigInt")),
    speedupVsReadable: clean(col(t4, row, "speedup vs readable")),
  }));
  const m4 = readRepo("reports/milestone-4.md");
  return {
    tiers,
    tieredSource: "paper/tables/t4-ts-summary.md",
    readableVsC: slowdown(m4, "### 5c.", "TS / opt64"),
    tunedVsC: slowdown(m4, "### 5f.", "TS / opt64"),
    slowdownSource: "reports/milestone-4.md sections 5c and 5f",
  };
}

export function extractPerf(): SiteData["perf"] {
  const md = readRepo("reports/perf-diagnosis.md");
  const prof = tableAfter(md, "Readable p^12 (top functions by self time):");
  const readableProfile: ProfileRow[] = prof.rows.map((row) => ({
    fn: clean(row[0] ?? ""),
    percent: num(row[1] ?? ""),
  }));
  const frozen = must(
    /\*\*([\d.,]+) ns from the frozen table vs ([\d.,]+) ns from an identical plain array \(([\d.]+x)\)\*\*/,
    md,
    "frozen-array micro-probe",
  );
  return {
    readableProfile,
    frozenNs: num(frozen[1] as string),
    plainNs: num(frozen[2] as string),
    frozenRatio: num(frozen[3] as string),
    frozenShareOfP12: num(must(/about \*\*([\d.]+ %) of the whole readable p\^12\*\*/, md, "frozen share")[1] as string),
    bytesPerCallReadable: num(must(/only \*\*(\d+) bytes per call\*\*/, md, "bytes per call")[1] as string),
    source: "reports/perf-diagnosis.md (from bench/results/perf/diagnosis.json)",
  };
}

export function extractModeShare(): SiteData["modeShare"] {
  const t = tableAfter(readRepo("reports/milestone-4.md"), "### 5g.");
  const rows: ModeShareRow[] = t.rows.map((row) => ({
    size: num(col(t, row, "Size (B)")),
    modeOnlyNs: num(col(t, row, "mode layer only ns")),
    fullTunedNs: num(col(t, row, "full, tuned ns")),
    shareTuned: num(col(t, row, "mode share (tuned)")),
  }));
  return { rows, source: "reports/milestone-4.md section 5g (bench/results/ts/summary.csv)" };
}

export function extractAes(): SiteData["aes"] {
  const t = tableAfter(readRepo("reports/milestone-4.md"), "Same comparison with the **tuned** permutation:");
  const rows: AesRow[] = t.rows.map((row) => ({
    size: num(col(t, row, "Size (B)")),
    asconTunedNs: num(col(t, row, "Ascon-AEAD128 [tuned] ns")),
    gcmNs: num(col(t, row, "AES-128-GCM ns")),
    ratio: num(col(t, row, "AEAD128 [tuned] / GCM")),
  }));
  return { rows, source: "reports/milestone-4.md section 5d" };
}

interface HistorySnapshot {
  readonly file: string;
  readonly beforeRef: string;
  readonly afterRef: string;
  readonly rowPattern: string;
  readonly beforeNs: string;
  readonly afterNs: string;
}

/** Commit "Milestone 4: rerun with Energy Saver off" and its parent. */
const ENERGY_COMMIT = "1d462c1";
const P12_ROW = /\| p\^12 permutation, Uint32Array \((?:optimized|readable)\) \| ([\d,.]+) \|/;

/**
 * The Energy Saver effect is visible only in git history: the Milestone 4
 * report before and after commit 1d462c1 ("rerun with Energy Saver off").
 * Read it with `git show`; if history is not available (e.g. a shallow
 * clone on a build server), fall back to content/history-snapshot.json,
 * which is checked against git whenever git history IS available.
 */
export function readEnergySaverHistory(): { snapshot: HistorySnapshot; via: "git" | "snapshot" } {
  const file = "reports/milestone-4.md";
  const beforeRef = git(["rev-parse", `${ENERGY_COMMIT}~1`]);
  const afterRef = git(["rev-parse", ENERGY_COMMIT]);
  const before = beforeRef === null ? null : git(["show", `${beforeRef}:${file}`]);
  const after = afterRef === null ? null : git(["show", `${afterRef}:${file}`]);
  const stored: HistorySnapshot | null = existsSync(HISTORY_SNAPSHOT)
    ? (JSON.parse(readFileSync(HISTORY_SNAPSHOT, "utf8")) as HistorySnapshot)
    : null;

  if (beforeRef !== null && afterRef !== null && before !== null && after !== null) {
    const fromGit: HistorySnapshot = {
      file,
      beforeRef,
      afterRef,
      rowPattern: P12_ROW.source,
      beforeNs: must(P12_ROW, before, "readable p^12 before Energy Saver rerun")[1] as string,
      afterNs: must(P12_ROW, after, "readable p^12 after Energy Saver rerun")[1] as string,
    };
    if (stored !== null && JSON.stringify(stored) !== JSON.stringify(fromGit)) {
      fail("content/history-snapshot.json does not match git history; run `npm run snapshot:history`");
    }
    return { snapshot: fromGit, via: "git" };
  }
  if (stored === null) {
    fail("git history unavailable and content/history-snapshot.json missing");
  }
  return { snapshot: stored, via: "snapshot" };
}

export function extractLessons(): SiteData["lessons"] {
  const { snapshot, via } = readEnergySaverHistory();
  const beforeNs = num(snapshot.beforeNs);
  const afterNs = num(snapshot.afterNs);

  const probe = JSON.parse(readRepo("bench/results/probe/summary.json")) as {
    windows: { gapRatio: number; fastGroup: number[] };
  };
  const config = JSON.parse(readRepo("bench/config.json")) as { reason: string };

  const sp = readRepo("test/kat/sp800-232/SOURCE.md");
  const attributes = readRepo(".gitattributes");
  const kLine = must(/^(test\/kat\/\*\* -text)$/m, attributes, ".gitattributes KAT line")[1] as string;
  const m5 = readRepo("reports/milestone-5.md");
  const cr = must(/KAT files contain \*\*0 CR bytes\*\* despite `core\.autocrlf=true`/, m5, "CR note")[0];

  return {
    energySaver: {
      beforeNs,
      afterNs,
      ratio: computed(beforeNs.value / afterNs.value, 2, "x"),
      beforeRef: snapshot.beforeRef,
      afterRef: snapshot.afterRef,
      via,
    },
    hybrid: {
      gapRatio: computed(probe.windows.gapRatio, 2, "x"),
      fastRangeNs: must(/fast group ([\d.]+-[\d.]+) ns/, config.reason, "fast group range")[1] as string,
      slowRangeNs: must(/slow group ([\d.]+-[\d.]+) ns/, config.reason, "slow group range")[1] as string,
      fastCpus: probe.windows.fastGroup.join(", "),
      source: "bench/results/probe/summary.json, bench/config.json",
    },
    kat: {
      pinCommit: must(/commit ([0-9a-f]{40})/, sp, "SP 800-232 commit")[1] as string,
      pinReason: must(/because (the v[\d.]+ tag does not contain these files)/, sp, "pin reason")[1] as string,
      gitattributesLine: kLine,
      crBytesNote: clean(cr),
    },
  };
}

export function extractEnvironment(): SiteData["environment"] {
  const t = tableAfter(readRepo("paper/tables/t5-environment.md"), "# T5.");
  return {
    rows: t.rows.map((row) => ({ item: clean(row[0] ?? ""), value: clean(row[1] ?? "") })),
    source: "paper/tables/t5-environment.md",
  };
}

function cffValue(block: string, key: string): string {
  return must(new RegExp(`^\\s*-?\\s*${key}:\\s*"?([^"\\n]*)"?\\s*$`, "m"), block, `CITATION.cff ${key}`)[1] as string;
}

export function extractCitation(): SiteData["citation"] {
  const cff = readRepo("CITATION.cff");
  const [top, refs] = cff.split(/^references:\s*$/m) as [string, string | undefined];
  if (refs === undefined) {
    fail("CITATION.cff has no references");
  }
  const authorBlock = must(/^authors:\n([\s\S]*?)^\S/m, top, "CITATION.cff authors")[1] as string;
  const authors = authorBlock
    .split(/^\s*- /m)
    .filter((b) => b.trim() !== "")
    .map((b) => ({
      name: `${cffValue(b, "given-names")} ${cffValue(b, "family-names")}`,
      affiliation: cffValue(b, "affiliation"),
      email: cffValue(b, "email"),
    }));
  const refAuthors = [...refs.matchAll(/given-names: "([^"]+)"\s*\n\s*family-names: "([^"]+)"/g)].map(
    (m) => `${m[1] as string} ${m[2] as string}`,
  );
  return {
    softwareTitle: cffValue(top, "title"),
    authors,
    paper: {
      title: cffValue(refs, "title"),
      authors: refAuthors,
      journal: cffValue(refs, "journal"),
      volume: cffValue(refs, "volume"),
      issue: cffValue(refs, "issue"),
      year: cffValue(refs, "year"),
      notes: cffValue(refs, "notes"),
      doi: cffValue(refs, "doi"),
    },
  };
}

export async function extractRepo(): Promise<SiteData["repo"]> {
  const pkg = JSON.parse(readRepo("package.json")) as { repository?: { url?: string } };
  const raw = pkg.repository?.url;
  if (raw === undefined) {
    fail("root package.json has no repository.url");
  }
  const url = raw.replace(/^git\+/, "").replace(/\.git$/, "");
  const qrSvg = await QRCode.toString(url, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });
  return { url, qrSvg, headCommit: git(["rev-parse", "--short", "HEAD"]) };
}

export function extractSpec(): SiteData["spec"] {
  const doc = readRepo("docs/version-differences.md");
  return { sp800Date: must(/\*\*NIST SP 800-232\*\* \(([^)]+)\)/, doc, "SP 800-232 date")[1] as string };
}

/** Everything the site shows, read from the repository. */
export async function buildSiteData(): Promise<SiteData> {
  const kat = extractKat();
  return {
    repo: await extractRepo(),
    citation: extractCitation(),
    kat,
    katSubset: extractKatSubset(kat),
    selftest: extractSelftest(),
    table19: extractTable19(),
    ratios: extractRatios(),
    ts: extractTs(),
    perf: extractPerf(),
    modeShare: extractModeShare(),
    aes: extractAes(),
    lessons: extractLessons(),
    environment: extractEnvironment(),
    spec: extractSpec(),
  };
}

/** The five paper figures copied into public/figures/. */
export const FIGURES = ["ratios", "c-cpb-vs-size", "permutation-tiers", "ns-per-byte", "mode-share"] as const;
