"use client";

import { useEffect, useRef, useState } from "react";
import { useHoldBusy } from "@/lib/busy";
import { site } from "@/lib/site";
import type { BenchWorkerMessage } from "@/workers/bench.worker";
import { Button, Spinner } from "../ui";

type Status = "idle" | "running" | "done" | "skipped" | "error";

const TIMEOUT_MS = 20000;

const fmtNs = (ns: number): string => (ns >= 1000 ? Math.round(ns).toLocaleString("en-US") : ns.toFixed(1));

/** Live readable-vs-tuned timing in a Web Worker; recorded numbers on skip. */
export function MiniBench() {
  const [status, setStatus] = useState<Status>("idle");
  const [phase, setPhase] = useState("");
  const [result, setResult] = useState<{ readableNs: number; tunedNs: number } | null>(null);
  const worker = useRef<Worker | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  // Pauses the animated background while the timing runs.
  useHoldBusy(status === "running");

  const readable = site.ts.tiers[1];
  const tuned = site.ts.tiers[2];

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    window.clearTimeout(timeout.current);
  };
  useEffect(() => stop, []);

  const run = () => {
    stop();
    setStatus("running");
    setResult(null);
    setPhase("starting");
    const w = new Worker(new URL("../../workers/bench.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<BenchWorkerMessage>) => {
      const m = e.data;
      if (m.type === "phase") {
        setPhase(m.label);
      } else if (m.type === "result") {
        setResult({ readableNs: m.readableNs, tunedNs: m.tunedNs });
        setStatus("done");
        stop();
      } else {
        setStatus("error");
        stop();
      }
    };
    w.onerror = () => {
      setStatus("error");
      stop();
    };
    w.postMessage("run");
    timeout.current = window.setTimeout(() => {
      stop();
      setStatus("skipped");
    }, TIMEOUT_MS);
  };

  const showRecorded = status === "skipped" || status === "error";

  return (
    <div className="flex h-full flex-col gap-5 rounded-2xl border-2 border-measured bg-card p-7">
      <div>
        <div className="text-[34px] font-bold">Live: p&#185;&#178; in your browser</div>
        <div className="text-[24px] font-semibold text-warn">Your browser, not our test machine</div>
      </div>
      <div className="flex gap-4">
        <Button variant="primary" onClick={run} disabled={status === "running"}>
          {status === "done" ? "Run again" : "Run"}
        </Button>
        <Button
          onClick={() => {
            stop();
            setStatus("skipped");
          }}
          disabled={status === "done" || status === "skipped"}
        >
          Skip
        </Button>
      </div>

      <div className="min-h-[200px] text-[30px]" aria-live="polite">
        {status === "idle" && <p className="text-muted">Times src/permutation.ts and src/permutation.tuned.ts in a Web Worker (about 2 s).</p>}
        {status === "running" && <Spinner label={`Timing ${phase}…`} />}
        {status === "done" && result !== null && (
          <dl className="tabular grid grid-cols-[1fr_auto] gap-x-6 gap-y-2">
            <dt>readable</dt>
            <dd className="text-right font-bold">{fmtNs(result.readableNs)} ns</dd>
            <dt>tuned</dt>
            <dd className="text-right font-bold">{fmtNs(result.tunedNs)} ns</dd>
            <dt>speedup</dt>
            <dd className="text-right text-[40px] font-bold text-measured">{(result.readableNs / result.tunedNs).toFixed(1)}x</dd>
          </dl>
        )}
        {showRecorded && (
          <div>
            <p className="mb-2 text-[24px] text-muted">{status === "error" ? "Could not run here." : "Skipped."} Recorded on our test machine:</p>
            <dl className="tabular grid grid-cols-[1fr_auto] gap-x-6 gap-y-2">
              <dt>readable</dt>
              <dd className="text-right font-bold">{readable?.medianNs.text} ns</dd>
              <dt>tuned</dt>
              <dd className="text-right font-bold">{tuned?.medianNs.text} ns</dd>
              <dt>speedup</dt>
              <dd className="text-right text-[40px] font-bold text-measured">{tuned?.speedupVsReadable}</dd>
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}
