import { vi } from "vitest";
const component = new Proxy(() => null, {
  get: (_, key) => (typeof key === "string" ? key : undefined),
});
export const environment = {
  supportPath: "unused",
  assetsPath: "/icons",
  entryPointName: "menu-bar-alarms",
};
export const Action = component,
  ActionPanel = component,
  Form = component,
  Icon = component,
  List = component,
  MenuBarExtra = component,
  Color = component;
export const Alert = { ActionStyle: {} },
  Toast = { Style: {} },
  Keyboard = { Shortcut: { Common: {} } },
  LaunchType = { Background: "background" };
export const openExtensionPreferences = vi.fn(),
  useNavigation = () => ({ pop: vi.fn(), push: vi.fn() }),
  showHUD = vi.fn(),
  showToast = vi.fn(),
  launchCommand = vi.fn(async () => {}),
  getPreferenceValues = () => ({});
