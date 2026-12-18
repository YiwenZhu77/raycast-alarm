import { Action, ActionPanel, Form, Icon, useNavigation } from "@raycast/api";
import { useEffect, useState } from "react";
import { parseAlarmInput } from "../core/parser";
import { createAlarmFromParsed, toggleAlarm } from "../core/state-machine";
import { computeNextOccurrence } from "../core/recurrence";
import { formatTime24 } from "../core/formatters";
import {
  SYSTEM_SOUNDS,
  type Alarm,
  type RecurrenceKind,
  type RecurrenceRule,
} from "../core/types";
import { previewSound, stopSoundPreview } from "../backend/scheduler";
import { changeAlarm, mutate, preferences, report } from "../lib/preferences";
type Props = { alarm?: Alarm; query?: string; onSaved: () => void };
export function AlarmForm({ alarm, query, onSaved }: Props) {
  const { pop } = useNavigation();
  const [time, setTime] = useState(
    alarm
      ? formatTime24(alarm) +
          (alarm.second ? ":" + String(alarm.second).padStart(2, "0") : "")
      : (query ?? ""),
  );
  const [kind, setKind] = useState<RecurrenceKind | undefined>(
    alarm?.recurrence.kind,
  );
  const [days, setDays] = useState(alarm?.recurrence.daysOfWeek?.map(String));
  const [sound, setSound] = useState(alarm?.sound ?? "");
  const parsed = parseAlarmInput(time);
  const rule = parsed.ok
    ? parsed.value.recurrence
    : { kind: "none" as const, daysOfWeek: [] };
  const repeat = kind ?? rule.kind;
  const selected = days ?? rule.daysOfWeek?.map(String) ?? [];
  const settings = preferences();
  useEffect(() => stopSoundPreview, []);
  function resolve() {
    const result = parseAlarmInput(time);
    if (!result.ok) throw Error(result.message);
    const p = result.value;
    const recurrence: RecurrenceRule =
      repeat === "weekly"
        ? { kind: repeat, daysOfWeek: selected.map(Number) }
        : { kind: repeat };
    const unchanged =
      alarm &&
      time ===
        formatTime24(alarm) +
          (alarm.second ? ":" + String(alarm.second).padStart(2, "0") : "") &&
      JSON.stringify(recurrence) === JSON.stringify(alarm.recurrence);
    if (
      unchanged &&
      alarm.nextTriggerAt &&
      Date.parse(alarm.nextTriggerAt) > Date.now()
    )
      p.triggerAt = new Date(alarm.nextTriggerAt);
    else if (repeat !== "none")
      p.triggerAt = computeNextOccurrence(
        p.hour,
        p.minute,
        p.second,
        recurrence,
        new Date(+p.triggerAt - 1),
      );
    return { ...p, recurrence };
  }
  let info = "";
  try {
    info = resolve().triggerAt.toLocaleString();
  } catch (e) {
    info = (e as Error).message;
  }
  async function save(values: { title: string; tags: string }) {
    try {
      const p = resolve();
      const next = {
        ...alarm,
        ...createAlarmFromParsed(p),
        sound: sound || undefined,
        title: values.title.trim() || p.title,
        tags: values.tags.trim()
          ? values.tags
              .split(/[\s,]+/)
              .map((t) => t.replace(/^#/, ""))
              .filter(Boolean)
          : p.tags,
        ringingSessionId: null,
        ringingSince: null,
        completedAt: null,
        skippedUntil: null,
      };
      if (alarm)
        await changeAlarm(alarm, (old) => {
          const edited = { ...next, id: old.id, createdAt: old.createdAt };
          return old.enabled ? edited : toggleAlarm(edited);
        });
      else await mutate((rows) => [...rows, next]);
      onSaved();
      pop();
    } catch (e) {
      await report(e);
    }
  }
  return (
    <Form
      navigationTitle={alarm ? "Edit Alarm" : "New Alarm"}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            icon={Icon.Alarm}
            title={alarm ? "Save Alarm" : "Create Alarm"}
            onSubmit={save}
          />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="time"
        title="Time"
        placeholder="7:30am, 30m, 明早7点"
        value={time}
        onChange={setTime}
        info={info}
      />
      <Form.Description title="Next" text={info} />
      <Form.TextField
        id="title"
        title="Name"
        defaultValue={alarm?.title}
        placeholder={parsed.ok ? parsed.value.title : "Optional"}
      />
      <Form.TextField
        id="tags"
        title="Tags"
        defaultValue={alarm?.tags.join(" ")}
        placeholder="#work #Lab"
      />
      <Form.Dropdown
        id="repeat"
        title="Repeat"
        value={repeat}
        onChange={(v) => setKind(v as RecurrenceKind)}
      >
        {Object.entries({
          none: "None",
          daily: "Daily",
          weekdays: "Weekdays",
          weekends: "Weekends",
          weekly: "Custom",
        }).map(([value, title]) => (
          <Form.Dropdown.Item key={value} title={title} value={value} />
        ))}
      </Form.Dropdown>
      {repeat === "weekly" && (
        <Form.TagPicker
          id="days"
          title="Days"
          value={selected}
          onChange={setDays}
        >
          {[
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday",
          ].map((title, i) => (
            <Form.TagPicker.Item
              key={title}
              title={title}
              value={String((i + 1) % 7)}
            />
          ))}
        </Form.TagPicker>
      )}
      <Form.Dropdown
        id="sound"
        title="Sound"
        value={sound}
        onChange={(v) => {
          setSound(v);
          previewSound(v || settings.defaultSound, settings.soundVolume);
        }}
      >
        <Form.Dropdown.Item
          title={"Default · " + settings.defaultSound}
          value=""
        />
        {SYSTEM_SOUNDS.map((v) => (
          <Form.Dropdown.Item key={v} title={v} value={v} />
        ))}
      </Form.Dropdown>
    </Form>
  );
}
