/**
 * Downloads (only if missing) and verifies the official Ascon v1.2
 * Known-Answer Test (KAT) files, then writes a Markdown report.
 *
 * Run with: npm run kat:verify
 *
 * WHAT IS A KAT FILE? A long list of test cases published by the Ascon
 * designers: "with this key, nonce, plaintext and associated data, the
 * correct ciphertext is ...". Later milestones will run our own
 * implementation against every case. Before relying on these files, this
 * script proves they are the exact, unmodified upstream files:
 *
 *   1. SHA-256 checksum matches the manifest (any changed byte -> mismatch).
 *   2. The number of "Count = " records matches.
 *   3. The first record's CT / MD matches a known value (catches swapped
 *      ascon128 / ascon128a files).
 *   4. Line endings are reported, because Git on Windows can silently turn
 *      LF into CRLF, which changes the checksum.
 *
 * It also re-runs `npm test` so the report confirms Milestone 1 still passes.
 *
 * Outputs:
 *   - test/kat/v1.2/SOURCE.md     (provenance of the KAT files)
 *   - reports/kat-verification.md (full report, ready to paste elsewhere)
 *
 * Exit code: 0 if every check passes, 1 if anything fails.
 *
 * Only Node built-ins are used, so this works the same on Windows, macOS
 * and Linux.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import * as os from "node:os";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

/** One KAT file we expect to have, and what it must look like. */
interface KatEntry {
  /** Short name used in messages. */
  readonly id: string;
  /** Path inside this repo, always written with forward slashes. */
  readonly localPath: string;
  /** Path inside the ascon-c repository at SOURCE_TAG. */
  readonly upstreamPath: string;
  /** Number of "Count = " records the file must contain. */
  readonly expectedCases: number;
  /** SHA-256 of the exact upstream bytes, lowercase hex. */
  readonly expectedSha256: string;
  /** Which field of the first record to sanity-check ("CT" for AEAD, "MD" for hash). */
  readonly checkField: "CT" | "MD";
  /** Expected value of that field in the first record. */
  readonly expectedFirstValue: string;
}

const SOURCE_REPO = "https://github.com/ascon/ascon-c";
const SOURCE_TAG = "v1.2.8";
const RAW_BASE_URL = `https://raw.githubusercontent.com/ascon/ascon-c/${SOURCE_TAG}/`;

const MANIFEST: readonly KatEntry[] = [
  {
    id: "ascon128",
    localPath: "test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt",
    upstreamPath: "crypto_aead/ascon128v12/LWC_AEAD_KAT_128_128.txt",
    expectedCases: 1089,
    expectedSha256: "6d616b2ab817f391030ab3ba15dff37fad20433f7a7ac925aadcba550b12e3b0",
    checkField: "CT",
    expectedFirstValue: "E355159F292911F794CB1432A0103A8A",
  },
  {
    id: "ascon128a",
    localPath: "test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt",
    upstreamPath: "crypto_aead/ascon128av12/LWC_AEAD_KAT_128_128.txt",
    expectedCases: 1089,
    expectedSha256: "d453a54fd663316a6223734013dcd2d732e2b1dee0c85391cf6f818000322fd9",
    checkField: "CT",
    expectedFirstValue: "7A834E6F09210957067B10FD831F0078",
  },
  {
    id: "asconhash",
    localPath: "test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt",
    upstreamPath: "crypto_hash/asconhashv12/LWC_HASH_KAT_256.txt",
    expectedCases: 1025,
    expectedSha256: "d2bcd84caf152a643eb6e7615bd39b7f18a3d2465d5936d1b76aef7a173975ca",
    checkField: "MD",
    expectedFirstValue: "7346BC14F036E87AE03D0997913088F5F68411434B3CF8B54FA796A80D251F91",
  },
];

const SOURCE_MD_PATH = "test/kat/v1.2/SOURCE.md";
const REPORT_PATH = "reports/kat-verification.md";
const GITATTRIBUTES_RULE = "test/kat/** -text";
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** Repository root: the folder above scripts/. */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

type LineEndings = "LF" | "CRLF" | "mixed" | "none";

/** Everything we learned about one KAT file during this run. */
interface KatResult {
  readonly entry: KatEntry;
  existedBefore: boolean;
  downloaded: boolean;
  /** False only if the file is missing and could not be downloaded. */
  available: boolean;
  actualSha256: string | null;
  shaMatches: boolean;
  /** SHA-256 after converting CRLF to LF; null when the file is not CRLF/mixed. */
  shaMatchesAfterLfNormalization: boolean | null;
  actualCases: number | null;
  casesMatch: boolean;
  firstRecordText: string | null;
  firstValue: string | null;
  firstRecordPass: boolean;
  lineEndings: LineEndings | null;
  /** Plain-language explanations of each problem, including how to fix it. */
  problems: string[];
}

/** Facts about the machine and repo, for the report. */
interface Environment {
  os: string;
  cpu: string;
  node: string;
  npm: string;
  gitCommit: string;
}

/** Outcome of running `npm test`. */
interface TestRunResult {
  passed: boolean;
  summaryLines: string[];
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/**
 * Turns a forward-slash repo path into an absolute path for this OS.
 *
 * @param repoPath - Path relative to the repo root, using "/" separators.
 * @returns Absolute path using the OS's own separators.
 */
function toAbsolute(repoPath: string): string {
  return join(REPO_ROOT, ...repoPath.split("/"));
}

/**
 * Computes the SHA-256 checksum of some bytes.
 *
 * @param data - The exact file bytes (or text).
 * @returns 64 lowercase hex characters.
 */
function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Works out which line-ending style a text uses.
 *
 * LF   = Unix style "\n" (what upstream uses).
 * CRLF = Windows style "\r\n" (what Git on Windows may convert to).
 *
 * @param text - The file contents.
 * @returns "LF", "CRLF", "mixed" (both kinds) or "none" (no line breaks).
 */
function detectLineEndings(text: string): LineEndings {
  const allNewlines = (text.match(/\n/g) ?? []).length;
  const crlfNewlines = (text.match(/\r\n/g) ?? []).length;
  if (allNewlines === 0) {
    return "none";
  }
  if (crlfNewlines === 0) {
    return "LF";
  }
  if (crlfNewlines === allNewlines) {
    return "CRLF";
  }
  return "mixed";
}

/**
 * Counts the test cases in a KAT file. Each case starts with a line
 * beginning "Count = ".
 *
 * @param text - The file contents.
 * @returns Number of records.
 */
function countRecords(text: string): number {
  return (text.match(/^Count = /gm) ?? []).length;
}

/**
 * Extracts the first record (from "Count = " up to the first blank line).
 *
 * @param text - The file contents.
 * @returns The record's lines (line endings normalized to "\n"), or null if none found.
 */
function extractFirstRecord(text: string): string[] | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.startsWith("Count = "));
  if (start === -1) {
    return null;
  }
  const record: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i] as string;
    if (line.trim() === "") {
      break;
    }
    record.push(line);
  }
  return record;
}

/**
 * Reads one "Name = VALUE" field from a record.
 *
 * @param recordLines - Lines of a single record.
 * @param field - Field name such as "CT" or "MD".
 * @returns The value (may be an empty string), or null if the field is absent.
 */
function readField(recordLines: readonly string[], field: string): string | null {
  for (const line of recordLines) {
    const equalsAt = line.indexOf("=");
    if (equalsAt === -1) {
      continue;
    }
    const name = line.slice(0, equalsAt).trim();
    if (name === field) {
      return line.slice(equalsAt + 1).trim();
    }
  }
  return null;
}

/**
 * Formats a date as local time with its UTC offset and time zone name,
 * e.g. "2026-11-23 22:15:03 UTC+08:00 (Asia/Manila)".
 *
 * @param date - The moment to format.
 * @returns Human-readable local timestamp.
 */
function formatLocalTimestamp(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutes);
  const offsetText = `${sign}${pad2(Math.floor(absOffset / 60))}:${pad2(absOffset % 60)}`;
  const zoneName = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${formatLocalDate(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())} UTC${offsetText} (${zoneName})`;
}

/**
 * Formats a date as local YYYY-MM-DD.
 *
 * @param date - The moment to format.
 * @returns Date string.
 */
function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Pads a number to two digits ("7" -> "07").
 *
 * @param value - A non-negative integer below 100.
 * @returns Two-character string.
 */
function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Runs a shell command and returns its trimmed output, or null on failure.
 *
 * @param command - Command line to run (e.g. "git rev-parse HEAD").
 * @returns Trimmed stdout, or null if the command failed or is not installed.
 */
function tryRun(command: string): string | null {
  try {
    return execSync(command, { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

/**
 * Turns "yes"/"no" style booleans into report text.
 *
 * @param value - The boolean.
 * @returns "yes" or "no".
 */
function yesNo(value: boolean): string {
  return value ? "yes" : "no";
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

/**
 * Downloads a file and saves the exact bytes received (no text conversion,
 * so line endings stay exactly as upstream published them).
 *
 * @param url - The raw.githubusercontent.com URL.
 * @param destination - Absolute path to write to (parent folders are created).
 * @throws Error if the request fails or the server does not answer 200 OK.
 */
async function downloadFile(url: string, destination: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes);
}

// ---------------------------------------------------------------------------
// Verification of one file
// ---------------------------------------------------------------------------

/**
 * Makes sure one KAT file exists (downloading it if missing) and checks it.
 *
 * Existing files are never overwritten.
 *
 * @param entry - The manifest entry to check.
 * @returns Everything learned about the file, including any problems.
 */
async function verifyEntry(entry: KatEntry): Promise<KatResult> {
  const absolutePath = toAbsolute(entry.localPath);
  const url = RAW_BASE_URL + entry.upstreamPath;
  const result: KatResult = {
    entry,
    existedBefore: existsSync(absolutePath),
    downloaded: false,
    available: false,
    actualSha256: null,
    shaMatches: false,
    shaMatchesAfterLfNormalization: null,
    actualCases: null,
    casesMatch: false,
    firstRecordText: null,
    firstValue: null,
    firstRecordPass: false,
    lineEndings: null,
    problems: [],
  };

  // Step 1: get the file (download only if it is missing).
  if (!result.existedBefore) {
    console.log(`  downloading ${url}`);
    try {
      await downloadFile(url, absolutePath);
      result.downloaded = true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      result.problems.push(
        `**${entry.localPath}** is missing and the download failed (${reason}). ` +
          `Fix: check your internet connection and that ${url} opens in a browser, then run \`npm run kat:verify\` again.`,
      );
      return result;
    }
  }
  result.available = true;

  // Step 2: read the exact bytes, plus a text view for parsing.
  const bytes = readFileSync(absolutePath);
  const text = new TextDecoder("utf-8").decode(bytes);

  // Step 3: line endings.
  result.lineEndings = detectLineEndings(text);

  // Step 4: checksum of the exact bytes on disk.
  result.actualSha256 = sha256Hex(bytes);
  result.shaMatches = result.actualSha256 === entry.expectedSha256;
  if (result.lineEndings === "CRLF" || result.lineEndings === "mixed") {
    // Diagnostic only: would the file match if Git had not converted it?
    result.shaMatchesAfterLfNormalization = sha256Hex(text.replace(/\r\n/g, "\n")) === entry.expectedSha256;
  }

  if (!result.shaMatches) {
    const swappedWith = MANIFEST.find((other) => other !== entry && other.expectedSha256 === result.actualSha256);
    if (result.lineEndings === "CRLF" || result.lineEndings === "mixed") {
      const confirmation = result.shaMatchesAfterLfNormalization
        ? " (Confirmed: after converting CRLF back to LF the checksum DOES match, so the content is right but the line endings were changed.)"
        : " (Even after converting CRLF back to LF the checksum still does not match, so the content itself also differs.)";
      result.problems.push(
        `**${entry.localPath}**: ${result.lineEndings} detected: checksum mismatch likely caused by line-ending conversion.${confirmation} ` +
          `Fix: make sure \`.gitattributes\` contains \`${GITATTRIBUTES_RULE}\`, delete this file, and run \`npm run kat:verify\` to download a fresh copy.`,
      );
    } else if (swappedWith !== undefined) {
      result.problems.push(
        `**${entry.localPath}**: SHA-256 matches the expected checksum of **${swappedWith.id}** instead. ` +
          `The files look SWAPPED. Fix: delete both files and run \`npm run kat:verify\` to re-download them into the right folders.`,
      );
    } else {
      result.problems.push(
        `**${entry.localPath}**: SHA-256 is ${result.actualSha256}, expected ${entry.expectedSha256}. ` +
          `The file differs from upstream ${SOURCE_TAG} (wrong tag, edited, or truncated download). ` +
          `Fix: delete the file and run \`npm run kat:verify\` to download it again.`,
      );
    }
  }

  // Step 5: number of test cases.
  result.actualCases = countRecords(text);
  result.casesMatch = result.actualCases === entry.expectedCases;
  if (!result.casesMatch) {
    result.problems.push(
      `**${entry.localPath}**: contains ${result.actualCases} records, expected ${entry.expectedCases}. ` +
        `The file is probably truncated or is a different KAT file. Fix: delete it and run \`npm run kat:verify\` again.`,
    );
  }

  // Step 6: first-record sanity check.
  const firstRecord = extractFirstRecord(text);
  if (firstRecord === null) {
    result.problems.push(
      `**${entry.localPath}**: no "Count = " record found at all. This is not a valid KAT file. ` +
        `Fix: delete it and run \`npm run kat:verify\` again.`,
    );
  } else {
    result.firstRecordText = firstRecord.join("\n");
    result.firstValue = readField(firstRecord, entry.checkField);
    result.firstRecordPass = result.firstValue !== null && result.firstValue.toUpperCase() === entry.expectedFirstValue;

    if (!result.firstRecordPass) {
      const looksLike = MANIFEST.find(
        (other) =>
          other !== entry &&
          other.checkField === entry.checkField &&
          result.firstValue !== null &&
          result.firstValue.toUpperCase() === other.expectedFirstValue,
      );
      if (looksLike !== undefined) {
        result.problems.push(
          `**${entry.localPath}**: first ${entry.checkField} is ${result.firstValue}, which is the expected value for **${looksLike.id}**. ` +
            `The ${entry.id} and ${looksLike.id} files look SWAPPED. ` +
            `Fix: delete both files and run \`npm run kat:verify\` to re-download them into the right folders.`,
        );
      } else {
        result.problems.push(
          `**${entry.localPath}**: first ${entry.checkField} is ${result.firstValue ?? "(missing)"}, expected ${entry.expectedFirstValue}. ` +
            `Fix: delete the file and run \`npm run kat:verify\` again.`,
        );
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Environment, tests, .gitattributes
// ---------------------------------------------------------------------------

/**
 * Collects OS, CPU, Node, npm and git information for the report.
 *
 * @returns Environment description (fields say "unknown" if unavailable).
 */
function collectEnvironment(): Environment {
  const cpuList = os.cpus();
  const firstCpu = cpuList[0];
  const cpu = firstCpu === undefined ? "unknown" : `${firstCpu.model.trim()} (${cpuList.length} logical cores)`;

  let gitCommit: string;
  if (tryRun("git rev-parse --is-inside-work-tree") !== "true") {
    gitCommit = "not a git repository (or git not installed)";
  } else {
    const head = tryRun("git rev-parse HEAD");
    if (head === null) {
      gitCommit = "no commits yet";
    } else {
      const status = tryRun("git status --porcelain");
      const dirty = status !== null && status.length > 0;
      gitCommit = dirty ? `${head} (working tree has uncommitted changes)` : head;
    }
  }

  return {
    os: `${os.version()} ${os.release()} (${os.platform()} ${os.arch()})`,
    cpu,
    node: process.version,
    npm: tryRun("npm --version") ?? "unknown",
    gitCommit,
  };
}

/**
 * Runs `npm test` and keeps only the Vitest summary lines.
 *
 * @returns Whether tests passed, plus the "Test Files" / "Tests" lines.
 */
function runTestSuite(): TestRunResult {
  let output: string;
  let passed: boolean;
  try {
    output = execSync("npm test", {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    passed = true;
  } catch (error) {
    // execSync throws on a non-zero exit code; the output is on the error.
    const failed = error as { stdout?: unknown; stderr?: unknown };
    output = `${String(failed.stdout ?? "")}\n${String(failed.stderr ?? "")}`;
    passed = false;
  }

  const withoutColors = output.replace(/\x1b\[[0-9;]*m/g, "");
  const summaryLines = withoutColors
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("Test Files") || line.startsWith("Tests "));

  return { passed, summaryLines };
}

/**
 * Checks that .gitattributes protects the KAT folder from line-ending conversion.
 *
 * @returns True if the rule is present.
 */
function gitattributesHasRule(): boolean {
  const path = toAbsolute(".gitattributes");
  if (!existsSync(path)) {
    return false;
  }
  const lines = readFileSync(path, "utf8").split(/\r?\n/).map((line) => line.trim());
  return lines.includes(GITATTRIBUTES_RULE);
}

// ---------------------------------------------------------------------------
// Output files
// ---------------------------------------------------------------------------

/**
 * Picks the download date for SOURCE.md.
 *
 * If anything was downloaded in this run, that is today. Otherwise the
 * date already recorded in SOURCE.md is kept (re-running the check does
 * not change when the files were downloaded).
 *
 * @param results - Per-file results of this run.
 * @param now - Current time.
 * @returns Date string for the "Downloaded:" line.
 */
function chooseDownloadDate(results: readonly KatResult[], now: Date): string {
  const anyDownloaded = results.some((result) => result.downloaded);
  const sourcePath = toAbsolute(SOURCE_MD_PATH);
  if (!anyDownloaded && existsSync(sourcePath)) {
    const match = /^Downloaded:\s*(.+?)\s*$/m.exec(readFileSync(sourcePath, "utf8"));
    if (match !== null && match[1] !== undefined) {
      return match[1];
    }
  }
  return formatLocalDate(now);
}

/**
 * Builds the contents of test/kat/v1.2/SOURCE.md.
 *
 * @param downloadDate - Value for the "Downloaded:" line.
 * @returns Markdown text.
 */
function buildSourceMarkdown(downloadDate: string): string {
  const rows = MANIFEST.map(
    (entry) => `| ${entry.localPath} | ${entry.upstreamPath} | ${entry.expectedCases} | ${entry.expectedSha256} |`,
  );
  return [
    "# KAT provenance",
    "",
    `Source: ${SOURCE_REPO}, tag ${SOURCE_TAG} (Ascon v1.2)`,
    `Downloaded: ${downloadDate}`,
    `Download URL pattern: ${RAW_BASE_URL}<upstream path>`,
    "",
    "| Local path | Upstream path | Cases | SHA-256 |",
    "|---|---|---|---|",
    ...rows,
    "",
    "The files are stored byte-for-byte as published upstream (LF line endings).",
    `\`.gitattributes\` contains \`${GITATTRIBUTES_RULE}\` so Git never converts them.`,
    "",
    "How to verify: Run npm run kat:verify",
    "",
  ].join("\n");
}

/**
 * Builds the Markdown verification report.
 *
 * @param now - Time of this run.
 * @param env - Environment description.
 * @param results - Per-file results.
 * @param tests - Outcome of `npm test`.
 * @param problems - Every problem found (empty means all good).
 * @param gitattributesOk - Whether the .gitattributes rule is present.
 * @returns Markdown text.
 */
function buildReport(
  now: Date,
  env: Environment,
  results: readonly KatResult[],
  tests: TestRunResult,
  problems: readonly string[],
  gitattributesOk: boolean,
): string {
  const lines: string[] = [];

  lines.push("# Ascon v1.2 KAT verification report");
  lines.push("");
  lines.push(`Generated: ${formatLocalTimestamp(now)}`);
  lines.push("");
  lines.push(`KAT source: ${SOURCE_REPO}, tag \`${SOURCE_TAG}\``);
  lines.push("");

  lines.push("## Environment");
  lines.push("");
  lines.push("| Item | Value |");
  lines.push("|---|---|");
  lines.push(`| OS | ${env.os} |`);
  lines.push(`| CPU | ${env.cpu} |`);
  lines.push(`| Node.js | ${env.node} |`);
  lines.push(`| npm | ${env.npm} |`);
  lines.push(`| Git commit | ${env.gitCommit} |`);
  lines.push("");

  lines.push("## Results");
  lines.push("");
  lines.push("| File | Existed before run | Downloaded | Cases (expected / actual) | SHA-256 match | First-record check | Line endings |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const result of results) {
    const cases = `${result.entry.expectedCases} / ${result.actualCases ?? "n/a"}`;
    const sha = result.available ? yesNo(result.shaMatches) : "n/a";
    const first = result.available ? (result.firstRecordPass ? "pass" : "fail") : "n/a";
    lines.push(
      `| ${result.entry.localPath} | ${yesNo(result.existedBefore)} | ${yesNo(result.downloaded)} | ${cases} | ${sha} | ${first} | ${result.lineEndings ?? "n/a"} |`,
    );
  }
  lines.push("");
  lines.push(`\`.gitattributes\` rule \`${GITATTRIBUTES_RULE}\` present: ${yesNo(gitattributesOk)}`);
  lines.push("");

  lines.push("### SHA-256 details");
  lines.push("");
  for (const result of results) {
    lines.push(`- \`${result.entry.localPath}\``);
    lines.push(`  - expected: \`${result.entry.expectedSha256}\``);
    lines.push(`  - actual:   \`${result.actualSha256 ?? "n/a (file not available)"}\``);
  }
  lines.push("");

  lines.push("## First record of each file");
  lines.push("");
  for (const result of results) {
    lines.push(`### ${result.entry.id} (expected first ${result.entry.checkField}: \`${result.entry.expectedFirstValue}\`)`);
    lines.push("");
    lines.push("```");
    lines.push(result.firstRecordText ?? "(file not available)");
    lines.push("```");
    lines.push("");
  }

  lines.push("## Verdict");
  lines.push("");
  if (problems.length === 0) {
    lines.push("**ALL KAT FILES VERIFIED**");
    lines.push("");
    lines.push(
      "All three files are byte-for-byte identical to the upstream files (checksums match), contain the expected " +
        "number of test cases, start with the expected first record, and use LF line endings. Milestone 1 tests still pass.",
    );
  } else {
    lines.push("**PROBLEMS FOUND**");
    lines.push("");
    for (const problem of problems) {
      lines.push(`- ${problem}`);
    }
  }
  lines.push("");

  lines.push("## Milestone 1 test suite (`npm test`)");
  lines.push("");
  lines.push("```");
  if (tests.summaryLines.length === 0) {
    lines.push("(no Vitest summary lines found in the output)");
  } else {
    lines.push(...tests.summaryLines);
  }
  lines.push("```");
  lines.push("");
  lines.push(`Result: ${tests.passed ? "PASSED" : "FAILED"}`);
  lines.push("");

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Verifies every KAT file, writes SOURCE.md and the report, and sets the
 * process exit code (0 = all good, 1 = problems found).
 */
async function main(): Promise<void> {
  const now = new Date();
  console.log(`Verifying Ascon v1.2 KAT files (${SOURCE_REPO} @ ${SOURCE_TAG})`);

  const results: KatResult[] = [];
  for (const entry of MANIFEST) {
    console.log(`- ${entry.localPath}`);
    const result = await verifyEntry(entry);
    const status = result.problems.length === 0 ? "OK" : "PROBLEM";
    console.log(
      `  ${status}: cases ${result.actualCases ?? "n/a"}/${entry.expectedCases}, ` +
        `sha256 ${result.available ? yesNo(result.shaMatches) : "n/a"}, ` +
        `first ${entry.checkField} ${result.available ? (result.firstRecordPass ? "pass" : "fail") : "n/a"}, ` +
        `line endings ${result.lineEndings ?? "n/a"}`,
    );
    results.push(result);
  }

  const problems: string[] = results.flatMap((result) => result.problems);

  const gitattributesOk = gitattributesHasRule();
  if (!gitattributesOk) {
    problems.push(
      `\`.gitattributes\` does not contain \`${GITATTRIBUTES_RULE}\`. Without it, Git on Windows may convert the KAT files ` +
        "to CRLF on checkout and break the checksums. Fix: add that line to `.gitattributes` in the repo root.",
    );
  }

  console.log("- running npm test ...");
  const tests = runTestSuite();
  console.log(`  ${tests.passed ? "PASSED" : "FAILED"}: ${tests.summaryLines.join(" | ")}`);
  if (!tests.passed) {
    problems.push(
      "`npm test` failed, so Milestone 1 no longer passes. Fix: run `npm test` to see which test failed and why.",
    );
  }

  // Provenance file (only meaningful once all files are present).
  if (results.every((result) => result.available)) {
    writeFileSync(toAbsolute(SOURCE_MD_PATH), buildSourceMarkdown(chooseDownloadDate(results, now)));
    console.log(`- wrote ${SOURCE_MD_PATH}`);
  }

  const env = collectEnvironment();
  mkdirSync(toAbsolute("reports"), { recursive: true });
  writeFileSync(toAbsolute(REPORT_PATH), buildReport(now, env, results, tests, problems, gitattributesOk));
  console.log(`- wrote ${REPORT_PATH}`);

  console.log("");
  if (problems.length === 0) {
    console.log("ALL KAT FILES VERIFIED");
    process.exitCode = 0;
  } else {
    console.log(`PROBLEMS FOUND (${problems.length}); see ${REPORT_PATH}`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error("Unexpected error:", error);
  process.exitCode = 1;
});
