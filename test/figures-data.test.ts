/**
 * Checks the paper tables (paper/tables/*.md) against the committed result
 * files.
 *
 * Every number in T2, T3 and T4 is RECOMPUTED here independently (own
 * parsing of getcycles output and summary.csv, own median), without using
 * scripts/figures.ts or scripts/lib/results.ts, and compared to the printed
 * value within half a unit of its last printed digit. T3 is also compared
 * cell by cell with the committed reports/milestone-4.md section 4.
 *
 * If this test fails after `npm run figures`, the tables do not match the
 * data. If it fails without changes, the tables are stale: run `npm run figures`.
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./helpers/kat.js";

// ---------------------------------------------------------------------------
// Independent recomputation from the result files
// ---------------------------------------------------------------------------

const read = (path: string): string => readFileSync(join(REPO_ROOT, ...path.split("/")), "utf8");

/** Median of a list (average of the two middle values for an even count). */
function med(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** C cycles/byte: median over runs of the per-run median printed by getcycles. */
function cCpb(alg: string, impl: string, size: number): number {
  const dir = "bench/results/c";
  const files = readdirSync(join(REPO_ROOT, ...dir.split("/"))).filter((f) => f.startsWith(`${alg}_${impl}_run`));
  expect(files.length).toBeGreaterThan(0);
  return med(
    files.map((f) => {
      const text = read(`${dir}/${f}`);
      const block = text.slice(text.indexOf("cycles per byte (min,median):"));
      const m = new RegExp(`^\\s*${size}:\\s+([\\d.]+)\\s+([\\d.]+)\\s*$`, "m").exec(block);
      if (m === null) {
        throw new Error(`${f}: no line for ${size}`);
      }
      return Number(m[2]);
    }),
  );
}

/** summary.csv rows keyed by "id@size" (labels are quoted and may contain commas). */
const summary = new Map<string, { medianNs: number; q1: number; q3: number; cpb: number | null }>();
{
  const lines = read("bench/results/ts/summary.csv").trim().split(/\r?\n/);
  const header = lines[0]!.split(",");
  for (const line of lines.slice(1)) {
    const unquoted = line.replace(/"[^"]*"/g, "LABEL");
    const f = unquoted.split(",");
    const get = (name: string): string => f[header.indexOf(name)]!;
    summary.set(`${get("case_id")}@${get("size_bytes")}`, {
      medianNs: Number(get("median_ns")),
      q1: Number(get("q1_ns")),
      q3: Number(get("q3_ns")),
      cpb: get("cycles_per_byte_tsc") === "" ? null : Number(get("cycles_per_byte_tsc")),
    });
  }
}
const ts = (id: string, size: number | ""): { medianNs: number; q1: number; q3: number; cpb: number | null } => {
  const row = summary.get(`${id}@${size}`);
  if (row === undefined) {
    throw new Error(`summary.csv: no ${id} @ ${size}`);
  }
  return row;
};

const tscMhz = Number(/^TSC_MHZ=([\d.]+)$/m.exec(read("bench/results/c/environment.txt"))![1]);
const coreGhz = (JSON.parse(read("bench/config.json")) as { coreGhz: number }).coreGhz;
const factor = coreGhz / (tscMhz / 1000);

/** The paper's Table 19 (hand-typed, from the paper). */
const PAPER: Record<string, number[]> = {
  "Ascon-128": [367, 58, 35, 23, 17.6, 11.9, 11.4],
  "Ascon-128a": [365, 47, 31, 19, 13.5, 8.0, 7.8],
};
const C_SIZES = [1, 8, 16, 32, 64, 1536, 2048];
const ALG_ID: Record<string, string> = { "Ascon-128": "ascon128v12", "Ascon-128a": "ascon128av12", "Ascon-Hash": "asconhashv12" };

// ---------------------------------------------------------------------------
// Reading the printed tables
// ---------------------------------------------------------------------------

/**
 * Returns the body rows of every Markdown table in a file.
 *
 * @param path - Repo-relative path.
 * @returns One array of rows per table.
 */
function mdTables(path: string): string[][][] {
  const tables: string[][][] = [];
  let current: string[][] | null = null;
  let headerSeen = 0;
  for (const line of read(path).split(/\r?\n/)) {
    if (line.startsWith("|")) {
      if (current === null) {
        current = [];
        headerSeen = 0;
      }
      headerSeen++;
      if (headerSeen > 2) {
        current.push(line.slice(1, -1).split("|").map((c) => c.trim()));
      }
    } else if (current !== null) {
      tables.push(current);
      current = null;
    }
  }
  if (current !== null) {
    tables.push(current);
  }
  return tables;
}

/**
 * Asserts that a printed number equals the expected value to its printed precision.
 *
 * @param printed - Cell text, e.g. "7.52", "1,234", "26.1x".
 * @param expected - Recomputed value.
 * @param where - Description for the error message.
 */
function expectPrinted(printed: string, expected: number, where: string): void {
  const text = printed.replace(/,/g, "").replace(/x$/, "");
  const value = Number(text);
  expect(Number.isFinite(value), `${where}: "${printed}" is not a number`).toBe(true);
  const decimals = text.includes(".") ? text.split(".")[1]!.length : 0;
  const tolerance = 0.5 * 10 ** -decimals + 1e-9 * Math.abs(expected);
  expect(Math.abs(value - expected), `${where}: printed ${printed}, recomputed ${expected}`).toBeLessThanOrEqual(tolerance);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("README key numbers are copied exactly from the reports", () => {
  // [text that must appear in README.md, report it must also appear in]
  const claims: [string, string][] = [
    ["**5317 / 5317**", "| **Total** | | **5317** | **5317** | **0** |"],
    ["paper **1.46**, measured **1.50**", "| (ii) Ascon-128 long / Ascon-128a long | 1.46 | 1.50 |"],
    ["measured **1.93**", "| (iii) Ascon-Hash long / Ascon-128 long | ~2 (approx., verify) | 1.93 |"],
    ["paper **32.2**, measured **32.6**", "| (i) Ascon-128: 1 B cost / long cost | 32.2 | 32.6 |"],
    ["**3.0** TSC cycles/byte", "| Ascon-128 | opt64 | 97.7 | 14.3 | 8.6 | 5.8 | 4.4 | 3.0 | 3.0 |"],
    ["**7.52** estimated core", "| Ascon-128 (C opt64) | 245 | 35.8 | 21.5 | 14.5 | 11.0 | 7.52 | 7.52 |"],
    ["**12,455** / **3,243** / **124.0** ns", "| p^12 permutation, BigInt (naive reference) | 12,455 |"],
    ["**12,455** / **3,243** / **124.0** ns", "| p^12 permutation, Uint32Array (readable) | 3,243 |"],
    ["**12,455** / **3,243** / **124.0** ns", "| p^12 permutation, tuned | 124.0 |"],
    ["**26.1x** vs readable, **100x** vs BigInt", "**Tuned vs readable Uint32Array: 26.1x**"],
    ["**26.1x** vs readable, **100x** vs BigInt", "**Tuned vs BigInt: 100x**"],
    ["**8.10x** slower", "| Ascon-128a encrypt | 16384 (C: 2048) | 16.2 | 2.0 | 8.10x |"],
    ["**71.9 %** at 0 B, **37.2 %** at 16384 B", "| 0 | 794.9 | 5,238 | 15.2 % | 1,106 | 71.9 % |"],
    ["**71.9 %** at 0 B, **37.2 %** at 16384 B", "| 16384 | 49,437 | 2,356,702 | 2.10 % | 132,907 | 37.2 % |"],
    ["**20.9x** slower", "| 16384 | 133,287 | 6,378 | 9,070 | 20.9x |"],
  ];
  const perfClaims: string[] = ["76.9 %", "11.4 %", "5.6 %"];
  const readme = read("README.md");
  const m3 = read("reports/milestone-3.md");
  const m4 = read("reports/milestone-4.md");

  it.each(claims)("README contains %s and the report backs it", (inReadme, inReport) => {
    expect(readme).toContain(inReadme);
    expect(m3.includes(inReport) || m4.includes(inReport), `report line not found: ${inReport}`).toBe(true);
  });

  it("perf-diagnosis numbers in the README appear in reports/perf-diagnosis.md", () => {
    const perf = read("reports/perf-diagnosis.md");
    for (const value of perfClaims) {
      expect(readme).toContain(`**${value}**`);
      expect(perf).toContain(value);
    }
  });

  it("KAT SHA-256 values in the README equal the SOURCE.md files", () => {
    const sources = read("test/kat/v1.2/SOURCE.md") + read("test/kat/sp800-232/SOURCE.md");
    const hashes = [...sources.matchAll(/\b[0-9a-f]{64}\b/g)].map((m) => m[0]);
    expect(hashes.length).toBe(5);
    for (const hash of hashes) {
      expect(readme).toContain(hash);
    }
  });
});

describe("Paper tables match the result files", () => {
  it("T2: Table 19 comparison (paper, TSC and estimated core cycles/byte)", () => {
    const [rows] = mdTables("paper/tables/t2-table19-comparison.md");
    let checked = 0;
    for (const row of rows!) {
      const [alg, source, ...cells] = row as [string, string, ...string[]];
      expect(cells.length).toBe(7);
      cells.forEach((cell, i) => {
        const size = C_SIZES[i]!;
        let expected: number;
        if (source.startsWith("Paper")) {
          expected = PAPER[alg]![i]!;
        } else {
          const impl = source.includes("opt64") ? "opt64" : "ref";
          const tsc = cCpb(ALG_ID[alg]!, impl, size);
          expected = source.includes("est. core") ? tsc * factor : tsc;
        }
        expectPrinted(cell, expected, `T2 ${alg} / ${source} / ${size} B`);
        checked++;
      });
    }
    expect(checked).toBe(2 * 7 + 3 * 4 * 7); // 2 paper rows + 3 algorithms x 4 measured rows
  });

  it("T3: ratios recomputed from the result files", () => {
    const [rows] = mdTables("paper/tables/t3-ratios.md");
    const c = (alg: string, impl: string, s: number): number => cCpb(alg, impl, s);
    const t = (id: string, s: number): number => ts(id, s).cpb!;
    const expected: Record<string, (number | null)[]> = {
      "(i) Ascon-128: 1 B cost / long cost": [
        367 / 11.4,
        c("ascon128v12", "opt64", 1) / c("ascon128v12", "opt64", 2048),
        c("ascon128v12", "ref", 1) / c("ascon128v12", "ref", 2048),
        t("ascon128-v12-encrypt", 1) / t("ascon128-v12-encrypt", 16384),
        t("ascon128-v12-encrypt-tuned", 1) / t("ascon128-v12-encrypt-tuned", 16384),
      ],
      "(i) Ascon-128a: 1 B cost / long cost": [
        365 / 7.8,
        c("ascon128av12", "opt64", 1) / c("ascon128av12", "opt64", 2048),
        c("ascon128av12", "ref", 1) / c("ascon128av12", "ref", 2048),
        t("ascon128a-v12-encrypt", 1) / t("ascon128a-v12-encrypt", 16384),
        t("ascon128a-v12-encrypt-tuned", 1) / t("ascon128a-v12-encrypt-tuned", 16384),
      ],
      "(ii) Ascon-128 long / Ascon-128a long": [
        11.4 / 7.8,
        c("ascon128v12", "opt64", 2048) / c("ascon128av12", "opt64", 2048),
        c("ascon128v12", "ref", 2048) / c("ascon128av12", "ref", 2048),
        t("ascon128-v12-encrypt", 16384) / t("ascon128a-v12-encrypt", 16384),
        t("ascon128-v12-encrypt-tuned", 16384) / t("ascon128a-v12-encrypt-tuned", 16384),
      ],
      "(iii) Ascon-Hash long / Ascon-128 long": [
        null, // "~2 (approx., verify)": not a computed value
        c("asconhashv12", "opt64", 2048) / c("ascon128v12", "opt64", 2048),
        c("asconhashv12", "ref", 2048) / c("ascon128v12", "ref", 2048),
        t("asconhash-v12", 16384) / t("ascon128-v12-encrypt", 16384),
        t("asconhash-v12-tuned", 16384) / t("ascon128-v12-encrypt-tuned", 16384),
      ],
    };
    expect(rows!.map((r) => r[0])).toEqual(Object.keys(expected));
    for (const row of rows!) {
      expected[row[0]!]!.forEach((value, i) => {
        if (value === null) {
          expect(row[i + 1]).toBe("~2 (approx., verify)");
        } else {
          expectPrinted(row[i + 1]!, value, `T3 ${row[0]} column ${i + 1}`);
        }
      });
    }
  });

  it("T3 is identical to the committed reports/milestone-4.md section 4", () => {
    const report = read("reports/milestone-4.md");
    const section = report.slice(report.indexOf("## 4. Paper vs measured"), report.indexOf("## 5. TypeScript"));
    const reportRows = section
      .split(/\r?\n/)
      .filter((l) => l.startsWith("| ("))
      .map((l) => l.slice(1, -1).split("|").map((c) => c.trim()));
    expect(mdTables("paper/tables/t3-ratios.md")[0]).toEqual(reportRows);
  });

  it("T4: permutation tiers and TS vs C opt64", () => {
    const [tiers, ops] = mdTables("paper/tables/t4-ts-summary.md");
    const b = ts("p12-bigint", "");
    const u = ts("p12-uint32", "");
    const t = ts("p12-tuned", "");
    const tierExpect: [typeof b, number, number | null][] = [
      [b, 1, null],
      [u, b.medianNs / u.medianNs, 1],
      [t, b.medianNs / t.medianNs, u.medianNs / t.medianNs],
    ];
    tiers!.forEach((row, i) => {
      const [r, vsBig, vsReadable] = tierExpect[i]!;
      expectPrinted(row[1]!, r.medianNs, `T4 ${row[0]} median`);
      const [q1, q3] = row[2]!.replace(/[[\]]/g, "").split(/,\s(?=\d)/);
      expectPrinted(q1!, r.q1, `T4 ${row[0]} Q1`);
      expectPrinted(q3!, r.q3, `T4 ${row[0]} Q3`);
      expectPrinted(row[3]!, vsBig, `T4 ${row[0]} vs BigInt`);
      if (vsReadable === null) {
        expect(row[4]).toBe("-");
      } else {
        expectPrinted(row[4]!, vsReadable, `T4 ${row[0]} vs readable`);
      }
    });

    const idFor: Record<string, [string, string]> = {
      "Ascon-128a encrypt": ["ascon128a-v12-encrypt", "ascon128av12"],
      "Ascon-Hash": ["asconhash-v12", "asconhashv12"],
    };
    expect(ops!.length).toBe(6);
    for (const row of ops!) {
      const [id, cAlg] = idFor[row[0]!]!;
      const tsSize = Number(row[1]!.split(" ")[0]);
      const cSize = tsSize === 16384 ? 2048 : tsSize;
      const readable = ts(id, tsSize).cpb!;
      const tuned = ts(`${id}-tuned`, tsSize).cpb!;
      const c = cCpb(cAlg, "opt64", cSize);
      expectPrinted(row[2]!, readable, `T4 ${row[0]} ${tsSize} readable`);
      expectPrinted(row[3]!, tuned, `T4 ${row[0]} ${tsSize} tuned`);
      expectPrinted(row[4]!, c, `T4 ${row[0]} ${tsSize} C opt64`);
      expectPrinted(row[5]!, readable / c, `T4 ${row[0]} ${tsSize} readable/C`);
      expectPrinted(row[6]!, tuned / c, `T4 ${row[0]} ${tsSize} tuned/C`);
    }
  });
});
