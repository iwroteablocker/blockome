import { defineConfig } from "vitest/config";

/** Firefox ring: each spec launches its own headless Firefox, so files run one at a time. */
export default defineConfig({
  test: {
    include: ["e2e/**/*.spec.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // The default second is too short for a page load while other work shares the machine.
    expect: { poll: { timeout: 10_000 } },
  },
});
