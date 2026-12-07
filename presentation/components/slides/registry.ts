import type { ComponentType } from "react";
import type { SlideProps } from "../deck/Deck";
import { CorrectnessSlide, DemoSlide, PermutationSlide, ReproducedSlide, TitleSlide, WhySlide } from "./PartAce";
import {
  ConclusionSlide,
  LessonsSlide,
  Table19Slide,
  ThanksSlide,
  TheorySlide,
  TsPerfSlide,
  WhySlowSlide,
} from "./PartFeranz";

/** Slide id (content/talk.ts) -> component. */
export const SLIDE_COMPONENTS: Readonly<Record<string, ComponentType<SlideProps>>> = {
  title: TitleSlide,
  why: WhySlide,
  permutation: PermutationSlide,
  reproduced: ReproducedSlide,
  correctness: CorrectnessSlide,
  demo: DemoSlide,
  theory: TheorySlide,
  table19: Table19Slide,
  "ts-perf": TsPerfSlide,
  "why-slow": WhySlowSlide,
  lessons: LessonsSlide,
  conclusion: ConclusionSlide,
  thanks: ThanksSlide,
};
