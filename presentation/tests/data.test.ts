import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { SiteData } from "../lib/data-types";
import { PRESENTATION_ROOT, buildSiteData, mdTables, num, readRepo } from "../scripts/extract";

let data: SiteData;

beforeAll(async () => {
  data = await buildSiteData();
});

describe("Markdown helpers", () => {
  it("parses numbers as written in the reports", () => {
    expect(num("12,455")).toEqual({ text: "12,455", value: 12455 });
    expect(num("**26.1x**")).toEqual({ text: "26.1x", value: 26.1 });
    expect(num("71.9 %").value).toBe(71.9);
    expect(num("~2 (approx., verify)")).toMatchObject({ value: 2, approx: true });
  });

  it("finds pipe tables", () => {
    const tables = mdTables("x\n| a | b |\n|---|---|\n| 1 | 2 |\n\n| c |\n|---|\n| 3 |\n");
    expect(tables).toHaveLength(2);
    expect(tables[0]?.rows[0]).toEqual(["1", "2"]);
  });
});

describe("Site data loader (reads the repository result files)", () => {
  it("KAT results: 5 variants, totals agree with T1 and milestone-3", () => {
    expect(data.kat.variants.map((v) => v.variant)).toEqual([
      "Ascon-128",
      "Ascon-128a",
      "Ascon-Hash",
      "Ascon-AEAD128",
      "Ascon-Hash256",
    ]);
    expect(data.kat.total.records.value).toBe(5317);
    expect(data.kat.total.passed.value).toBe(data.kat.total.records.value);
    expect(data.kat.total.failed.value).toBe(0);
  });

  it("KAT subset: 20 records per file, including Count 1 and the last record", () => {
    for (const file of data.katSubset.files) {
      const counts = file.records.map((r) => r.count);
      expect(counts).toHaveLength(20);
      expect(counts[0]).toBe(1);
      expect(counts.at(-1)).toBe(file.totalRecords);
    }
  });

  it("self-test vector comes from scripts/selftest.ts", () => {
    expect(data.selftest.input[0]).toBe("00400c0000000100");
    expect(data.selftest.expected[0]).toBe("ee9398aadb67f03d");
  });

  it("ratios, tiers and lessons match the report text", () => {
    const t3 = readRepo("paper/tables/t3-ratios.md");
    for (const row of data.ratios.rows) {
      expect(t3).toContain(`| ${row.paper.text} | ${row.cOpt64.text} |`);
    }
    const t4 = readRepo("paper/tables/t4-ts-summary.md");
    for (const tier of data.ts.tiers) {
      expect(t4).toContain(`| ${tier.medianNs.text} |`);
    }
    expect(data.ts.tiers.map((t) => t.speedupVsReadable).at(-1)).toBe("26.1x");
    expect(data.perf.readableProfile[0]).toMatchObject({ fn: "linearLayer (permutation.js)" });
    expect(data.lessons.hybrid.gapRatio.text).toBe("1.48x");
  });

  it("the written site-data.json is what the loader produces now", () => {
    const written = JSON.parse(readFileSync(path.join(PRESENTATION_ROOT, "data", "site-data.json"), "utf8")) as SiteData;
    expect(written.kat).toEqual(data.kat);
    expect(written.katSubset).toEqual(data.katSubset);
    expect(written.ratios).toEqual(data.ratios);
  });
});
