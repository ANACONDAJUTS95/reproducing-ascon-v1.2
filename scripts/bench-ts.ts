/**
 * TypeScript + Node built-in crypto benchmarks (Milestones 4 and 4b).
 *
 * Run with: npm run bench:ts            (full settings)
 *           npm run bench:ts -- --quick (smoke test: fewer samples and sizes;
 *                                        writes to bench/results-quick/ts)
 *
 * The npm script first compiles this file to plain JavaScript
 * (tsconfig.bench.json -> dist-bench/, gitignored) and then runs it with
 * plain `node`, so no TypeScript loader is active while timing.
 *
 * What is measured
 *   a. Permutation p^12 in THREE tiers: naive BigInt (src/permutation.bigint.ts),
 *      readable Uint32Array (src/permutation.ts), tuned (src/permutation.tuned.ts).
 *   b. Full operations, each with the READABLE and with the TUNED permutation
 *      injected into the same (unchanged) mode code:
 *      Ascon-128 / Ascon-128a (v1.2) encrypt + decrypt, Ascon-Hash (v1.2),
 *      Ascon-AEAD128 (SP 800-232) encrypt, Ascon-Hash256 (SP 800-232).
 *   c. Mode layer alone: Ascon-128a encrypt with a NO-OP permutation
 *      (diagnostic only; its output is deliberately not a valid ciphertext).
 *   d. Node's built-in crypto (native OpenSSL): aes-128-gcm and
 *      chacha20-poly1305 (createCipheriv + update + final + getAuthTag per
 *      message, so the per-call setup cost is included), and sha256.
 *   Message sizes 0 .. 16384 bytes, empty associated data, fixed key/nonce.
 *
 * Method
 *   - Correctness first: every function is checked (Ascon against official
 *     KAT records, for the readable AND the tuned permutation; Node baselines
 *     by an encrypt/decrypt round trip) before anything is timed. Any
 *     mismatch aborts the run.
 *   - All inputs are allocated before timing. Every result is consumed
 *     (a byte is XORed into a "sink" that is printed at the end), so the JIT
 *     compiler cannot remove the work as dead code.
 *   - Warm-up: at least 10,000 calls AND at least 1 s per case (capped at
 *     10 s). Calibration: the batch size N is doubled until one batch takes
 *     at least 50 ms. Then 30 samples of N calls are timed with
 *     process.hrtime.bigint(); each sample gives ns per call.
 *   - Reported: median ns/call, Q1 and Q3, ns/byte, and TSC-equivalent
 *     cycles/byte = ns/byte x TSC GHz (TSC frequency from the C run's
 *     bench/results/c/environment.txt, so both sides use the same unit).
 *
 * Pinning: the CPU comes from bench/config.json (npm run bench:probe), the
 * environment variable ASCON_BENCH_CPU, or --cpu N; --no-pin disables it.
 * The script relaunches itself pinned (scripts/lib/affinity.ts) and the
 * child verifies its own affinity mask.
 *
 * Git state: recorded at the START of the run, before any output is
 * written, and generated outputs (bench/results/**, reports/**, ...) are
 * ignored (scripts/lib/git-status.ts). Remaining changes are listed in
 * environment.json as "dirtyPaths".
 *
 * SECURITY NOTE: JavaScript cannot guarantee constant-time execution. These
 * benchmarks measure speed only and say nothing about side-channel security.
 */

import { createCipheriv, createDecipheriv, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { permute } from "../src/permutation.js";
import { permuteTuned } from "../src/permutation.tuned.js";
import { permuteBigInt } from "../src/permutation.bigint.js";
import { encryptWithPermutation, decryptWithPermutation, type PermutationFn } from "../src/aead.js";
import { hashWithPermutation } from "../src/hash.js";
import {
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_AEAD128_SP800_232,
  ASCON_HASH_V12,
  ASCON_HASH256_SP800_232,
  type AeadVariant,
  type HashVariant,
} from "../src/variants.js";
import { stateFromHex, stateToHex, bytesToHex, bigintFromHex, bigintToHex } from "../src/hex.js";
import { parseKat, katBytes, type KatRecord } from "../test/helpers/kat.js";
import { quartiles } from "./lib/stats.js";
import { CHILD_ENV, METHOD_ENV, cpuMaskHex, readOwnAffinityMaskHex, reportChildStatus, runNodePinned } from "./lib/affinity.js";
import { readBenchCpu } from "./lib/bench-config.js";
import { readRepoState, type RepoState } from "./lib/git-status.js";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Benchmark settings (full or quick). */
interface Settings {
  readonly quick: boolean;
  readonly sizes: readonly number[];
  readonly samples: number;
  readonly minSampleNs: number;
  readonly warmupCalls: number;
  readonly warmupNs: number;
  readonly warmupCapNs: number;
}

const FULL: Settings = {
  quick: false,
  sizes: [0, 1, 8, 16, 32, 64, 256, 1024, 1536, 16384],
  samples: 30,
  minSampleNs: 50e6,
  warmupCalls: 10_000,
  warmupNs: 1e9,
  warmupCapNs: 10e9,
};

const QUICK: Settings = {
  quick: true,
  sizes: [0, 64, 1536],
  samples: 5,
  minSampleNs: 5e6,
  warmupCalls: 1_000,
  warmupNs: 0.1e9,
  warmupCapNs: 1e9,
};

/** Command-line options. */
interface Options {
  readonly quick: boolean;
  /** null = no pinning; undefined = take it from bench/config.json. */
  readonly cpu: number | null | undefined;
}

/**
 * Parses --quick, --cpu N / --cpu=N and --no-pin.
 *
 * @param argv - Arguments after the script name.
 * @returns Parsed options.
 * @throws Error for unknown arguments.
 */
function parseOptions(argv: readonly string[]): Options {
  let quick = false;
  let cpu: number | null | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--quick") {
      quick = true;
    } else if (arg === "--no-pin") {
      cpu = null;
    } else if (arg === "--cpu") {
      cpu = Number(argv[++i]);
    } else if (arg.startsWith("--cpu=")) {
      cpu = Number(arg.slice("--cpu=".length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (typeof cpu === "number" && (!Number.isInteger(cpu) || cpu < 0 || cpu >= os.cpus().length)) {
    throw new Error(`--cpu must be a logical CPU index between 0 and ${os.cpus().length - 1}`);
  }
  return { quick, cpu };
}

/**
 * Finds the repository root by walking up from this file to package.json.
 * (Works both from scripts/ under tsx and from dist-bench/scripts/ under node.)
 *
 * @returns Absolute path of the repository root.
 */
function findRepoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, "package.json");
    if (existsSync(candidate) && readFileSync(candidate, "utf8").includes('"ascon-ts-reproduction"')) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error("Could not find the repository root (package.json)");
    }
    dir = parent;
  }
}

const REPO_ROOT = findRepoRoot();

/** How (and whether) the process is pinned. */
interface AffinityInfo {
  readonly requestedCpu: number | null;
  readonly cpuSource: string;
  readonly requestedMaskHex: string | null;
  readonly method: string;
  readonly verifiedMaskHex: string | null;
  readonly pinnedAsRequested: boolean;
}

// ---------------------------------------------------------------------------
// Inputs (all allocated before timing)
// ---------------------------------------------------------------------------

/**
 * Builds a deterministic message of the given size.
 *
 * @param size - Length in bytes.
 * @returns New Uint8Array.
 */
function makeMessage(size: number): Uint8Array {
  const message = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    message[i] = (i * 7 + 3) & 0xff;
  }
  return message;
}

/**
 * Builds a counting byte sequence start, start+1, ... of the given length.
 *
 * @param length - Number of bytes.
 * @param start - First byte value.
 * @returns New Uint8Array.
 */
function counting(length: number, start: number): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
}

const EMPTY = new Uint8Array(0);
const ASCON_KEY = counting(16, 0x00);
const ASCON_NONCE = counting(16, 0x10);
const AES_KEY = counting(16, 0x00);
const CHACHA_KEY = counting(32, 0x00);
const NODE_NONCE = counting(12, 0x10);

/** Permutation stand-in that does nothing: leaves only the mode layer's work. */
const NO_PERMUTATION: PermutationFn = () => undefined;

/** The two permutation tiers used for full operations. */
const TIERS: readonly { readonly suffix: string; readonly label: string; readonly permutation: PermutationFn }[] = [
  { suffix: "", label: "readable", permutation: permute },
  { suffix: "-tuned", label: "tuned", permutation: permuteTuned },
];

// ---------------------------------------------------------------------------
// Correctness checks (run BEFORE any timing)
// ---------------------------------------------------------------------------

/**
 * Throws if two byte arrays differ.
 *
 * @param actual - Produced bytes.
 * @param expected - Expected bytes.
 * @param label - What was checked.
 */
function check(actual: Uint8Array | null, expected: Uint8Array, label: string): void {
  if (actual === null || bytesToHex(actual) !== bytesToHex(expected)) {
    throw new Error(
      `Correctness check FAILED: ${label}\n  expected ${bytesToHex(expected)}\n  actual   ${actual === null ? "null" : bytesToHex(actual)}`,
    );
  }
}

/**
 * Loads an official KAT file.
 *
 * @param relativePath - Path under the repo root.
 * @returns Parsed records.
 */
function loadKat(relativePath: string): KatRecord[] {
  return parseKat(readFileSync(join(REPO_ROOT, ...relativePath.split("/")), "utf8"));
}

/**
 * Finds the AEAD KAT record with the given PT and AD lengths.
 *
 * @param records - KAT records.
 * @param ptLength - Plaintext length in bytes.
 * @param adLength - AD length in bytes.
 * @returns The record.
 */
function findAeadRecord(records: readonly KatRecord[], ptLength: number, adLength: number): KatRecord {
  const record = records.find(
    (r) => (r.fields["PT"] ?? "").length === 2 * ptLength && (r.fields["AD"] ?? "").length === 2 * adLength,
  );
  if (record === undefined) {
    throw new Error(`No KAT record with PT ${ptLength} B and AD ${adLength} B`);
  }
  return record;
}

/**
 * Encrypts with a Node AEAD cipher and decrypts again (tag verified).
 *
 * The two algorithms have different createCipheriv overloads in the Node
 * type definitions, hence one explicit branch each.
 *
 * @param algorithm - "aes-128-gcm" or "chacha20-poly1305".
 * @param message - Plaintext.
 * @returns The decrypted plaintext (throws if the tag does not verify).
 */
function nodeRoundTrip(algorithm: "aes-128-gcm" | "chacha20-poly1305", message: Uint8Array): Uint8Array {
  if (algorithm === "aes-128-gcm") {
    const cipher = createCipheriv(algorithm, AES_KEY, NODE_NONCE, { authTagLength: 16 });
    const ciphertext = Buffer.concat([cipher.update(message), cipher.final()]);
    const decipher = createDecipheriv(algorithm, AES_KEY, NODE_NONCE, { authTagLength: 16 });
    decipher.setAuthTag(cipher.getAuthTag());
    return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  }
  const cipher = createCipheriv(algorithm, CHACHA_KEY, NODE_NONCE, { authTagLength: 16 });
  const ciphertext = Buffer.concat([cipher.update(message), cipher.final()]);
  const decipher = createDecipheriv(algorithm, CHACHA_KEY, NODE_NONCE, { authTagLength: 16 });
  decipher.setAuthTag(cipher.getAuthTag());
  return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
}

/**
 * Checks every benchmarked function. Throws (aborting the run) on any mismatch.
 *
 * @param sizes - The message sizes that will be benchmarked.
 * @returns Human-readable list of the checks that passed.
 */
function runCorrectnessChecks(sizes: readonly number[]): string[] {
  const passed: string[] = [];

  // Permutation: Milestone 1 self-test, all three implementations.
  const selfTestInput = ["00400c0000000100", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000"];
  const selfTestOutput = ["ee9398aadb67f03d", "8bb21831c60f1002", "b48a92db98d5da62", "43189921b8f8e3e8", "348fa5c9d525e140"];
  for (const [name, p] of [
    ["Uint32 readable", permute],
    ["tuned", permuteTuned],
  ] as const) {
    const state = stateFromHex(selfTestInput);
    p(state, 12);
    if (stateToHex(state).join() !== selfTestOutput.join()) {
      throw new Error(`Correctness check FAILED: ${name} permutation self-test`);
    }
  }
  const bigState = selfTestInput.map((hex) => bigintFromHex(hex));
  permuteBigInt(bigState, 12);
  if (bigState.map((w) => bigintToHex(w)).join() !== selfTestOutput.join()) {
    throw new Error("Correctness check FAILED: BigInt permutation self-test");
  }
  passed.push("p^12 (BigInt, Uint32 readable, tuned): Milestone 1 self-test");

  // AEAD variants: official KAT records, readable AND tuned permutation.
  const aeadKats: [AeadVariant, string][] = [
    [ASCON_128_V12, "test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt"],
    [ASCON_128A_V12, "test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt"],
    [ASCON_AEAD128_SP800_232, "test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt"],
  ];
  for (const [variant, path] of aeadKats) {
    const records = loadKat(path);
    for (const record of [findAeadRecord(records, 32, 0), findAeadRecord(records, 32, 32)]) {
      const [key, nonce, ad, pt, ct] = ["Key", "Nonce", "AD", "PT", "CT"].map((f) => katBytes(record, f)) as [
        Uint8Array,
        Uint8Array,
        Uint8Array,
        Uint8Array,
        Uint8Array,
      ];
      for (const tier of TIERS) {
        const label = `${variant.name} (${tier.label}), KAT Count = ${record.count}`;
        check(encryptWithPermutation(variant, key, nonce, ad, pt, tier.permutation), ct, `${label} encrypt`);
        check(decryptWithPermutation(variant, key, nonce, ad, ct, tier.permutation), pt, `${label} decrypt`);
      }
      passed.push(`${variant.name} encrypt + decrypt, readable and tuned: KAT Count = ${record.count}`);
    }
  }

  // Hashes: official KAT records (empty and longest message), both tiers.
  const hashKats: [HashVariant, string][] = [
    [ASCON_HASH_V12, "test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt"],
    [ASCON_HASH256_SP800_232, "test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt"],
  ];
  for (const [variant, path] of hashKats) {
    const records = loadKat(path);
    for (const record of [records[0]!, records[records.length - 1]!]) {
      for (const tier of TIERS) {
        check(
          hashWithPermutation(variant, katBytes(record, "Msg"), tier.permutation),
          katBytes(record, "MD"),
          `${variant.name} (${tier.label}), KAT Count = ${record.count}`,
        );
      }
      passed.push(`${variant.name}, readable and tuned: KAT Count = ${record.count}`);
    }
  }

  // The exact benchmark inputs: Ascon round trips at every size, both tiers.
  for (const size of sizes) {
    const message = makeMessage(size);
    for (const variant of [ASCON_128_V12, ASCON_128A_V12, ASCON_AEAD128_SP800_232]) {
      for (const tier of TIERS) {
        const sealed = encryptWithPermutation(variant, ASCON_KEY, ASCON_NONCE, EMPTY, message, tier.permutation);
        check(
          decryptWithPermutation(variant, ASCON_KEY, ASCON_NONCE, EMPTY, sealed, tier.permutation),
          message,
          `${variant.name} (${tier.label}) round trip, ${size} B`,
        );
      }
    }
  }
  passed.push(`Ascon AEAD round trips on the benchmark inputs (${sizes.length} sizes, 3 variants, readable and tuned)`);

  // Node baselines: encrypt/decrypt round trips at every size; sha256 known answer.
  for (const size of sizes) {
    const message = makeMessage(size);
    check(nodeRoundTrip("aes-128-gcm", message), message, `aes-128-gcm round trip, ${size} B`);
    check(nodeRoundTrip("chacha20-poly1305", message), message, `chacha20-poly1305 round trip, ${size} B`);
  }
  passed.push(`aes-128-gcm and chacha20-poly1305 round trips (${sizes.length} sizes)`);
  const abc = new Uint8Array(createHash("sha256").update("abc").digest());
  if (bytesToHex(abc) !== "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD") {
    throw new Error("Correctness check FAILED: sha256('abc')");
  }
  passed.push("sha256('abc') known answer");

  return passed;
}

// ---------------------------------------------------------------------------
// Benchmark cases
// ---------------------------------------------------------------------------

/** One function at one size. `run` returns a byte that is consumed. */
interface BenchCase {
  readonly id: string;
  readonly label: string;
  readonly group: "permutation" | "ascon" | "ascon-tuned" | "mode-layer" | "node";
  readonly size: number | null;
  readonly run: () => number;
}

/**
 * Builds every benchmark case with pre-allocated inputs.
 *
 * @param sizes - Message sizes.
 * @returns The cases, in run order.
 */
function buildCases(sizes: readonly number[]): BenchCase[] {
  const cases: BenchCase[] = [];

  // a. Permutation only, three tiers. The state evolves from call to call,
  //    so no call can be skipped or precomputed.
  const selfTestState = (): Uint32Array =>
    stateFromHex(["00400c0000000100", "0", "0", "0", "0"].map((h) => h.padStart(16, "0")));
  const stateBig = [0x00400c0000000100n, 0n, 0n, 0n, 0n];
  cases.push({
    id: "p12-bigint",
    label: "p^12 permutation, BigInt (naive reference)",
    group: "permutation",
    size: null,
    run: () => {
      permuteBigInt(stateBig, 12);
      return Number(stateBig[0]! & 0xffn);
    },
  });
  const state32 = selfTestState();
  cases.push({
    id: "p12-uint32",
    label: "p^12 permutation, Uint32Array (readable)",
    group: "permutation",
    size: null,
    run: () => {
      permute(state32, 12);
      return state32[0]! & 0xff;
    },
  });
  const stateTuned = selfTestState();
  cases.push({
    id: "p12-tuned",
    label: "p^12 permutation, tuned",
    group: "permutation",
    size: null,
    run: () => {
      permuteTuned(stateTuned, 12);
      return stateTuned[0]! & 0xff;
    },
  });

  for (const size of sizes) {
    const message = makeMessage(size);
    const last = (bytes: Uint8Array): number => bytes[bytes.length - 1]!;

    // b. Ascon, readable and tuned permutation, same mode code.
    for (const tier of TIERS) {
      const p = tier.permutation;
      const group = tier.suffix === "" ? "ascon" : "ascon-tuned";
      const tag = tier.suffix === "" ? "" : " [tuned]";
      const aead: [string, string, AeadVariant, boolean][] = [
        ["ascon128-v12", "Ascon-128 (v1.2)", ASCON_128_V12, true],
        ["ascon128a-v12", "Ascon-128a (v1.2)", ASCON_128A_V12, true],
        ["asconaead128-sp800-232", "Ascon-AEAD128 (SP 800-232)", ASCON_AEAD128_SP800_232, false],
      ];
      for (const [id, label, variant, withDecrypt] of aead) {
        cases.push({
          id: `${id}-encrypt${tier.suffix}`,
          label: `${label} encrypt${tag}`,
          group,
          size,
          run: () => last(encryptWithPermutation(variant, ASCON_KEY, ASCON_NONCE, EMPTY, message, p)),
        });
        if (withDecrypt) {
          const sealed = encryptWithPermutation(variant, ASCON_KEY, ASCON_NONCE, EMPTY, message, p);
          cases.push({
            id: `${id}-decrypt${tier.suffix}`,
            label: `${label} decrypt${tag}`,
            group,
            size,
            run: () => {
              const opened = decryptWithPermutation(variant, ASCON_KEY, ASCON_NONCE, EMPTY, sealed, p);
              return opened === null ? 0x100 : opened.length === 0 ? 1 : last(opened);
            },
          });
        }
      }
      cases.push({
        id: `asconhash-v12${tier.suffix}`,
        label: `Ascon-Hash (v1.2)${tag}`,
        group,
        size,
        run: () => hashWithPermutation(ASCON_HASH_V12, message, p)[0]!,
      });
      cases.push({
        id: `asconhash256-sp800-232${tier.suffix}`,
        label: `Ascon-Hash256 (SP 800-232)${tag}`,
        group,
        size,
        run: () => hashWithPermutation(ASCON_HASH256_SP800_232, message, p)[0]!,
      });
    }

    // c. Mode layer alone (diagnostic; output deliberately not a valid ciphertext).
    cases.push({
      id: "ascon128a-v12-encrypt-noperm",
      label: "Ascon-128a (v1.2) encrypt, NO-OP permutation (mode layer only)",
      group: "mode-layer",
      size,
      run: () => last(encryptWithPermutation(ASCON_128A_V12, ASCON_KEY, ASCON_NONCE, EMPTY, message, NO_PERMUTATION)),
    });

    // d. Node built-in crypto (native OpenSSL). Each call includes the
    //    createCipheriv setup, as an application encrypting one message would.
    cases.push({
      id: "node-aes-128-gcm-encrypt",
      label: "Node aes-128-gcm encrypt",
      group: "node",
      size,
      run: () => {
        const cipher = createCipheriv("aes-128-gcm", AES_KEY, NODE_NONCE, { authTagLength: 16 });
        const out = cipher.update(message);
        cipher.final();
        const tag = cipher.getAuthTag();
        return (out.length > 0 ? out[out.length - 1]! : 0) ^ tag[0]!;
      },
    });
    cases.push({
      id: "node-chacha20-poly1305-encrypt",
      label: "Node chacha20-poly1305 encrypt",
      group: "node",
      size,
      run: () => {
        const cipher = createCipheriv("chacha20-poly1305", CHACHA_KEY, NODE_NONCE, { authTagLength: 16 });
        const out = cipher.update(message);
        cipher.final();
        const tag = cipher.getAuthTag();
        return (out.length > 0 ? out[out.length - 1]! : 0) ^ tag[0]!;
      },
    });
    cases.push({
      id: "node-sha256",
      label: "Node sha256",
      group: "node",
      size,
      run: () => createHash("sha256").update(message).digest()[0]!,
    });
  }
  return cases;
}

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

/** XOR of one byte from every result; printed at the end so no work is dead code. */
let sink = 0;

/**
 * Runs `fn` n times and returns the elapsed nanoseconds.
 *
 * @param fn - The function under test.
 * @param n - Number of calls.
 * @returns Elapsed time in ns.
 */
function timeBatch(fn: () => number, n: number): number {
  let local = 0;
  const start = process.hrtime.bigint();
  for (let i = 0; i < n; i++) {
    local ^= fn();
  }
  const elapsed = process.hrtime.bigint() - start;
  sink ^= local;
  return Number(elapsed);
}

/** Result of benchmarking one case. */
interface CaseResult {
  readonly benchCase: BenchCase;
  readonly iterations: number;
  readonly samplesNsPerCall: number[];
}

/**
 * Warms up, calibrates and samples one case.
 *
 * @param benchCase - The case.
 * @param settings - Benchmark settings.
 * @returns Per-sample ns/call values and the batch size used.
 */
function benchmark(benchCase: BenchCase, settings: Settings): CaseResult {
  let calls = 0;
  let elapsed = 0;
  let batch = 1;
  while ((calls < settings.warmupCalls || elapsed < settings.warmupNs) && elapsed < settings.warmupCapNs) {
    elapsed += timeBatch(benchCase.run, batch);
    calls += batch;
    batch = Math.min(batch * 2, 1000);
  }
  let iterations = 1;
  while (timeBatch(benchCase.run, iterations) < settings.minSampleNs) {
    iterations *= 2;
  }
  const samplesNsPerCall: number[] = [];
  for (let s = 0; s < settings.samples; s++) {
    samplesNsPerCall.push(timeBatch(benchCase.run, iterations) / iterations);
  }
  return { benchCase, iterations, samplesNsPerCall };
}

// ---------------------------------------------------------------------------
// Environment and output
// ---------------------------------------------------------------------------

/**
 * Reads the TSC frequency recorded by the C benchmark.
 *
 * @param quick - Whether this is a quick run (then the quick C results are tried too).
 * @returns GHz and where it came from, or nulls if unavailable.
 */
function readTscGhz(quick: boolean): { ghz: number | null; source: string } {
  const candidates = ["bench/results/c/environment.txt", ...(quick ? ["bench/results-quick/c/environment.txt"] : [])];
  for (const candidate of candidates) {
    const path = join(REPO_ROOT, ...candidate.split("/"));
    if (!existsSync(path)) {
      continue;
    }
    const text = readFileSync(path, "utf8");
    const mhz = /^TSC_MHZ=([0-9.]+)\s*$/m.exec(text);
    const source = /^TSC_SOURCE=(.*)$/m.exec(text);
    if (mhz !== null) {
      return { ghz: Number(mhz[1]) / 1000, source: `${candidate} (${source?.[1] ?? "source not recorded"})` };
    }
  }
  return { ghz: null, source: "not available (run npm run bench:c first); cycles/byte columns left empty" };
}

/**
 * Formats a number for CSV (fixed decimals, empty for null).
 *
 * @param value - Number or null.
 * @param decimals - Decimal places.
 * @returns Text.
 */
function num(value: number | null, decimals: number): string {
  return value === null ? "" : value.toFixed(decimals);
}

/**
 * Quotes a CSV text field.
 *
 * @param text - Field text.
 * @returns Quoted field.
 */
function csvText(text: string): string {
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Main benchmark run (inside the pinned child, or unpinned with --no-pin).
 *
 * @param options - Parsed options.
 * @param affinity - Pinning information.
 * @param repo - Git state recorded at the start of the run.
 */
function runBenchmarks(options: Options, affinity: AffinityInfo, repo: RepoState): void {
  const settings = options.quick ? QUICK : FULL;
  const outDir = join(REPO_ROOT, "bench", options.quick ? "results-quick" : "results", "ts");
  const started = new Date();

  console.log(
    `[bench-ts] mode: ${settings.quick ? "quick" : "full"}; affinity: ${affinity.method} (verified mask: ${affinity.verifiedMaskHex ?? "unknown"}); ` +
      `git ${repo.commit.slice(0, 7)} dirty=${String(repo.dirty)}${repo.dirtyPaths.length > 0 ? ` (${repo.dirtyPaths.join(", ")})` : ""}`,
  );
  console.log("[bench-ts] correctness checks ...");
  const checks = runCorrectnessChecks(settings.sizes);
  for (const line of checks) {
    console.log(`  ok  ${line}`);
  }

  const tsc = readTscGhz(settings.quick);
  const cases = buildCases(settings.sizes);
  console.log(`[bench-ts] ${cases.length} cases, ${settings.samples} samples each, TSC ${tsc.ghz ?? "unknown"} GHz`);

  const rawLines = ["case_id,label,group,size_bytes,sample,iterations,ns_per_call"];
  const summaryLines = [
    "case_id,label,group,size_bytes,samples,iterations,median_ns,q1_ns,q3_ns,iqr_ns,ns_per_byte,ns_per_byte_q1,ns_per_byte_q3,cycles_per_byte_tsc,cycles_per_byte_tsc_q1,cycles_per_byte_tsc_q3,tsc_ghz",
  ];

  cases.forEach((benchCase, index) => {
    const result = benchmark(benchCase, settings);
    const q = quartiles(result.samplesNsPerCall);
    const size = benchCase.size;
    const perByte = (ns: number): number | null => (size !== null && size > 0 ? ns / size : null);
    const toCycles = (nsPerByte: number | null): number | null =>
      nsPerByte === null || tsc.ghz === null ? null : nsPerByte * tsc.ghz;

    result.samplesNsPerCall.forEach((value, sample) => {
      rawLines.push(
        [benchCase.id, csvText(benchCase.label), benchCase.group, size ?? "", sample + 1, result.iterations, value.toFixed(3)].join(","),
      );
    });
    summaryLines.push(
      [
        benchCase.id,
        csvText(benchCase.label),
        benchCase.group,
        size ?? "",
        result.samplesNsPerCall.length,
        result.iterations,
        num(q.median, 3),
        num(q.q1, 3),
        num(q.q3, 3),
        num(q.iqr, 3),
        num(perByte(q.median), 4),
        num(perByte(q.q1), 4),
        num(perByte(q.q3), 4),
        num(toCycles(perByte(q.median)), 3),
        num(toCycles(perByte(q.q1)), 3),
        num(toCycles(perByte(q.q3)), 3),
        num(tsc.ghz, 6),
      ].join(","),
    );
    console.log(
      `  [${String(index + 1).padStart(3)}/${cases.length}] ${benchCase.label.padEnd(64)} ${String(size ?? "-").padStart(5)} B  ` +
        `median ${q.median.toFixed(1).padStart(11)} ns  IQR [${q.q1.toFixed(1)}, ${q.q3.toFixed(1)}]`,
    );
  });

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "raw.csv"), rawLines.join("\n") + "\n");
  writeFileSync(join(outDir, "summary.csv"), summaryLines.join("\n") + "\n");

  const environment = {
    generatedBy: "scripts/bench-ts.ts",
    mode: settings.quick ? "quick" : "full",
    node: process.version,
    v8: process.versions.v8,
    openssl: process.versions.openssl,
    os: { platform: process.platform, release: os.release(), version: os.version(), arch: os.arch() },
    cpu: { model: os.cpus()[0]?.model.trim() ?? "unknown", logicalCount: os.cpus().length },
    affinity,
    timestamp: {
      iso: started.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      utcOffsetMinutes: -started.getTimezoneOffset(),
    },
    git: {
      commit: repo.commit,
      dirty: repo.dirty,
      dirtyPaths: repo.dirtyPaths,
      ignoredGeneratedChanges: repo.ignoredGeneratedChanges,
      checkedAt: "start of run, before any output was written; generated outputs (bench/results/**, reports/**, dist-bench/, ...) ignored",
    },
    settings: {
      sizes: settings.sizes,
      samples: settings.samples,
      minSampleMs: settings.minSampleNs / 1e6,
      warmup: `at least ${settings.warmupCalls} calls and at least ${settings.warmupNs / 1e6} ms per case (capped at ${settings.warmupCapNs / 1e6} ms)`,
      timer: "process.hrtime.bigint()",
      associatedData: "empty",
      quantileMethod: "linear interpolation (type 7)",
    },
    tsc: { ghz: tsc.ghz, source: tsc.source },
    correctnessChecks: checks,
    sink,
  };
  writeFileSync(join(outDir, "environment.json"), JSON.stringify(environment, null, 2) + "\n");

  console.log(`[bench-ts] wrote ${join(outDir, "raw.csv")}, summary.csv, environment.json`);
  console.log(`[bench-ts] sink = ${sink}`);
}

/**
 * Entry point: relaunch pinned if requested, otherwise run the benchmarks.
 */
function main(): void {
  const options = parseOptions(process.argv.slice(2));
  const isChild = process.env[CHILD_ENV] === "1";
  const configured = options.cpu === undefined ? readBenchCpu(REPO_ROOT) : null;
  const cpu = options.cpu === undefined ? configured!.cpu : options.cpu;
  const cpuSource = options.cpu === undefined ? configured!.source : options.cpu === null ? "--no-pin" : "--cpu argument";

  if (cpu !== null && !isChild) {
    const script = fileURLToPath(import.meta.url);
    console.log(`[bench-ts] relaunching pinned to logical CPU ${cpu} (from ${cpuSource})`);
    // Pass the resolved CPU explicitly so the child does not re-resolve it.
    const args = [script, ...process.argv.slice(2).filter((a) => a === "--quick"), "--cpu", String(cpu)];
    process.exitCode = runNodePinned(cpu, args, { ASCON_BENCH_CPU_SOURCE: cpuSource });
    return;
  }

  // Git state FIRST, before this run writes anything.
  const repo = readRepoState(REPO_ROOT);
  const requestedMaskHex = cpu === null ? null : cpuMaskHex(cpu);
  const verifiedMaskHex = readOwnAffinityMaskHex();
  const affinity: AffinityInfo = {
    requestedCpu: cpu,
    cpuSource: process.env["ASCON_BENCH_CPU_SOURCE"] ?? cpuSource,
    requestedMaskHex,
    method: cpu === null ? "not pinned (--no-pin)" : (process.env[METHOD_ENV] ?? "unknown"),
    verifiedMaskHex,
    pinnedAsRequested: requestedMaskHex !== null && verifiedMaskHex === requestedMaskHex,
  };

  let code = 0;
  try {
    runBenchmarks(options, affinity, repo);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    code = 1;
  }
  reportChildStatus(code);
}

main();
