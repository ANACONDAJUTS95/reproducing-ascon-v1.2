"use client";

import { Deck } from "@/components/deck/Deck";
import { SLIDE_COMPONENTS } from "@/components/slides/registry";

export default function Page() {
  return <Deck components={SLIDE_COMPONENTS} />;
}
