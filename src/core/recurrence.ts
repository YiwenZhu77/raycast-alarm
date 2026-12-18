import type { RecurrenceRule } from "./types";
export function computeNextOccurrence(
  hour: number,
  minute: number,
  second: number,
  rule: RecurrenceRule,
  after: Date,
) {
  for (let i = 0; i <= 7; i++) {
    const d = new Date(
      after.getFullYear(),
      after.getMonth(),
      after.getDate() + i,
      hour,
      minute,
      second,
    );
    const day = d.getDay(),
      weekend = day === 0 || day === 6;
    if (
      d <= after ||
      (rule.kind === "weekly" && !rule.daysOfWeek?.includes(day)) ||
      (rule.kind === "weekends" && !weekend) ||
      (rule.kind === "weekdays" && weekend)
    )
      continue;
    return d;
  }
  throw Error("Select at least one weekday");
}
export function formatRecurrenceShort(rule: RecurrenceRule) {
  if (rule.kind === "none") return null;
  if (rule.kind !== "weekly")
    return rule.kind[0].toUpperCase() + rule.kind.slice(1);
  const days = rule.daysOfWeek ?? [];
  return days
    .map(
      (i) =>
        (days.length > 2
          ? ["Su", "M", "Tu", "W", "Th", "F", "Sa"]
          : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"])[i],
    )
    .join(" ");
}
