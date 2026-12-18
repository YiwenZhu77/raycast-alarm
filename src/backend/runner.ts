import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { SYSTEM_SOUNDS, type Alarm, type AlarmSettings } from "../core/types";
import { alarmTime, formatAlertPayload } from "../core/formatters";
import {
  clearRunnerLock,
  clearStopSignal,
  readRunnerLock,
  readSettings,
  readStopSignal,
  readStore,
  updateStore,
  withLock,
  writeRunnerLock,
} from "../core/store";
import {
  autoSnoozeOrMissAlarm,
  dismissAlarm,
  findDueAlarms,
  findNextScheduledAlarm,
  reconcileAlarms,
  scheduled,
  snoozeAlarm,
  startRinging,
} from "../core/state-machine";
import { isRunner, syncSchedule } from "./scheduler";
export const volumeAt = (target: number, round: number, count: number) =>
  target * Math.min(1, 0.5 + 0.25 * (round + count));
export async function waitUntil(
  target: number,
  clock = Date.now,
  pause: (ms: number) => Promise<void> = sleep,
) {
  for (;;) {
    const remaining = target - clock();
    if (remaining <= 0) return;
    await pause(Math.min(remaining, 1000));
  }
}
export function alertScript(s: AlarmSettings) {
  const n = Number(s.defaultSnoozeMinutes);
  return `activate
try
 set answer to display alert (system attribute "ALARM_TITLE") message (system attribute "ALARM_BODY") buttons {"Dismiss", "Snooze ${2 * n} min", "Snooze ${n} min"} default button "Snooze ${n} min" cancel button "Dismiss" giving up after ${Number(s.ringDurationSeconds)}
 if gave up of answer then return "timeout"
 return button returned of answer
on error number -128
 return "Dismiss"
end try`;
}
function finished(child: ChildProcess) {
  return new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.once("close", () => resolve());
    child.once("error", () => resolve());
  });
}
async function terminate(child?: ChildProcess) {
  if (
    !child ||
    child.exitCode !== null ||
    child.signalCode !== null ||
    !child.pid
  )
    return;
  const done = finished(child);
  child.kill();
  const timer = setTimeout(() => child.kill("SIGKILL"), 1000);
  await done;
  clearTimeout(timer);
}
async function ring(rows: Alarm[], s: AlarmSettings) {
  const a = rows[0],
    session = a.ringingSessionId;
  const sound = a.sound ?? s.defaultSound;
  let stopping = false,
    player: ChildProcess | undefined;
  const audio = async () => {
    for (let i = 0; !stopping; i++) {
      const volume = volumeAt(a.volume ?? s.soundVolume, i, a.autoSnoozeCount);
      player = spawn(
        "/usr/bin/afplay",
        [
          "-v",
          String(volume),
          "/System/Library/Sounds/" +
            (SYSTEM_SOUNDS.includes(sound) ? sound : "Glass") +
            ".aiff",
        ],
        { stdio: "ignore" },
      );
      await finished(player);
      if (!stopping) await sleep(600);
    }
  };
  const { title, body } = formatAlertPayload(rows, s);
  const dialog = spawn("/usr/bin/osascript", ["-e", alertScript(s)], {
    env: { ...process.env, ALARM_TITLE: title, ALARM_BODY: body },
    stdio: ["ignore", "pipe", "ignore"],
  });
  let output = "";
  dialog.stdout.on("data", (chunk) => (output += chunk));
  const playing = audio();
  let stop!: () => void;
  const stopped = new Promise<null>((resolve) => {
    stop = () => resolve(null);
  });
  const refresh = () => {
    const signal = readStopSignal();
    if (signal && signal.sessionId !== session) return;
    if (
      !readStore().alarms.some(
        (x) => x.ringingSessionId === session && x.status === "ringing",
      )
    )
      stop();
  };
  const poll = setInterval(refresh, 500);
  process.on("SIGUSR1", refresh);
  process.on("SIGTERM", stop);
  const timer = setTimeout(stop, (s.ringDurationSeconds + 5) * 1000);
  try {
    const answer = finished(dialog).then(async () => {
      const text = output.trim();
      if (text === "Dismiss") return 0;
      if (text === "Snooze " + s.defaultSnoozeMinutes + " min")
        return s.defaultSnoozeMinutes;
      if (text === "Snooze " + 2 * s.defaultSnoozeMinutes + " min")
        return 2 * s.defaultSnoozeMinutes;
      if (text === "timeout") return null;
      // A failed dialog must not silence the alarm prematurely.
      return stopped;
    });
    return await Promise.race([answer, stopped]);
  } finally {
    stopping = true;
    clearInterval(poll);
    clearTimeout(timer);
    await Promise.all([terminate(player), terminate(dialog), playing]);
    process.off("SIGUSR1", refresh);
    process.off("SIGTERM", stop);
  }
}
export function notify(text: string) {
  const child = spawn(
    "/usr/bin/osascript",
    [
      "-e",
      'display notification (system attribute "ALARM_TEXT") with title "Alarm"',
    ],
    { env: { ...process.env, ALARM_TEXT: text }, stdio: "ignore" },
  );
  child.on("error", () => undefined);
  child.unref();
}
export function notifyChanges(
  before: Alarm[],
  after: Alarm[],
  s: AlarmSettings,
  send = notify,
) {
  for (const a of after) {
    const old = before.find((x) => x.id === a.id);
    if (!old || old.triggerToken === a.triggerToken) continue;
    if (a.lastMissedAt && a.lastMissedAt !== old.lastMissedAt)
      send("Missed: " + formatTime(a));
    else if (a.status === "auto_snoozing")
      send(
        (a.title || "Alarm") +
          " — ringing again at " +
          alarmTime(a) +
          " (" +
          a.autoSnoozeCount +
          "/" +
          (a.autoSnoozeMaxCount ?? s.autoSnoozeMaxCount) +
          ")",
      );
  }
}
function formatTime(a: Alarm) {
  return alarmTime({ ...a, nextTriggerAt: null }) + " " + a.title;
}
export function recover(s = readSettings(), send = notify) {
  let before: Alarm[] = [];
  const data = updateStore((rows) => {
    before = rows;
    const lock = readRunnerLock();
    return reconcileAlarms(
      rows,
      s,
      new Date(),
      lock && isRunner(lock) ? lock.sessionId : null,
    );
  });
  notifyChanges(before, data.alarms, s, send);
  return data.alarms;
}
export async function runSession(play = ring, send = notify) {
  const s = readSettings(),
    session = randomUUID();
  const claimed = withLock(() => {
    const lock = readRunnerLock();
    if (lock && isRunner(lock)) return [];
    const now = new Date();
    let due: Alarm[] = [];
    updateStore((rows) => {
      due = findDueAlarms(rows, now).map((a) => startRinging(a, session, now));
      if (!due.length) return rows;
      clearStopSignal();
      writeRunnerLock({
        pid: process.pid,
        startedAt: now.toISOString(),
        sessionId: session,
        alarmIds: due.map((a) => a.id),
      });
      return rows.map((a) => due.find((x) => x.id === a.id) ?? a);
    });
    return due;
  }, "schedule.lock");
  if (!claimed.length) return;
  try {
    const result = await play(claimed, s);
    const now = new Date();
    const data = updateStore((rows) =>
      rows.map((a) => {
        if (
          a.ringingSessionId !== session ||
          !claimed.some(
            (x) => x.id === a.id && x.triggerToken === a.triggerToken,
          )
        )
          return a;
        return result === null
          ? autoSnoozeOrMissAlarm(a, s, now)
          : result === 0
            ? dismissAlarm(a, now)
            : snoozeAlarm(a, result, now);
      }),
    );
    notifyChanges(claimed, data.alarms, s, send);
  } finally {
    withLock(() => {
      if (readRunnerLock()?.sessionId === session) {
        clearRunnerLock();
        clearStopSignal();
      }
    });
  }
}
export async function main() {
  if (process.argv[2] === "--dry-run") {
    readStore();
    return;
  }
  if (process.argv[2] === "--reload") {
    const parent = Number(process.argv[3]);
    while (process.ppid === parent) await sleep(100);
    syncSchedule({ caller: "raycast", node: process.execPath });
    return;
  }
  process.on("SIGUSR1", () => undefined);
  try {
    let rows = recover();
    if (rows.some((a) => a.status === "ringing")) {
      await sleep(5100);
      rows = recover();
    }
    const next = findNextScheduledAlarm(rows);
    if (!next) return;
    const target = Date.parse(next.nextTriggerAt!);
    if (target - Date.now() > 125000) return;
    const batch = scheduled(rows)
      .map((a) => Date.parse(a.nextTriggerAt!))
      .filter((t) => t <= target + 1500);
    await waitUntil(Math.max(...batch));
    recover();
    await runSession();
  } finally {
    syncSchedule({ caller: "runner" });
  }
}
