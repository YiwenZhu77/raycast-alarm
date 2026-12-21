// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
import { writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { getDataDir, readStore, updateStore } from "../src/core/store";
import { createAlarmFromFields, dismissAlarm } from "../src/core/state-machine";
import { useAlarms } from "../src/lib/use-alarms";
import { changeAlarm } from "../src/lib/preferences";
import { environment, launchCommand } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";

vi.mock("node:child_process", () => ({
  spawn: vi.fn(() => ({ on: vi.fn() })),
}));
vi.mock("@raycast/utils", () => ({
  showFailureToast: vi.fn(),
  runAppleScript: vi.fn(async () => ""),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const file = join(getDataDir(), "alarms.json");
let root: ReturnType<typeof createRoot>;
function mount(showHud?: (payload: string) => Promise<string>) {
  const renders: ReturnType<typeof useAlarms>[] = [];
  function Probe() {
    const view = useAlarms(showHud);
    renders.push(view);
    if (view.error && renders.length === 2)
      expect(showFailureToast).not.toHaveBeenCalled();
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  return { renders, latest: () => renders.at(-1)! };
}
afterEach(() => {
  act(() => root.unmount());
  rmSync(file, { force: true });
  vi.clearAllMocks();
});
it("shows the load error only after render, deduplicates it, and recovers on retry", () => {
  const previous = environment.entryPointName;
  Object.assign(environment, { entryPointName: "manage-alarms" });
  try {
    writeFileSync(file, "{");
    const { renders, latest } = mount();
    expect(renders[0].isLoading).toBe(true);
    expect(latest().error).toBeInstanceOf(Error);
    expect(latest().isLoading).toBe(false);
    expect(showFailureToast).toHaveBeenCalledOnce();
    act(() => {
      latest().refresh();
    });
    expect(showFailureToast).toHaveBeenCalledOnce();
    rmSync(file);
    act(() => {
      latest().refresh();
    });
    expect(latest().error).toBeUndefined();
    expect(latest().rows).toEqual([]);
  } finally {
    Object.assign(environment, { entryPointName: previous });
  }
});
it("keeps load errors in state without toasts in the menu bar command", () => {
  writeFileSync(file, "{");
  const { latest } = mount();
  expect(latest().error).toBeInstanceOf(Error);
  expect(showFailureToast).not.toHaveBeenCalled();
});
it("shows the claimed ringing batch while awaiting Swift, refreshes after external dismissal", async () => {
  updateStore(() => [
    createAlarmFromFields({
      title: "茶",
      tags: [],
      triggerAt: new Date(),
      hour: 8,
      minute: 0,
      second: 0,
      recurrence: { kind: "none" },
    }),
  ]);
  let finish!: (answer: string) => void;
  const hud = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
  );
  const { latest } = mount(hud);
  expect(latest().rows[0].status).toBe("ringing");
  expect(latest().isLoading).toBe(true);
  await act(async () => {
    const current = environment.entryPointName;
    try {
      Object.assign(environment, { entryPointName: "manage-alarms" });
      await changeAlarm(latest().rows[0], dismissAlarm);
      expect(launchCommand).not.toHaveBeenCalled();
    } finally {
      Object.assign(environment, { entryPointName: current });
    }
    latest().refresh();
  });
  expect(readStore().alarms[0].status).toBe("completed");
  expect(hud).toHaveBeenCalledOnce();
  await act(async () => {
    finish('{"action":"external"}');
  });
  expect(latest().isLoading).toBe(false);
  expect(latest().rows[0].status).toBe("completed");
});

it("clears the ringing indicator after the Swift helper fails", async () => {
  updateStore(() => [
    createAlarmFromFields({
      title: "茶",
      tags: [],
      triggerAt: new Date(),
      hour: 8,
      minute: 0,
      second: 0,
      recurrence: { kind: "none" },
    }),
  ]);
  let fail!: (reason: Error) => void;
  const { latest } = mount(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  expect(latest().rows[0].status).toBe("ringing");
  await act(async () => {
    fail(Error("HUD unavailable"));
  });
  expect(latest().rows[0].status).toBe("auto_snoozing");
  expect(latest().isLoading).toBe(false);
  expect(latest().error?.message).toBe("HUD unavailable");
});
