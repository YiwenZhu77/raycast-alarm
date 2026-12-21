import { it, expect } from "vitest";
import { resolveAlarmTime } from "../src/core/form";
import { parseAlarmInput } from "../src/core/parser";
const tuesday = new Date(2026, 11, 15, 12);
it.each([
  ["every fri 8am", 16],
  ["每周五 8点", 16],
  ["friday 8am", 23],
  ["tomorrow 8am", 16],
] as const)("resolves %s with a Wednesday override", (input, day) => {
  const parsed = parseAlarmInput(input, tuesday);
  if (!parsed.ok) throw Error(parsed.message);
  expect(
    resolveAlarmTime(
      parsed.value,
      { kind: "weekly", daysOfWeek: [3] },
      tuesday,
    ),
  ).toEqual(new Date(2026, 11, day, 8));
});
