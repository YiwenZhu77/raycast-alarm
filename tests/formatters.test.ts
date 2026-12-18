import { it, expect } from "vitest";
import * as f from "../src/core/formatters";
import { createAlarmFromFields } from "../src/core/state-machine";
const now = new Date(2026, 11, 16, 12);
const alarm = () =>
  createAlarmFromFields(
    {
      title: "abcdefghijklmnop",
      tags: ["Lab", "tea", "other"],
      hour: 14,
      minute: 30,
      second: 0,
      recurrence: { kind: "none" },
      triggerAt: new Date(2026, 11, 16, 14, 30),
    },
    now,
  );
it("formats menu and countdown boundaries", () => {
  expect(f.formatMenuBarTitle(undefined, "smart", now)).toBeUndefined();
  const a = alarm();
  expect(f.formatMenuBarTitle(a, "smart", now)).toBe("14:30");
  expect(
    f.formatMenuBarTitle(a, "smart", new Date(2026, 11, 16, 13, 48, 1)),
  ).toBe("42m");
  expect(
    f.formatMenuBarTitle(a, "smart", new Date(2026, 11, 16, 14, 29, 1)),
  ).toBe("<1m");
  expect(f.formatMenuBarTitle({ ...a, status: "ringing" }, "smart", now)).toBe(
    "abcdefghijk…",
  );
  expect(f.formatRowAccessories(a, now).tag).toBe("#Lab +2");
  expect(f.formatCountdown(new Date(a.nextTriggerAt!), now)).toBe("in 2h 30m");
});
it("filters, groups and respects explicit creation", () => {
  const a = alarm();
  expect(f.partitionAlarmsForList([a], now)[0].title).toBeUndefined();
  expect(
    f.partitionAlarmsForList(
      [
        {
          ...a,
          status: "completed",
          enabled: false,
          completedAt: new Date(+now - 86400001).toISOString(),
        },
      ],
      now,
    ),
  ).toHaveLength(0);
  expect(f.listIntent([a], "14:30", now).createFirst).toBe(false);
  expect(f.listIntent([a], "@14:30", now).createFirst).toBe(true);
  expect(f.listIntent([a], "15:30", now).createFirst).toBe(true);
});
it("keeps equivalent clock searches ahead of create and ignores hidden completions", () => {
  const a = alarm();
  expect(f.listIntent([a], "2:30pm", now).createFirst).toBe(false);
  expect(
    f.listIntent(
      [
        {
          ...a,
          status: "completed",
          completedAt: new Date(+now - 90000000).toISOString(),
        },
      ],
      "14:30",
      now,
    ).createFirst,
  ).toBe(true);
});
import { DEFAULT_SETTINGS as settings } from "../src/core/types";
it.each([5, "unlimited"] as const)("formats reminder limit %s", (max) => {
  const a = {
    ...alarm(),
    status: "auto_snoozing" as const,
    autoSnoozeCount: 2,
    autoSnoozeMaxCount: max,
  };
  expect(f.formatRowAccessories(a, now).status).toBe(
    "Auto " + (max === 5 ? "2/5" : "2") + " · 14:30",
  );
  expect(f.formatAlertPayload([a], settings, now).body).toContain(
    max === 5 ? "Reminder 2 of 5" : "Reminder 2",
  );
  expect(f.formatAlertPayload([a], settings, now).body).not.toContain(
    "unlimited",
  );
});
it("distinguishes snoozes and recent misses", () => {
  expect(
    f.formatRowAccessories({ ...alarm(), status: "snoozed" }, now).status,
  ).toBe("Snoozed · in 2h 30m");
  expect(
    f.formatRowAccessories(
      {
        ...alarm(),
        recurrence: { kind: "daily" },
        lastMissedAt: now.toISOString(),
      },
      now,
    ).status,
  ).toContain("Missed");
});
it("uses date labels for distant HUDs", () => {
  for (const [day, label] of [
    [18, "Fri"],
    [28, "Mon 12/28"],
  ] as const) {
    const p = f.listIntent([], "14:30", now).parsed;
    if (!p.ok) throw Error();
    expect(
      f.formatHudSuccess(
        { ...p.value, triggerAt: new Date(2026, 11, day, 14, 30) },
        now,
      ),
    ).toBe("Alarm set · 14:30 " + label);
  }
});
it("separates alarm time from missed trigger and shares the sleep footer", () => {
  const a = { ...alarm(), title: "", tags: [], hour: 7 };
  expect(f.formatAlertPayload([a], settings, now)).toEqual({
    headline: "07:30",
    timeText: "07:30",
    titleText: "Alarm",
    badgeText: "ALARM",
    tags: [],
    lines: [],
    title: "07:30",
    body: "Return snoozes 5 min · Esc dismisses",
  });
  const late = new Date(2026, 11, 16, 15);
  expect(f.formatAlertPayload([a], settings, late).body).toBe(
    "Scheduled for 14:30 — your Mac was asleep",
  );
  expect(
    f
      .formatAlertPayload([a, a], settings, late)
      .body.match(/your Mac was asleep/g),
  ).toHaveLength(1);
});
it("formats concise menu, form and action text", () => {
  const a = {
    ...alarm(),
    title: "",
    lastMissedAt: new Date(2026, 11, 15).toISOString(),
  };
  expect(f.buildAlarmSummary(a)).toBe("14:30");
  expect(
    f.formatMenuBarTitle({ ...a, status: "ringing" }, "smart", now, 2),
  ).toBe("2 alarms");
  expect(f.formatMissed(a, now)).toBe("14:30 · Missed · Yesterday");
  expect(f.formatNext(a, now)).toBe("14:30 · in 2h 30m");
  expect(f.formatPreview(new Date(2026, 11, 17, 2, 30), now)).toBe(
    "Tomorrow 02:30 · in 14h 30m",
  );
  expect(f.truncate("a".repeat(25), 24)).toBe("a".repeat(23) + "…");
  expect(f.uniqueTags([a, { ...a, tags: ["lab"] }])).toEqual(a.tags);
});
