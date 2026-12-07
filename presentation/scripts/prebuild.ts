/**
 * Prebuild: regenerates presentation/data/site-data.json and
 * presentation/public/figures/*.png from the repository's result files.
 * Runs before every dev, build, typecheck and test run (npm pre-scripts).
 *
 * Reads only. Writes only inside presentation/data and presentation/public/figures
 * (both gitignored), plus content/history-snapshot.json when called with
 * --write-history-snapshot.
 */

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  FIGURES,
  HISTORY_SNAPSHOT,
  PRESENTATION_ROOT,
  REPO_ROOT,
  buildSiteData,
  readEnergySaverHistory,
} from "./extract";

async function main(): Promise<void> {
  if (process.argv.includes("--write-history-snapshot")) {
    // Drop the old snapshot (so it is not compared), then store git's values.
    rmSync(HISTORY_SNAPSHOT, { force: true });
    const { snapshot, via } = readEnergySaverHistory();
    if (via !== "git") {
      throw new Error("git history is not available here; cannot write the snapshot");
    }
    writeFileSync(HISTORY_SNAPSHOT, JSON.stringify(snapshot, null, 2) + "\n");
    console.log(`wrote ${path.relative(PRESENTATION_ROOT, HISTORY_SNAPSHOT)}`);
    return;
  }

  const data = await buildSiteData();
  const dataDir = path.join(PRESENTATION_ROOT, "data");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(path.join(dataDir, "site-data.json"), JSON.stringify(data, null, 2) + "\n");

  const figDir = path.join(PRESENTATION_ROOT, "public", "figures");
  mkdirSync(figDir, { recursive: true });
  for (const name of FIGURES) {
    copyFileSync(path.join(REPO_ROOT, "paper", "figures", `${name}.png`), path.join(figDir, `${name}.png`));
  }

  const subset = data.katSubset.files.reduce((n, f) => n + f.records.length, 0);
  console.log(
    `presentation data: ${data.kat.total.records.text} KAT records (repo), ${subset} in the browser subset, ` +
      `${FIGURES.length} figures, Energy Saver history via ${data.lessons.energySaver.via}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
