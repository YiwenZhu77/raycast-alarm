import { parseAlarmInput, type ParsedAlarm } from "./parser";
import { formatRecurrenceShort } from "./recurrence";
import { DEFAULT_SETTINGS, type Alarm, type AlarmSettings } from "./types";
const pad = (n: number) => String(n).padStart(2, "0");
export const formatTime24 = (d: Date | Pick<Alarm, "hour" | "minute">) =>
  d instanceof Date
    ? pad(d.getHours()) + ":" + pad(d.getMinutes())
    : pad(d.hour) + ":" + pad(d.minute);
export const alarmTime = (a: Alarm) =>
  formatTime24(a.nextTriggerAt ? new Date(a.nextTriggerAt) : a);
export function formatCountdown(date: Date, now = new Date()) {
  const ms = +date - +now;
  if (ms <= 0) return "Due";
  if (ms < 60000) return "in <1m";
  const m = Math.ceil(ms / 60000);
  return (
    "in " +
    [m >= 60 ? Math.floor(m / 60) + "h" : "", m % 60 ? (m % 60) + "m" : ""]
      .filter(Boolean)
      .join(" ")
  );
}
export function formatMenuBarTitle(
  a: Alarm | undefined,
  mode: AlarmSettings["menuBarDisplayMode"],
  now = new Date(),
) {
  if (!a) return;
  if (a.status === "ringing")
    return [...(a.title || "Alarm")].slice(0, 12).join("");
  if (mode === "icon-only") return;
  const ms = Date.parse(a.nextTriggerAt!) - +now;
  return mode === "time" || ms > 3600000
    ? alarmTime(a)
    : ms < 60000
      ? "<1m"
      : Math.ceil(ms / 60000) + "m";
}
export function dayLabel(date: Date, now = new Date()) {
  if (date.toDateString() === now.toDateString()) return "";
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  return tomorrow.toDateString() === date.toDateString()
    ? "Tomorrow"
    : date.toLocaleDateString("en-US", { weekday: "short" });
}
export function formatHudSuccess(p: ParsedAlarm, now = new Date()) {
  const day = dayLabel(p.triggerAt, now);
  return (
    "Alarm set · " +
    formatTime24(p) +
    (day ? " " + (day === "Tomorrow" ? "tomorrow" : day) : "") +
    (p.rolledOverToTomorrow
      ? " (today's has passed)"
      : " — " + formatCountdown(p.triggerAt, now))
  );
}
export function formatRowAccessories(
  a: Alarm,
  now = new Date(),
  settings = DEFAULT_SETTINGS,
) {
  const tag = a.tags.length
    ? "#" + a.tags[0] + (a.tags.length > 1 ? " +" + (a.tags.length - 1) : "")
    : undefined;
  const date = new Date(a.nextTriggerAt ?? 0);
  const status = {
    ringing: "Ringing",
    scheduled:
      (a.skippedUntil ? "Skipped · " : "") +
      (+date - +now >= 86400000
        ? dayLabel(date, now)
        : formatCountdown(date, now)),
    snoozed: "snoozed · " + formatCountdown(date, now),
    auto_snoozing:
      "auto " +
      a.autoSnoozeCount +
      "/" +
      (a.autoSnoozeMaxCount ?? settings.autoSnoozeMaxCount),
    missed: "Missed",
    disabled: "Off",
    completed: "Completed",
  }[a.status];
  return { tag, repeat: formatRecurrenceShort(a.recurrence), status };
}
export function partitionAlarmsForList(
  alarms: Alarm[],
  now = new Date(),
  search = false,
) {
  const visible = alarms
    .filter(
      (a) =>
        a.status !== "completed" ||
        +now - Date.parse(a.completedAt!) < 86400000,
    )
    .sort((a, b) =>
      (a.nextTriggerAt ?? "").localeCompare(b.nextTriggerAt ?? ""),
    );
  const group = (a: Alarm) =>
    !a.enabled
      ? 3
      : a.status === "ringing"
        ? 0
        : Date.parse(a.nextTriggerAt!) - +now < 86400000
          ? 1
          : 2;
  return ["Ringing", "Next 24 Hours", "Later", "Off"]
    .map((title, i) => ({
      title: visible.length === 1 && !search ? undefined : title,
      rows: visible.filter((a) => group(a) === i),
    }))
    .filter((s) => s.rows.length);
}
export function listIntent(alarms: Alarm[], input: string, now = new Date()) {
  const parsed = parseAlarmInput(input, now);
  const q = input.trim().replace(/^@/, "").toLowerCase();
  const matches = alarms.filter((a) => {
    if (
      a.status === "completed" &&
      +now - Date.parse(a.completedAt!) >= 86400000
    )
      return false;
    const haystack = [alarmTime(a), a.title, ...a.tags.map((t) => "#" + t)]
      .join(" ")
      .toLowerCase();
    if (haystack.includes(q)) return true;
    if (!parsed.ok || parsed.value.isRelative) return false;
    const p = parsed.value;
    return (
      alarmTime(a) === formatTime24(p) &&
      a.title.toLowerCase().includes(p.title.toLowerCase()) &&
      p.tags.every((t) =>
        a.tags.some((tag) => tag.toLowerCase() === t.toLowerCase()),
      )
    );
  });
  return {
    parsed,
    matches,
    createFirst: parsed.ok && (parsed.value.explicitCreate || !matches.length),
  };
}
export function formatAlertPayload(
  rows: Alarm[],
  s: AlarmSettings,
  now = new Date(),
) {
  const title = (a: Alarm) => (alarmTime(a) + "  " + a.title).trim();
  const detail = (a: Alarm) =>
    [
      a.tags.map((t) => "#" + t).join(" "),
      formatRecurrenceShort(a.recurrence),
      a.autoSnoozeCount
        ? "Reminder " +
          a.autoSnoozeCount +
          " of " +
          (a.autoSnoozeMaxCount ?? s.autoSnoozeMaxCount)
        : "",
      +now - Date.parse(a.nextTriggerAt!) > 5000
        ? "Scheduled for " + alarmTime(a) + " — your Mac was asleep"
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return rows.length === 1
    ? { title: title(rows[0]), body: detail(rows[0]) }
    : {
        title: rows.length + " alarms",
        body: rows
          .map((a) => [title(a), detail(a)].filter(Boolean).join(" · "))
          .join("\n"),
      };
}
