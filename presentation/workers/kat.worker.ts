/// <reference lib="webworker" />
/**
 * Web Worker: runs the bundled KAT subset with the real code from ../src,
 * off the main thread, and reports progress.
 */

import type { KatSubsetFile } from "../lib/data-types";
import { runKatRecord } from "../lib/kat-runner";

export interface KatWorkerRequest {
  readonly files: readonly KatSubsetFile[];
}

export type KatWorkerMessage =
  | { readonly type: "progress"; readonly fileIndex: number; readonly done: number; readonly passed: number }
  | { readonly type: "file-done"; readonly fileIndex: number; readonly passed: number; readonly total: number; readonly failedCounts: readonly number[] }
  | { readonly type: "done"; readonly passed: number; readonly total: number; readonly ms: number }
  | { readonly type: "error"; readonly message: string };

const post = (message: KatWorkerMessage): void => {
  self.postMessage(message);
};

self.onmessage = (event: MessageEvent<KatWorkerRequest>) => {
  try {
    const start = performance.now();
    let passedAll = 0;
    let totalAll = 0;
    event.data.files.forEach((file, fileIndex) => {
      let passed = 0;
      const failedCounts: number[] = [];
      file.records.forEach((record, i) => {
        if (runKatRecord(file, record)) {
          passed++;
        } else {
          failedCounts.push(record.count);
        }
        post({ type: "progress", fileIndex, done: i + 1, passed });
      });
      passedAll += passed;
      totalAll += file.records.length;
      post({ type: "file-done", fileIndex, passed, total: file.records.length, failedCounts });
    });
    post({ type: "done", passed: passedAll, total: totalAll, ms: performance.now() - start });
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
