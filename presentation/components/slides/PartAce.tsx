"use client";

import { FROM_PAPER, PRESENTERS, TALK } from "@/content/talk";
import { STATE_WORDS, ASCON_128A_V12, ASCON_128_V12 } from "@/lib/ascon";
import { site } from "@/lib/site";
import type { SlideProps } from "../deck/Deck";
import { AeadDemo } from "../widgets/AeadDemo";
import { KatCheck } from "../widgets/KatCheck";
import { PermutationViz } from "../widgets/PermutationViz";
import { Step } from "../deck/steps";
import { Bullets, Card, SlideShell } from "../ui";

const paper = site.citation.paper;

export function TitleSlide({ meta, number, total }: SlideProps) {
  const authors = site.citation.authors;
  const short = [PRESENTERS.ace.short, PRESENTERS.feranz.short];
  return (
    <SlideShell title={TALK.title} presenter={meta.presenter} number={number} total={total} hideTitle>
      <div className="flex h-full flex-col justify-between">
        <div>
          <p className="text-[32px] font-semibold uppercase tracking-[0.1em] text-accent">
            {TALK.course} &middot; {TALK.track}
          </p>
          <h2 className="mt-6 max-w-[1500px] text-[104px] font-bold leading-[1.02] tracking-tight">{TALK.title}</h2>
          <p className="mt-6 max-w-[1500px] text-[40px] leading-snug text-muted">{TALK.subtitle}</p>
        </div>
        <Step id="authors" className="grid grid-cols-2 gap-8">
          {authors.map((a, i) => (
            <Card key={a.email} className="flex items-center justify-between gap-6">
              <div>
                <div className="text-[44px] font-bold leading-tight">{a.name}</div>
                <div className="mt-1 text-[28px] text-muted">
                  {TALK.degree}, {a.affiliation}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-accent px-5 py-1 text-[26px] font-bold text-accent-ink">{short[i]}</span>
            </Card>
          ))}
        </Step>
        <Step id="citation">
          <p className="text-[26px] font-light leading-snug text-muted">
            Reproducing: {paper.authors.join(", ")}, &ldquo;{paper.title},&rdquo; <i>{paper.journal}</i> {paper.volume}({paper.issue}),{" "}
            {paper.year}. &middot; {TALK.date}
          </p>
        </Step>
      </div>
    </SlideShell>
  );
}

export function WhySlide({ meta, number, total }: SlideProps) {
  const rates = [ASCON_128_V12, ASCON_128A_V12].map((v) => v.rateBytes * 8);
  return (
    <SlideShell title="Why Ascon?" presenter={meta.presenter} number={number} total={total} source="dates: paper text; state size and rates: src/constants.ts, src/variants.ts">
      <div className="grid h-full grid-cols-[1.25fr_1fr] gap-16">
        <Bullets
          steps={["b1", "b2", "b3", "b4"]}
          items={[
            <>Authenticated encryption <b>and</b> hashing for constrained devices: sensors, RFID, IoT</>,
            <>
              One <b>{STATE_WORDS * 64}-bit</b> permutation: {STATE_WORDS} words of 64 bits, used as a sponge/duplex
            </>,
            <>
              Absorbs {rates[0]} or {rates[1]} bits per permutation call; {ASCON_128_V12.roundsB}, {ASCON_128A_V12.roundsB} or{" "}
              {ASCON_128_V12.roundsA} rounds
            </>,
            <>Bitsliced 5-bit S-box, no lookup tables: small in hardware, easy to make constant-time in C</>,
          ]}
        />
        <Step id="timeline" className="flex">
        <ol className="relative flex flex-col justify-center gap-10 border-l-4 border-accent pl-12">
          {FROM_PAPER.timeline.map((t) => (
            <li key={t.when} className="relative">
              <span aria-hidden className="absolute -left-[66px] top-3 h-8 w-8 rounded-full border-4 border-accent bg-bg" />
              <div className="text-[46px] font-bold text-accent">{t.when}</div>
              <div className="text-[32px] leading-snug">{t.what}</div>
            </li>
          ))}
        </ol>
        </Step>
      </div>
    </SlideShell>
  );
}

export function PermutationSlide({ meta, number, total }: SlideProps) {
  return (
    <SlideShell
      title="How Ascon works: the permutation"
      presenter={meta.presenter}
      number={number}
      total={total}
      source="live, using src/permutation.ts (applyRound, permute, rotr64) and src/constants.ts; test vector from scripts/selftest.ts"
    >
      <Step id="viz" className="h-full">
        <PermutationViz />
      </Step>
    </SlideShell>
  );
}

export function ReproducedSlide({ meta, number, total }: SlideProps) {
  return (
    <SlideShell title="What we reproduced" presenter={meta.presenter} number={number} total={total} source="CITATION.cff (references); README.md (Independence)">
      <div className="flex h-full flex-col gap-8">
        <Step id="paper">
        <Card className="border-accent">
          <div className="text-[24px] font-semibold uppercase tracking-wide text-accent">Target paper</div>
          <div className="mt-2 text-[40px] font-bold leading-tight">{paper.title}</div>
          <div className="mt-2 text-[30px] text-muted">
            {paper.authors.join(", ")} &middot; <i>{paper.journal}</i> {paper.volume}({paper.issue}), {paper.notes}, {paper.year} &middot; doi:
            {paper.doi}
          </div>
        </Card>
        </Step>
        <div className="grid flex-1 grid-cols-3 gap-8">
          {FROM_PAPER.researchQuestions.map((rq) => (
            <Step key={rq.id} id={rq.id.toLowerCase()} className="flex">
              <Card className="flex flex-1 flex-col gap-3">
                <div className="text-[52px] font-bold leading-none text-accent">{rq.id}</div>
                <div className="text-[30px] font-semibold leading-tight">{rq.label}</div>
                <div className="text-[30px] leading-snug text-muted">{rq.summary}</div>
              </Card>
            </Step>
          ))}
        </div>
        <Step id="independence">
          <p className="text-[30px] leading-snug">
            Written from the specification only. The designers&apos; C code (ascon-c) is used for the official KAT files and as the speed baseline, nothing else.
          </p>
        </Step>
      </div>
    </SlideShell>
  );
}

export function CorrectnessSlide({ meta, number, total }: SlideProps) {
  return (
    <SlideShell
      title="Correctness: official test vectors"
      presenter={meta.presenter}
      number={number}
      total={total}
      source={`${site.kat.sources}; KAT files: ascon-c tag v1.2.8 and commit ${site.lessons.kat.pinCommit.slice(0, 7)} (test/kat/*/SOURCE.md)`}
    >
      <Step id="kat" className="h-full">
        <KatCheck />
      </Step>
    </SlideShell>
  );
}

export function DemoSlide({ meta, number, total }: SlideProps) {
  return (
    <SlideShell
      title="Live demo: two versions of Ascon"
      presenter={meta.presenter}
      number={number}
      total={total}
      source="live, using encrypt/decrypt from src/aead.ts with ASCON_128A_V12 and ASCON_AEAD128_SP800_232 (src/variants.ts)"
    >
      <Step id="demo" className="h-full">
        <AeadDemo />
      </Step>
    </SlideShell>
  );
}

