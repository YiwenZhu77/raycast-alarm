import {
  Color,
  Icon,
  Keyboard,
  MenuBarExtra as Menu,
  openExtensionPreferences,
} from "@raycast/api";
import { useState } from "react";
import { alarmTime, formatMenuBarTitle, formatTime24 } from "./core/formatters";
import {
  dismissAlarm,
  scheduled,
  skipNextOccurrence,
  snoozeAlarm,
  toggleAlarm,
} from "./core/state-machine";
import {
  changeAlarm,
  initialize,
  loadAlarms,
  mutate,
  openManage,
  preferences,
  quickAdd,
  report,
} from "./lib/preferences";
export default function Command() {
  const [rows, setRows] = useState(initialize);
  const s = preferences();
  const next = scheduled(rows).slice(0, 5);
  const ringing = rows.filter((a) => a.status === "ringing");
  const missed = rows.filter((a) => a.lastMissedAt);
  const n = s.defaultSnoozeMinutes;
  if (
    !next.length &&
    !ringing.length &&
    !missed.length &&
    s.hideMenuBarWhenEmpty
  )
    return null;
  const click = (fn: () => unknown) => async () => {
    try {
      setRows(loadAlarms());
      await fn();
    } catch (e) {
      await report(e);
    } finally {
      setRows(loadAlarms());
    }
  };
  return (
    <Menu
      icon={
        ringing.length
          ? { source: Icon.Bell, tintColor: Color.Red }
          : Icon.Alarm
      }
      title={formatMenuBarTitle(ringing[0] ?? next[0], s.menuBarDisplayMode)}
    >
      {ringing.map((a, i) => (
        <Menu.Section
          key={a.id}
          title={"Ringing — " + (a.title || alarmTime(a))}
        >
          <Menu.Item
            title="Dismiss"
            shortcut={i ? undefined : { modifiers: ["cmd"], key: "d" }}
            onAction={click(() => changeAlarm(a, dismissAlarm))}
          />
          {[n, 2 * n].map((m) => (
            <Menu.Item
              key={m}
              title={"Snooze " + m + " min"}
              shortcut={
                !i && m === n ? { modifiers: ["cmd"], key: "s" } : undefined
              }
              onAction={click(() => changeAlarm(a, (x) => snoozeAlarm(x, m)))}
            />
          ))}
        </Menu.Section>
      ))}
      {!!missed.length && (
        <Menu.Section title="Missed">
          {missed.map((a) => (
            <Menu.Item
              key={a.id}
              title={formatTime24(a) + "  " + a.title}
              icon={{ source: Icon.Bell, tintColor: Color.Orange }}
              onAction={click(() => openManage({ edit: a.id }))}
            />
          ))}
          <Menu.Item
            title="Clear All"
            onAction={click(() =>
              mutate((all) =>
                all.map((a) =>
                  missed.some(
                    (m) => m.id === a.id && m.lastMissedAt === a.lastMissedAt,
                  )
                    ? {
                        ...a,
                        lastMissedAt: null,
                        status: a.status === "missed" ? "disabled" : a.status,
                      }
                    : a,
                ),
              ),
            )}
          />
        </Menu.Section>
      )}
      {!!next.length && (
        <Menu.Section title="Next">
          {next.map((a) => (
            <Menu.Submenu key={a.id} title={alarmTime(a) + "  " + a.title}>
              {a.recurrence.kind !== "none" && (
                <Menu.Item
                  title="Skip Next"
                  onAction={click(() => changeAlarm(a, skipNextOccurrence))}
                />
              )}
              <Menu.Item
                title="Turn Off"
                onAction={click(() => changeAlarm(a, toggleAlarm))}
              />
              <Menu.Item
                title="Edit…"
                onAction={click(() => openManage({ edit: a.id }))}
              />
            </Menu.Submenu>
          ))}
        </Menu.Section>
      )}
      <Menu.Section>
        <Menu.Submenu title="Quick Alarm">
          {[5, 15, 30, 60].map((m) => (
            <Menu.Item
              key={m}
              title={m === 60 ? "1 hour" : m + " min"}
              onAction={click(() => quickAdd(m + "m"))}
            />
          ))}
        </Menu.Submenu>
        <Menu.Item
          title="New Alarm…"
          shortcut={Keyboard.Shortcut.Common.New}
          onAction={click(() => openManage({ newAlarm: true }))}
        />
        <Menu.Item
          title="Open Manage Alarms"
          shortcut={Keyboard.Shortcut.Common.Open}
          onAction={click(() => openManage())}
        />
        <Menu.Item
          title="Preferences…"
          shortcut={{ modifiers: ["cmd", "shift"], key: "," }}
          onAction={click(openExtensionPreferences)}
        />
      </Menu.Section>
    </Menu>
  );
}
