"use client";

import { useState } from "react";
import { fmt2, workloads, type Workload } from "@/lib/derived";
import { Step } from "../deck/steps";
import { Button } from "../ui";

export function WorkloadCalc() {
  const w = workloads();
  const list: readonly Workload[] = [w.a128, w.a128a, w.hash];
  const [selected, setSelected] = useState(0);
  const sel = list[selected] as Workload;

  return (
    <div className="grid h-full grid-cols-[1fr_1fr] content-center gap-14">
      <div className="flex flex-col gap-7">
        <Step id="formula" className="rounded-2xl border-2 border-line bg-card px-8 py-6">
          <div className="font-mono text-[84px] font-semibold text-theory">
            W = b / (r/8)
          </div>
          <p className="mt-2 text-[30px] leading-snug text-muted">
            permutation rounds per message byte: <span className="text-fg">b</span> rounds per block,{" "}
            <span className="text-fg">r</span>-bit rate (r/8 bytes absorbed per block)
          </p>
        </Step>

        <Step id="calc" className="flex flex-col gap-7">
        <div className="flex gap-4" role="group" aria-label="Variant">
          {list.map((x, i) => (
            <Button key={x.name} variant={i === selected ? "primary" : "secondary"} aria-pressed={i === selected} onClick={() => setSelected(i)}>
              {x.name}
            </Button>
          ))}
        </div>

        <div className="rounded-2xl border-2 border-theory bg-card px-8 py-6" aria-live="polite">
          <div className="text-[28px] text-muted">{sel.name}</div>
          <div className="tabular font-mono text-[56px] font-bold">
            W = {sel.rounds} / ({sel.rateBits}/8) = <span className="text-theory">{fmt2(sel.w)}</span>
          </div>
        </div>
        </Step>
      </div>

      <div className="flex flex-col gap-7">
        <Step id="calc">
        <table className="w-full border-collapse text-[38px]">
          <thead>
            <tr className="border-b-2 border-line text-left text-[28px] text-muted">
              <th className="py-3 font-semibold">Variant</th>
              <th className="py-3 text-right font-mono font-semibold">b</th>
              <th className="py-3 text-right font-semibold"><span className="font-mono">r</span> (bits)</th>
              <th className="py-3 text-right font-mono font-semibold">W</th>
            </tr>
          </thead>
          <tbody>
            {list.map((x, i) => (
              <tr key={x.name} className={`border-b border-line ${i === selected ? "bg-elev" : ""}`}>
                <td className="py-4 font-semibold">{x.name}</td>
                <td className="tabular py-3 text-right">{x.rounds}</td>
                <td className="tabular py-3 text-right">{x.rateBits}</td>
                <td className="tabular py-3 text-right font-bold text-theory">{fmt2(x.w)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </Step>

        <Step id="ratios" className="space-y-4 rounded-2xl border-2 border-line bg-card px-8 py-7 text-[36px]">
          <div className="text-[24px] font-semibold uppercase tracking-wide text-muted">Predicted cost ratios (long messages)</div>
          <div className="tabular">
            Ascon-128 / Ascon-128a = {fmt2(w.a128.w)} / {fmt2(w.a128a.w)} = <span className="font-bold text-theory">{fmt2(w.r128over128a)}</span>
          </div>
          <div className="tabular">
            Ascon-Hash / Ascon-128 = {fmt2(w.hash.w)} / {fmt2(w.a128.w)} = <span className="font-bold text-theory">{fmt2(w.hashOver128)}</span>
          </div>
        </Step>
      </div>
    </div>
  );
}
