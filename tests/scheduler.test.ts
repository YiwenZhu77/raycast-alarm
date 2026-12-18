import { it, expect, vi, beforeEach } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildRunnerScript } from "../src/backend/runner-source";
import * as scheduler from "../src/backend/scheduler";
import {
  updateStore,
  readStopSignal,
  writeRunnerLock,
  getDataDir,
  clearRunnerLock,
} from "../src/core/store";
import { createAlarmFromFields } from "../src/core/state-machine";
const now = new Date(2026, 11, 16, 12, 0, 0);
const agents = process.env.RAYCAST_ALARM_AGENTS_DIR!;
const exec = vi.fn<(file: string, args: string[]) => string>(() => "");
const options = {
  now,
  launchAgentsDir: agents,
  exec,
  caller: "raycast" as const,
  node: process.execPath,
};
const plist = join(agents, "com.raycast-alarm.scheduler.plist");
function set(ms: number) {
  updateStore(() => [
    createAlarmFromFields({
      triggerAt: new Date(+now + ms),
      title: "x",
      tags: [],
      hour: 12,
      minute: 0,
      second: 0,
      recurrence: { kind: "none" },
    }),
  ]);
}
beforeEach(() => {
  exec.mockClear();
  clearRunnerLock();
  updateStore(() => []);
});
it("deploys valid ESM and runs an isolated no-alarm dry run", () => {
  const script = buildRunnerScript();
  expect(script).toContain("display alert");
  const file = scheduler.ensureRunnerDeployed(script);
  execFileSync(process.execPath, ["--check", file]);
  execFileSync(process.execPath, [file, "--dry-run"]);
});
it("uses absolute node and the preceding minute for distant alarms", () => {
  set(314000);
  scheduler.syncSchedule(options);
  const xml = readFileSync(plist, "utf8");
  expect(xml).toContain(process.execPath);
  expect(xml).toContain("<key>Minute</key><integer>4</integer>");
  expect(exec.mock.calls.map((c) => c[1][0])).toEqual([
    "bootout",
    "bootstrap",
    "print",
  ]);
  execFileSync("/usr/bin/plutil", ["-lint", plist]);
});
it("kickstarts near alarms, then cleans up", () => {
  set(75000);
  scheduler.syncSchedule(options);
  expect(exec.mock.calls.at(-1)?.[1][0]).toBe("kickstart");
  updateStore(() => []);
  scheduler.syncSchedule(options);
  expect(existsSync(plist)).toBe(false);
});
it("also wakes if the shifted minute has already started", () => {
  set(80000);
  scheduler.syncSchedule(options);
  expect(exec.mock.calls.at(-1)?.[1][0]).toBe("kickstart");
});
it("defers reload outside the running process", () => {
  const defer = vi.fn();
  scheduler.syncSchedule({ ...options, caller: "runner", defer });
  expect(defer).toHaveBeenCalledOnce();
  expect(exec).not.toHaveBeenCalled();
});
it("rejects unrelated process identities and directs stop to a session", () => {
  const signal = vi.fn();
  writeRunnerLock({
    pid: 42,
    sessionId: "s",
    alarmIds: ["a"],
    startedAt: now.toISOString(),
  });
  exec.mockReturnValueOnce("unrelated");
  scheduler.stopRingingAlarms(["a"], [], exec, signal);
  expect(signal).not.toHaveBeenCalled();
  expect(readStopSignal()?.sessionId).toBe("s");
  exec.mockReturnValueOnce(
    process.execPath + " " + join(getDataDir(), "bin/alarm-runner.mjs"),
  );
  scheduler.stopRingingAlarms([], ["a"], exec, signal);
  expect(signal).toHaveBeenCalledWith(42, "SIGUSR1");
});
it("tolerates unloaded service but propagates permission errors", () => {
  set(90000);
  exec.mockImplementationOnce(() => {
    throw Error("Could not find specified service");
  });
  scheduler.syncSchedule(options);
  exec.mockImplementationOnce(() => {
    throw Error("Operation not permitted");
  });
  expect(() => scheduler.syncSchedule(options)).toThrow(
    "Operation not permitted",
  );
});
it("passes an explicitly injected LaunchAgents directory through to the helper", () => {
  set(60000);
  const custom = join(agents, "special&test");
  scheduler.syncSchedule({ ...options, launchAgentsDir: custom });
  expect(
    readFileSync(join(custom, "com.raycast-alarm.scheduler.plist"), "utf8"),
  ).toContain("special&amp;test");
});
