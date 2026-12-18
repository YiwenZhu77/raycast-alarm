import {
  Action,
  ActionPanel,
  Color,
  confirmAlert,
  Icon,
  Keyboard,
  LaunchProps,
  List,
  showToast,
  useNavigation,
} from "@raycast/api";
import { randomUUID } from "node:crypto";
import { useEffect, useRef, useState } from "react";
import { AlarmForm } from "./components/AlarmForm";
import {
  alarmTime,
  dayLabel,
  formatCountdown,
  formatHudSuccess,
  formatRowAccessories,
  formatTime24,
  listIntent,
  partitionAlarmsForList,
} from "./core/formatters";
import {
  dismissAlarm,
  skipNextOccurrence,
  snoozeAlarm,
  toggleAlarm,
} from "./core/state-machine";
import type { Alarm } from "./core/types";
import {
  changeAlarm,
  initialize,
  loadAlarms,
  mutate,
  preferences,
  quickAdd,
  report,
} from "./lib/preferences";
import {
  getHealthStatus,
  syncSchedule,
  uninstallScheduler,
} from "./backend/scheduler";
const common = Keyboard.Shortcut.Common;
function icon(a: Alarm) {
  switch (a.status) {
    case "ringing":
      return { source: Icon.Bell, tintColor: Color.Red };
    case "snoozed":
      return { source: Icon.Clock, tintColor: Color.Orange };
    case "auto_snoozing":
      return { source: Icon.Repeat, tintColor: Color.Orange };
    case "missed":
      return { source: Icon.Bell, tintColor: Color.Orange };
    case "scheduled":
      return Icon.Alarm;
    default:
      return { source: Icon.BellDisabled, tintColor: Color.SecondaryText };
  }
}
export default function Command({
  launchContext,
}: LaunchProps<{
  launchContext: { edit?: string; newAlarm?: boolean; query?: string };
}>) {
  const [rows, setRows] = useState(initialize);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const { push } = useNavigation();
  const settings = preferences();
  const refresh = () => setRows(loadAlarms());
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (launchContext?.newAlarm || launchContext?.edit) {
      const alarm = rows.find((a) => a.id === launchContext.edit);
      if (launchContext.edit && !alarm) {
        void report(Error("Alarm no longer exists"));
        return;
      }
      push(
        <AlarmForm
          alarm={alarm}
          query={launchContext.query}
          onSaved={refresh}
        />,
      );
    }
  }, []);
  useEffect(() => {
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, []);
  const now = new Date();
  const filtered = rows.filter(
    (a) =>
      filter === "all" ||
      (filter === "active" && a.enabled) ||
      (filter === "off" && !a.enabled) ||
      a.tags.some((t) => "#" + t === filter),
  );
  const { matches, parsed, createFirst } = listIntent(filtered, query, now);
  const groups = partitionAlarmsForList(matches, now, !!query);
  const tags = [...new Set(rows.flatMap((a) => a.tags))];
  async function run(fn: () => unknown) {
    try {
      await fn();
    } catch (e) {
      await report(e);
    } finally {
      refresh();
    }
  }
  const create = () =>
    run(async () => {
      const value = await quickAdd(query);
      setQuery("");
      setFilter("all");
      await showToast({ title: formatHudSuccess(value) });
    });
  const newAction = (
    <Action.Push
      title="New Alarm…"
      icon={Icon.Plus}
      shortcut={common.New}
      target={<AlarmForm onSaved={refresh} />}
    />
  );
  const tools = (
    <ActionPanel.Section title="Scheduler">
      <Action
        title="Check Scheduler"
        onAction={() => showToast({ title: getHealthStatus() })}
      />
      <Action
        title="Repair Scheduler"
        onAction={() =>
          run(() => {
            initialize();
            syncSchedule({ caller: "raycast" });
            return showToast({ title: getHealthStatus() });
          })
        }
      />
      <Action
        title="Remove Scheduler"
        style={Action.Style.Destructive}
        onAction={() =>
          run(async () => {
            if (await confirmAlert({ title: "Remove inactive scheduler?" }))
              uninstallScheduler();
          })
        }
      />
    </ActionPanel.Section>
  );
  function actions(a: Alarm) {
    const change = (fn: (current: Alarm) => Alarm | null) =>
      run(() => changeAlarm(a, fn));
    const edit = (
      <Action.Push
        title="Edit Alarm"
        icon={Icon.Pencil}
        shortcut={common.Edit}
        target={<AlarmForm alarm={a} onSaved={refresh} />}
      />
    );
    const toggle = (
      <Action
        title={a.enabled ? "Turn off Alarm" : "Turn on Alarm"}
        icon={Icon.Switch}
        shortcut={{ modifiers: ["cmd"], key: "t" }}
        onAction={() => change(toggleAlarm)}
      />
    );
    return (
      <ActionPanel>
        {a.status === "ringing" ? (
          <Action
            title="Dismiss"
            icon={Icon.BellDisabled}
            onAction={() => change(dismissAlarm)}
          />
        ) : a.enabled ? (
          edit
        ) : (
          toggle
        )}
        {parsed.ok && (
          <Action
            title="Quick Create"
            shortcut={{ modifiers: ["cmd"], key: "return" }}
            onAction={create}
          />
        )}
        {a.enabled && (
          <ActionPanel.Submenu
            title="Snooze"
            icon={Icon.Clock}
            shortcut={common.Save}
          >
            {[
              settings.defaultSnoozeMinutes,
              settings.defaultSnoozeMinutes * 2,
            ].map((m) => (
              <Action
                key={m}
                title={"Snooze " + m + " min"}
                onAction={() => change((x) => snoozeAlarm(x, m))}
              />
            ))}
          </ActionPanel.Submenu>
        )}
        {a.enabled && a.recurrence.kind !== "none" && (
          <Action
            title="Skip Next"
            shortcut={{ modifiers: ["cmd", "shift"], key: "k" }}
            onAction={() => change(skipNextOccurrence)}
          />
        )}
        {a.enabled && toggle}
        {(!a.enabled || a.status === "ringing") && edit}
        {newAction}
        <Action
          title="Duplicate Alarm"
          shortcut={{ modifiers: ["cmd"], key: "d" }}
          onAction={() =>
            run(() =>
              mutate((current) => {
                const source = current.find((x) => x.id === a.id);
                if (!source) throw Error("Alarm no longer exists");
                const stamp = new Date().toISOString();
                const copy = {
                  ...source,
                  id: randomUUID(),
                  createdAt: stamp,
                  updatedAt: stamp,
                  triggerToken: randomUUID(),
                  lastTriggeredAt: null,
                  lastMissedAt: null,
                };
                return [
                  ...current,
                  copy.status === "ringing"
                    ? toggleAlarm(toggleAlarm(copy))
                    : copy,
                ];
              }),
            )
          }
        />
        <Action
          title="Delete Alarm"
          shortcut={{ modifiers: ["ctrl"], key: "x" }}
          style={Action.Style.Destructive}
          onAction={async () => {
            if (
              await confirmAlert({
                title: "Delete " + alarmTime(a) + " " + a.title + "?",
              })
            )
              await change(() => null);
          }}
        />
        {tools}
      </ActionPanel>
    );
  }
  function item(a: Alarm) {
    const { tag, status, repeat } = formatRowAccessories(a, now, settings);
    return (
      <List.Item
        key={a.id}
        id={a.id}
        icon={icon(a)}
        title={alarmTime(a)}
        subtitle={a.title}
        accessories={[
          ...(tag ? [{ tag: { value: tag, color: Color.SecondaryText } }] : []),
          ...(repeat ? [{ icon: Icon.Repeat, text: repeat }] : []),
          { text: status },
        ]}
        actions={actions(a)}
      />
    );
  }
  const p = parsed.ok ? parsed.value : null;
  const preview = p && (
    <List.Section title="Create">
      <List.Item
        id="create"
        title={formatTime24(p)}
        subtitle={p.title || "Alarm"}
        icon={Icon.PlusCircle}
        accessories={[
          ...(p.tags.length
            ? [
                {
                  tag: {
                    value:
                      "#" +
                      p.tags[0] +
                      (p.tags.length > 1 ? " +" + (p.tags.length - 1) : ""),
                    color: Color.SecondaryText,
                  },
                },
              ]
            : []),
          {
            text: [
              dayLabel(p.triggerAt, now),
              formatCountdown(p.triggerAt, now),
            ]
              .filter(Boolean)
              .join(" · "),
            tooltip: p.rolledOverToTomorrow
              ? "Today's " + formatTime24(p) + " has passed"
              : undefined,
          },
        ]}
        actions={
          <ActionPanel>
            <Action
              title="Create Alarm"
              onAction={create}
              shortcut={{ modifiers: ["cmd"], key: "return" }}
            />
            {newAction}
          </ActionPanel>
        }
      />
    </List.Section>
  );
  const hint =
    !parsed.ok && !["empty", "no_time"].includes(parsed.code) && !groups.length
      ? parsed.message
      : null;
  return (
    <List
      filtering={false}
      searchText={query}
      onSearchTextChange={setQuery}
      searchBarPlaceholder="Search or set an alarm · 30m tea · 明早7点"
      searchBarAccessory={
        <List.Dropdown
          tooltip="Filter Alarms"
          value={filter}
          onChange={setFilter}
        >
          <List.Dropdown.Item title="All" value="all" />
          <List.Dropdown.Item title="Active" value="active" />
          <List.Dropdown.Item title="Off" value="off" />
          {tags.map((t) => (
            <List.Dropdown.Item key={t} title={"#" + t} value={"#" + t} />
          ))}
        </List.Dropdown>
      }
    >
      {createFirst && preview}
      {groups.map((g) => (
        <List.Section key={g.title ?? "single"} title={g.title}>
          {g.rows.map(item)}
        </List.Section>
      ))}
      {!createFirst && preview}
      {hint && (
        <List.Item
          title={hint}
          icon={Icon.Info}
          actions={<ActionPanel>{newAction}</ActionPanel>}
        />
      )}
      {!groups.length && !preview && !hint && (
        <List.EmptyView
          icon="extension-icon.png"
          title={
            query || filter !== "all" ? "No matching alarms" : "No alarms yet"
          }
          description={
            'Type above — "7:30am standup", "30m tea", "明早7点 #日常"'
          }
          actions={
            <ActionPanel>
              {newAction}
              {tools}
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}
