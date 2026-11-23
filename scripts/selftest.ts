/**
 * Self-test script: runs p^12 on the paper's test input with BOTH
 * implementations and prints a readable comparison table.
 *
 * Run with: npm run selftest
 *
 * Exits with an error (non-zero exit code) if any word does not match.
 */

import { permute } from "../src/permutation.js";
import { permuteBigInt } from "../src/permutation.bigint.js";
import { stateFromHex, stateToHex, bigintFromHex, bigintToHex } from "../src/hex.js";

/** Ascon-Hash IV in x0, followed by 256 zero bits. */
const INPUT: readonly string[] = [
  "00400c0000000100",
  "0000000000000000",
  "0000000000000000",
  "0000000000000000",
  "0000000000000000",
];

/** Expected p^12 output, from the paper. */
const EXPECTED: readonly string[] = [
  "ee9398aadb67f03d",
  "8bb21831c60f1002",
  "b48a92db98d5da62",
  "43189921b8f8e3e8",
  "348fa5c9d525e140",
];

/**
 * Runs the Uint32 hi/lo implementation on the input.
 *
 * @returns The five output words as hex strings.
 */
function runUint32(): string[] {
  const state = stateFromHex(INPUT);
  permute(state, 12);
  return stateToHex(state);
}

/**
 * Runs the BigInt reference implementation on the input.
 *
 * @returns The five output words as hex strings.
 */
function runBigInt(): string[] {
  const state = INPUT.map((hex) => bigintFromHex(hex));
  permuteBigInt(state, 12);
  return state.map((word) => bigintToHex(word));
}

/**
 * Joins table cells with a column separator, padding each to its width.
 *
 * @param cells - The cell texts for one row.
 * @param widths - The column widths.
 * @returns One formatted table line.
 */
function formatRow(cells: readonly string[], widths: readonly number[]): string {
  const padded = cells.map((cell, i) => cell.padEnd(widths[i] as number));
  return "| " + padded.join(" | ") + " |";
}

/**
 * Builds and prints the comparison table, then reports PASS or FAIL.
 *
 * @throws Error if any output word differs from the expected value.
 */
function main(): void {
  const fast = runUint32();
  const reference = runBigInt();

  const header = ["word", "input", "expected (paper)", "uint32 hi/lo", "bigint ref", "match"];
  const widths = [4, 16, 16, 16, 16, 5];
  const divider = "|" + widths.map((w) => "-".repeat(w + 2)).join("|") + "|";

  console.log("Ascon v1.2 permutation self-test: p^12(Ascon-Hash IV || 0^256)");
  console.log("");
  console.log(formatRow(header, widths));
  console.log(divider);

  let matches = 0;
  for (let i = 0; i < EXPECTED.length; i++) {
    const expected = EXPECTED[i] as string;
    const ok = fast[i] === expected && reference[i] === expected;
    if (ok) {
      matches++;
    }
    const row = [`x${i}`, INPUT[i] as string, expected, fast[i] as string, reference[i] as string, ok ? "yes" : "NO"];
    console.log(formatRow(row, widths));
  }

  console.log("");
  if (matches === EXPECTED.length) {
    console.log(`PASS: ${matches}/${EXPECTED.length} words match in both implementations.`);
  } else {
    console.log(`FAIL: only ${matches}/${EXPECTED.length} words match.`);
    throw new Error("Self-test failed");
  }
}

main();
