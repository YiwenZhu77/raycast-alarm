import { it, expect, vi } from "vitest";
import * as runner from "../src/backend/runner";
import { DEFAULT_SETTINGS as settings } from "../src/core/types";
import { createAlarmFromFields } from "../src/core/state-machine";
import { updateStore, readStore, readRunnerLock } from "../src/core/store";
import { formatAlertPayload } from "../src/core/formatters";
it("ramps and escalates", () => {
  expect([0, 1, 2, 3].map((i) => runner.volumeAt(1, i, 0))).toEqual([
    0.75, 0.9, 1, 1,
  ]);
  expect(runner.volumeAt(1, 0, 1)).toBe(1);
});
it("defaults Return to snooze, Escape to dismiss", () => {
  const script = runner.alertScript(settings);
  expect(script).toContain('default button "Snooze 5 min"');
  expect(script).toContain('cancel button "Dismiss"');
  expect(script).toContain("giving up after 45");
  expect(script).not.toContain("with icon");
  expect(script).not.toContain("system attribute");
  expect(script).toContain("on run argv");
});
it("waits through wall-clock drift", async () => {
  let time = 100;
  await runner.waitUntil(
    210,
    () => time,
    async (ms) => {
      time += Math.max(1, ms - 10);
    },
  );
  expect(time).toBe(210);
});
it("claims once, batches, and cannot overwrite individual dismissals", async () => {
  const now = new Date();
  const alarm = () =>
    createAlarmFromFields({
      title: "Tea",
      tags: [],
      triggerAt: now,
      hour: 8,
      minute: 0,
      second: 0,
      recurrence: { kind: "none" },
    });
  const a = alarm(),
    b = alarm();
  updateStore(() => [a, b]);
  const ring = vi.fn(async () => {
    expect(readRunnerLock()?.alarmIds).toEqual([a.id, b.id]);
    expect(formatAlertPayload(readStore().alarms, settings).title).toBe(
      "2 alarms",
    );
    updateStore((rows) => rows.filter((x) => x.id !== a.id));
    return 5;
  });
  await runner.runSession(ring, vi.fn());
  expect(ring).toHaveBeenCalledOnce();
  expect(readStore().alarms.map((x) => x.status)).toEqual(["snoozed"]);
  expect(readRunnerLock()).toBeNull();
});
it("compiles the native AppleScript without displaying it", async () => {
  const { execFileSync } = await import("node:child_process");
  execFileSync("/usr/bin/osacompile", [
    "-o",
    process.env.RAYCAST_ALARM_DATA_DIR + "/dialog.scpt",
    "-e",
    runner.alertScript(settings),
  ]);
});
function due() {
  return createAlarmFromFields({
    title: "Tea",
    tags: [],
    triggerAt: new Date(),
    hour: 8,
    minute: 0,
    second: 0,
    recurrence: { kind: "none" },
  });
}
it("drains countdowns added while ringing before reload", async () => {
  updateStore(() => [due()]);
  const play = vi.fn(async () => {
    if (play.mock.calls.length === 1) updateStore((rows) => [...rows, due()]);
    return 0;
  });
  await runner.runSession(play, vi.fn());
  expect(play).toHaveBeenCalledTimes(2);
  expect(readStore().alarms.every((a) => a.status === "completed")).toBe(true);
});
it.each([5, "unlimited"] as const)(
  "notifies with title and limit %s",
  (max) => {
    const a = due(),
      send = vi.fn();
    runner.notifyChanges(
      [a],
      [
        {
          ...a,
          status: "auto_snoozing",
          autoSnoozeCount: 2,
          autoSnoozeMaxCount: max,
          triggerToken: "new",
          nextTriggerAt: new Date(2026, 11, 17, 7, 35).toISOString(),
        },
      ],
      settings,
      send,
    );
    expect(send).toHaveBeenCalledWith(
      "Ringing again at 07:35 · " + (max === 5 ? "2 of 5" : "2"),
      "Tea",
    );
  },
);
it("ignores stdout from a failed dialog", () =>
  expect(runner.dialogResult(1, "Dismiss", settings)).toBeUndefined());
it("polls dismissals despite an unrelated signal", async () => {
  const { writeStopSignal } = await import("../src/core/store");
  writeStopSignal({
    sessionId: "old",
    dismissIds: [],
    snoozeIds: [],
    requestedAt: new Date().toISOString(),
  });
  updateStore(() => []);
  expect(runner.sessionAction("current")).toBe("stop");
});
it("refreshes an open dialog when a second alarm becomes due", async () => {
  updateStore(() => [due()]);
  const batches: number[] = [];
  await runner.runSession(async (rows) => {
    batches.push(rows.length);
    if (batches.length === 1) {
      updateStore((all) => [...all, due()]);
      expect(runner.sessionAction(rows[0].ringingSessionId!)).toBe("refresh");
      return "refresh";
    }
    return 0;
  }, vi.fn());
  expect(batches).toEqual([1, 2]);
  expect(readRunnerLock()).toBeNull();
});
it("passes unicode to osascript without interpolating it", async () => {
  const { execFileSync } = await import("node:child_process");
  const title = '测试 · "Tea"';
  expect(
    execFileSync(
      "/usr/bin/osascript",
      runner.scriptArgs("on run argv\nreturn item 1 of argv\nend run", title),
      { encoding: "utf8" },
    ).trim(),
  ).toBe(title);
});
