/**
 * Paper figures and tables (Milestone 5), generated ONLY from the committed
 * result files (bench/results/**, bench/config.json) and the committed
 * reports. No benchmark is run.
 *
 * Run with: npm run figures
 *
 * Writes:
 *   paper/figures/<name>.svg and <name>.png (600 dpi), plus README.md
 *   paper/tables/<name>.md and <name>.tex (plain LaTeX tabular)
 *
 * Rendering is deterministic and offline: vega-lite -> vega -> SVG in Node
 * (no browser), then SVG -> PNG with @resvg/resvg-js using the bundled
 * DejaVu Sans font (system fonts are NOT used, so the PNG is identical on
 * every machine). The same inputs always give byte-identical files.
 *
 * Style (IEEE two-column): total width <= 3.5 in (252 pt; 1 SVG unit = 1 pt),
 * all text >= 8 pt, grayscale-safe (marker shapes and dash patterns, gray
 * fills only as a second cue), axis labels with units, legends, no titles.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import * as vega from "vega";
import { compile, type TopLevelSpec } from "vega-lite";
import { Resvg } from "@resvg/resvg-js";
import {
  C_ALGS,
  C_IMPLS,
  C_LONG,
  C_SIZES,
  PAPER_HASH_RATIO_APPROX,
  PAPER_TABLE_19,
  PAPER_TABLE_19_TEXT,
  POWER_SETTINGS,
  TS_LONG,
  cCpb,
  cCpbPrecise,
  cEnvSection,
  fmt,
  fmtC,
  fmtNs,
  loadResults,
  ratioRows,
  tsRow,
  type Results,
} from "./lib/results.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIG_DIR = join(REPO_ROOT, "paper", "figures");
const TAB_DIR = join(REPO_ROOT, "paper", "tables");
/** 3.5 in at 72 units per inch: the IEEE single-column width. */
const MAX_WIDTH_PT = 252;
const PNG_DPI = 600;

const requireFromHere = createRequire(import.meta.url);
const FONT_DIR = join(dirname(requireFromHere.resolve("dejavu-fonts-ttf/package.json")), "ttf");
const FONT_FILES = [join(FONT_DIR, "DejaVuSans.ttf"), join(FONT_DIR, "DejaVuSans-Bold.ttf")];

/** Minimal view of an opentype.js font (only what is used here). */
interface GlyphFont {
  unitsPerEm: number;
  charToGlyph(ch: string): { advanceWidth?: number };
}

/**
 * Makes vega lay out text with the REAL widths of the bundled DejaVu Sans
 * font (the same font resvg draws with), instead of its rough built-in
 * estimate. Widths are the sum of the glyph advance widths (no kerning or
 * shaping, which DejaVu Sans does not need for these Latin labels).
 */
function useRealTextWidths(): void {
  const opentype = requireFromHere("opentype.js") as { parse(buffer: ArrayBuffer): GlyphFont };
  const bytes = readFileSync(FONT_FILES[0]!);
  const font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const cache = new Map<string, number>();
  const advance = (ch: string): number => {
    let w = cache.get(ch);
    if (w === undefined) {
      w = font.charToGlyph(ch).advanceWidth ?? font.unitsPerEm / 2;
      cache.set(ch, w);
    }
    return w;
  };
  const lineWidth = (text: string, size: number): number => ([...text].reduce((sum, ch) => sum + advance(ch), 0) * size) / font.unitsPerEm;
  // textMetrics exists at runtime (vega re-exports it from vega-scenegraph) but
  // is missing from vega's type definitions, hence the narrow cast.
  const metrics = (vega as unknown as { textMetrics: { width: (item: { fontSize?: number; text?: unknown }, text?: unknown) => number } })
    .textMetrics;
  metrics.width = (item, text) => {
    const value = text ?? item.text;
    const size = item.fontSize ?? 11;
    const lines = Array.isArray(value) ? value.map(String) : [String(value ?? "")];
    return Math.max(0, ...lines.map((line) => lineWidth(line, size)));
  };
}

// ---------------------------------------------------------------------------
// Shared style
// ---------------------------------------------------------------------------

const FONT = "DejaVu Sans";
/** Gray fills, light to dark (white bars get a black outline). */
const GRAYS = ["#ffffff", "#d0d0d0", "#a0a0a0", "#606060", "#202020"];
const SHAPES = ["circle", "square", "triangle-up", "diamond", "cross"];
const DASHES = [[1, 0], [5, 2], [1, 2], [6, 2, 1, 2], [3, 1, 1, 1]];

const CONFIG = {
  font: FONT,
  background: "white",
  padding: 2,
  view: { stroke: null },
  axis: {
    labelFontSize: 8,
    titleFontSize: 8,
    titleFontWeight: "normal",
    labelColor: "black",
    titleColor: "black",
    domainColor: "black",
    tickColor: "black",
    gridColor: "#e0e0e0",
    gridDash: [2, 2],
  },
  legend: {
    labelFontSize: 8,
    titleFontSize: 8,
    titleFontWeight: "normal",
    labelColor: "black",
    titleColor: "black",
    orient: "bottom",
    direction: "horizontal",
    symbolStrokeColor: "black",
    labelLimit: 240,
    // Compact: small gap between the x-axis title and the legend (vega's default offset is 18).
    offset: 4,
    padding: 0,
    columnPadding: 8,
    rowPadding: 2,
  },
  text: { fontSize: 8, font: FONT, color: "black" },
};

/** A written figure. */
interface FigureOutput {
  readonly name: string;
  readonly widthIn: number;
  readonly heightIn: number;
  readonly pngWidth: number;
  readonly pngHeight: number;
}

/**
 * Inserts a pHYs chunk (physical pixel size) after IHDR, so viewers and
 * LaTeX see the PNG as 600 dpi.
 *
 * @param png - PNG bytes without a pHYs chunk.
 * @param dpi - Dots per inch.
 * @returns New PNG bytes.
 */
function withDpi(png: Uint8Array, dpi: number): Buffer {
  const ihdrEnd = 8 + 4 + 4 + 13 + 4; // signature + IHDR (length, type, 13 data bytes, CRC)
  const pixelsPerMetre = Math.round(dpi / 0.0254);
  const body = Buffer.alloc(4 + 9);
  body.write("pHYs", 0, "ascii");
  body.writeUInt32BE(pixelsPerMetre, 4);
  body.writeUInt32BE(pixelsPerMetre, 8);
  body.writeUInt8(1, 12); // unit: metre
  const chunk = Buffer.alloc(4 + body.length + 4);
  chunk.writeUInt32BE(9, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body) >>> 0, 4 + body.length);
  const source = Buffer.from(png);
  return Buffer.concat([source.subarray(0, ihdrEnd), chunk, source.subarray(ihdrEnd)]);
}

/**
 * Compiles a vega-lite spec, renders SVG and a 600 dpi PNG, checks the width.
 *
 * @param name - File base name.
 * @param spec - vega-lite spec (config is added here).
 * @returns Output description.
 * @throws Error if the figure is wider than 3.5 in or vega-lite reports a problem.
 */
async function renderFigure(name: string, spec: Record<string, unknown>): Promise<FigureOutput> {
  const messages: string[] = [];
  const logger = vega.logger(vega.Warn);
  logger.warn = (...args: readonly unknown[]) => {
    messages.push(args.map(String).join(" "));
    return logger;
  };
  const full = { $schema: "https://vega.github.io/schema/vega-lite/v6.json", config: CONFIG, ...spec } as unknown as TopLevelSpec;
  const compiled = compile(full, { logger }).spec;
  const view = new vega.View(vega.parse(compiled), { renderer: "none", logger });
  const svg = await view.toSVG();
  view.finalize();
  if (messages.length > 0) {
    throw new Error(`${name}: vega warnings:\n  ${messages.join("\n  ")}`);
  }
  const size = /<svg[^>]*\swidth="([\d.]+)"\s+height="([\d.]+)"/.exec(svg);
  if (size === null) {
    throw new Error(`${name}: could not read the SVG size`);
  }
  const width = Number(size[1]);
  const height = Number(size[2]);
  if (width > MAX_WIDTH_PT + 0.5) {
    throw new Error(`${name}: ${width} pt wide, more than the 3.5 in (${MAX_WIDTH_PT} pt) column`);
  }
  // Physical size: 1 SVG unit = 1 pt, so 8-unit text is 8 pt at this size.
  const svgPhysical = svg.replace(
    /(<svg[^>]*\s)width="[\d.]+"\s+height="[\d.]+"/,
    `$1width="${(width / 72).toFixed(4)}in" height="${(height / 72).toFixed(4)}in"`,
  );
  const rendered = new Resvg(svg, {
    fitTo: { mode: "zoom", value: PNG_DPI / 72 },
    background: "white",
    font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: FONT },
  }).render();
  writeFileSync(join(FIG_DIR, `${name}.svg`), svgPhysical);
  writeFileSync(join(FIG_DIR, `${name}.png`), withDpi(rendered.asPng(), PNG_DPI));
  return { name, widthIn: width / 72, heightIn: height / 72, pngWidth: rendered.width, pngHeight: rendered.height };
}

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

/**
 * F1: the four section-4 ratios, grouped bars, log y.
 *
 * @param r - Results.
 * @returns vega-lite spec.
 */
function specRatios(r: Results): Record<string, unknown> {
  const series = ["Paper (Table 19)", "C opt64", "C ref", "TS readable", "TS tuned"];
  const short: Record<string, string> = {
    "i-128": "128:|1 B / long",
    "i-128a": "128a:|1 B / long",
    ii: "long:|128 / 128a",
    iii: "long:|Hash / 128",
  };
  const order = ["i-128", "i-128a", "ii", "iii"].map((k) => short[k]!);
  const values = ratioRows(r).flatMap((row) =>
    [row.paper, row.cOpt64, row.cRef, row.tsReadable, row.tsTuned].map((value, i) => ({
      ratio: short[row.key]!,
      series: series[i]!,
      value,
      approx: i === 0 && row.paperApprox,
    })),
  );
  const yTitle = "ratio of cycles/byte (log)";
  const yScale = { type: "log", domain: [1, 200], nice: false };
  // The SAME legend definition in both layers, so vega-lite merges them into one.
  const legend = { title: null, columns: 3, symbolSize: 40 };
  return {
    width: MAX_WIDTH_PT,
    height: 135,
    autosize: { type: "fit-x", contains: "padding" },
    data: { values },
    encoding: {
      x: { field: "ratio", type: "nominal", sort: order, title: null, axis: { labelAngle: 0, labelExpr: "split(datum.label, '|')", labelPadding: 3, ticks: false } },
      xOffset: { field: "series", sort: series },
    },
    layer: [
      {
        // Bars: gray fill by series.
        mark: { type: "bar", stroke: "black", strokeWidth: 0.6 },
        encoding: {
          y: { field: "value", type: "quantitative", scale: yScale, title: yTitle, axis: { values: [1, 2, 5, 10, 20, 50, 100, 200] } },
          y2: { datum: 1 },
          fill: { field: "series", type: "nominal", sort: series, scale: { domain: series, range: GRAYS }, legend },
          strokeDash: { condition: { test: "datum.approx", value: [2, 1.5] }, value: [1, 0] },
        },
      },
      {
        // Markers on top of each bar: shape AND fill by series, so the one
        // legend shows both cues (grayscale-safe).
        mark: { type: "point", filled: true, stroke: "black", strokeWidth: 0.6, size: 26, opacity: 1 },
        encoding: {
          y: { field: "value", type: "quantitative", scale: yScale, title: yTitle },
          fill: { field: "series", type: "nominal", sort: series, scale: { domain: series, range: GRAYS }, legend },
          shape: { field: "series", type: "nominal", sort: series, scale: { domain: series, range: SHAPES }, legend },
        },
      },
      {
        transform: [{ filter: "datum.approx" }],
        mark: { type: "text", baseline: "bottom", dy: -5, fontSize: 9 },
        encoding: { y: { field: "value", type: "quantitative", scale: yScale, title: yTitle }, text: { value: "≈" } },
      },
    ],
  };
}

/**
 * F2: C estimated core cycles/byte vs length (log-log), with Table 19 points.
 *
 * @param r - Results.
 * @returns vega-lite spec.
 */
function specCCpb(r: Results): Record<string, unknown> {
  // One series per line; C ref is left out here (it stays in table T2).
  const series = ["Ascon-128, C opt64", "Ascon-128a, C opt64", "Ascon-Hash, C opt64", "Ascon-128, paper", "Ascon-128a, paper"];
  const values: Record<string, unknown>[] = [];
  for (const alg of C_ALGS) {
    for (const size of C_SIZES) {
      values.push({ size, value: cCpb(r, alg.id, "opt64", size) * r.coreFactor, series: `${alg.name}, C opt64` });
    }
  }
  for (const [name, row] of Object.entries(PAPER_TABLE_19)) {
    C_SIZES.forEach((size, i) => values.push({ size, value: row[i]!, series: `${name}, paper` }));
  }
  // Measured: solid lines, filled markers. Paper: dotted lines, open markers.
  // The same legend definition on every channel merges them into ONE legend.
  // The merged legend drops the symbol stroke color, so the open (paper) markers
  // would be invisible there; set the symbol outline directly.
  const legend = {
    title: null,
    columns: 2,
    symbolSize: 36,
    encode: { symbols: { update: { stroke: { value: "black" }, strokeWidth: { value: 1 } } } },
  };
  const seriesScale = (range: unknown[]): Record<string, unknown> => ({ domain: series, range });
  return {
    width: MAX_WIDTH_PT,
    height: 150,
    autosize: { type: "fit-x", contains: "padding" },
    data: { values },
    encoding: {
      x: {
        field: "size",
        type: "quantitative",
        scale: { type: "log", domain: [0.8, 2600], nice: false },
        title: "message length (bytes, log scale)",
        axis: { values: [1, 8, 64, 512, 2048], labelExpr: "datum.value" },
      },
      y: {
        field: "value",
        type: "quantitative",
        scale: { type: "log", domain: [4, 800], nice: false },
        title: "estimated core cycles/byte (log)",
        axis: { values: [5, 10, 20, 50, 100, 200, 500] },
      },
    },
    layer: [
      {
        mark: { type: "line", color: "black", strokeWidth: 1 },
        encoding: {
          detail: { field: "series" },
          strokeDash: { field: "series", type: "nominal", sort: series, scale: seriesScale([[1, 0], [1, 0], [1, 0], [1, 2], [1, 2]]), legend },
        },
      },
      {
        mark: { type: "point", size: 22, stroke: "black", strokeWidth: 0.8, opacity: 1 },
        encoding: {
          shape: { field: "series", type: "nominal", sort: series, scale: seriesScale(["circle", "square", "triangle-up", "circle", "square"]), legend },
          fill: { field: "series", type: "nominal", sort: series, scale: seriesScale(["black", "black", "black", "white", "white"]), legend },
        },
      },
    ],
  };
}

/**
 * F3: p^12 three tiers, log y, IQR error bars, speedups annotated.
 *
 * @param r - Results.
 * @returns vega-lite spec.
 */
function specTiers(r: Results): Record<string, unknown> {
  const b = tsRow(r, "p12-bigint", null);
  const u = tsRow(r, "p12-uint32", null);
  const t = tsRow(r, "p12-tuned", null);
  const tiers = ["BigInt|(naive)", "Uint32Array|(readable)", "Uint32Array|(tuned)"];
  const values = [
    { tier: tiers[0], median: b.medianNs, q1: b.q1Ns, q3: b.q3Ns, label: [`${fmtNs(b.medianNs)} ns`] },
    { tier: tiers[1], median: u.medianNs, q1: u.q1Ns, q3: u.q3Ns, label: [`${fmtNs(u.medianNs)} ns`, `${fmt(b.medianNs / u.medianNs)}x vs BigInt`] },
    {
      tier: tiers[2],
      median: t.medianNs,
      q1: t.q1Ns,
      q3: t.q3Ns,
      label: [`${fmtNs(t.medianNs)} ns`, `${fmt(u.medianNs / t.medianNs)}x vs readable`, `${fmt(b.medianNs / t.medianNs)}x vs BigInt`],
    },
  ];
  const yTitle = "p¹² time per call (ns, log)";
  const yScale = { type: "log", domain: [10, 100000], nice: false };
  const lineHeight = 9.5;
  // vega draws multi-line text DOWNWARD from the anchor, so each label block
  // is raised by (number of lines - 1) line heights to sit above its bar.
  const labelLayers = [1, 2, 3].map((lines) => ({
    transform: [{ filter: `length(datum.label) === ${lines}` }],
    mark: { type: "text", baseline: "bottom", dy: -4 - (lines - 1) * lineHeight, fontSize: 8, lineHeight },
    encoding: { y: { field: "q3", type: "quantitative", scale: yScale, title: yTitle }, text: { field: "label" } },
  }));
  return {
    width: MAX_WIDTH_PT,
    height: 130,
    autosize: { type: "fit-x", contains: "padding" },
    data: { values },
    encoding: {
      // Extra outer padding keeps the widest annotation inside the figure.
      x: { field: "tier", type: "nominal", sort: tiers, title: null, scale: { paddingOuter: 0.45 }, axis: { labelAngle: 0, labelExpr: "split(datum.label, '|')", ticks: false } },
    },
    layer: [
      {
        mark: { type: "bar", stroke: "black", strokeWidth: 0.6, width: 30 },
        encoding: {
          y: { field: "median", type: "quantitative", scale: yScale, title: yTitle, axis: { values: [10, 100, 1000, 10000, 100000] } },
          y2: { datum: 10 },
          fill: { field: "tier", type: "nominal", sort: tiers, scale: { domain: tiers, range: [GRAYS[3], GRAYS[2], GRAYS[1]] }, legend: null },
        },
      },
      {
        mark: { type: "errorbar", ticks: { size: 10, color: "black" }, color: "black" },
        encoding: { y: { field: "q1", type: "quantitative", scale: yScale, title: yTitle }, y2: { field: "q3" } },
      },
      ...labelLayers,
    ],
  };
}

/**
 * F4: ns/byte vs length (log-log) for Ascon-AEAD128 TS (readable, tuned),
 * Ascon-128a C opt64 (TSC cycles converted to ns) and Node AES-GCM / ChaCha.
 *
 * @param r - Results.
 * @returns vega-lite spec.
 */
function specNsPerByte(r: Results): Record<string, unknown> {
  const tsSizes = [1, 8, 16, 32, 64, 256, 1024, 1536, 16384];
  const series = ["TS readable", "TS tuned", "C opt64", "AES-GCM (Node)", "ChaCha20 (Node)"];
  const values: Record<string, unknown>[] = [];
  const ids = ["asconaead128-sp800-232-encrypt", "asconaead128-sp800-232-encrypt-tuned", "", "node-aes-128-gcm-encrypt", "node-chacha20-poly1305-encrypt"];
  ids.forEach((id, i) => {
    if (id === "") {
      for (const size of C_SIZES) {
        values.push({ size, value: cCpb(r, "ascon128av12", "opt64", size) / r.tscGhzC, series: series[i] });
      }
    } else {
      for (const size of tsSizes) {
        values.push({ size, value: tsRow(r, id, size).nsPerByte!, series: series[i] });
      }
    }
  });
  return {
    width: MAX_WIDTH_PT,
    height: 150,
    autosize: { type: "fit-x", contains: "padding" },
    data: { values },
    encoding: {
      x: {
        field: "size",
        type: "quantitative",
        scale: { type: "log", domain: [0.8, 20000], nice: false },
        title: "message length (bytes, log scale)",
        axis: { values: [1, 16, 256, 4096, 16384], labelExpr: "datum.value" },
      },
      y: {
        field: "value",
        type: "quantitative",
        scale: { type: "log", domain: [0.1, 10000], nice: false },
        title: "time per byte (ns/byte, log)",
        axis: { values: [0.1, 1, 10, 100, 1000, 10000] },
      },
    },
    layer: [
      {
        // Lines: dash pattern per series; markers: shape per series. The same
        // legend definition on both lets vega-lite merge them into one legend.
        mark: { type: "line", color: "black", strokeWidth: 1 },
        encoding: {
          detail: { field: "series" },
          strokeDash: { field: "series", type: "nominal", sort: series, scale: { domain: series, range: DASHES }, legend: { title: null, columns: 2, symbolSize: 40 } },
        },
      },
      {
        mark: { type: "point", size: 18, stroke: "black", strokeWidth: 0.8, filled: true, color: "black", opacity: 1 },
        encoding: {
          shape: { field: "series", type: "nominal", sort: series, scale: { domain: series, range: SHAPES }, legend: { title: null, columns: 2, symbolSize: 40 } },
        },
      },
    ],
  };
}

/**
 * F5: permutation vs mode-layer share of Ascon-128a encrypt (tuned), per length.
 *
 * @param r - Results.
 * @returns vega-lite spec.
 */
function specModeShare(r: Results): Record<string, unknown> {
  const sizes = [0, 1, 8, 16, 32, 64, 256, 1024, 1536, 16384];
  const parts = ["mode layer", "permutation"];
  const values = sizes.flatMap((size) => {
    const mode = (100 * tsRow(r, "ascon128a-v12-encrypt-noperm", size).medianNs) / tsRow(r, "ascon128a-v12-encrypt-tuned", size).medianNs;
    return [
      { size: String(size), part: parts[0], share: mode, order: 0, label: `${Math.round(mode)}` },
      { size: String(size), part: parts[1], share: 100 - mode, order: 1, label: "" },
    ];
  });
  const yTitle = "share of encryption time (%)";
  const yScale = { domain: [0, 100], nice: false };
  return {
    width: MAX_WIDTH_PT,
    height: 120,
    autosize: { type: "fit-x", contains: "padding" },
    data: { values },
    encoding: {
      x: { field: "size", type: "ordinal", sort: sizes.map(String), title: "message length (bytes)", axis: { labelAngle: -45, ticks: false } },
    },
    layer: [
      {
        mark: { type: "bar", stroke: "black", strokeWidth: 0.6 },
        encoding: {
          y: { field: "share", type: "quantitative", stack: "zero", scale: yScale, title: yTitle, axis: { values: [0, 25, 50, 75, 100] } },
          fill: { field: "part", type: "nominal", sort: parts, scale: { domain: parts, range: [GRAYS[0], GRAYS[3]] }, legend: { title: null, columns: 2, symbolType: "square" } },
          order: { field: "order" },
        },
      },
      {
        // Mode-layer share, printed just inside the top of the white segment.
        transform: [{ filter: "datum.order === 0" }],
        mark: { type: "text", baseline: "top", dy: 3, fontSize: 8 },
        encoding: { y: { field: "share", type: "quantitative", scale: yScale, title: yTitle }, text: { field: "label" } },
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** One table (Markdown + LaTeX). */
interface PaperTable {
  readonly heading: string;
  readonly columns: readonly string[];
  readonly align: string;
  readonly rows: readonly (readonly string[])[];
}

/**
 * Escapes text for LaTeX (no extra packages needed).
 *
 * @param text - Plain text.
 * @returns LaTeX-safe text.
 */
function tex(text: string): string {
  return text
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([&%$#_{}])/g, "\\$1")
    .replace(/\^12/g, "$^{12}$")
    .replace(/\^b/g, "$^{b}$")
    .replace(/~/g, "$\\sim$")
    .replace(/≈/g, "$\\approx$")
    .replace(/(\d)x\b/g, "$1$\\times$")
    .replace(/\^/g, "\\textasciicircum{}");
}

/**
 * Writes paper/tables/<name>.md and .tex.
 *
 * @param name - File base name.
 * @param title - Markdown title.
 * @param tables - One or more tables.
 * @param notes - Notes (source files, definitions).
 */
function writeTables(name: string, title: string, tables: readonly PaperTable[], notes: readonly string[]): void {
  const md: string[] = [`# ${title}`, ""];
  const tx: string[] = [`% ${title}`, "% Generated by scripts/figures.ts from the committed result files. Do not edit by hand.", ...notes.map((n) => `% ${n}`), ""];
  for (const t of tables) {
    if (t.heading !== "") {
      md.push(`## ${t.heading}`, "");
      tx.push(`% ${t.heading}`);
    }
    md.push(`| ${t.columns.join(" | ")} |`, `|${t.columns.map(() => "---").join("|")}|`, ...t.rows.map((row) => `| ${row.join(" | ")} |`), "");
    tx.push(`\\begin{tabular}{${t.align}}`, "\\hline", `${t.columns.map(tex).join(" & ")} \\\\`, "\\hline");
    for (const row of t.rows) {
      tx.push(`${row.map(tex).join(" & ")} \\\\`);
    }
    tx.push("\\hline", "\\end{tabular}", "");
  }
  md.push(...notes.map((n) => `- ${n}`), "");
  writeFileSync(join(TAB_DIR, `${name}.md`), md.join("\n"));
  writeFileSync(join(TAB_DIR, `${name}.tex`), tx.join("\n"));
}

/**
 * Reads a Markdown table that follows a heading line in a report.
 *
 * @param path - Report path (repo-relative).
 * @param heading - Exact heading line that precedes the table.
 * @returns Rows of cells (header excluded).
 */
function reportTable(path: string, heading: string): string[][] {
  const lines = readFileSync(join(REPO_ROOT, ...path.split("/")), "utf8").split(/\r?\n/);
  const start = lines.indexOf(heading);
  if (start === -1) {
    throw new Error(`${path}: heading "${heading}" not found`);
  }
  const header = lines.findIndex((l, i) => i > start && l.startsWith("|"));
  const rows: string[][] = [];
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith("|")) {
      break;
    }
    rows.push(line.slice(1, -1).split("|").map((c) => c.trim()));
  }
  return rows;
}

/**
 * Reads the "Source:" line of a KAT SOURCE.md file.
 *
 * @param path - Repo-relative path.
 * @returns The source line text.
 */
function katSource(path: string): string {
  const text = readFileSync(join(REPO_ROOT, ...path.split("/")), "utf8");
  return (/^Source: (.*)$/m.exec(text)?.[1] ?? "unknown").trim();
}

/**
 * Builds and writes T1-T5 (and the supplementary C precision table).
 *
 * @param r - Results.
 */
function writeAllTables(r: Results): void {
  // T1: KAT results (milestone-3 KAT table + kat-verification file table).
  const kat = reportTable("reports/milestone-3.md", "## Official KAT results (all five sets)");
  const files = reportTable("reports/kat-verification.md", "## Results");
  const fileFor: Record<string, string> = {
    "Ascon-128": "test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt",
    "Ascon-128a": "test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt",
    "Ascon-Hash": "test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt",
    "Ascon-AEAD128": "test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt",
    "Ascon-Hash256": "test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt",
  };
  const t1Rows = kat
    .filter((row) => fileFor[row[0]!] !== undefined)
    .map((row) => {
      const file = fileFor[row[0]!]!;
      const f = files.find((x) => x[0] === file);
      if (f === undefined) {
        throw new Error(`kat-verification.md has no row for ${file}`);
      }
      return [row[0]!, row[1]!, file.replace("test/kat/", ""), row[2]!, row[3]!, row[4]!, f[5]!, f[7]!];
    });
  writeTables(
    "t1-kat-results",
    "T1. Official KAT results",
    [{ heading: "", columns: ["Variant", "Specification", "KAT file (test/kat/...)", "Records", "Passed", "Failed", "SHA-256 match", "Line endings"], align: "|l|l|l|r|r|r|c|c|", rows: t1Rows }],
    [
      "Sources: reports/milestone-3.md (Official KAT results) and reports/kat-verification.md (Results).",
      `KAT sources: v1.2 files: ${katSource("test/kat/v1.2/SOURCE.md")}; SP 800-232 files: ${katSource("test/kat/sp800-232/SOURCE.md")}.`,
      "Each record is one test: AEAD records check encrypt (== CT) and decrypt (== PT); hash records check MD.",
    ],
  );

  // T2: Table 19 comparison.
  const t2Rows: string[][] = [];
  for (const alg of C_ALGS) {
    const paper = (PAPER_TABLE_19_TEXT as Record<string, readonly string[] | undefined>)[alg.name];
    if (paper !== undefined) {
      t2Rows.push([alg.name, "Paper Table 19, i5-6300U (from the paper)", ...paper]);
    }
    for (const impl of C_IMPLS) {
      t2Rows.push([alg.name, `C ${impl}, TSC cycles/byte`, ...C_SIZES.map((s) => fmtC(cCpb(r, alg.id, impl, s)))]);
      t2Rows.push([alg.name, `C ${impl}, est. core cycles/byte`, ...C_SIZES.map((s) => fmt(cCpb(r, alg.id, impl, s) * r.coreFactor))]);
    }
  }
  writeTables(
    "t2-table19-comparison",
    "T2. Paper Table 19 vs measured C (cycles/byte)",
    [{ heading: "", columns: ["Algorithm", "Source", "1", "8", "16", "32", "64", "1536", "long"], align: "|l|l|r|r|r|r|r|r|r|", rows: t2Rows }],
    [
      "Source: bench/results/c/*_run*.txt (ascon-c v1.2.8 getcycles), median over 5 runs of getcycles' per-run median; same values as reports/milestone-4.md sections 2 and 5h.",
      `Measured 'long' = ${C_LONG} bytes (getcycles' largest length). Paper values are hand-typed from the paper's Table 19 (to be verified against the J. Cryptology PDF).`,
      `TSC cycles: rdtsc reference cycles at ${r.cEnv.get("TSC_MHZ")} MHz. est. core = TSC x core GHz / TSC GHz = TSC x ${r.config.coreGhz} / ${r.tscGhzC} = TSC x ${fmt(r.coreFactor)} (core GHz from the core probe, bench/config.json); an estimate.`,
      "getcycles prints cycles/byte with one decimal; see t2b-c-precision for the effect of that rounding.",
    ],
  );

  // T2b: precision of the C long values.
  const t2bRows: string[][] = [];
  for (const alg of C_ALGS) {
    for (const impl of C_IMPLS) {
      t2bRows.push([alg.name, impl, fmtC(cCpb(r, alg.id, impl, C_LONG)), cCpbPrecise(r, alg.id, impl, C_LONG).toFixed(3)]);
    }
  }
  const rPrinted = cCpb(r, "ascon128v12", "opt64", C_LONG) / cCpb(r, "ascon128av12", "opt64", C_LONG);
  const rPrecise = cCpbPrecise(r, "ascon128v12", "opt64", C_LONG) / cCpbPrecise(r, "ascon128av12", "opt64", C_LONG);
  const hPrinted = cCpb(r, "asconhashv12", "opt64", C_LONG) / cCpb(r, "ascon128v12", "opt64", C_LONG);
  const hPrecise = cCpbPrecise(r, "asconhashv12", "opt64", C_LONG) / cCpbPrecise(r, "ascon128v12", "opt64", C_LONG);
  writeTables(
    "t2b-c-precision",
    "T2b (supplementary). Rounding of getcycles' printed cycles/byte at 2048 bytes",
    [
      { heading: "Long-message cost (TSC cycles/byte)", columns: ["Algorithm", "Impl", "printed (1 decimal)", "from cycles per message"], align: "|l|l|r|r|", rows: t2bRows },
      {
        heading: "Effect on the opt64 ratios",
        columns: ["Ratio", "from printed values", "from cycles per message"],
        align: "|l|r|r|",
        rows: [
          ["Ascon-128 long / Ascon-128a long (paper 1.46)", fmt(rPrinted), fmt(rPrecise)],
          ["Ascon-Hash long / Ascon-128 long (paper ~2)", fmt(hPrinted), fmt(hPrecise)],
        ],
      },
    ],
    [
      "Source: bench/results/c/*_run*.txt. 'printed' = median over runs of the per-run median cycles/byte that getcycles prints with one decimal (the method of reports/milestone-4.md).",
      "'from cycles per message' = median over runs of the median of getcycles' 16 integer cycles-per-message counts ('sorted cycles' block), divided by 2048. Same data, no rounding.",
    ],
  );

  // T3: section-4 ratios (same cells as reports/milestone-4.md section 4).
  writeTables(
    "t3-ratios",
    "T3. Paper vs measured: ratios of cycles/byte",
    [
      {
        heading: "",
        columns: ["Ratio", "Paper (Table 19)", "C opt64", "C ref", "TypeScript (readable)", "TypeScript (tuned)"],
        align: "|l|r|r|r|r|r|",
        rows: ratioRows(r).map((row) => [
          row.label,
          row.paperApprox ? "~2 (approx., verify)" : fmt(row.paper),
          fmt(row.cOpt64),
          fmt(row.cRef),
          fmt(row.tsReadable),
          fmt(row.tsTuned),
        ]),
      },
    ],
    [
      "Source: bench/results/c/*_run*.txt and bench/results/ts/summary.csv; identical to reports/milestone-4.md section 4.",
      `'long' = paper's long messages; C: ${C_LONG} B; TypeScript: ${TS_LONG} B. Ratios do not depend on the TSC frequency.`,
      `The paper's Ascon-Hash ratio (~${PAPER_HASH_RATIO_APPROX}) is approximate and must be verified against the paper.`,
    ],
  );

  // T4: TypeScript summary.
  const b = tsRow(r, "p12-bigint", null);
  const u = tsRow(r, "p12-uint32", null);
  const t = tsRow(r, "p12-tuned", null);
  const tierRows = [
    ["BigInt (naive)", fmtNs(b.medianNs), `[${fmtNs(b.q1Ns)}, ${fmtNs(b.q3Ns)}]`, "1.00x", "-"],
    ["Uint32Array (readable)", fmtNs(u.medianNs), `[${fmtNs(u.q1Ns)}, ${fmtNs(u.q3Ns)}]`, `${fmt(b.medianNs / u.medianNs)}x`, "1.00x"],
    ["Uint32Array (tuned)", fmtNs(t.medianNs), `[${fmtNs(t.q1Ns)}, ${fmtNs(t.q3Ns)}]`, `${fmt(b.medianNs / t.medianNs)}x`, `${fmt(u.medianNs / t.medianNs)}x`],
  ];
  const opRows: string[][] = [];
  for (const [name, id, cAlg] of [
    ["Ascon-128a encrypt", "ascon128a-v12-encrypt", "ascon128av12"],
    ["Ascon-Hash", "asconhash-v12", "asconhashv12"],
  ] as const) {
    for (const [tsSize, cSize] of [
      [64, 64],
      [1536, 1536],
      [TS_LONG, C_LONG],
    ] as const) {
      const readable = tsRow(r, id, tsSize).cpb!;
      const tuned = tsRow(r, `${id}-tuned`, tsSize).cpb!;
      const c = cCpb(r, cAlg, "opt64", cSize);
      opRows.push([
        name,
        tsSize === TS_LONG ? `${TS_LONG} (C: ${C_LONG})` : String(tsSize),
        fmt(readable),
        fmt(tuned),
        fmtC(c),
        `${fmt(readable / c)}x`,
        `${fmt(tuned / c)}x`,
      ]);
    }
  }
  writeTables(
    "t4-ts-summary",
    "T4. TypeScript implementation: permutation tiers and comparison with C",
    [
      { heading: "p^12 permutation, time per call", columns: ["Implementation", "median ns", "IQR ns [Q1, Q3]", "speedup vs BigInt", "speedup vs readable"], align: "|l|r|r|r|r|", rows: tierRows },
      {
        heading: "Cycles/byte (TSC) and slowdown vs C opt64",
        columns: ["Function", "Size (B)", "TS readable", "TS tuned", "C opt64", "readable / C", "tuned / C"],
        align: "|l|r|r|r|r|r|r|",
        rows: opRows,
      },
    ],
    [
      "Source: bench/results/ts/summary.csv (30 samples per case, median; IQR = interquartile range) and bench/results/c/*_run*.txt; same values as reports/milestone-4.md sections 5a, 5c and 5f.",
      `TypeScript cycles/byte = ns/byte x TSC GHz (${r.tsEnv.tsc.ghz}). For ${TS_LONG} B the C 'long' (${C_LONG} B) value is used.`,
      "readable = src/permutation.ts, tuned = src/permutation.tuned.ts, both in the same (unchanged) mode code.",
    ],
  );

  // T5: environment.
  const compile = cEnvSection(r, "Compiler commands (compile_commands.json)");
  const optLine = compile.find((l) => l.includes("ascon128v12/opt64/aead.c")) ?? compile[0] ?? "unknown";
  const flags = optLine.replace(/-I\S+\s*/g, "").replace(/-o \S+/, "").replace(/-c \S+/, "").replace(/^\S+\s+/, "").trim();
  const uname = cEnvSection(r, "uname -a")[0] ?? "unknown";
  const kernel = uname.split(/\s+/)[2] ?? uname;
  const env = r.tsEnv;
  writeTables(
    "t5-environment",
    "T5. Experimental environment",
    [
      {
        heading: "",
        columns: ["Item", "Value"],
        align: "|l|p{0.62\\linewidth}|",
        rows: [
          ["CPU", `${env.cpu.model}, ${env.cpu.logicalCount} logical CPUs (hybrid Zen 5 + Zen 5c)`],
          ["Core-type probe", `Windows fast group: logical CPUs ${r.probeSummary.windows.fastGroup.join(", ")}; slow: ${r.probeSummary.windows.slowGroup[0]}-${r.probeSummary.windows.slowGroup[r.probeSummary.windows.slowGroup.length - 1]}; WSL: all CPUs ${r.probeSummary.wsl.minGhz.toFixed(2)}-${r.probeSummary.wsl.maxGhz.toFixed(2)} GHz`],
          ["Benchmark CPU", `logical CPU ${r.config.cpu}; core ${r.config.coreGhz} GHz (probe); TSC ${r.cEnv.get("TSC_MHZ")} MHz (${r.cEnv.get("TSC_SOURCE")})`],
          ["OS (TypeScript side)", `${env.os.version} ${env.os.release} (${env.os.platform} ${env.os.arch})`],
          ["OS (C side)", `WSL2 Ubuntu, Linux kernel ${kernel}`],
          ["Node.js / V8 / OpenSSL", `${env.node} / ${env.v8} / ${env.openssl}`],
          ["C compiler / CMake", `${cEnvSection(r, "gcc --version")[0] ?? "unknown"} / ${cEnvSection(r, "cmake --version")[0] ?? "unknown"}`],
          ["C flags (ascon-c Release)", flags],
          ["ascon-c baseline", `tag ${r.cEnv.get("ASCON_C_TAG")}, commit ${r.cEnv.get("ASCON_C_COMMIT")}; implementations ref and opt64; getcycles, ${r.cEnv.get("RUNS_PER_BINARY")} runs`],
          ["Pinning (TypeScript)", `${env.affinity.method}, verified mask 0x${env.affinity.verifiedMaskHex}`],
          ["Pinning (C)", `${r.cEnv.get("PIN_METHOD")}`],
          ["TypeScript method", `compiled JS under plain node; ${env.settings.samples} samples >= ${env.settings.minSampleMs} ms; warm-up ${env.settings.warmup}`],
          ["Power settings", POWER_SETTINGS],
          ["KAT sources", `v1.2: ${katSource("test/kat/v1.2/SOURCE.md")}; SP 800-232: ${katSource("test/kat/sp800-232/SOURCE.md")}`],
          ["Benchmarked commit", `TypeScript: ${env.git.commit} (dirty: ${String(env.git.dirty)}); C run recorded commit ${r.cEnv.get("REPO_COMMIT")}`],
        ],
      },
    ],
    [
      "Sources: bench/results/ts/environment.json, bench/results/c/environment.txt, bench/results/probe/summary.json, bench/config.json, test/kat/*/SOURCE.md.",
      "Power settings are as stated by the operator, not measured.",
      "p{...} column needs no extra LaTeX package (it is part of the standard array support of the tabular environment).",
    ],
  );
}

// ---------------------------------------------------------------------------
// Figure README
// ---------------------------------------------------------------------------

/**
 * Writes paper/figures/README.md.
 *
 * @param figures - Written figures.
 * @param r - Results.
 */
function writeFigureReadme(figures: readonly FigureOutput[], r: Results): void {
  const info: Record<string, { sources: string; caption: string }> = {
    ratios: {
      sources: "bench/results/c/*_run*.txt, bench/results/ts/summary.csv; paper values hand-typed from Table 19 (reports/milestone-4.md section 4)",
      caption:
        "Ratios of cycles per byte from the paper's Table 19 (Intel i5-6300U) and from our measurements: ascon-c v1.2.8 (opt64, ref) and the TypeScript implementation (readable and tuned permutation). Long messages are 2048 B for C and 16384 B for TypeScript. The paper's Ascon-Hash ratio (dashed outline, marked with an approximately-equal sign) is approximate. Log scale.",
    },
    "c-cpb-vs-size": {
      sources: "bench/results/c/*_run*.txt, bench/config.json (core GHz), bench/results/c/environment.txt (TSC); paper values hand-typed from Table 19",
      caption: `Cost of the optimized ascon-c v1.2.8 implementation (opt64; solid lines, filled markers) versus message length for Ascon-128, Ascon-128a and Ascon-Hash, with the paper's Table 19 values for Ascon-128 and Ascon-128a (dotted lines, open markers, as published). Measured values are estimated core cycles per byte: TSC cycles x ${r.config.coreGhz.toFixed(1)}/${r.tscGhzC.toFixed(1)} GHz (measured core clock / TSC frequency, factor ${fmt(r.coreFactor)}). The paper's "long" column is plotted at 2048 B. The reference implementation (ref) is omitted here for readability; its values are in Table T2. Log-log scale.`,
    },
    "permutation-tiers": {
      sources: "bench/results/ts/summary.csv (cases p12-bigint, p12-uint32, p12-tuned)",
      caption:
        "Time per call of the Ascon permutation p^12 in TypeScript: naive BigInt, readable 32-bit (Uint32Array), and tuned 32-bit implementation (median of 30 samples). The interquartile-range error bars are present but smaller than the line width. Log scale.",
    },
    "ns-per-byte": {
      sources: "bench/results/ts/summary.csv, bench/results/c/*_run*.txt (converted with the recorded TSC frequency)",
      caption: `Time per byte versus message length. TS readable and TS tuned: Ascon-AEAD128 (NIST SP 800-232) in TypeScript with the readable and the tuned permutation. C opt64: Ascon-128a (v1.2) in ascon-c opt64, TSC cycles divided by ${fmt(r.tscGhzC)} GHz; Ascon-128a has the same rate and round numbers as Ascon-AEAD128 but a different byte order and IV. AES-GCM and ChaCha20: Node.js built-in AES-128-GCM and ChaCha20-Poly1305 (native OpenSSL); every Node AEAD call includes the createCipheriv setup. Log-log scale.`,
    },
    "mode-share": {
      sources: "bench/results/ts/summary.csv (cases ascon128a-v12-encrypt-tuned, ascon128a-v12-encrypt-noperm)",
      caption:
        "Share of Ascon-128a encryption time (TypeScript, tuned permutation) spent in the mode layer versus the permutation, per message length. The mode-layer time is measured by injecting a no-op permutation; the permutation share is the remainder. Numbers: mode-layer share in percent. \"mode layer\": word loads/stores, padding, buffers and input validation; \"permutation\": the tuned p^12/p^8 calls.",
    },
  };
  const L = [
    "# Paper figures",
    "",
    "Generated by `npm run figures` (scripts/figures.ts) from the committed result files only; no benchmark is run.",
    "Each figure is an SVG (physical size set in inches; 1 unit = 1 pt) and a 600 dpi PNG. Width is at most 3.5 in",
    "(IEEE single column), text is at least 8 pt, and series are distinguished by marker shape and dash pattern so the",
    "figures work in grayscale. Captions belong in the paper; the images have no titles.",
    "",
    "| Figure | Files | Size (in) | Source files |",
    "|---|---|---|---|",
    ...figures.map(
      (f, i) => `| F${i + 1} | \`${f.name}.svg\`, \`${f.name}.png\` (${f.pngWidth} x ${f.pngHeight} px) | ${f.widthIn.toFixed(2)} x ${f.heightIn.toFixed(2)} | ${info[f.name]!.sources} |`,
    ),
    "",
    "## Suggested captions",
    "",
    ...figures.flatMap((f, i) => [`**Fig. F${i + 1} (\`${f.name}\`).** ${info[f.name]!.caption}`, ""]),
    "## Tables",
    "",
    "`paper/tables/` holds T1-T5 (and the supplementary T2b) as Markdown and as plain LaTeX `tabular` (.tex).",
    "`test/figures-data.test.ts` recomputes every number in T2-T4 from the result files and checks it.",
    "",
  ];
  writeFileSync(join(FIG_DIR, "README.md"), L.join("\n"));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Generates all figures and tables.
 */
async function main(): Promise<void> {
  mkdirSync(FIG_DIR, { recursive: true });
  mkdirSync(TAB_DIR, { recursive: true });
  useRealTextWidths();
  const r = loadResults(REPO_ROOT);
  if (r.tsEnv.mode !== "full" || r.cEnv.get("MODE") !== "full") {
    throw new Error("bench/results/ does not hold full runs; refusing to make paper figures from smoke-test data.");
  }
  const figures: FigureOutput[] = [];
  figures.push(await renderFigure("ratios", specRatios(r)));
  figures.push(await renderFigure("c-cpb-vs-size", specCCpb(r)));
  figures.push(await renderFigure("permutation-tiers", specTiers(r)));
  figures.push(await renderFigure("ns-per-byte", specNsPerByte(r)));
  figures.push(await renderFigure("mode-share", specModeShare(r)));
  writeAllTables(r);
  writeFigureReadme(figures, r);
  for (const f of figures) {
    console.log(`[figures] ${f.name}: ${f.widthIn.toFixed(2)} x ${f.heightIn.toFixed(2)} in, PNG ${f.pngWidth} x ${f.pngHeight} px`);
  }
  console.log("[figures] wrote paper/figures/ and paper/tables/");
}

await main();
