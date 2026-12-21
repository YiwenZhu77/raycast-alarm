import { defineConfig } from "vitest/config";
import { resolve } from "node:path";
export default defineConfig({
  resolve: {
    alias: {
      "@raycast/api": resolve("tests/raycast.ts"),
      "swift:../swift/AlarmHUD": resolve("tests/swift.ts"),
    },
  },
  test: {
    setupFiles: ["tests/setup.ts"],
    server: { deps: { inline: ["@raycast/utils"] } },
  },
});
