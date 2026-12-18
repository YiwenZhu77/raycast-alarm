import { expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { statSync } from "node:fs";
import { ensureRunnerDeployed } from "../src/backend/scheduler";
import { buildRunnerScript } from "../src/backend/runner-source";
import { getDataDir } from "../src/core/store";
import { dialogResult } from "../src/backend/runner";
import { DEFAULT_SETTINGS } from "../src/core/types";
it("deploys a runnable HUD that accepts UTF-8 and times out", () => {
  ensureRunnerDeployed(buildRunnerScript());
  const bin = join(getDataDir(), "bin");
  const iconPath = join(bin, "extension-icon.png");
  expect(statSync(iconPath).size).toBeGreaterThan(0);
  const output = execFileSync(join(bin, "alarm-alert"), [], {
    encoding: "utf8",
    timeout: 4000,
    input: JSON.stringify({
      timeText: "10:05",
      titleText: "测试 · Tea",
      badgeText: "ALARM",
      tags: ["#demo"],
      lines: [],
      snoozeMinutes: 5,
      secondSnoozeMinutes: 10,
      timeoutSeconds: 0.1,
      iconPath,
    }),
  });
  expect(JSON.parse(output)).toEqual({ action: "timeout" });
  expect(dialogResult(0, output, DEFAULT_SETTINGS)).toBeNull();
});
it("accepts only configured native actions", () => {
  for (const m of [5, 10, 99])
    expect(
      dialogResult(
        0,
        JSON.stringify({ action: "snooze", minutes: m }),
        DEFAULT_SETTINGS,
      ),
    ).toBe(m === 99 ? undefined : m);
  expect(dialogResult(0, '{"action":"dismiss"}', DEFAULT_SETTINGS)).toBe(0);
});
