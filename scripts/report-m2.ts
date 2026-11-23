/**
 * Milestone 2 report: runs the full Vitest suite (including every official
 * KAT record), measures permutation-call counts, and writes
 * reports/milestone-2.md.
 *
 * Run with: npm run report:m2
 *
 * The test results come from Vitest itself (JSON reporter), so the report
 * always reflects what the test suite actually did; nothing is re-implemented
 * here. The permutation-call table is measured directly, using the same
 * dependency-injection hook as the tests (no counter inside permute()).
 *
 * Exit code: 0 if everything passed, 1 otherwise.
 * Uses only Node built-ins, so it works on Windows, macOS and Linux.
 */

import { spawnSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { basename, join } from "node:path";
import { encryptWithPermutation } from "../src/aead.js";
import { ASCON_128_V12, ASCON_128A_V12, type AeadVariant } from "../src/variants.js";
import { REPO_ROOT, KAT_FILES, loadKatFile } from "../test/helpers/kat.js";
import { createCountingPermutation, sequentialBytes } from "../test/helpers/util.js";

const REPORT_PATH = "reports/milestone-2.md";

// ---------------------------------------------------------------------------
// Types for the parts of Vitest's JSON report that we read
// ---------------------------------------------------------------------------

/** One test result in Vitest's (Jest-compatible) JSON report. */
interface JsonAssertion {
  ancestorTitles: string[];
  title: string;
  status: string; // "passed" | "failed" | "skipped" | "pending" | "todo"
  failureMessages?: string[];
}

/** Top level of Vitest's JSON report. */
interface JsonReport {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  testResults: { name: string; assertionResults: JsonAssertion[] }[];
}

/** Pass/fail tally for one describe() group. */
interface GroupTally {
  passed: number;
  failed: number;
  other: number;
  firstFailure: string | null;
}

/** Outcome of running Vitest. */
interface SuiteRun {
  report: JsonReport | null;
  exitCode: number | null;
  errorText: string;
}

// ---------------------------------------------------------------------------
// Running the test suite
// ---------------------------------------------------------------------------

/**
 * Runs `vitest run` with the JSON reporter and returns the parsed report.
 *
 * Vitest is started with the current Node executable and its own CLI file,
 * which avoids shell differences between Windows and Unix.
 *
 * @returns The parsed report (or null if Vitest failed to produce one).
 */
function runVitest(): SuiteRun {
  const vitestCli = join(REPO_ROOT, "node_modules", "vitest", "vitest.mjs");
  const outputFile = join(os.tmpdir(), `ascon-m2-vitest-${process.pid}-${Date.now()}.json`);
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
  const errorText = `${result.error?.message ?? ""}\n${result.stderr ?? ""}`.trim();
  return { report, exitCode: result.status, errorText };
}

/**
 * The test files that belong to Milestones 1 and 2. Later milestones add
 * test files whose describe() titles start with the same words ("Tamper",
 * "Round-trip", ...), so this report only counts these files to keep its
 * numbers about Milestone 2.
 */
const MILESTONE_2_TEST_FILES = new Set(["permutation.test.ts", "kat.test.ts", "aead.test.ts", "hash.test.ts"]);

/**
 * Tallies results per top-level describe() title (Milestone 1-2 files only).
 *
 * @param report - Vitest JSON report.
 * @returns Map from group title to its tally (insertion order = file order).
 */
function tallyGroups(report: JsonReport): Map<string, GroupTally> {
  const groups = new Map<string, GroupTally>();
  for (const file of report.testResults) {
    if (!MILESTONE_2_TEST_FILES.has(basename(file.name))) {
      continue;
    }
    for (const assertion of file.assertionResults) {
      const group = assertion.ancestorTitles[0] ?? "(top level)";
      const tally = groups.get(group) ?? { passed: 0, failed: 0, other: 0, firstFailure: null };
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
      groups.set(group, tally);
    }
  }
  return groups;
}

/**
 * Sums the tallies of every group whose title starts with `prefix`.
 *
 * @param groups - Per-group tallies.
 * @param prefix - Title prefix, e.g. "Tamper".
 * @returns Combined tally (all zeros if no group matched).
 */
function sumGroups(groups: Map<string, GroupTally>, prefix: string): GroupTally {
  const total: GroupTally = { passed: 0, failed: 0, other: 0, firstFailure: null };
  for (const [title, tally] of groups) {
    if (title.startsWith(prefix)) {
      total.passed += tally.passed;
      total.failed += tally.failed;
      total.other += tally.other;
      total.firstFailure ??= tally.firstFailure;
    }
  }
  return total;
}

// ---------------------------------------------------------------------------
// Permutation-call measurements
// ---------------------------------------------------------------------------

/** One row of the permutation-call table. */
interface CallRow {
  variant: AeadVariant;
  label: string;
  length: number;
  p12: number;
  pb: number;
  expectedP12: number;
  expectedPb: number;
}

/**
 * Measures permutation calls for encryption with empty AD at the lengths
 * requested for the report: 0, 1, rate-1, rate, rate+1 and 64 bytes.
 *
 * @returns One row per (variant, length).
 */
function measureCallCounts(): CallRow[] {
  const rows: CallRow[] = [];
  const key = sequentialBytes(16);
  const nonce = sequentialBytes(16);
  for (const variant of [ASCON_128_V12, ASCON_128A_V12]) {
    const r = variant.rateBytes;
    const cases: [string, number][] = [
      ["empty message", 0],
      ["1 byte", 1],
      [`rate-1 (${r - 1} bytes)`, r - 1],
      [`rate (${r} bytes)`, r],
      [`rate+1 (${r + 1} bytes)`, r + 1],
      ["64 bytes", 64],
    ];
    for (const [label, length] of cases) {
      const counter = createCountingPermutation();
      encryptWithPermutation(variant, key, nonce, new Uint8Array(0), sequentialBytes(length), counter.permutation);
      rows.push({
        variant,
        label,
        length,
        p12: counter.calls.get(12) ?? 0,
        pb: counter.calls.get(variant.roundsB) ?? 0,
        // Spec: p^12 at initialization and finalization; with empty AD,
        // one p^b after each FULL plaintext block.
        expectedP12: 2,
        expectedPb: Math.floor(length / r),
      });
    }
  }
  return rows;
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
 * @returns Rows of [item, value] for the report.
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
 * @returns e.g. "2026-11-23 22:45:10 UTC+08:00 (Asia/Manila)".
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
// Report
// ---------------------------------------------------------------------------

/**
 * Formats a pass/fail tally as "PASS (n/n)" or "FAIL (k failed of n)".
 *
 * @param tally - The tally.
 * @returns Short status text.
 */
function statusText(tally: GroupTally): string {
  const total = tally.passed + tally.failed + tally.other;
  if (total === 0) {
    return "FAIL (no tests ran)";
  }
  if (tally.failed > 0 || tally.other > 0) {
    return `FAIL (${tally.failed} failed, ${tally.other} skipped, of ${total})`;
  }
  return `PASS (${tally.passed}/${total})`;
}

/**
 * Builds the report, writes it, prints a summary and sets the exit code.
 */
function main(): void {
  const now = new Date();
  console.log("Running the full test suite (including all KAT records) ...");
  const suite = runVitest();
  const problems: string[] = [];
  const lines: string[] = [];

  lines.push("# Milestone 2 report: Ascon-128 / Ascon-128a AEAD and Ascon-Hash (v1.2)");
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
    const groups = tallyGroups(suite.report);

    // KAT table.
    const katRows: [string, string, number][] = [
      ["Ascon-128", "KAT Ascon-128 (v1.2)", loadKatFile(KAT_FILES.ascon128).length],
      ["Ascon-128a", "KAT Ascon-128a (v1.2)", loadKatFile(KAT_FILES.ascon128a).length],
      ["Ascon-Hash", "KAT Ascon-Hash (v1.2)", loadKatFile(KAT_FILES.asconHash).length],
    ];
    lines.push("## Official KAT results");
    lines.push("");
    lines.push("Each record is one test: AEAD records check both encrypt (== CT) and decrypt (== PT); hash records check MD.");
    lines.push("");
    lines.push("| Variant | Records | Passed | Failed |");
    lines.push("|---|---|---|---|");
    for (const [name, group, records] of katRows) {
      const tally = groups.get(group) ?? { passed: 0, failed: 0, other: 0, firstFailure: null };
      lines.push(`| ${name} | ${records} | ${tally.passed} | ${tally.failed} |`);
      if (tally.failed > 0) {
        problems.push(
          `${name}: ${tally.failed} of ${records} official test vectors do not match, so the implementation ` +
            `disagrees with the reference. First failure: ${tally.firstFailure}. ` +
            `Fix: run \`npx vitest run -t "${group}"\` to see each failing Count and its first differing byte.`,
        );
      } else if (tally.passed !== records) {
        problems.push(
          `${name}: the file has ${records} records but ${tally.passed} KAT tests passed. Some records were not ` +
            "tested (skipped or not collected). Fix: make sure no test is skipped and the KAT file is complete " +
            "(`npm run kat:verify`).",
        );
      }
    }
    lines.push("");

    // Property-test summary.
    const checks: [string, string, string][] = [
      ["Tamper (1 flipped bit in ciphertext / tag / AD / nonce -> null)", "Tamper", "decrypt accepted a modified message, so authentication is broken"],
      ["Wrong key (-> null)", "Wrong key", "decrypt accepted a message under the wrong key"],
      ["Round-trip (500 seeded random cases per variant)", "Round-trip", "decrypt(encrypt(x)) did not give x back"],
      ["Boundary lengths (0, rate-1, rate, rate+1, 2*rate for PT and AD)", "Boundary", "a padding/block-boundary case is wrong"],
      ["Permutation-call counting", "Call count", "the number of permutation calls differs from the specification"],
      ["Input validation / input handling", "Input validation", "invalid inputs are not rejected clearly, or inputs were modified"],
      ["KAT parser (LF + CRLF, record counts)", "KAT parser", "the KAT file parser is wrong, so KAT results cannot be trusted"],
      ["Variants (IV encodes parameters)", "Variants", "a variant's IV does not match its parameters"],
      ["Hash extras (initial state = Milestone 1 self-test, output length)", "Hash", "the hash initial state or output handling is wrong"],
    ];
    lines.push("## Property tests");
    lines.push("");
    lines.push("| Check | Result |");
    lines.push("|---|---|");
    for (const [label, prefix, meaning] of checks) {
      const tally = sumGroups(groups, prefix);
      lines.push(`| ${label} | ${statusText(tally)} |`);
      if (tally.failed > 0 || tally.other > 0 || tally.passed === 0) {
        problems.push(
          `${label}: ${statusText(tally)}. This means ${meaning}. First failure: ${tally.firstFailure ?? "n/a"}. ` +
            `Fix: run \`npx vitest run -t "${prefix}"\` for details.`,
        );
      }
    }
    lines.push("");

    // Everything else (Milestone 1 groups) counted in the overall line.
    lines.push("## Whole test suite");
    lines.push("");
    lines.push("```");
    lines.push(
      `Tests: ${suite.report.numPassedTests} passed, ${suite.report.numFailedTests} failed, ${suite.report.numTotalTests} total ` +
        `(${suite.report.testResults.length} test files, including Milestone 1)`,
    );
    lines.push("```");
    lines.push("");
    if (suite.report.numFailedTests > 0 || suite.exitCode !== 0) {
      problems.push(
        `The test suite reported ${suite.report.numFailedTests} failing test(s) (exit code ${suite.exitCode}). ` +
          "Fix: run `npm test` to see them.",
      );
    }
  }

  // Permutation-call table.
  const rows = measureCallCounts();
  lines.push("## Measured permutation calls (encryption, empty AD)");
  lines.push("");
  lines.push(
    "Claim tested: with empty AD, a message shorter than the rate needs exactly two p^12 calls (initialization + " +
      "finalization) and no p^b calls. Longer messages add one p^b per full plaintext block.",
  );
  lines.push("");
  lines.push("| Variant | Message | p^12 calls | p^b calls | Expected (p^12 / p^b) | Match |");
  lines.push("|---|---|---|---|---|---|");
  for (const row of rows) {
    const match = row.p12 === row.expectedP12 && row.pb === row.expectedPb;
    lines.push(
      `| ${row.variant.name} (p^b = p^${row.variant.roundsB}) | ${row.label} | ${row.p12} | ${row.pb} | ` +
        `${row.expectedP12} / ${row.expectedPb} | ${match ? "yes" : "NO"} |`,
    );
    if (!match) {
      problems.push(
        `${row.variant.name}, ${row.label}: measured ${row.p12}x p^12 and ${row.pb}x p^b, expected ` +
          `${row.expectedP12} and ${row.expectedPb}. The implementation calls the permutation a different number of ` +
          "times than the specification; check the 'no p^b after the last block' and 'skip empty AD' rules in src/aead.ts.",
      );
    }
  }
  lines.push("");

  // Verdict.
  lines.push("## Verdict");
  lines.push("");
  if (problems.length === 0) {
    lines.push("**MILESTONE 2: ALL CHECKS PASSED**");
    lines.push("");
    lines.push(
      "Every official KAT record for Ascon-128, Ascon-128a and Ascon-Hash (v1.2) matches, all tamper / wrong-key / " +
        "round-trip / boundary / validation tests pass, the permutation-call counts match the specification, and " +
        "Milestone 1 still passes.",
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
  console.log(problems.length === 0 ? "MILESTONE 2: ALL CHECKS PASSED" : `PROBLEMS FOUND (${problems.length})`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}

main();
