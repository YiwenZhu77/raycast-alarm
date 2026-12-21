// @vitest-environment happy-dom
import { expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { AlarmForm } from "../src/components/AlarmForm";
import Manage from "../src/manage-alarms";
import Menu from "../src/menu-bar-alarms";
import Quick from "../src/quick-alarm";
import { quickAdd } from "../src/lib/preferences";
import { previewSound } from "../src/backend/ring";
import { showToast, showHUD } from "@raycast/api";
import { parseAlarmInput } from "../src/core/parser";
import { createAlarmFromParsed } from "../src/core/state-machine";
import { useAlarms } from "../src/lib/use-alarms";
import { readFileSync } from "node:fs";
vi.mock("../src/lib/preferences", () => ({
  preferences: () => ({
    defaultSound: "Glass",
    soundVolume: 1,
    defaultSnoozeMinutes: 5,
  }),
  report: vi.fn(),
  quickAdd: vi.fn(),
  mutate: vi.fn(),
}));
vi.mock("../src/lib/use-alarms", () => ({ useAlarms: vi.fn() }));
vi.mock("../src/backend/ring", () => ({
  previewSound: vi.fn(),
  stopSoundPreview: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
function render(command: () => unknown) {
  let result: Props[] = [];
  function Probe() {
    result = fields(command());
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  return () => result;
}
afterEach(() => {
  if (root) act(() => root.unmount());
});
type Props = {
  id?: string;
  icon?: unknown;
  description?: string;
  text?: string;
  shortcut?: { key: string; modifiers: string[] };
  onSubmit?: (values: unknown) => Promise<boolean>;
  value?: string | string[];
  title?: string;
  children?: unknown;
  actions?: unknown;
  error?: string;
  onChange?: (s: string | string[]) => void;
  onAction?: () => Promise<void>;
};
function fields(value: unknown): Props[] {
  if (Array.isArray(value)) return value.flatMap(fields);
  const p = (value as { props?: Props } | null)?.props;
  return p ? [p, ...fields(p.children), ...fields(p.actions)] : [];
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useAlarms).mockReturnValue({
    rows: [],
    error: undefined,
    isLoading: false,
    refresh: vi.fn(),
  });
});
it("does not play a sound on mount and offers a manual preview", () => {
  const form = render(() => AlarmForm({ onSaved: vi.fn() }))();
  form.find((p) => p.id === "sound")!.onChange!("");
  expect(previewSound).not.toHaveBeenCalled();
  expect(form.find((p) => p.title === "Preview Sound")).toBeDefined();
  expect(form.find((p) => p.id === "time")?.error).toBeUndefined();
});
it("validates empty weekly selections", async () => {
  const parsed = parseAlarmInput("8:00");
  if (!parsed.ok) throw Error();
  const alarm = createAlarmFromParsed(parsed.value);
  alarm.recurrence = { kind: "weekly", daysOfWeek: [] };
  const view = render(() => AlarmForm({ alarm, onSaved: vi.fn() }));
  await act(async () => {
    await view().find((p) => p.onSubmit)!.onSubmit!({
      time: "8:00",
      repeat: "weekly",
      days: [],
    });
  });
  const form = view();
  expect(form.find((p) => p.id === "days")?.error).toBe(
    "Pick at least one day",
  );
});
it("shows a retry action instead of an empty store on load failure", () => {
  const refresh = vi.fn();
  vi.mocked(useAlarms).mockReturnValue({
    rows: [],
    error: Error("busy"),
    isLoading: false,
    refresh,
  });
  const list = render(() => Manage({} as Parameters<typeof Manage>[0]))();
  expect(list.find((p) => p.title === "Could Not Load Alarms")).toMatchObject({
    description: "busy",
    icon: "ExclamationMark",
  });
  expect(list.some((p) => p.title === "No alarms yet")).toBe(false);
  list.find((p) => p.title === "Retry")!.onAction!();
  expect(refresh).toHaveBeenCalledOnce();
});
it("previews this Wednesday after changing a parsed Friday", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 11, 15, 12));
    const view = render(() =>
      AlarmForm({ query: "every fri 8am", onSaved: vi.fn() }),
    );
    expect(view().find((p) => p.id === "days")?.value).toEqual(["5"]);
    act(() => view().find((p) => p.id === "days")!.onChange!(["3"]));
    expect(view().find((p) => p.title === "Next")?.text).toContain(
      "Tomorrow 08:00",
    );
  } finally {
    vi.useRealTimers();
  }
});
it("leaves the secondary shortcut available while creating from an existing row", () => {
  const parsed = parseAlarmInput("7:30 起床");
  if (!parsed.ok) throw Error();
  vi.mocked(useAlarms).mockReturnValue({
    rows: [createAlarmFromParsed(parsed.value)],
    error: undefined,
    isLoading: false,
    refresh: vi.fn(),
  });
  const list = render(() => Manage({} as Parameters<typeof Manage>[0]));
  act(() => {
    (
      list()[0] as { onSearchTextChange: (s: string) => void }
    ).onSearchTextChange("7:30 起床");
  });
  expect(
    list().find((p) => p.title === "Create Alarm")?.shortcut,
  ).toBeUndefined();
  expect(list().find((p) => p.title === 'Create "07:30 起床"')).toMatchObject({
    icon: "Alarm",
    shortcut: { modifiers: ["cmd", "shift"], key: "return" },
  });
});
it("shows a HUD for presets", async () => {
  const p = parseAlarmInput("5m");
  if (!p.ok) throw Error();
  vi.mocked(quickAdd).mockResolvedValue(p.value);
  await render(() => Menu())().find((p) => p.title === "5 min")!.onAction!();
  expect(showHUD).toHaveBeenCalledWith(expect.stringContaining("Alarm set"));
});
it("shortens failed queries and opens the form", async () => {
  await Quick({ arguments: { query: "x".repeat(30) } } as Parameters<
    typeof Quick
  >[0]);
  expect(showToast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "Couldn't read \"" + "x".repeat(23) + '…"',
      primaryAction: expect.objectContaining({ title: "Open in Alarm Form" }),
    }),
  );
});
it("shows units and examples in preferences", () => {
  const prefs = JSON.parse(readFileSync("package.json", "utf8")).preferences;
  expect(
    prefs.map((p: { data?: { title: string }[] }) => p.data?.[0].title),
  ).toEqual([
    "Radar (Default)",
    "40%",
    "30 seconds",
    undefined,
    "1 minute",
    "3 times",
    "5 minutes",
    "Smart (42m or 14:30)",
    undefined,
  ]);
});

it("renders a red ringing menu while Swift is pending", () => {
  const parsed = parseAlarmInput("7:30 起床");
  if (!parsed.ok) throw Error();
  vi.mocked(useAlarms).mockReturnValue({
    rows: [{ ...createAlarmFromParsed(parsed.value), status: "ringing" }],
    error: undefined,
    isLoading: true,
    refresh: vi.fn(),
  });
  const menu = render(() => Menu())();
  expect(menu[0]).toMatchObject({
    isLoading: true,
    title: "起床",
    icon: { source: "Bell", tintColor: "Red" },
  });
  expect(menu.find((p) => p.title === "Dismiss")?.icon).toBe("BellDisabled");
});

it("offers Snooze in Manage Alarms only for ringing or snoozed alarms", () => {
  const parsed = parseAlarmInput("Fri 8am Flight");
  if (!parsed.ok) throw Error();
  const scheduledAlarm = createAlarmFromParsed(parsed.value);
  vi.mocked(useAlarms).mockReturnValue({
    rows: [scheduledAlarm],
    error: undefined,
    isLoading: false,
    refresh: vi.fn(),
  });
  const scheduledList = render(() =>
    Manage({} as Parameters<typeof Manage>[0]),
  )();
  expect(scheduledList.some((p) => p.title === "Snooze")).toBe(false);

  vi.mocked(useAlarms).mockReturnValue({
    rows: [{ ...scheduledAlarm, status: "ringing" }],
    error: undefined,
    isLoading: false,
    refresh: vi.fn(),
  });
  const ringingList = render(() =>
    Manage({} as Parameters<typeof Manage>[0]),
  )();
  expect(ringingList.some((p) => p.title === "Snooze")).toBe(true);
});
