import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = path.dirname(fileURLToPath(import.meta.url));

/** The repository root (one level up); the site imports ../src directly. */
const repoRoot = path.resolve(here, "..");

const nextConfig: NextConfig = {
  // Static HTML/JS/CSS in out/: runs from `npm run serve` with no internet,
  // and deploys to Vercel as plain static files.
  output: "export",
  images: { unoptimized: true },
  outputFileTracingRoot: repoRoot,
  poweredByHeader: false,
  devIndicators: false,
  // ../src is reached through the tsconfig path alias "@ascon/*"; Next's
  // webpack setup compiles it like the site's own TypeScript.
  // Built with webpack (`next build --webpack`): src/ uses Node-ESM-style
  // specifiers ("./permutation.js" for permutation.ts). webpack's
  // extensionAlias resolves those to the .ts files without touching src/.
  // (Turbopack in Next 16.5 does not resolve ".js" to ".ts".)
  webpack: (config: { resolve: { extensionAlias?: Record<string, string[]> } }) => {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

export default nextConfig;
