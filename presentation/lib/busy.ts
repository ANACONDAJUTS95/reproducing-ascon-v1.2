"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * "A live measurement is running" flag. The KAT check and the p^12 timing
 * widget raise it while their Web Worker runs; the animated background pauses
 * while it is up, so it cannot skew the timings.
 */
let count = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) {
    l();
  }
}

export function acquireBusy(): () => void {
  count += 1;
  emit();
  let released = false;
  return () => {
    if (!released) {
      released = true;
      count -= 1;
      emit();
    }
  };
}

export function isBusy(): boolean {
  return count > 0;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useBusyFlag(): boolean {
  return useSyncExternalStore(subscribe, isBusy, () => false);
}

/** Holds the busy flag while `active` is true. */
export function useHoldBusy(active: boolean): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    return acquireBusy();
  }, [active]);
}
