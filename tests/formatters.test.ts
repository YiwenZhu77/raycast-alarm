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
    "abcdefghijkl",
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
