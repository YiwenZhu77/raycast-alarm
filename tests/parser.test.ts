import { it, expect } from "vitest";
import { parseAlarmInput } from "../src/core/parser";
const now = new Date(2026, 11, 16, 11, 0, 0, 250);
function parse(input: string) {
  const result = parseAlarmInput(input, now);
  if (!result.ok) throw Error(result.message);
  return result.value;
}
for (const [time, entries] of Object.entries({
  "14:30": "@14:30|14:30|14点半|14点30",
  "9:05": "@9:05",
  "15:00": "@3pm|3pm",
  "15:30": "@3:30pm|3:30 pm|下午3点半",
  "7:00": "@7am|早上7点",
  "0:00": "@12am|凌晨12点|今晚12点|晚上12点",
  "12:00": "@12pm|下午12点|中午12点",
  "13:00": "中午1点",
  "8:00": "08:00|@08:00|明天 8:00|tomorrow 8am standup",
  "8:30": "8:30",
  "20:30": "20:30|今晚8点半",
  "7:30": "明早7点半|tomorrow at 7:30am",
  "10:15": "上午10点15",
  "21:00": "晚上9点",
  "2:00": "凌晨2点",
  "14:00": "14点",
  "18:30": "今天 18:30|today 18:30 gym",
  "10:00": "后天 10点",
  "9:00": "周一 9:00|下周一 9:00|next monday 9am review",
  "17:00": "周五下午5点|friday 5pm demo",
}))
  it.each(entries.split("|"))("%s clock", (s) => {
    const a = parse(s);
    expect([a.hour, a.minute]).toEqual(time.split(":").map(Number));
  });
for (const [seconds, entries] of Object.entries({
  1800: "30m|30分钟后|半小时|半小时后",
  5400: "1.5h|一个半小时|1个半小时后|in 1.5h|in 1 hour 30 min",
  4500: "1h15m|1h 15m",
  45: "45s|in 45 seconds",
  7200: "2h|in 2 hours",
  5420: "1h30m20s",
  1200: "in 20m",
  9000: "2个半小时后",
  3600: "1小时后",
  4800: "1小时20分钟后",
  10: "10秒后",
  300: "5分钟",
}))
  it.each(entries.split("|"))("%s duration", (s) =>
    expect(+parse(s).triggerAt - +now).toBe(+seconds * 1000),
  );
for (const [kind, entries] of Object.entries({
  daily: "每天 8:00|every day 8:00|daily 8am",
  weekdays: "工作日 7:30|weekdays 7:30|every weekday 7:30",
  weekends: "周末 9:30|weekends 9:30",
  weekly:
    "每周一 10点|每周一三五 9:00|every mon,wed,fri 9am|every tue/thu 8am|every monday 10am",
}))
  it.each(entries.split("|"))("%s recurrence", (s) => {
    const a = parse(s);
    expect(a.recurrence.kind).toBe(kind);
    expect(a.title).toBe("");
    if (kind === "weekly")
      expect(a.recurrence.daysOfWeek).toEqual(
        s.includes("/") ? [2, 4] : /三|,/.test(s) ? [1, 3, 5] : [1],
      );
  });
for (const [code, entries] of Object.entries({
  empty: "",
  missing_time: "明天|下周一",
  no_time: "C#|v1.5h2",
  ambiguous: "8点或9点|8am 15m",
  invalid_time: "25:00|14:99|0m|13pm",
  past_explicit_time: "今天8点|today 8am",
}))
  it.each(entries.split("|"))("%s error", (s) =>
    expect(parseAlarmInput(s, now)).toMatchObject({ ok: false, code }),
  );
it("preserves titles and date intent", () => {
  expect(parse("8点 开会 #工作 #Lab #lab")).toMatchObject({
    title: "开会",
    tags: ["工作", "Lab"],
    rolledOverToTomorrow: true,
  });
  expect(parse("@08:00 C# #stand-up")).toMatchObject({
    explicitCreate: true,
    title: "C#",
    tags: ["stand-up"],
    rolledOverToTomorrow: true,
  });
  expect(parse("tomorrow at 7:30am").title).toBe("");
  expect(parse("next monday 9am review").triggerAt.getDate()).toBe(21);
  expect(parse("周五下午5点").triggerAt.getDate()).toBe(18);
  expect(parse("后天 10点").triggerAt.getDate()).toBe(18);
  expect(parse("今晚12点").triggerAt.getDate()).toBe(17);
});
it("does not silently reinterpret negative countdowns or malformed clock values", () => {
  for (const query of ["-1m", "-1h30m", "8:60", "8:30:99", "09:30:00:45"])
    expect(parseAlarmInput(query, now).ok).toBe(false);
});
it("keeps late morning at noon", () => expect(parse("中午11点").hour).toBe(11));
it("rolls Friday night to Saturday", () =>
  expect(parse("周五晚上12点").triggerAt).toEqual(new Date(2026, 11, 19)));
it("allows spaced minutes", () =>
  expect(parse("每天 8点 30分")).toMatchObject({
    hour: 8,
    minute: 30,
    title: "",
    recurrence: { kind: "daily" },
  }));
it.each(["每周一、三、五 8点", "每周一,三,五 8点"])("parses %s", (q) =>
  expect(parse(q)).toMatchObject({
    title: "",
    hour: 8,
    recurrence: { kind: "weekly", daysOfWeek: [1, 3, 5] },
  }),
);
it.each(["and", "&", ",", "/"])(
  "includes every weekday separated by %s",
  (sep) =>
    expect(parse("every mon " + sep + " wed 9am")).toMatchObject({
      title: "",
      recurrence: { kind: "weekly", daysOfWeek: [1, 3] },
      triggerAt: new Date(2026, 11, 21, 9),
    }),
);
it.each([
  ["-1h 30m", "invalid_time"],
  ["8:30-9:30", "ambiguous"],
  ["明天 工作日 8点", "ambiguous"],
])("rejects %s", (q, code) =>
  expect(parseAlarmInput(q, new Date(2026, 11, 18, 12))).toMatchObject({
    ok: false,
    code,
  }),
);
it("keeps the requested clock through New York spring forward", async () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const { createAlarmFromParsed, dismissAlarm } =
      await import("../src/core/state-machine");
    const p = parseAlarmInput("daily 2:30", new Date(2026, 2, 8, 1));
    if (!p.ok) throw Error(p.message);
    expect(p.value.triggerAt.getHours()).toBe(3);
    const a = createAlarmFromParsed(p.value);
    expect(a.hour).toBe(2);
    expect(dismissAlarm(a, p.value.triggerAt).nextTriggerAt).toBe(
      new Date(2026, 2, 9, 2, 30).toISOString(),
    );
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
it("distinguishes explicit date changes from titles in the form", () => {
  expect(parse("tomorrow 8am").hasExplicitDate).toBe(true);
  expect(parse("8am money").hasExplicitDate).toBe(false);
  expect(parse("every MON AND WED 9am").recurrence.daysOfWeek).toEqual([1, 3]);
});

it.each([
  "today 5pm",
  "tomorrow 8am",
  "今天18点",
  "明天8点",
  "后天8点",
  "周三8点",
  "next friday 8am",
  "明早8点",
  "今晚8点",
])("preserves the explicit start date in %s", (input) => {
  expect(parse(input).hasExplicitDate).toBe(true);
});
it.each(["8am", "every fri 8am", "每周五8点", "30m"])(
  "allows a repeat override to start now for %s",
  (input) => {
    expect(parse(input).hasExplicitDate).toBe(false);
  },
);
