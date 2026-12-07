"use client";

import { useMemo, useState } from "react";
import { ROTATIONS } from "@/lib/ascon";
import { buildTimeline, realP12, words, type TimelineEntry } from "@/lib/round-steps";
import { site } from "@/lib/site";
import { Button, Verdict } from "../ui";

const STEP_LABEL: Record<TimelineEntry["step"], string> = {
  input: "Input",
  constant: "Constant addition",
  sbox: "Substitution layer (S-box)",
  linear: "Linear diffusion layer",
};

function explain(entry: TimelineEntry): string {
  const c = entry.constant === undefined ? "" : `0x${entry.constant.toString(16).padStart(2, "0")}`;
  switch (entry.step) {
    case "input":
      return "The paper's self-test input: the Ascon-Hash IV in x0, zeros elsewhere.";
    case "constant":
      return `x2 ^= ${c}: one round constant, a single byte of x2.`;
    case "sbox":
      return "Each of the 64 columns (one bit from each word) goes through the 5-bit S-box, all at once (bitsliced).";
    case "linear":
      return `Each word is XORed with two rotations of itself, e.g. x0 ^= (x0 >>> ${ROTATIONS[0]?.[0]}) ^ (x0 >>> ${ROTATIONS[0]?.[1]}).`;
  }
}

/** Bits of a word, most significant first, from the [hi, lo] halves. */
function bits(state: Uint32Array, word: number): number[] {
  const hi = state[2 * word] as number;
  const lo = state[2 * word + 1] as number;
  const out: number[] = [];
  for (let i = 31; i >= 0; i--) out.push((hi >>> i) & 1);
  for (let i = 31; i >= 0; i--) out.push((lo >>> i) & 1);
  return out;
}

export function PermutationViz() {
  const { input, expected } = site.selftest;
  const timeline = useMemo(() => buildTimeline(input), [input]);
  const [pos, setPos] = useState(0);
  const entry = timeline[pos] as TimelineEntry;
  const prev = timeline[Math.max(0, pos - 1)] as TimelineEntry;
  const last = timeline.length - 1;
  const finished = pos === last;

  const roundsChecked = timeline.slice(1, pos + 1).filter((e) => e.step === "linear");
  const allRoundsMatch = roundsChecked.every((e) => e.matchesApplyRound === true);
  const finalWords = words(entry.state);
  const real = useMemo(() => realP12(input), [input]);
  const matches = finalWords.filter((w, i) => w === expected[i]).length;

  const nextRoundEnd = (): number => {
    for (let i = pos + 1; i <= last; i++) {
      if (timeline[i]?.step === "linear") return i;
    }
    return last;
  };

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex items-center gap-4">
        <Button variant="primary" onClick={() => setPos((p) => Math.min(last, p + 1))} disabled={finished}>
          Step &#9656;
        </Button>
        <Button onClick={() => setPos(nextRoundEnd())} disabled={finished}>
          1 round
        </Button>
        <Button onClick={() => setPos(last)} disabled={finished}>
          12 rounds (p&#185;&#178;)
        </Button>
        <Button variant="ghost" onClick={() => setPos(0)} disabled={pos === 0}>
          Reset
        </Button>
        <div className="ml-auto text-right" aria-live="polite">
          <div className="text-[30px] font-bold">
            {entry.round === 0 ? "Before round 1" : `Round ${entry.round} of 12`}
            <span className="text-muted"> &middot; </span>
            <span className="text-accent">{STEP_LABEL[entry.step]}</span>
          </div>
        </div>
      </div>

      <p className="min-h-[46px] text-[30px] leading-snug text-fg">{explain(entry)}</p>

      <div className="flex flex-col gap-[18px]" role="img" aria-label={`Ascon state, five 64-bit words: ${finalWords.join(", ")}`}>
        {[0, 1, 2, 3, 4].map((w) => {
          const now = bits(entry.state, w);
          const before = bits(prev.state, w);
          const hex = finalWords[w] as string;
          return (
            <div key={w} className="flex items-center gap-5">
              <div className="w-[56px] font-mono text-[30px] font-bold">x{w}</div>
              <div className="flex gap-[3px]">
                {now.map((b, i) => {
                  const changed = pos > 0 && b !== before[i];
                  return (
                    <span
                      key={i}
                      className={`block h-[54px] w-[16px] rounded-[3px] ${i === 32 ? "ml-[6px]" : ""}`}
                      style={{
                        background: changed ? (b === 1 ? "var(--bit-changed)" : "var(--bit-off)") : b === 1 ? "var(--bit-on)" : "var(--bit-off)",
                        boxShadow: changed ? "inset 0 0 0 3px var(--bit-changed)" : undefined,
                      }}
                    />
                  );
                })}
              </div>
              <div className="tabular font-mono text-[33px] tracking-wide">{hex}</div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-6 text-[22px] text-muted">
        <span className="flex items-center gap-2">
          <span className="block h-5 w-3 rounded-sm" style={{ background: "var(--bit-on)" }} /> bit = 1
        </span>
        <span className="flex items-center gap-2">
          <span className="block h-5 w-3 rounded-sm" style={{ background: "var(--bit-off)" }} /> bit = 0
        </span>
        <span className="flex items-center gap-2">
          <span className="block h-5 w-3 rounded-sm" style={{ background: "var(--bit-changed)" }} /> changed by this step
        </span>
        <span className="ml-auto">64 columns &times; 5 words = 320-bit state</span>
      </div>

      <div className="mt-auto grid grid-cols-[1fr_auto] items-end gap-6 rounded-2xl border-2 border-line bg-card px-7 py-5 text-[26px]">
        <div className="space-y-2">
          <div>
            {roundsChecked.length === 0 ? (
              <span className="text-muted">Each completed round is checked against src/permutation.ts applyRound().</span>
            ) : (
              <Verdict ok={allRoundsMatch}>
                {roundsChecked.length}/12 rounds checked: step-by-step result = src applyRound()
              </Verdict>
            )}
          </div>
          <div>
            {finished ? (
              <Verdict ok={matches === 5 && real.every((w, i) => w === expected[i])}>
                Paper self-test: {matches}/5 words match <span className="font-mono">{expected[0]}&hellip;</span>, and src permute(state, 12) agrees
              </Verdict>
            ) : (
              <span className="text-muted">
                After 12 rounds, expect x0 = <span className="font-mono text-fg">{expected[0]}</span> (Dobraunig et al. 2021)
              </span>
            )}
          </div>
        </div>
        <div className="text-[20px] text-muted">Code: ../src (unchanged)</div>
      </div>
    </div>
  );
}
