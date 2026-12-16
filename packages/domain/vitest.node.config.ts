import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "domain-node",
    environment: "node",
    include: ["src/**/*.test.ts"]
  }
});
