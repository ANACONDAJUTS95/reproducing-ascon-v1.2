/**
 * Shape of presentation/data/site-data.json.
 *
 * The file is written by scripts/prebuild.ts on every dev/build/test run,
 * from the repository's own result files (bench/results/**, reports/*.md,
 * paper/tables/*.md, test/kat/**, CITATION.cff). Every number on the site
 * comes from here; nothing is typed in by hand except the original paper's
 * Table 19 values, which the repo itself stores (labelled) in paper/tables.
 */

/** A number exactly as written in a source file, plus its parsed value. */
export interface Num {
  /** Text as written in the source (e.g. "12,455", "26.1x", "~2"). */
  readonly text: string;
  /** Parsed numeric value (commas, x, %, ** and ~ removed). */
  readonly value: number;
  /** True if the source marks the value as approximate ("~"). */
  readonly approx?: boolean;
}

/** Where a value came from, shown in small print on the slides. */
export type Source = string;

export interface KatVariantResult {
  readonly variant: string;
  readonly spec: string;
  readonly file: string;
  readonly records: Num;
  readonly passed: Num;
  readonly failed: Num;
  readonly shaMatch: string;
  readonly lineEndings: string;
}

export interface KatRecordJson {
  readonly count: number;
  readonly fields: Readonly<Record<string, string>>;
}

export type KatKind = "aead" | "hash";

/** The keys of the AEAD and hash variants exported by src/variants.ts. */
export type VariantKey =
  | "ASCON_128_V12"
  | "ASCON_128A_V12"
  | "ASCON_HASH_V12"
  | "ASCON_AEAD128_SP800_232"
  | "ASCON_HASH256_SP800_232";

export interface KatSubsetFile {
  readonly variant: string;
  readonly variantKey: VariantKey;
  readonly kind: KatKind;
  readonly spec: string;
  readonly path: string;
  readonly totalRecords: number;
  readonly records: readonly KatRecordJson[];
}

export interface RatioRow {
  readonly label: string;
  readonly paper: Num;
  readonly cOpt64: Num;
  readonly cRef: Num;
  readonly tsReadable: Num;
  readonly tsTuned: Num;
}

export interface Table19Row {
  readonly algorithm: string;
  readonly source: string;
  readonly values: readonly Num[];
}

export interface TierRow {
  readonly implementation: string;
  readonly medianNs: Num;
  readonly iqr: string;
  readonly speedupVsBigInt: string;
  readonly speedupVsReadable: string;
}

export interface SlowdownRow {
  readonly fn: string;
  readonly size: string;
  readonly tsCpb: Num;
  readonly cOpt64Cpb: Num;
  readonly ratio: Num;
}

export interface ModeShareRow {
  readonly size: Num;
  readonly modeOnlyNs: Num;
  readonly fullTunedNs: Num;
  readonly shareTuned: Num;
}

export interface ProfileRow {
  readonly fn: string;
  readonly percent: Num;
}

export interface AesRow {
  readonly size: Num;
  readonly asconTunedNs: Num;
  readonly gcmNs: Num;
  readonly ratio: Num;
}

export interface SiteData {
  readonly repo: {
    readonly url: string;
    readonly qrSvg: string;
    readonly headCommit: string | null;
  };
  readonly citation: {
    readonly softwareTitle: string;
    readonly authors: readonly { readonly name: string; readonly affiliation: string; readonly email: string }[];
    readonly paper: {
      readonly title: string;
      readonly authors: readonly string[];
      readonly journal: string;
      readonly volume: string;
      readonly issue: string;
      readonly year: string;
      readonly notes: string;
      readonly doi: string;
    };
  };
  readonly kat: {
    readonly variants: readonly KatVariantResult[];
    readonly total: { readonly records: Num; readonly passed: Num; readonly failed: Num };
    readonly sources: Source;
    readonly v12Source: string;
    readonly sp800Source: string;
    readonly sp800PinNote: string;
  };
  readonly katSubset: {
    readonly perFile: number;
    readonly method: string;
    readonly files: readonly KatSubsetFile[];
  };
  readonly selftest: {
    readonly input: readonly string[];
    readonly expected: readonly string[];
    readonly source: Source;
  };
  readonly table19: {
    readonly sizes: readonly string[];
    readonly rows: readonly Table19Row[];
    readonly paperCpu: string;
    readonly coreFactorNote: string;
    readonly coreGhz: Num;
    readonly tscGhz: Num;
    readonly coreFactor: Num;
    readonly source: Source;
  };
  readonly ratios: {
    readonly rows: readonly RatioRow[];
    readonly precision: readonly { readonly ratio: string; readonly printed: Num; readonly unrounded: Num }[];
    readonly source: Source;
  };
  readonly ts: {
    readonly tiers: readonly TierRow[];
    readonly tieredSource: Source;
    readonly readableVsC: readonly SlowdownRow[];
    readonly tunedVsC: readonly SlowdownRow[];
    readonly slowdownSource: Source;
  };
  readonly perf: {
    readonly readableProfile: readonly ProfileRow[];
    readonly frozenNs: Num;
    readonly plainNs: Num;
    readonly frozenRatio: Num;
    readonly frozenShareOfP12: Num;
    readonly bytesPerCallReadable: Num;
    readonly source: Source;
  };
  readonly modeShare: {
    readonly rows: readonly ModeShareRow[];
    readonly source: Source;
  };
  readonly aes: {
    readonly rows: readonly AesRow[];
    readonly source: Source;
  };
  readonly lessons: {
    readonly energySaver: {
      readonly beforeNs: Num;
      readonly afterNs: Num;
      readonly ratio: Num;
      readonly beforeRef: string;
      readonly afterRef: string;
      readonly via: "git" | "snapshot";
    };
    readonly hybrid: {
      readonly gapRatio: Num;
      readonly fastRangeNs: string;
      readonly slowRangeNs: string;
      readonly fastCpus: string;
      readonly source: Source;
    };
    readonly kat: {
      readonly pinCommit: string;
      readonly pinReason: string;
      readonly gitattributesLine: string;
      readonly crBytesNote: string;
    };
  };
  readonly environment: {
    readonly rows: readonly { readonly item: string; readonly value: string }[];
    readonly source: Source;
  };
  readonly spec: {
    readonly sp800Date: string;
  };
}
