import { expect, it } from "vitest";
import {
  computeNextOccurrence as next,
  formatRecurrenceShort as label,
} from "../src/core/recurrence";
import { DEFAULT_SETTINGS, SYSTEM_SOUNDS } from "../src/core/types";
it("uses system sounds and effective defaults", () => {
  expect(SYSTEM_SOUNDS).toHaveLength(14);
  expect(DEFAULT_SETTINGS.soundVolume).toBe(1);
  expect(DEFAULT_SETTINGS.defaultSound).toBe("Radar");
});
it("advances strictly in local calendar time", () => {
  const fri = new Date(2026, 11, 18, 8);
  expect(next(8, 0, 1, { kind: "none" }, fri).getDate()).toBe(18);
  for (const [kind, date] of [
    ["none", 19],
    ["daily", 19],
    ["weekdays", 21],
    ["weekends", 19],
    ["weekly", 22],
  ] as const)
    expect(next(8, 0, 0, { kind, daysOfWeek: [2, 4] }, fri).getDate()).toBe(
      date,
    );
  expect(
    next(8, 0, 0, { kind: "weekends" }, new Date(2026, 11, 20, 10)).getDate(),
  ).toBe(26);
  expect(label({ kind: "weekly", daysOfWeek: [1, 3, 5] })).toBe("M W F");
  expect(label({ kind: "weekly", daysOfWeek: [2, 4] })).toBe("Tue Thu");
});
