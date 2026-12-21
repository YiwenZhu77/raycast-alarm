import { it, expect, vi, beforeEach } from "vitest";
import {
  reconcileAndCheckDue,
  triggerDueAlarms,
} from "../src/backend/ring";
import { runAppleScript } from "@raycast/utils";
import { DEFAULT_SETTINGS as settings } from "../src/core/types";
import {
  createAlarmFromFields,
  startRinging,
  dismissAlarm,
  snoozeAlarm,
} from "../src/core/state-machine";
import {
  readRunnerLock,
  writeRunnerLock,
  clearRunnerLock,
  readStore,
  updateStore,
  getDataDir,
} from "../src/core/store";
const send = vi.fn();
const alarm = (title = "茶", at = Date.now()) =>
  createAlarmFromFields({
    title,
    triggerAt: new Date(at),
    tags: [title],
    hour: 8,
    minute: 0,
    second: 0,
    recurrence: { kind: "none" },
  });
beforeEach(() => {
  send.mockClear();
  clearRunnerLock();
  updateStore(() => []);
});
it("claims due alarms once and protects an individual dismissal against a late snooze", async () => {
  const first = alarm(),
    last = alarm("Coffee"),
    future = alarm("Later", Date.now() + 60000);
  updateStore(() => [first, future, last]);
  const duplicate = vi.fn();
  await triggerDueAlarms(
    settings,
    async (json) => {
      const p = JSON.parse(json);
      expect(p).toMatchObject({
        stateFilePath: getDataDir() + "/alarms.json",
        iconPath: "/icons/extension-icon.png",
        badgeText: "2 ALARMS",
        titleText: "茶",
        targetVolume: 1,
        autoSnoozeCount: 0,
        timeoutSeconds: 45,
      });
      expect(p.items[1]).toMatchObject({
        id: last.id,
        display: { titleText: "Coffee", tags: ["#Coffee"], badgeText: "ALARM" },
      });
      expect(readRunnerLock()).toMatchObject({
        pid: process.pid,
        alarmIds: [first.id, last.id],
        sessionId: p.sessionId,
      });
      expect(readStore().alarms[0]).toMatchObject({
        status: "ringing",
        ringingSessionId: p.sessionId,
        ringingSince: expect.any(String),
      });
      updateStore((rows) =>
        rows.map((a) => (a.id === first.id ? dismissAlarm(a) : a)),
      );
      await triggerDueAlarms(settings, duplicate, { send });
      return JSON.stringify({ action: "snooze", minutes: 10 });
    },
    { assetsPath: "/icons", send },
  );
  expect(duplicate).not.toHaveBeenCalled();
  expect(readRunnerLock()).toBeNull();
  expect(readStore().alarms.map((a) => a.status)).toEqual([
    "completed",
    "scheduled",
    "snoozed",
  ]);
  expect(send).not.toHaveBeenCalled();
});
it("does not overwrite snoozes after external close", async () => {
  updateStore(() => [alarm()]);
  await triggerDueAlarms(
    settings,
    async () => {
      updateStore((rows) => rows.map((a) => snoozeAlarm(a, 5)));
      return '{"action":"external"}';
    },
    { send },
  );
  expect(readStore().alarms[0].status).toBe("snoozed");
  expect(readRunnerLock()).toBeNull();
});
it("dismisses only the original trigger and drains alarms added during the HUD", async () => {
  updateStore(() => [alarm()]);
  let shown = 0;
  await triggerDueAlarms(
    settings,
    async () => {
      if (!shown++)
        updateStore((rows) => [
          {
            ...rows[0],
            triggerToken: "replaced",
            status: "disabled",
            enabled: false,
          },
          alarm("next"),
        ]);
      return '{"action":"dismiss"}';
    },
    { send },
  );
  expect(shown).toBe(2);
  expect(readStore().alarms.map((a) => a.status)).toEqual([
    "disabled",
    "completed",
  ]);
});
it("auto-snoozes on timeout and notifies about misses in the same transaction", async () => {
  updateStore(() => [alarm(), { ...alarm("Coffee"), autoSnoozeCount: 5 }]);
  await triggerDueAlarms(settings, async () => '{"action":"timeout"}', {
    send,
  });
  expect(readStore().alarms.map((a) => a.status)).toEqual([
    "auto_snoozing",
    "missed",
  ]);
  expect(send).toHaveBeenCalledWith(
    expect.stringMatching(/Ringing again at .*1 of 5/),
    "茶",
  );
  expect(send).toHaveBeenCalledWith("Missed: 08:00", "Coffee");
});
it.each(["deadline", "dead pid"])(
  "recovers a stale session (%s) and skips alarms older than 12 hours",
  (reason) => {
    const now = Date.now(),
      start = new Date(now - (reason === "deadline" ? 130000 : 10000));
    const first = startRinging(alarm("Old", +start), "stale", start);
    writeRunnerLock({
      pid: reason === "deadline" ? process.pid : 2147483647,
      sessionId: "stale",
      startedAt: start.toISOString(),
      alarmIds: [first.id],
    });
    updateStore(() => [
      first,
      alarm("Missed", now - 43200001),
      alarm("Due", now),
    ]);
    const result = reconcileAndCheckDue(settings, new Date(now), send);
    expect(result.rows.map((a) => a.status)).toEqual([
      "auto_snoozing",
      "missed",
      "scheduled",
    ]);
    expect(result.due.map((a) => a.title)).toEqual(["Due"]);
    expect(readRunnerLock()).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  },
);
it("releases the session on HUD failure without losing alarms", async () => {
  updateStore(() => [alarm()]);
  await expect(
    triggerDueAlarms(
      settings,
      async () => {
        throw Error("HUD unavailable");
      },
      { send },
    ),
  ).rejects.toThrow("HUD unavailable");
  expect(readRunnerLock()).toBeNull();
  expect(readStore().alarms[0].status).toBe("auto_snoozing");
});
it("passes UTF-8 titles as data through runAppleScript", async () => {
  const title = '测试 · "Tea"';
  expect(
    (
      await runAppleScript("on run argv\nreturn item 1 of argv\nend run", [
        title,
      ])
    ).trim(),
  ).toBe(title);
});

it("rejects unconfigured snooze lengths and releases the failed session", async () => {
  updateStore(() => [alarm()]);
  await expect(
    triggerDueAlarms(settings, async () => '{"action":"snooze","minutes":99}', {
      send,
    }),
  ).rejects.toThrow("Invalid response");
  expect(readRunnerLock()).toBeNull();
  expect(readStore().alarms[0].status).toBe("auto_snoozing");
});

it("leaves a replacement session intact when a delayed HUD returns", async () => {
  updateStore(() => [alarm()]);
  await triggerDueAlarms(
    settings,
    async () => {
      const old = readRunnerLock()!;
      updateStore((rows) => {
        writeRunnerLock({ ...old, sessionId: "replacement" });
        return rows.map((a) => startRinging(a, "replacement", new Date()));
      });
      return '{"action":"dismiss"}';
    },
    { send },
  );
  expect(readRunnerLock()?.sessionId).toBe("replacement");
  expect(readStore().alarms[0]).toMatchObject({
    status: "ringing",
    ringingSessionId: "replacement",
  });
});

it("keeps a live runner lock when a concurrent refresh timestamp is 1 ms earlier", async () => {
  updateStore(() => [alarm()]);
  await triggerDueAlarms(
    settings,
    async () => {
      const lock = readRunnerLock()!;
      const slightlyEarlier = new Date(Date.parse(lock.startedAt) - 1);
      reconcileAndCheckDue(settings, slightlyEarlier, send);
      expect(readRunnerLock()?.sessionId).toBe(lock.sessionId);
      return '{"action":"dismiss"}';
    },
    { send },
  );
  expect(readRunnerLock()).toBeNull();
  expect(readStore().alarms[0].status).toBe("completed");
});
