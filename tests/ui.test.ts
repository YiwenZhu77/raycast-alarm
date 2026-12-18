import { expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { AlarmForm } from "../src/components/AlarmForm";
import Manage from "../src/manage-alarms";
import Menu from "../src/menu-bar-alarms";
import Quick from "../src/quick-alarm";
import { initialize, report, quickAdd } from "../src/lib/preferences";
import { previewSound } from "../src/backend/scheduler";
import { showToast, showHUD } from "@raycast/api";
import { parseAlarmInput } from "../src/core/parser";
import { createAlarmFromParsed } from "../src/core/state-machine";
vi.mock("react", () => ({
  useEffect: vi.fn(),
  useRef: (value: unknown) => ({ current: value }),
  useState: (value: unknown) => [
    typeof value === "function" ? value() : value,
    vi.fn(),
  ],
}));
vi.mock("@raycast/api", () => {
  const component = new Proxy(() => null, {
    get: (_, key) => (typeof key === "string" ? key : undefined),
  });
  return {
    openExtensionPreferences: vi.fn(),
    Action: component,
    ActionPanel: component,
    Form: component,
    Icon: component,
    List: component,
    MenuBarExtra: component,
    Alert: { ActionStyle: {} },
    Color: component,
    Toast: { Style: {} },
    Keyboard: { Shortcut: { Common: {} } },
    useNavigation: () => ({}),
    showHUD: vi.fn(),
    showToast: vi.fn(),
  };
});
vi.mock("../src/lib/preferences", () => ({
  initialize: vi.fn(),
  loadAlarms: vi.fn(() => []),
  preferences: () => settings,
  report: vi.fn(),
  quickAdd: vi.fn(),
}));
const settings = {
  defaultSound: "Glass",
  soundVolume: 1,
  defaultSnoozeMinutes: 5,
};
vi.mock("../src/backend/scheduler", () => ({
  previewSound: vi.fn(),
  stopSoundPreview: vi.fn(),
}));
type Props = {
  id?: string;
  title?: string;
  children?: unknown;
  actions?: unknown;
  error?: string;
  onChange?: (s: string) => void;
  onAction?: () => Promise<void>;
};
function fields(value: unknown): Props[] {
  if (Array.isArray(value)) return value.flatMap(fields);
  const p = (value as { props?: Props } | null)?.props;
  return p ? [p, ...fields(p.children), ...fields(p.actions)] : [];
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(initialize).mockReturnValue([]);
});
it("does not play a sound on mount and offers a manual preview", () => {
  const form = fields(AlarmForm({ onSaved: vi.fn() }));
  form.find((p) => p.id === "sound")!.onChange!("");
  expect(previewSound).not.toHaveBeenCalled();
  expect(form.find((p) => p.title === "Preview Sound")).toBeDefined();
  expect(form.find((p) => p.id === "time")?.error).toBeUndefined();
});
it("validates empty weekly selections", () => {
  const parsed = parseAlarmInput("8:00");
  if (!parsed.ok) throw Error();
  const alarm = createAlarmFromParsed(parsed.value);
  alarm.recurrence = { kind: "weekly", daysOfWeek: [] };
  const form = fields(AlarmForm({ alarm, onSaved: vi.fn() }));
  expect(form.find((p) => p.id === "days")?.error).toBe(
    "Pick at least one day",
  );
});
it.each([
  ["menu", () => Menu()],
  ["manage", () => Manage({} as Parameters<typeof Manage>[0])],
] as const)("recovers from %s startup errors", (_, render) => {
  vi.mocked(initialize).mockImplementationOnce(() => {
    throw Error("busy");
  });
  expect(render).not.toThrow();
  expect(report).toHaveBeenCalled();
});
it("shows a HUD for presets", async () => {
  const p = parseAlarmInput("5m");
  if (!p.ok) throw Error();
  vi.mocked(quickAdd).mockResolvedValue(p.value);
  await fields(Menu()).find((p) => p.title === "5 min")!.onAction!();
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
it("keeps refresh failures inside the command and suppresses repeated toasts", async () => {
  const { useAlarms } = await import("../src/lib/use-alarms");
  const { loadAlarms } = await import("../src/lib/preferences");
  vi.mocked(loadAlarms).mockImplementation(() => {
    throw Error("refresh");
  });
  const view = useAlarms();
  expect(view.refresh).not.toThrow();
  expect(view.refresh).not.toThrow();
  expect(report).toHaveBeenCalledOnce();
});
