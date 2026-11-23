/**
 * Milestone 3 report: NIST SP 800-232 (Ascon-AEAD128, Ascon-Hash256) next
 * to Ascon v1.2.
 *
 * Run with: npm run report:m3
 *
 * Runs the full Vitest suite (all five official KAT sets plus every other
 * test) using Vitest's JSON reporter, so the report reflects what the test
 * suite actually did. Then it measures permutation calls for Ascon-AEAD128
 * and shows how the same input encrypts differently under the two
 * versions. Writes reports/milestone-3.md.
 *
 * Exit code: 0 if everything passed, 1 otherwise.
 * Uses only Node built-ins, so it works on Windows, macOS and Linux.
 */

import { spawnSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { basename, join } from "node:path";
import { encrypt, encryptWithPermutation } from "../src/aead.js";
import { asconHash, asconHash256 } from "../src/hash.js";
import { ASCON_128A_V12, ASCON_AEAD128_SP800_232 } from "../src/variants.js";
import { bytesToHex } from "../src/hex.js";
import { REPO_ROOT, KAT_FILES, loadKatFile, katBytes } from "../test/helpers/kat.js";
import { createCountingPermutation, sequentialBytes } from "../test/helpers/util.js";

const REPORT_PATH = "reports/milestone-3.md";

// ---------------------------------------------------------------------------
// Vitest JSON report
// ---------------------------------------------------------------------------

/** One test result in Vitest's (Jest-compatible) JSON report. */
interface JsonAssertion {
  ancestorTitles: string[];
  title: string;
  status: string;
  failureMessages?: string[];
}

/** Top level of Vitest's JSON report. */
interface JsonReport {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  testResults: { name: string; assertionResults: JsonAssertion[] }[];
}

/** Pass/fail tally for a set of tests. */
interface Tally {
  passed: number;
  failed: number;
  other: number;
  firstFailure: string | null;
}

/**
 * Creates an empty tally.
 *
 * @returns A tally with all counts at zero.
 */
function emptyTally(): Tally {
  return { passed: 0, failed: 0, other: 0, firstFailure: null };
}

/**
 * Adds one test result to a tally.
 *
 * @param tally - The tally to update.
 * @param assertion - One test result.
 */
function addToTally(tally: Tally, assertion: JsonAssertion): void {
  if (assertion.status === "passed") {
    tally.passed++;
  } else if (assertion.status === "failed") {
    tally.failed++;
    if (tally.firstFailure === null) {
      const message = (assertion.failureMessages?.[0] ?? "").split("\n")[0] ?? "";
      tally.firstFailure = `${assertion.title}: ${message}`;
    }
  } else {
    tally.other++;
  }
}

/**
 * Runs `vitest run` with the JSON reporter (via the current Node binary, so
 * no shell differences between operating systems).
 *
 * @returns The parsed report, or null plus error text if none was produced.
 */
function runVitest(): { report: JsonReport | null; exitCode: number | null; errorText: string } {
  const vitestCli = join(REPO_ROOT, "node_modules", "vitest", "vitest.mjs");
  const outputFile = join(os.tmpdir(), `ascon-m3-vitest-${process.pid}-${Date.now()}.json`);
  const result = spawnSync(process.execPath, [vitestCli, "run", "--reporter=json", `--outputFile=${outputFile}`], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    maxBuffer: 64 * 1024 * 1024,
  });
  let report: JsonReport | null = null;
  if (existsSync(outputFile)) {
    report = JSON.parse(readFileSync(outputFile, "utf8")) as JsonReport;
    rmSync(outputFile, { force: true });
  }
  return { report, exitCode: result.status, errorText: `${result.error?.message ?? ""}\n${result.stderr ?? ""}`.trim() };
}

/**
 * Tallies tests by top-level describe() title and by test file name.
 *
 * @param report - Vitest JSON report.
 * @returns Per-group and per-file tallies.
 */
function tally(report: JsonReport): { groups: Map<string, Tally>; files: Map<string, Tally> } {
  const groups = new Map<string, Tally>();
  const files = new Map<string, Tally>();
  for (const file of report.testResults) {
    const fileName = basename(file.name);
    const fileTally = files.get(fileName) ?? emptyTally();
    for (const assertion of file.assertionResults) {
      const group = assertion.ancestorTitles[0] ?? "(top level)";
      const groupTally = groups.get(group) ?? emptyTally();
      addToTally(groupTally, assertion);
      addToTally(fileTally, assertion);
      groups.set(group, groupTally);
    }
    files.set(fileName, fileTally);
  }
  return { groups, files };
}

/**
 * Formats a tally as "PASS (n/n)" or "FAIL (...)".
 *
 * @param t - The tally.
 * @returns Status text.
 */
function statusText(t: Tally): string {
  const total = t.passed + t.failed + t.other;
  if (total === 0) {
    return "FAIL (no tests ran)";
  }
  if (t.failed > 0 || t.other > 0) {
    return `FAIL (${t.failed} failed, ${t.other} skipped, of ${total})`;
  }
  return `PASS (${t.passed}/${total})`;
}

/**
 * True if a tally has at least one test and every test passed.
 *
 * @param t - The tally.
 * @returns Whether it is a clean pass.
 */
function isCleanPass(t: Tally): boolean {
  return t.passed > 0 && t.failed === 0 && t.other === 0;
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/**
 * Runs a command and returns trimmed output, or null if it fails.
 *
 * @param command - Command line.
 * @returns Output or null.
 */
function tryRun(command: string): string | null {
  try {
    return execSync(command, { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

/**
 * Describes the machine and repository state.
 *
 * @returns Rows of [item, value].
 */
function collectEnvironment(): [string, string][] {
  const cpus = os.cpus();
  const cpu = cpus[0] === undefined ? "unknown" : `${cpus[0].model.trim()} (${cpus.length} logical cores)`;
  let commit: string;
  if (tryRun("git rev-parse --is-inside-work-tree") !== "true") {
    commit = "not a git repository (or git not installed)";
  } else {
    const head = tryRun("git rev-parse HEAD");
    if (head === null) {
      commit = "no commits yet";
    } else {
      const status = tryRun("git status --porcelain");
      commit = status !== null && status.length > 0 ? `${head} (uncommitted changes)` : head;
    }
  }
  return [
    ["OS", `${os.version()} ${os.release()} (${os.platform()} ${os.arch()})`],
    ["CPU", cpu],
    ["Node.js", process.version],
    ["npm", tryRun("npm --version") ?? "unknown"],
    ["Git commit", commit],
  ];
}

/**
 * Formats a date as local time with UTC offset and zone name.
 *
 * @param date - The moment to format.
 * @returns e.g. "2026-11-23 23:10:05 UTC+08:00 (Asia/Manila)".
 */
function formatLocalTimestamp(date: Date): string {
  const pad2 = (value: number): string => String(value).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const day = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${day} ${time} UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)} (${zone})`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Builds the report, writes it, prints a summary and sets the exit code.
 */
function main(): void {
  const now = new Date();
  console.log("Running the full test suite (all five KAT sets and all other tests) ...");
  const suite = runVitest();
  const problems: string[] = [];
  const lines: string[] = [];

  lines.push("# Milestone 3 report: NIST SP 800-232 (Ascon-AEAD128, Ascon-Hash256) alongside Ascon v1.2");
  lines.push("");
  lines.push(`Generated: ${formatLocalTimestamp(now)}`);
  lines.push("");
  lines.push("## Environment");
  lines.push("");
  lines.push("| Item | Value |");
  lines.push("|---|---|");
  for (const [item, value] of collectEnvironment()) {
    lines.push(`| ${item} | ${value} |`);
  }
  lines.push("");

  if (suite.report === null) {
    problems.push(
      "Vitest did not produce a results file, so no test results are available. " +
        `Fix: run \`npm test\` and look at the error. Details: ${suite.errorText || "(none)"}`,
    );
  } else {
    const { groups, files } = tally(suite.report);

    // --- KAT table (all five sets) ---
    const katSets: [string, string, string, string][] = [
      ["Ascon-128", "Ascon v1.2", "KAT Ascon-128 (v1.2)", KAT_FILES.ascon128],
      ["Ascon-128a", "Ascon v1.2", "KAT Ascon-128a (v1.2)", KAT_FILES.ascon128a],
      ["Ascon-Hash", "Ascon v1.2", "KAT Ascon-Hash (v1.2)", KAT_FILES.asconHash],
      ["Ascon-AEAD128", "NIST SP 800-232", "KAT Ascon-AEAD128 (SP 800-232)", KAT_FILES.asconAead128],
      ["Ascon-Hash256", "NIST SP 800-232", "KAT Ascon-Hash256 (SP 800-232)", KAT_FILES.asconHash256],
    ];
    lines.push("## Official KAT results (all five sets)");
    lines.push("");
    lines.push("Each record is one test. AEAD records check encrypt (== CT) and decrypt (== PT); hash records check MD.");
    lines.push("");
    lines.push("| Variant | Specification | Records | Passed | Failed |");
    lines.push("|---|---|---|---|---|");
    let totalRecords = 0;
    let totalPassed = 0;
    let totalFailed = 0;
    for (const [name, spec, group, path] of katSets) {
      const records = loadKatFile(path).length;
      const t = groups.get(group) ?? emptyTally();
      totalRecords += records;
      totalPassed += t.passed;
      totalFailed += t.failed;
      lines.push(`| ${name} | ${spec} | ${records} | ${t.passed} | ${t.failed} |`);
      if (t.failed > 0) {
        problems.push(
          `${name}: ${t.failed} of ${records} official test vectors do not match. First failure: ${t.firstFailure}. ` +
            `Fix: run \`npx vitest run -t "${group}"\` to see each failing Count and its first differing byte.`,
        );
      } else if (t.passed !== records) {
        problems.push(
          `${name}: the file has ${records} records but ${t.passed} KAT tests passed, so some records were not tested. ` +
            "Fix: make sure no test is skipped and the KAT file is complete (`npm run kat:verify`).",
        );
      }
    }
    lines.push(`| **Total** | | **${totalRecords}** | **${totalPassed}** | **${totalFailed}** |`);
    lines.push("");

    // --- Property tests for the new variant ---
    const checks: [string, string, string][] = [
      ["Tamper (1 flipped bit in ciphertext / tag / AD / nonce -> null)", "Tamper Ascon-AEAD128", "decrypt accepted a modified message"],
      ["Wrong key (-> null)", "Wrong key Ascon-AEAD128", "decrypt accepted a message under the wrong key"],
      ["Round-trip (500 seeded random cases)", "Round-trip Ascon-AEAD128", "decrypt(encrypt(x)) did not give x back"],
      ["Boundary lengths (0, 15, 16, 17, 32 for PT and AD; checked against KAT)", "Boundary Ascon-AEAD128", "a padding/block-boundary case is wrong"],
      ["Permutation-call counting, Ascon-AEAD128", "Call count Ascon-AEAD128", "the number of permutation calls differs from the specification"],
      ["Permutation-call counting, Ascon-Hash256", "Call count Ascon-Hash256", "the hash calls the permutation a different number of times"],
      ["Hash256 initial-state self-test + extras", "Hash256", "the Hash256 initial state or output handling is wrong"],
      ["Version helpers (byte order, padding, domain separation)", "Version helpers", "a version helper behaves incorrectly"],
      ["Variant IVs encode their parameters", "Variants SP 800-232", "an IV does not match its parameters"],
      ["Input validation (only the 3 supported AEAD variants accepted)", "Input validation SP 800-232", "invalid or mixed variants are accepted, or inputs were modified"],
      ["KAT parser (SP 800-232 files complete, numbered 1..N)", "KAT parser SP 800-232", "the SP 800-232 KAT files were not parsed completely"],
      ["KAT data pattern (Key 00.., Nonce 10.., PT 20.., AD 30..)", "KAT data pattern SP 800-232", "the SP 800-232 KAT inputs are not what the tests assume"],
      ["Cross-version (a) differ, (b) no cross-decrypt, (c) hashes differ, (d) one permutation", "Cross-version", "the two versions are not cleanly separated"],
    ];
    lines.push("## Property tests (Ascon-AEAD128 / Ascon-Hash256 / cross-version)");
    lines.push("");
    lines.push("| Check | Result |");
    lines.push("|---|---|");
    for (const [label, group, meaning] of checks) {
      const t = groups.get(group) ?? emptyTally();
      lines.push(`| ${label} | ${statusText(t)} |`);
      if (!isCleanPass(t)) {
        problems.push(
          `${label}: ${statusText(t)}. This means ${meaning}. First failure: ${t.firstFailure ?? "n/a"}. ` +
            `Fix: run \`npx vitest run -t "${group}"\` for details.`,
        );
      }
    }
    lines.push("");

    // --- Per-file results: shows Milestones 1 and 2 still pass ---
    const fileRows: [string, string][] = [
      ["permutation.test.ts", "Milestone 1: permutation (unchanged)"],
      ["kat.test.ts", "Milestone 2: v1.2 KATs (unchanged)"],
      ["aead.test.ts", "Milestone 2: v1.2 AEAD properties (unchanged)"],
      ["hash.test.ts", "Milestone 2: v1.2 hash (unchanged)"],
      ["sp800-232.test.ts", "Milestone 3: SP 800-232 KATs and properties"],
      ["cross-version.test.ts", "Milestone 3: cross-version"],
    ];
    lines.push("## Test files");
    lines.push("");
    lines.push("| File | Purpose | Result |");
    lines.push("|---|---|---|");
    for (const [file, purpose] of fileRows) {
      const t = files.get(file) ?? emptyTally();
      lines.push(`| ${file} | ${purpose} | ${statusText(t)} |`);
      if (!isCleanPass(t)) {
        problems.push(`${file} (${purpose}): ${statusText(t)}. Fix: run \`npx vitest run ${file}\` for details.`);
      }
    }
    lines.push("");
    lines.push("```");
    lines.push(
      `Whole suite: ${suite.report.numPassedTests} passed, ${suite.report.numFailedTests} failed, ` +
        `${suite.report.numTotalTests} total (${suite.report.testResults.length} test files)`,
    );
    lines.push("```");
    lines.push("");
    if (suite.report.numFailedTests > 0 || suite.exitCode !== 0) {
      problems.push(
        `The test suite reported ${suite.report.numFailedTests} failing test(s) (exit code ${suite.exitCode}). Fix: run \`npm test\`.`,
      );
    }
  }

  // --- Permutation-call table for Ascon-AEAD128 ---
  const variant = ASCON_AEAD128_SP800_232;
  const r = variant.rateBytes;
  lines.push("## Measured permutation calls: Ascon-AEAD128 (encryption, empty AD)");
  lines.push("");
  lines.push(
    "Claim tested: with empty AD, a message shorter than the rate (16 bytes) needs exactly two p^12 calls and no p^8 calls. " +
      "Longer messages add one p^8 per full plaintext block.",
  );
  lines.push("");
  lines.push("| Message | p^12 calls | p^8 calls | Expected (p^12 / p^8) | Match |");
  lines.push("|---|---|---|---|---|");
  const callCases: [string, number][] = [
    ["empty message", 0],
    ["1 byte", 1],
    [`rate-1 (${r - 1} bytes)`, r - 1],
    [`rate (${r} bytes)`, r],
    [`rate+1 (${r + 1} bytes)`, r + 1],
    ["64 bytes", 64],
  ];
  for (const [label, length] of callCases) {
    const counter = createCountingPermutation();
    encryptWithPermutation(variant, sequentialBytes(16), sequentialBytes(16, 0x10), new Uint8Array(0), sequentialBytes(length), counter.permutation);
    const p12 = counter.calls.get(12) ?? 0;
    const pb = counter.calls.get(variant.roundsB) ?? 0;
    const expectedPb = Math.floor(length / r);
    const match = p12 === 2 && pb === expectedPb;
    lines.push(`| ${label} | ${p12} | ${pb} | 2 / ${expectedPb} | ${match ? "yes" : "NO"} |`);
    if (!match) {
      problems.push(
        `Ascon-AEAD128, ${label}: measured ${p12}x p^12 and ${pb}x p^8, expected 2 and ${expectedPb}. ` +
          "Check the 'no p^b after the last block' and 'skip empty AD' rules in src/aead.ts.",
      );
    }
  }
  lines.push("");

  // --- Same input, different versions ---
  // Input taken from the official SP 800-232 KAT file (PT 16 bytes, AD 4 bytes),
  // so the SP 800-232 output below is independently confirmed by the KAT.
  const katRecord = loadKatFile(KAT_FILES.asconAead128).find(
    (record) => (record.fields["PT"] ?? "").length === 32 && (record.fields["AD"] ?? "").length === 8,
  );
  lines.push("## Same input, different versions");
  lines.push("");
  if (katRecord === undefined) {
    problems.push("Could not find the SP 800-232 KAT record with PT 16 bytes and AD 4 bytes for the comparison table.");
  } else {
    const key = katBytes(katRecord, "Key");
    const nonce = katBytes(katRecord, "Nonce");
    const ad = katBytes(katRecord, "AD");
    const pt = katBytes(katRecord, "PT");
    const fromV12 = encrypt(ASCON_128A_V12, key, nonce, ad, pt);
    const fromSp = encrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, pt);
    const spMatchesKat = bytesToHex(fromSp) === (katRecord.fields["CT"] ?? "");

    lines.push(
      `Fixed input (SP 800-232 KAT Count = ${katRecord.count}): Key = \`${bytesToHex(key)}\`, Nonce = \`${bytesToHex(nonce)}\`, ` +
        `AD = \`${bytesToHex(ad)}\` (4 bytes), PT = \`${bytesToHex(pt)}\` (16 bytes).`,
    );
    lines.push("");
    lines.push("| Variant | Specification | First 16 bytes of ciphertext+tag | Tag (last 16 bytes) |");
    lines.push("|---|---|---|---|");
    lines.push(
      `| Ascon-128a | Ascon v1.2 | \`${bytesToHex(fromV12.subarray(0, 16))}\` | \`${bytesToHex(fromV12.subarray(16))}\` |`,
    );
    lines.push(
      `| Ascon-AEAD128 | NIST SP 800-232 | \`${bytesToHex(fromSp.subarray(0, 16))}\` | \`${bytesToHex(fromSp.subarray(16))}\` |`,
    );
    lines.push("");
    lines.push(
      `Same key, nonce, AD and plaintext, same rate and round numbers, completely different output. ` +
        `The SP 800-232 row ${spMatchesKat ? "matches" : "DOES NOT match"} the official KAT CT for Count = ${katRecord.count}.`,
    );
    lines.push("");
    if (!spMatchesKat) {
      problems.push(`The SP 800-232 comparison output does not match KAT Count = ${katRecord.count}.`);
    }
    if (bytesToHex(fromV12) === bytesToHex(fromSp)) {
      problems.push("Ascon-128a (v1.2) and Ascon-AEAD128 produced the SAME output; the version differences are not applied.");
    }

    const empty = new Uint8Array(0);
    lines.push("| Hash of the empty message | Specification | Digest (32 bytes) |");
    lines.push("|---|---|---|");
    lines.push(`| Ascon-Hash | Ascon v1.2 | \`${bytesToHex(asconHash(empty))}\` |`);
    lines.push(`| Ascon-Hash256 | NIST SP 800-232 | \`${bytesToHex(asconHash256(empty))}\` |`);
    lines.push("");
  }

  // --- Verdict ---
  lines.push("## Verdict");
  lines.push("");
  if (problems.length === 0) {
    lines.push("**MILESTONE 3: ALL CHECKS PASSED**");
    lines.push("");
    lines.push(
      "All five official KAT sets pass (Ascon v1.2: Ascon-128, Ascon-128a, Ascon-Hash; NIST SP 800-232: Ascon-AEAD128, " +
        "Ascon-Hash256). The SP 800-232 variant passes the same tamper / wrong-key / round-trip / boundary / call-count " +
        "checks as v1.2, the two versions are cleanly separated, and all Milestone 1 and 2 tests still pass unchanged.",
    );
  } else {
    lines.push("**PROBLEMS FOUND**");
    lines.push("");
    for (const problem of problems) {
      lines.push(`- ${problem}`);
    }
  }
  lines.push("");

  mkdirSync(join(REPO_ROOT, "reports"), { recursive: true });
  writeFileSync(join(REPO_ROOT, ...REPORT_PATH.split("/")), lines.join("\n"));
  console.log(`Wrote ${REPORT_PATH}`);
  console.log(problems.length === 0 ? "MILESTONE 3: ALL CHECKS PASSED" : `PROBLEMS FOUND (${problems.length})`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}

main();
