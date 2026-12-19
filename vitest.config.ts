import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: [
      "packages/*/test/**/*.test.ts",
      "cli/*/test/**/*.test.ts",
      "tests/security/**/*.test.ts",
    ],
  },
});
