/**
 * Running a Node script pinned to one logical CPU, and verifying the pin.
 *
 * Used by bench-ts, core-probe and perf-diagnose, so all of them pin the
 * same way.
 *
 * Windows: cmd.exe `start "" /b /wait /affinity <hexmask> node <script> ...`
 *   pins the child from the moment it is created. `start /wait` does NOT pass
 *   the child's exit code back, so the child writes its exit status to a
 *   temporary file (env ASCON_BENCH_STATUS_FILE), which the parent reads.
 * Linux: `taskset -c <cpu> node <script> ...` (exit code passes through).
 *
 * The child can call readOwnAffinityMaskHex() to confirm the pin
 * (Windows: PowerShell ProcessorAffinity; Linux: /proc/self/status).
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";

/** Environment variable set in a pinned child. */
export const CHILD_ENV = "ASCON_BENCH_CHILD";
/** Environment variable holding the pinning method description. */
export const METHOD_ENV = "ASCON_BENCH_METHOD";
/** Environment variable holding the status-file path (Windows). */
export const STATUS_FILE_ENV = "ASCON_BENCH_STATUS_FILE";

/**
 * Affinity mask for one logical CPU, as uppercase hex (CPU 2 -> "4").
 *
 * @param cpu - Logical CPU index.
 * @returns Hex mask without "0x".
 */
export function cpuMaskHex(cpu: number): string {
  return (1n << BigInt(cpu)).toString(16).toUpperCase();
}

/**
 * Describes the pinning method used on this platform for a CPU.
 *
 * @param cpu - Logical CPU index.
 * @returns Human-readable method.
 */
export function pinMethod(cpu: number): string {
  return process.platform === "win32" ? `cmd.exe start /affinity ${cpuMaskHex(cpu)}` : `taskset -c ${cpu}`;
}

/**
 * Runs `node <args...>` pinned to one logical CPU and waits for it.
 *
 * @param cpu - Logical CPU index.
 * @param args - Arguments for node (script path first, then its arguments).
 * @param extraEnv - Extra environment variables for the child.
 * @param quiet - If true, the child's output is not shown.
 * @returns The child's exit code (1 if it could not be determined).
 */
export function runNodePinned(cpu: number, args: readonly string[], extraEnv: Record<string, string> = {}, quiet = false): number {
  const env = { ...process.env, ...extraEnv, [CHILD_ENV]: "1", [METHOD_ENV]: pinMethod(cpu) };
  const stdio = quiet ? ("ignore" as const) : ("inherit" as const);
  if (process.platform === "win32") {
    const statusFile = join(os.tmpdir(), `ascon-bench-status-${process.pid}-${Date.now()}-${cpu}.txt`);
    const quoted = [process.execPath, ...args].map((part) => `"${part}"`).join(" ");
    const command = `start "" /b /wait /affinity ${cpuMaskHex(cpu)} ${quoted}`;
    spawnSync(process.env["ComSpec"] ?? "cmd.exe", ["/d", "/s", "/c", `"${command}"`], {
      stdio,
      windowsVerbatimArguments: true,
      env: { ...env, [STATUS_FILE_ENV]: statusFile },
    });
    if (!existsSync(statusFile)) {
      return 1;
    }
    const code = Number(readFileSync(statusFile, "utf8").trim());
    rmSync(statusFile, { force: true });
    return Number.isInteger(code) ? code : 1;
  }
  const result = spawnSync("taskset", ["-c", String(cpu), process.execPath, ...args], { stdio, env });
  return result.status ?? 1;
}

/**
 * In a pinned child: reports the exit status to the parent (Windows status
 * file) and sets process.exitCode.
 *
 * @param code - Exit code.
 */
export function reportChildStatus(code: number): void {
  const statusFile = process.env[STATUS_FILE_ENV];
  if (statusFile !== undefined) {
    writeFileSync(statusFile, String(code));
  }
  process.exitCode = code;
}

/**
 * Reads the affinity mask of the current process (to verify pinning).
 *
 * @returns Uppercase hex mask, or null if it could not be determined.
 */
export function readOwnAffinityMaskHex(): string | null {
  try {
    if (process.platform === "win32") {
      const value = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${process.pid}).ProcessorAffinity.ToInt64()`],
        { encoding: "utf8" },
      ).trim();
      return BigInt(value).toString(16).toUpperCase();
    }
    const status = readFileSync("/proc/self/status", "utf8");
    const match = /^Cpus_allowed:\s*([0-9a-fA-F,]+)$/m.exec(status);
    return match ? BigInt(`0x${match[1]!.replace(/,/g, "")}`).toString(16).toUpperCase() : null;
  } catch {
    return null;
  }
}
