/**
 * THE ONE FILE TO EDIT for the talk: who presents which slide, target times,
 * speaker notes, and the few lines of wording that come from the paper text
 * rather than from a result file.
 *
 * - To swap the presenter split: change `presenter` (badge) and `section`
 *   (whose timer the slide counts towards) in SLIDES below.
 * - To rename a presenter: change PRESENTERS.
 * - Build steps: `steps` lists what appears on each press of the right arrow,
 *   in order. Reorder the entries to change the reveal order. Each id matches
 *   a <Step id="..."> in the slide component; ids not listed here are shown
 *   from the start. A step may carry a `note` for presenter mode.
 * - `calm: true` slows the animated background on data-heavy slides.
 * - Numbers in notes are read from data (site-data.json); do not type
 *   measured numbers here.
 */

import type { SiteData } from "@/lib/data-types";
import { aesEnds, fmt2, gapToC, modeShareRange, pctRange, profilePercent, ratioRow, workloads } from "@/lib/derived";

export const PRESENTERS = {
  ace: { short: "Ace", full: "Anthon Chris Ellys S. Sepacio" },
  feranz: { short: "Feranz", full: "Feranz C. Salonga" },
} as const;

export type PresenterKey = keyof typeof PRESENTERS;

/** Talk metadata. The talk title is the paper's; edit here if it changes. */
export const TALK = {
  title: "Reproducing Ascon v1.2",
  subtitle: "An independent TypeScript implementation, checked against every official test vector and benchmarked against the designers' C code",
  degree: "MSCS",
  course: "CSC766M",
  track: "Track 3: Reproduction study",
  date: "December 10, 2026",
} as const;

/**
 * Wording from the final paper (not stored in the repository).
 * Check these against the paper before the talk.
 */
export const FROM_PAPER = {
  timeline: [
    { when: "2019", what: "CAESAR competition: Ascon chosen as first choice for lightweight applications" },
    { when: "Feb 2023", what: "NIST Lightweight Cryptography: Ascon selected for standardization" },
    { when: "13 Aug 2025", what: "NIST SP 800-232 published: Ascon-AEAD128, Ascon-Hash256, XOFs" },
  ],
  /**
   * Research questions: `full` is the exact wording of the final paper (shown
   * in the speaker notes); `label` and `summary` are what the slide shows.
   */
  researchQuestions: [
    {
      id: "RQ1",
      label: "Functional Correctness",
      summary: "Does an independent TypeScript implementation reproduce the official KATs, then support NIST SP 800-232?",
      full:
        "Can an independent TypeScript implementation developed from the published specification reproduce the official known-answer test (KAT) results for Ascon-128, Ascon-128a, and Ascon-Hash, and subsequently support Ascon-AEAD128 and Ascon-Hash256 under NIST SP 800-232 through documented implementation adjustments?",
    },
    {
      id: "RQ2",
      label: "Performance Reproducibility",
      summary: "Do the relative costs in Table 19 hold on a modern x86-64 machine with the designers' C code?",
      full:
        "Can the selected software performance trends reported in Table 19 of the original study be reproduced on a modern x86-64 computing platform using the original designers' C implementation, particularly the relative computational costs of Ascon-128, Ascon-128a, and Ascon-Hash?",
    },
    {
      id: "RQ3",
      label: "Implementation and Performance Extension",
      summary: "How does TypeScript compare with optimized C and Node's native ciphers, and how much does profiling-guided tuning close the gap?",
      full:
        "How does the computational performance of an independent TypeScript implementation compare with the optimized C implementation and the native AES-128-GCM and ChaCha20-Poly1305 implementations available through Node.js, and to what extent can profiling-guided optimization reduce the observed performance gap?",
    },
  ],
} as const;

/** One build step: revealed by one press of the right arrow. */
export interface StepMeta {
  readonly id: string;
  /** Optional speaker note for this step (presenter mode). */
  readonly note?: string | ((d: SiteData) => string);
}

const step = (id: string, note?: StepMeta["note"]): StepMeta => (note === undefined ? { id } : { id, note });

const rq = (i: number): string => FROM_PAPER.researchQuestions[i]?.full ?? "";

export interface SlideMeta {
  /** Stable id (used in code); the URL uses the slide number (#/5). */
  readonly id: string;
  readonly title: string;
  /** Badge on the slide: who speaks. */
  readonly presenter: PresenterKey | "both";
  /** Whose section timer this slide counts towards. */
  readonly section: PresenterKey;
  /** Target time in seconds. */
  readonly target: number;
  /** Speaker notes: short fact bullets, not a script. */
  readonly notes: (d: SiteData) => readonly string[];
  /** Build steps in reveal order (see the header comment). */
  readonly steps: readonly StepMeta[];
  /** Calmer animated background (data-heavy slide). */
  readonly calm?: boolean;
}

const ratio = ratioRow;

const tier = (d: SiteData, i: number) => d.ts.tiers[i]?.medianNs.text ?? "?";

export const SLIDES: readonly SlideMeta[] = [
  {
    id: "title",
    title: "Title",
    presenter: "both",
    section: "ace",
    target: 15,
    steps: [step("authors", "Introduce both names"), step("citation", "The paper we reproduce")],
    notes: () => [
      "Ace: both names, CSC766M Track 3, reproduction study",
      "Feranz: hello; second half (performance)",
      "Next: why Ascon",
    ],
  },
  {
    id: "why",
    title: "Why Ascon",
    presenter: "ace",
    section: "ace",
    target: 45,
    steps: [
      step("b1"),
      step("b2", "One permutation, 5 words x 64 bits"),
      step("b3"),
      step("b4"),
      step("timeline", "CAESAR -> NIST pick -> SP 800-232"),
    ],
    notes: (d) => [
      "AEAD + hash from ONE 320-bit permutation (5 x 64-bit words)",
      "Built for constrained devices: small state, no tables, bitsliced",
      `Point at timeline: CAESAR 2019 -> NIST pick Feb 2023 -> SP 800-232 (${d.spec.sp800Date})`,
      "Next: what the permutation does",
    ],
  },
  {
    id: "permutation",
    title: "How Ascon works",
    presenter: "ace",
    section: "ace",
    target: 65,
    steps: [step("viz", "Demo: Step x3, then 12 rounds")],
    notes: (d) => [
      "Press STEP 3x: constant -> S-box -> linear layer (yellow = bits that changed)",
      "Constant: one byte into x2. S-box: 64 columns of 5 bits. Linear: each word XOR 2 rotations",
      "Press 12 ROUNDS: lands on paper self-test",
      `Expected x0 = ${d.selftest.expected[0]} (from ${d.selftest.source.split(" ")[0]})`,
      "Green check = each round equals src applyRound()",
    ],
  },
  {
    id: "reproduced",
    title: "What we reproduced",
    presenter: "ace",
    section: "ace",
    target: 40,
    steps: [
      step("paper", "Target paper: Dobraunig et al., J. Cryptology 2021"),
      step("rq1", `RQ1 (full): ${rq(0)}`),
      step("rq2", `RQ2 (full): ${rq(1)}`),
      step("rq3", `RQ3 (full): ${rq(2)}`),
      step("independence", "Spec only; ascon-c just for KATs and the C baseline"),
    ],
    notes: (d) => [
      `${d.citation.paper.journal} ${d.citation.paper.volume}(${d.citation.paper.issue}), ${d.citation.paper.year}`,
      "RQ1 functional correctness, RQ2 performance reproducibility, RQ3 implementation and performance extension",
      "Full RQ wording: shown with each RQ step below",
      "Written from the spec only; ascon-c used only for KAT files + C baseline",
    ],
  },
  {
    id: "correctness",
    title: "Correctness",
    presenter: "ace",
    section: "ace",
    target: 60,
    steps: [step("kat", "Press RUN in your browser; SKIP if it hangs")],
    notes: (d) => [
      `Press RUN: ${d.katSubset.files.length * d.katSubset.perFile} official records, real ../src code, in this browser`,
      `Full repo run: ${d.kat.total.passed.text}/${d.kat.total.records.text}, ${d.kat.total.failed.text} failed`,
      "Subset includes Count 1 and the last record of each file",
      `SP 800-232 KATs pinned to commit ${d.lessons.kat.pinCommit.slice(0, 7)}`,
      "If anything hangs: SKIP shows the recorded result",
    ],
  },
  {
    id: "demo",
    title: "Live demo",
    presenter: "ace",
    section: "ace",
    target: 60,
    steps: [step("demo", "Type a message; then Flip one bit; then Cross-version")],
    notes: () => [
      "Type a short message; same key, nonce, AD in both columns",
      "Same rate + rounds, different output: byte order, IV, padding",
      "FLIP ONE BIT -> tag rejected, decrypt() returns null",
      "CROSS-VERSION -> v1.2 ciphertext rejected by SP 800-232",
      "Hand over to Feranz",
    ],
  },
  {
    id: "theory",
    title: "Theory model",
    presenter: "feranz",
    section: "feranz",
    target: 50,
    steps: [
      step("formula", "W = b / (r/8): rounds per message byte"),
      step("calc", "Click each variant"),
      step("ratios", "Predicted ratios to test on the next slide"),
    ],
    notes: () => {
      const w = workloads();
      return [
        "W = b / (r/8): permutation rounds per message byte",
        `Click each variant: ${fmt2(w.a128.w)} / ${fmt2(w.a128a.w)} / ${fmt2(w.hash.w)}`,
        `Predicted ratios: 128/128a = ${fmt2(w.r128over128a)}, Hash/128 = ${fmt2(w.hashOver128)}`,
        "Next: does the C code agree?",
      ];
    },
  },
  {
    id: "table19",
    title: "Reproducing Table 19",
    presenter: "feranz",
    section: "feranz",
    target: 60,
    calm: true,
    steps: [
      step("r1", "128 / 128a, long messages"),
      step("r2", "Hash / 128: printed 1-decimal values vs raw cycles"),
      step("r3", "Ascon-128: 1 B vs long"),
      step("r4", "Ascon-128a: 1 B vs long"),
      step("cycles", "Absolute cycles are estimates; ratios need no conversion"),
    ],
    notes: (d) => {
      const ii = ratio(d, "(ii)");
      const i128 = ratio(d, "(i) Ascon-128:");
      const i128a = ratio(d, "(i) Ascon-128a:");
      const hash = d.ratios.precision[1];
      return [
        "Ratios cancel the clock: paper (i5-6300U) vs our C opt64",
        `128/128a long: paper ${ii.paper.text}, ours ${ii.cOpt64.text}`,
        `Hash/128 long: paper ~2, ours ${hash?.unrounded.text ?? "?"} (printed values give ${hash?.printed.text ?? "?"})`,
        `1 B / long: ${i128.paper.text} vs ${i128.cOpt64.text} (128), ${i128a.paper.text} vs ${i128a.cOpt64.text} (128a)`,
        `Absolute cycles = estimates: TSC x ${d.table19.coreGhz.text}/${d.table19.tscGhz.text} GHz = x${d.table19.coreFactor.text}`,
      ];
    },
  },
  {
    id: "ts-perf",
    title: "TypeScript performance",
    presenter: "feranz",
    section: "feranz",
    target: 60,
    calm: true,
    steps: [
      step("tiers", "BigInt -> readable -> tuned"),
      step("speedups"),
      step("gap", "Gap to C on long messages"),
      step("live", "Press RUN: the background pauses while it measures"),
    ],
    notes: (d) => {
      const g = gapToC(d);
      return [
        `p^12: BigInt ${tier(d, 0)} -> readable ${tier(d, 1)} -> tuned ${tier(d, 2)} ns (${d.ts.tiers[2]?.speedupVsReadable ?? "?"} vs readable)`,
        "Press RUN: audience's browser, not our test machine",
        `Gap to C opt64, long msgs: readable up to ${g.readableMax.text} -> tuned ${g.tunedMin.text}-${g.tunedMax.text}`,
        "Next: why the readable one was slow",
      ];
    },
  },
  {
    id: "why-slow",
    title: "Why it was slow",
    presenter: "feranz",
    section: "feranz",
    target: 40,
    calm: true,
    steps: [
      step("profile", "linearLayer dominates the readable profile"),
      step("alloc", "Allocation was NOT the cause"),
      step("cause", "Frozen-array destructuring"),
      step("mode", "After tuning, the mode layer dominates"),
      step("aes", "AES-GCM: API overhead, not an algorithm win"),
    ],
    notes: (d) => {
      const m = modeShareRange(d);
      const a = aesEnds(d);
      return [
        `Surprise: allocation was NOT it (${d.perf.bytesPerCallReadable.text} B/call, GC ${profilePercent(d, "(garbage").text} %)`,
        `linearLayer ${profilePercent(d, "linearLayer").text} %: destructuring frozen arrays, ${d.perf.frozenRatio.text} slower`,
        `After tuning, mode layer = ${pctRange(m.min.text, m.max.text)} of encrypt time`,
        `AES-GCM: Ascon ${a.small.ratio.text} at ${a.small.size.text} B (setup cost), ${a.large.ratio.text} at ${a.large.size.text} B (AES-NI) = API overhead, not algorithm`,
      ];
    },
  },
  {
    id: "lessons",
    title: "Reproducibility lessons",
    presenter: "feranz",
    section: "feranz",
    target: 40,
    steps: [step("energy"), step("hybrid"), step("rounding"), step("drift"), step("crlf")],
    notes: (d) => {
      const hash = d.ratios.precision[1];
      return [
        `Energy Saver: ${d.lessons.energySaver.ratio.text} slower readable p^12`,
        `Hybrid cores: ${d.lessons.hybrid.gapRatio.text} fast vs slow core`,
        `Rounding: 1-decimal output moved a ratio ${hash?.unrounded.text ?? "?"} -> ${hash?.printed.text ?? "?"}`,
        "KAT drift: pin a commit, not a tag; CRLF would break checksums",
      ];
    },
  },
  {
    id: "conclusion",
    title: "Limitations and conclusion",
    presenter: "feranz",
    section: "feranz",
    target: 40,
    steps: [
      step("limits", "Not constant-time; one machine; estimated core cycles"),
      step("a1"),
      step("a2"),
      step("a3", "Then: thank you, Q&A"),
    ],
    notes: (d) => {
      const g = gapToC(d);
      return [
        "Limits: not constant-time, one laptop, estimated core cycles",
        `RQ1 ${d.kat.total.passed.text}/${d.kat.total.records.text} / RQ2 ratios match / RQ3 ${g.tunedMin.text}-${g.tunedMax.text} of C after tuning`,
        "Thank you -> Q&A",
      ];
    },
  },
  {
    id: "thanks",
    title: "Thank you",
    presenter: "both",
    section: "feranz",
    target: 15,
    steps: [step("contact", "QR code: repo, data and paper tables")],
    notes: (d) => [`QR = ${d.repo.url}`, "Both: take questions", "Backup: any slide via number keys + Enter"],
  },
];

export const TOTAL_TARGET = SLIDES.reduce((s, x) => s + x.target, 0);
