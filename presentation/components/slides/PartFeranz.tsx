"use client";

import { useState } from "react";
import { FROM_PAPER, TALK } from "@/content/talk";
import { aesEnds, gapToC, modeShareRange, pctRange, profilePercent, ratioRow, workloads, fmt2 } from "@/lib/derived";
import { site } from "@/lib/site";
import type { SlideProps } from "../deck/Deck";
import { HBars, PairBars } from "../widgets/Charts";
import { MiniBench } from "../widgets/MiniBench";
import { WorkloadCalc } from "../widgets/WorkloadCalc";
import { Step } from "../deck/steps";
import { Bullets, Button, Card, PaperFigure, SlideShell } from "../ui";

const PAPER_LABEL = "Dobraunig et al. 2021, Table 19";

export function TheorySlide({ meta, number, total }: SlideProps) {
  return (
    <SlideShell title="A simple theory model" presenter={meta.presenter} number={number} total={total} source="parameter sets in src/variants.ts (rate, rounds); computed live">
      <WorkloadCalc />
    </SlideShell>
  );
}

function table19Long(algorithm: string, sourcePrefix: string): string {
  const row = site.table19.rows.find((r) => r.algorithm === algorithm && r.source.startsWith(sourcePrefix));
  return row?.values.at(-1)?.text ?? "?";
}

export function Table19Slide({ meta, number, total }: SlideProps) {
  const [figure, setFigure] = useState(false);
  const w = workloads();
  const ii = ratioRow(site, "(ii)");
  const iii = ratioRow(site, "(iii)");
  const i128 = ratioRow(site, "(i) Ascon-128:");
  const i128a = ratioRow(site, "(i) Ascon-128a:");
  const hashPrecision = site.ratios.precision[1];
  const t = site.table19;

  return (
    <SlideShell
      title="Reproducing Table 19: ratios"
      presenter={meta.presenter}
      number={number}
      total={total}
      source={`paper values: ${PAPER_LABEL} (as stored in ${t.source}); measured: ${site.ratios.source}`}
    >
      <div className="flex h-full flex-col gap-6">
        <div className="flex items-center gap-6 text-[26px]">
          <span className="flex items-center gap-2"><span className="h-5 w-8 rounded bg-paper" /> Paper ({t.paperCpu})</span>
          <span className="flex items-center gap-2"><span className="h-5 w-8 rounded bg-measured" /> Ours: ascon-c opt64 on our laptop</span>
          <span className="flex items-center gap-2"><span className="h-5 w-8 rounded bg-theory" /> Theory W</span>
          <Button className="ml-auto" onClick={() => setFigure((f) => !f)} aria-pressed={figure}>
            {figure ? "Show bars" : "Paper figure F1"}
          </Button>
        </div>
        {figure ? (
          <PaperFigure name="ratios" alt="Figure F1: ratios of cycles per byte, paper vs measured" caption="paper/figures/ratios.png (Figure F1 of our paper)" height={460} />
        ) : (
          <PairBars
            steps={["r1", "r2", "r3", "r4"]}
            rows={[
              {
                label: "Ascon-128 / Ascon-128a, long messages",
                paper: ii.paper,
                measured: ii.cOpt64,
                theory: { value: w.r128over128a, text: fmt2(w.r128over128a) },
              },
              {
                label: "Ascon-Hash / Ascon-128, long messages",
                paper: { ...iii.paper, text: "~2" },
                measured: {
                  value: hashPrecision?.unrounded.value ?? iii.cOpt64.value,
                  text: (
                    <>
                      {hashPrecision?.unrounded.text} <span className="text-[22px] font-semibold text-muted">(printed: {iii.cOpt64.text})</span>
                    </>
                  ),
                },
                theory: { value: w.hashOver128, text: fmt2(w.hashOver128) },
              },
              { label: "Ascon-128: 1-byte cost / long cost", paper: i128.paper, measured: i128.cOpt64 },
              { label: "Ascon-128a: 1-byte cost / long cost", paper: i128a.paper, measured: i128a.cOpt64 },
            ]}
          />
        )}
        <Step id="cycles" className="mt-auto">
        <Card className="py-5 text-[28px] leading-snug">
          <b>Absolute cycles are estimates.</b> Ascon-128, long messages: paper {table19Long("Ascon-128", "Paper")} cycles/B ({t.paperCpu}); ours{" "}
          {table19Long("Ascon-128", "C opt64, TSC")} TSC cycles/B &rarr; &asymp;{table19Long("Ascon-128", "C opt64, est. core")} core cycles/B, using TSC &times;{" "}
          {t.coreGhz.text} / {t.tscGhz.text} GHz = &times;{t.coreFactor.text}. Ratios do not need this conversion.
        </Card>
        </Step>
      </div>
    </SlideShell>
  );
}

export function TsPerfSlide({ meta, number, total }: SlideProps) {
  const tiers = site.ts.tiers;
  const g = gapToC(site);
  const colors = ["var(--paper)", "var(--muted)", "var(--measured)"];
  return (
    <SlideShell
      title="TypeScript performance"
      presenter={meta.presenter}
      number={number}
      total={total}
      source={`${site.ts.tieredSource}; ${site.ts.slowdownSource}; live panel: your browser`}
    >
      <div className="grid h-full grid-cols-[1.35fr_1fr] gap-10">
        <div className="flex flex-col gap-9">
          <Step id="tiers" className="flex flex-col gap-9">
          <div className="text-[32px] font-semibold text-muted">p&#185;&#178; permutation, median time per call (our test machine)</div>
          <HBars
            labelWidth={400}
            valueWidth={200}
            barHeight={64}
            fontSize={33}
            rows={tiers.map((t, i) => ({
              label: t.implementation,
              value: t.medianNs.value,
              text: `${t.medianNs.text} ns`,
              color: colors[i],
            }))}
          />
          </Step>
          <Step id="speedups" className="flex gap-6 text-[34px]">
            <Card className="flex-1 py-5">
              <div className="text-[28px] text-muted">tuned vs readable</div>
              <div className="text-[72px] font-bold leading-tight text-measured">{tiers[2]?.speedupVsReadable}</div>
            </Card>
            <Card className="flex-1 py-5">
              <div className="text-[28px] text-muted">tuned vs BigInt</div>
              <div className="text-[72px] font-bold leading-tight text-measured">{tiers[2]?.speedupVsBigInt}</div>
            </Card>
          </Step>
          <Step id="gap" className="mt-auto">
          <Card className="py-5 text-[34px] leading-snug">
            <div className="text-[24px] font-semibold uppercase tracking-wide text-muted">Gap to C (ascon-c opt64), long messages</div>
            readable TypeScript: up to <b>{g.readableMax.text}</b> slower &rarr; tuned:{" "}
            <b className="text-measured">
              {g.tunedMin.text} to {g.tunedMax.text}
            </b>
          </Card>
          </Step>
        </div>
        <Step id="live" className="h-full">
          <MiniBench />
        </Step>
      </div>
    </SlideShell>
  );
}

export function WhySlowSlide({ meta, number, total }: SlideProps) {
  const [figure, setFigure] = useState(false);
  const perf = site.perf;
  const m = modeShareRange(site);
  const a = aesEnds(site);
  const profile = ["linearLayer", "constantsForRounds", "(garbage", "applyRound"].map((p) => {
    const row = perf.readableProfile.find((r) => r.fn.startsWith(p));
    return { label: (row?.fn ?? p).replace(/ \(.*\)$/, ""), percent: profilePercent(site, p) };
  });
  return (
    <SlideShell
      title="Why was it slow? Profiling surprises"
      presenter={meta.presenter}
      number={number}
      total={total}
      source={`${perf.source}; ${site.modeShare.source}; ${site.aes.source}`}
    >
      <div className="flex h-full flex-col gap-6">
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-10">
          <div className="flex flex-col gap-5">
            <Step id="profile" className="flex flex-col gap-5">
            <div className="text-[30px] font-bold">Readable p&#185;&#178;: CPU profile (self time)</div>
            <HBars
              labelWidth={330}
              valueWidth={130}
              barHeight={34}
              fontSize={27}
              rows={profile.map((p, i) => ({
                label: <span className="font-mono">{p.label}</span>,
                value: p.percent.value,
                text: `${p.percent.text} %`,
                color: i === 0 ? "var(--bad)" : "var(--muted)",
              }))}
            />
            </Step>
            <Bullets
              steps={["alloc", "cause"]}
              className="!text-[28px] !space-y-3"
              items={[
                <>
                  Expected: allocation. Measured: only <b>{perf.bytesPerCallReadable.text} bytes/call</b>, GC {profilePercent(site, "(garbage").text} %
                </>,
                <>
                  Real cause: destructuring rotation pairs from <b>frozen arrays</b>: {perf.frozenNs.text} vs {perf.plainNs.text} ns ={" "}
                  <b className="text-bad">{perf.frozenRatio.text}</b>
                </>,
              ]}
            />
          </div>
          <Step id="mode" className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <div className="text-[30px] font-bold">Tuned: time spent in the mode layer</div>
              <Button onClick={() => setFigure((f) => !f)} aria-pressed={figure} className="!px-5 !py-2 !text-[24px]">
                {figure ? "Bars" : "Paper fig. F5"}
              </Button>
            </div>
            {figure ? (
              <PaperFigure name="mode-share" alt="Figure F5: mode-layer share of Ascon-128a encryption time" caption="paper/figures/mode-share.png" height={430} />
            ) : (
              <>
                <HBars
                  labelWidth={130}
                  valueWidth={130}
                  barHeight={24}
                  fontSize={23}
                  rows={site.modeShare.rows.map((r) => ({
                    label: `${r.size.text} B`,
                    value: r.shareTuned.value,
                    text: r.shareTuned.text,
                    color: "var(--measured)",
                  }))}
                />
                <div className="text-[26px]">
                  Ascon-128a encrypt: mode layer = <b>{pctRange(m.min.text, m.max.text)}</b> of the time
                </div>
              </>
            )}
          </Step>
        </div>
        <Step id="aes">
        <Card className="py-4 text-[27px] leading-snug">
          <b>vs Node AES-128-GCM</b> (native OpenSSL, AES-NI): tuned Ascon-AEAD128 takes {a.small.ratio.text} the time at {a.small.size.text} B but{" "}
          {a.large.ratio.text} at {a.large.size.text} B. Short messages are dominated by createCipheriv setup:{" "}
          <b>an API-overhead effect, not an algorithm win.</b>
        </Card>
        </Step>
      </div>
    </SlideShell>
  );
}

export function LessonsSlide({ meta, number, total }: SlideProps) {
  const l = site.lessons;
  const hash = site.ratios.precision[1];
  const cards = [
    {
      id: "energy",
      big: l.energySaver.ratio.text,
      title: "Windows Energy Saver",
      text: (
        <>
          Readable p&#185;&#178; {l.energySaver.beforeNs.text} ns &rarr; {l.energySaver.afterNs.text} ns after switching it off (commit{" "}
          {l.energySaver.afterRef.slice(0, 7)}).
        </>
      ),
    },
    {
      id: "hybrid",
      big: l.hybrid.gapRatio.text,
      title: "Hybrid cores (Zen 5 / 5c)",
      text: (
        <>
          Fast vs slow cores: {l.hybrid.fastRangeNs} vs {l.hybrid.slowRangeNs} ns per p&#185;&#178;. Probe first, then pin to a fast core.
        </>
      ),
    },
    {
      id: "rounding",
      big: `${hash?.printed.text} vs ${hash?.unrounded.text}`,
      title: "Rounding in the tool output",
      text: <>getcycles prints 1 decimal; the Hash/128 ratio is {hash?.printed.text} from printed values, {hash?.unrounded.text} from raw cycles.</>,
    },
    {
      id: "drift",
      big: l.kat.pinCommit.slice(0, 7),
      title: "KAT version drift",
      text: <>SP 800-232 test vectors: {l.kat.pinReason}, so we pin a commit, not a tag.</>,
    },
    {
      id: "crlf",
      big: "-text",
      title: "CRLF breaks checksums",
      text: (
        <>
          <span className="font-mono">{l.kat.gitattributesLine}</span> in .gitattributes: {l.kat.crBytesNote}, SHA-256 still matches.
        </>
      ),
    },
  ];
  return (
    <SlideShell
      title="Reproducibility lessons"
      presenter={meta.presenter}
      number={number}
      total={total}
      source={`git history of reports/milestone-4.md (${l.energySaver.beforeRef.slice(0, 7)} vs ${l.energySaver.afterRef.slice(0, 7)}); ${l.hybrid.source}; paper/tables/t2b-c-precision.md; test/kat/sp800-232/SOURCE.md; reports/milestone-5.md`}
    >
      <div className="grid h-full grid-cols-6 grid-rows-2 gap-7">
        {cards.map((c, i) => (
          <Step key={c.id} id={c.id} className={`flex ${i < 3 ? "col-span-2" : "col-span-3"}`}>
            <Card className="flex flex-1 flex-col gap-3">
              <div className="tabular text-[64px] font-bold leading-none text-accent">{c.big}</div>
              <div className="text-[36px] font-semibold leading-tight">{c.title}</div>
              <div className="text-[31px] leading-snug text-muted">{c.text}</div>
            </Card>
          </Step>
        ))}
      </div>
    </SlideShell>
  );
}

export function ConclusionSlide({ meta, number, total }: SlideProps) {
  const g = gapToC(site);
  const ii = ratioRow(site, "(ii)");
  const i128 = ratioRow(site, "(i) Ascon-128:");
  const hash = site.ratios.precision[1];
  const cpu = site.environment.rows.find((r) => r.item === "CPU")?.value.split(" w/")[0] ?? "one laptop";
  const answers = [
    <>
      <b>Yes.</b> {Number(site.kat.total.passed.value).toLocaleString("en-US")}/{Number(site.kat.total.records.value).toLocaleString("en-US")} official KATs pass,
      v1.2 and SP 800-232.
    </>,
    <>
      <b>Yes, as ratios.</b> {ii.cOpt64.text} vs {ii.paper.text}, {hash?.unrounded.text} vs ~2, {i128.cOpt64.text} vs {i128.paper.text} (C opt64 vs paper).
    </>,
    <>
      <b>Correct but slower.</b> Tuned TypeScript is {g.tunedMin.text} to {g.tunedMax.text} slower than C on long messages; the mode layer now dominates short ones.
    </>,
  ];
  return (
    <SlideShell title="Limitations and conclusion" presenter={meta.presenter} number={number} total={total} source="paper/tables/t1, t3, t2b, t4, t5; reports/milestone-4.md">
      <div className="grid h-full grid-cols-[0.8fr_1.2fr] items-center gap-12">
        <Step id="limits">
          <div className="mb-5 text-[30px] font-semibold uppercase tracking-wide text-muted">Limitations</div>
          <Bullets
            className="!text-[40px] !space-y-7"
            items={[
              <>Not constant-time: JavaScript cannot guarantee it; research code only</>,
              <>One machine ({cpu}), C inside WSL2</>,
              <>Core cycles are estimates (TSC &times;{site.table19.coreFactor.text})</>,
            ]}
          />
        </Step>
        <div className="flex flex-col gap-7">
          {FROM_PAPER.researchQuestions.map((rq, i) => (
            <Step key={rq.id} id={`a${i + 1}`}>
              <Card className="flex gap-7 py-7">
                <div className="text-[52px] font-bold leading-tight text-accent">{rq.id}</div>
                <div className="text-[37px] leading-snug">{answers[i]}</div>
              </Card>
            </Step>
          ))}
        </div>
      </div>
    </SlideShell>
  );
}

export function ThanksSlide({ meta, number, total }: SlideProps) {
  return (
    <SlideShell title="Thank you" hideTitle presenter={meta.presenter} number={number} total={total} source="QR code generated at build time from the repository URL in package.json">
      <div className="grid h-full grid-cols-[1fr_460px] items-center gap-16">
        <div>
          <h2 className="text-[120px] font-bold leading-none">Thank you</h2>
          <p className="mt-4 text-[56px] font-bold text-accent">Questions?</p>
          <Step id="contact">
          <p className="mt-10 break-all font-mono text-[34px]">{site.repo.url.replace(/^https:\/\//, "")}</p>
          <div className="mt-10 space-y-2 text-[34px]">
            {site.citation.authors.map((a) => (
              <div key={a.email}>
                <b>{a.name}</b> <span className="text-muted">&middot; {a.email}</span>
              </div>
            ))}
            <div className="text-[28px] text-muted">
              {TALK.degree}, {site.citation.authors[0]?.affiliation} &middot; {TALK.course}
            </div>
          </div>
          </Step>
        </div>
        <Step id="contact">
        <figure className="flex flex-col items-center gap-3">
          <div className="qr h-[440px] w-[440px] rounded-2xl bg-white p-4" role="img" aria-label={`QR code for ${site.repo.url}`} dangerouslySetInnerHTML={{ __html: site.repo.qrSvg }} />
          <figcaption className="text-[22px] font-light text-muted">Scan for the code, data and paper tables</figcaption>
        </figure>
        </Step>
      </div>
    </SlideShell>
  );
}
