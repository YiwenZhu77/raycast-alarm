import { expect, it } from "vitest";
import * as state from "../src/core/state-machine";
import { DEFAULT_SETTINGS as settings } from "../src/core/types";
export const now = new Date(2026, 11, 16, 8);
const alarm = (repeat = false) =>
  state.createAlarmFromFields(
    {
      hour: 8,
      minute: 0,
      second: 0,
      title: "Tea",
      tags: ["Lab", "tea", "other"],
      recurrence: { kind: repeat ? "daily" : "none" },
      triggerAt: now,
    },
    now,
  );
it("dismisses once or advances recurring", () => {
  expect(state.dismissAlarm(alarm(), now)).toMatchObject({
    enabled: false,
    status: "completed",
    nextTriggerAt: null,
  });
  expect(state.dismissAlarm(alarm(true), now).nextTriggerAt).toBe(
    new Date(2026, 11, 17, 8).toISOString(),
  );
});
it("resets, clamps and advances", () => {
  const a = { ...alarm(true), autoSnoozeCount: 5 };
  expect(state.snoozeAlarm(a, 5, now)).toMatchObject({
    autoSnoozeCount: 0,
    status: "snoozed",
    nextTriggerAt: new Date(+now + 300000).toISOString(),
  });
  expect(state.snoozeAlarm(a, 1500, now).status).toBe("scheduled");
  expect(state.skipNextOccurrence(a, now).nextTriggerAt).toBe(
    new Date(2026, 11, 17, 8).toISOString(),
  );
  expect(state.toggleAlarm(a, now).enabled).toBe(false);
});
it("never disables recurring missed, respects unlimited and regular boundary", () => {
  const a = { ...alarm(true), autoSnoozeCount: 5 };
  expect(state.autoSnoozeOrMissAlarm(a, settings, now)).toMatchObject({
    enabled: true,
    status: "scheduled",
    autoSnoozeCount: 0,
    lastMissedAt: now.toISOString(),
  });
  expect(
    state.autoSnoozeOrMissAlarm(
      { ...a, autoSnoozeMaxCount: "unlimited" },
      settings,
      now,
    ).autoSnoozeCount,
  ).toBe(6);
  expect(
    state.autoSnoozeOrMissAlarm(
      alarm(true),
      settings,
      new Date(2026, 11, 17, 7, 58),
    ).status,
  ).toBe("scheduled");
});
it("recovers abandoned ringing after grace and skips old alarms", () => {
  const a = state.startRinging(alarm(), "s", now);
  expect(
    state.reconcileAlarms([a], settings, new Date(+now + 4999), null)[0],
  ).toBe(a);
  expect(
    state.reconcileAlarms([a], settings, new Date(+now + 6000), null)[0].status,
  ).toBe("auto_snoozing");
  expect(
    state.reconcileAlarms(
      [alarm()],
      settings,
      new Date(+now + 43200001),
      null,
    )[0].status,
  ).toBe("missed");
  expect(state.findDueAlarms([alarm()], new Date(+now - 1))).toHaveLength(0);
});
it("does not resurface an abandoned session after a multi-day sleep", () => {
  const a = state.startRinging(alarm(true), "gone", now);
  const later = new Date(+now + 2 * 86400000);
  expect(state.reconcileAlarms([a], settings, later, null)[0]).toMatchObject({
    enabled: true,
    status: "scheduled",
    lastMissedAt: later.toISOString(),
    autoSnoozeCount: 0,
  });
});
it("catches today's occurrence after sleeping through yesterday", () => {
  const wake = new Date(2026, 11, 17, 8, 1);
  const [a] = state.reconcileAlarms([alarm(true)], settings, wake, null);
  expect(state.findDueAlarms([a], wake)[0]?.nextTriggerAt).toBe(
    new Date(2026, 11, 17, 8).toISOString(),
  );
});
it("preserves runtime fields on metadata-only edits", () => {
  for (const a of [
    state.startRinging(alarm(), "s", now),
    state.snoozeAlarm(alarm(), 5, now, true),
    state.skipNextOccurrence(alarm(true), now),
    state.toggleAlarm(alarm(), now),
  ]) {
    expect(
      state.updateAlarmFromForm(a, { title: "New", volume: 0.5 }, now),
    ).toEqual({ ...a, title: "New", volume: 0.5 });
  }
});
it("ends a ringing session on time change", () => {
  const a = state.startRinging({ ...alarm(), autoSnoozeCount: 2 }, "s", now);
  const edited = state.updateAlarmFromForm(a, { hour: 9 }, now);
  expect(edited).toMatchObject({
    status: "scheduled",
    ringingSessionId: null,
    autoSnoozeCount: 0,
    nextTriggerAt: new Date(2026, 11, 16, 9).toISOString(),
  });
  expect(edited.triggerToken).not.toBe(a.triggerToken);
});
it("does not reset a snooze when the form supplies a resolved clock", () => {
  const a = state.snoozeAlarm(alarm(true), 5, now, true);
  const edited = state.updateAlarmFromForm(
    a,
    {
      hour: 8,
      minute: 0,
      second: 0,
      recurrence: { kind: "daily" },
      triggerAt: new Date(2026, 11, 17, 8),
      title: "Tea!",
    },
    now,
  );
  expect(edited).toEqual({ ...a, title: "Tea!" });
});
it("preserves a one-time alarm date across toggle off and back on while still in the future", () => {
  const mon = new Date(2026, 11, 21, 7, 0, 0);
  const fri = new Date(2026, 11, 25, 8, 0, 0);
  const a = state.createAlarmFromFields(
    {
      hour: 8,
      minute: 0,
      second: 0,
      title: "Flight",
      tags: [],
      recurrence: { kind: "none" },
      triggerAt: fri,
    },
    mon,
  );
  const off = state.toggleAlarm(a, mon);
  expect(off.enabled).toBe(false);
  expect(off.nextTriggerAt).toBeNull();
  const onSameDay = state.toggleAlarm(off, new Date(2026, 11, 21, 7, 5, 0));
  expect(onSameDay.enabled).toBe(true);
  expect(onSameDay.nextTriggerAt).toBe(fri.toISOString());
  const onAfterFri = state.toggleAlarm(off, new Date(2026, 11, 25, 9, 0, 0));
  expect(onAfterFri.nextTriggerAt).toBe(
    new Date(2026, 11, 26, 8, 0, 0).toISOString(),
  );
});
it("preserves explicit date when editing a disabled one-time alarm", () => {
  const mon = new Date(2026, 11, 21, 7, 0, 0);
  const fri = new Date(2026, 11, 25, 8, 0, 0);
  const off = state.toggleAlarm(alarm(), mon);
  const edited = state.updateAlarmFromForm(
    off,
    { hour: 8, minute: 0, second: 0, triggerAt: fri, hasExplicitDate: true },
    mon,
  );
  expect(edited.enabled).toBe(false);
  expect(state.toggleAlarm(edited, mon).nextTriggerAt).toBe(fri.toISOString());
});
