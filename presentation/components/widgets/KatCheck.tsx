"use client";

import { useEffect, useRef, useState } from "react";
import { useHoldBusy } from "@/lib/busy";
import { site } from "@/lib/site";
import type { KatWorkerMessage } from "@/workers/kat.worker";
import { Button, Spinner, Verdict } from "../ui";

type Status = "idle" | "running" | "done" | "skipped" | "error";

interface FileResult {
  readonly done: number;
  readonly passed: number;
  readonly finished: boolean;
}

/** If the worker has not finished by then, fall back to the recorded result. */
const TIMEOUT_MS = 15000;

export function KatCheck() {
  const files = site.katSubset.files;
  const [status, setStatus] = useState<Status>("idle");
  const [results, setResults] = useState<FileResult[]>(() => files.map(() => ({ done: 0, passed: 0, finished: false })));
  const [summary, setSummary] = useState<{ passed: number; total: number; ms: number } | null>(null);
  const [error, setError] = useState("");
  const worker = useRef<Worker | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const subsetTotal = files.reduce((n, f) => n + f.records.length, 0);
  // Pauses the animated background while the worker runs.
  useHoldBusy(status === "running");

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    window.clearTimeout(timeout.current);
  };

  useEffect(() => stop, []);

  const run = () => {
    stop();
    setStatus("running");
    setSummary(null);
    setError("");
    setResults(files.map(() => ({ done: 0, passed: 0, finished: false })));
    const w = new Worker(new URL("../../workers/kat.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<KatWorkerMessage>) => {
      const m = e.data;
      if (m.type === "progress") {
        setResults((r) => r.map((x, i) => (i === m.fileIndex ? { ...x, done: m.done, passed: m.passed } : x)));
      } else if (m.type === "file-done") {
        setResults((r) => r.map((x, i) => (i === m.fileIndex ? { done: m.total, passed: m.passed, finished: true } : x)));
      } else if (m.type === "done") {
        setSummary({ passed: m.passed, total: m.total, ms: m.ms });
        setStatus("done");
        stop();
      } else {
        setError(m.message);
        setStatus("error");
        stop();
      }
    };
    w.onerror = (e) => {
      setError(e.message || "worker failed to start");
      setStatus("error");
      stop();
    };
    w.postMessage({ files });
    timeout.current = window.setTimeout(() => {
      stop();
      setStatus("skipped");
    }, TIMEOUT_MS);
  };

  const skip = () => {
    stop();
    setStatus("skipped");
  };

  const kat = site.kat;

  return (
    <div className="flex h-full flex-col gap-6">
      <div className="flex items-center gap-8">
        <div className="min-w-[760px] text-[46px] font-bold leading-tight" aria-live="polite">
          {status === "idle" && <span className="text-muted">{subsetTotal} official records, ready to run</span>}
          {status === "running" && <Spinner label={`Running ${subsetTotal} records in your browser…`} />}
          {status === "done" && summary !== null && (
            <Verdict ok={summary.passed === summary.total}>
              {summary.passed}/{summary.total} records passed in your browser
            </Verdict>
          )}
          {status === "skipped" && <span>Skipped: recorded result shown</span>}
          {status === "error" && <span className="text-bad">Could not run here: recorded result shown</span>}
        </div>
        <div className="ml-auto flex gap-4">
          <Button variant="primary" onClick={run} disabled={status === "running"}>
            {status === "done" ? "Run again" : "Run in your browser"}
          </Button>
          <Button onClick={skip} disabled={status !== "running" && status !== "idle"}>
            Skip
          </Button>
        </div>
      </div>

      <table className="w-full border-collapse text-[30px]">
        <thead>
          <tr className="border-b-2 border-line text-left text-[24px] uppercase tracking-wide text-muted">
            <th className="py-3 pr-6 font-semibold">Variant</th>
            <th className="py-3 pr-6 font-semibold">Specification</th>
            <th className="py-3 pr-6 text-right font-semibold">In your browser</th>
            <th className="py-3 pr-6 text-right font-semibold">Full repo run</th>
            <th className="py-3 text-right font-semibold">SHA-256 of KAT file</th>
          </tr>
        </thead>
        <tbody>
          {kat.variants.map((v, i) => {
            const r = results[i] as FileResult;
            const subset = files[i];
            const n = subset?.records.length ?? 0;
            return (
              <tr key={v.variant} className="border-b border-line">
                <td className="py-3 pr-6 font-semibold">{v.variant}</td>
                <td className="py-3 pr-6 text-muted">{v.spec}</td>
                <td className="tabular py-3 pr-6 text-right">
                  {status === "idle" || ((status === "skipped" || status === "error") && !r.finished) ? (
                    <span className="text-muted">{status === "idle" ? `${n} records` : "skipped"}</span>
                  ) : r.finished ? (
                    <Verdict ok={r.passed === r.done}>
                      {r.passed}/{r.done}
                    </Verdict>
                  ) : (
                    <span className="text-muted">
                      {r.done}/{n}
                    </span>
                  )}
                </td>
                <td className="tabular py-3 pr-6 text-right">
                  <Verdict ok={v.failed.value === 0 && v.passed.value === v.records.value}>
                    {v.passed.text}/{v.records.text}
                  </Verdict>
                </td>
                <td className="py-3 text-right text-muted">{v.shaMatch === "yes" ? "matches upstream" : v.shaMatch}</td>
              </tr>
            );
          })}
          <tr className="text-[32px] font-bold">
            <td className="py-4 pr-6">Total</td>
            <td />
            <td className="tabular py-4 pr-6 text-right">
              {summary !== null ? `${summary.passed}/${summary.total}` : <span className="font-normal text-muted">{subsetTotal} records</span>}
            </td>
            <td className="tabular py-4 pr-6 text-right">
              <Verdict ok={kat.total.failed.value === 0}>
                {Number(kat.total.passed.value).toLocaleString("en-US")}/{Number(kat.total.records.value).toLocaleString("en-US")}
              </Verdict>
            </td>
            <td className="py-4 text-right font-normal text-muted">{kat.total.failed.text} failed</td>
          </tr>
        </tbody>
      </table>

      <p className="text-[24px] leading-snug text-muted">
        Browser subset: {site.katSubset.method}. Same checks as the repo tests: encrypt = CT and decrypt = PT, or digest = MD.
        {summary !== null && ` Took ${summary.ms.toFixed(0)} ms.`}
        {error !== "" && ` (${error})`}
      </p>
    </div>
  );
}
