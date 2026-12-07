import { configDefaults, defineConfig } from "vitest/config";

// Root test run: Vitest's defaults, except that presentation/ (the slide
// site, which has its own package.json and test run) is left out.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "presentation/**"],
  },
});
