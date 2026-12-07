/// <reference lib="webworker" />
/**
 * Web Worker: a small benchmark of the readable vs tuned p^12 permutation
 * from ../src, timed in the viewer's own browser.
 *
 * Method: warm up, then calibrate a batch size that takes >= 40 ms, then
 * take 7 batches per implementation and report the median ns per call.
 */

import { createState, permute, permuteTuned } from "../lib/ascon";

export type BenchWorkerMessage =
  | { readonly type: "phase"; readonly label: string }
  | { readonly type: "result"; readonly readableNs: number; readonly tunedNs: number }
  | { readonly type: "error"; readonly message: string };

type Perm = (state: Uint32Array, rounds: 12) => void;

const post = (m: BenchWorkerMessage): void => self.postMessage(m);

let sink = 0;

function batch(fn: Perm, state: Uint32Array, n: number): number {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    fn(state, 12);
  }
  const t1 = performance.now();
  sink ^= state[0] as number;
  return t1 - t0;
}

function measure(fn: Perm): number {
  const state = createState();
  state[0] = 0x00400c00;
  state[1] = 0x00000100;
  // Warm-up: about 300 ms, so the JIT has optimized the function.
  const end = performance.now() + 300;
  while (performance.now() < end) {
    batch(fn, state, 200);
  }
  // Calibrate a batch that takes at least 40 ms (timer resolution may be coarse).
  let n = 1000;
  while (batch(fn, state, n) < 40) {
    n *= 2;
  }
  const samples: number[] = [];
  for (let i = 0; i < 7; i++) {
    samples.push((batch(fn, state, n) * 1e6) / n);
  }
  samples.sort((a, b) => a - b);
  return samples[3] as number;
}

self.onmessage = () => {
  try {
    post({ type: "phase", label: "readable permutation (src/permutation.ts)" });
    const readableNs = measure(permute);
    post({ type: "phase", label: "tuned permutation (src/permutation.tuned.ts)" });
    const tunedNs = measure(permuteTuned);
    post({ type: "result", readableNs, tunedNs });
    if (sink === 0x7fffffff) {
      post({ type: "phase", label: "" }); // keep `sink` observable so the loops are not removed
    }
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
