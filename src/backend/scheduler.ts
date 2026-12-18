import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import {
  atomicWrite,
  getDataDir,
  readRunnerLock,
  readStore,
  withLock,
  writeStopSignal,
} from "../core/store";
import { findNextScheduledAlarm } from "../core/state-machine";
import { SYSTEM_SOUNDS, type RunnerLock } from "../core/types";
const label = "com.raycast-alarm.scheduler";
const domain = "gui/" + process.getuid!();
const service = domain + "/" + label;
const runnerPath = () => join(getDataDir(), "bin", "alarm-runner.mjs");
const agentsDir = () =>
  process.env.RAYCAST_ALARM_AGENTS_DIR ||
  join(homedir(), "Library", "LaunchAgents");
const execute = (file: string, args: string[]) =>
  execFileSync(file, args, {
    encoding: "utf8",
    timeout: 5000,
    stdio: ["ignore", "pipe", "pipe"],
  });
type Execute = typeof execute;
function nodePath() {
  const node = [
    process.execPath,
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
    ...(process.env.PATH ?? "").split(":").map((p) => join(p, "node")),
  ].find((p) => isAbsolute(p) && basename(p) === "node" && existsSync(p));
  if (!node) throw Error("Install Node.js to schedule alarms");
  return node;
}
export function ensureRunnerDeployed(script: string) {
  const file = runnerPath();
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  if (!existsSync(file) || readFileSync(file, "utf8") !== script)
    atomicWrite(file, script);
  return file;
}
const xml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function buildLaunchAgentPlist(
  node: string,
  wake: Date,
  launchAgentsDir = agentsDir(),
) {
  if (!isAbsolute(node)) throw Error("Node path must be absolute");
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(runnerPath())}</string></array>
<key>EnvironmentVariables</key><dict><key>RAYCAST_ALARM_DATA_DIR</key><string>${xml(getDataDir())}</string><key>RAYCAST_ALARM_AGENTS_DIR</key><string>${xml(launchAgentsDir)}</string></dict>
<key>AbandonProcessGroup</key><true/>
<key>StartCalendarInterval</key><dict>
<key>Month</key><integer>${wake.getMonth() + 1}</integer>
<key>Day</key><integer>${wake.getDate()}</integer>
<key>Hour</key><integer>${wake.getHours()}</integer>
<key>Minute</key><integer>${wake.getMinutes()}</integer>
</dict></dict></plist>`;
}
export function isRunner(lock: RunnerLock, exec: Execute = execute) {
  if (!Number.isSafeInteger(lock.pid) || lock.pid <= 1) return false;
  try {
    const command = exec("/bin/ps", [
      "-ww",
      "-p",
      String(lock.pid),
      "-o",
      "command=",
    ]).trim();
    return (
      command.endsWith(" " + runnerPath()) &&
      basename(command.slice(0, -runnerPath().length - 1)) === "node"
    );
  } catch {
    return false;
  }
}
export function stopRingingAlarms(
  dismissIds: string[],
  snoozeIds: string[],
  exec: Execute = execute,
  signal: (pid: number, sig: NodeJS.Signals) => void = process.kill,
) {
  const lock = readRunnerLock();
  if (
    !lock ||
    !lock.alarmIds.some(
      (id) => dismissIds.includes(id) || snoozeIds.includes(id),
    )
  )
    return;
  writeStopSignal({
    sessionId: lock.sessionId,
    dismissIds,
    snoozeIds,
    requestedAt: new Date().toISOString(),
  });
  if (isRunner(lock, exec) && readRunnerLock()?.sessionId === lock.sessionId) {
    try {
      signal(lock.pid, "SIGUSR1");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
    }
  }
}
function deferReload() {
  const child = spawn(
    process.execPath,
    [runnerPath(), "--reload", String(process.pid)],
    { detached: true, stdio: "ignore" },
  );
  child.unref();
}
interface SyncOptions {
  caller: "runner" | "raycast";
  now?: Date;
  launchAgentsDir?: string;
  node?: string;
  exec?: Execute;
  defer?: () => void;
}
export function syncSchedule({
  caller,
  now: clock,
  launchAgentsDir = agentsDir(),
  node,
  exec = execute,
  defer = deferReload,
}: SyncOptions) {
  if (caller === "runner") {
    defer();
    return;
  }
  withLock(() => {
    const lock = readRunnerLock();
    if (lock && isRunner(lock, exec)) return;
    const alarm = findNextScheduledAlarm(readStore().alarms);
    const file = join(launchAgentsDir, label + ".plist");
    const ctl = (...args: string[]) => exec("/bin/launchctl", args);
    const unload = () => {
      try {
        ctl("bootout", service);
      } catch (e) {
        const message = String(e);
        if (
          !/No such process|Could not find (?:specified )?service|Boot-out failed: 3:/.test(
            message,
          )
        )
          throw e;
      }
    };
    if (!alarm) {
      unload();
      rmSync(file, { force: true });
      return;
    }
    const now = clock ?? new Date();
    const target = Date.parse(alarm.nextTriggerAt!);
    const near = target - +now <= 75000;
    const wake = new Date(target - (near ? 0 : 60000));
    wake.setSeconds(0, 0);
    mkdirSync(launchAgentsDir, { recursive: true });
    atomicWrite(
      file,
      buildLaunchAgentPlist(node ?? nodePath(), wake, launchAgentsDir),
    );
    unload();
    ctl("bootstrap", domain, file);
    ctl("print", service);
    if (near || +wake <= (clock?.getTime() ?? Date.now()))
      ctl("kickstart", "-k", service);
  }, "schedule.lock");
}
export function getHealthStatus(exec: Execute = execute) {
  try {
    exec("/bin/launchctl", ["print", service]);
    return "Scheduler loaded";
  } catch {
    return "Scheduler inactive";
  }
}
export function uninstallScheduler() {
  if (readStore().alarms.some((a) => a.enabled))
    throw Error("Turn off active alarms first");
  syncSchedule({ caller: "raycast" });
  rmSync(runnerPath(), { force: true });
}
let preview: ChildProcess | undefined;
export function stopSoundPreview() {
  preview?.kill();
  preview = undefined;
}
export function previewSound(sound: string, volume: number) {
  stopSoundPreview();
  if (!SYSTEM_SOUNDS.includes(sound)) return;
  preview = spawn(
    "/usr/bin/afplay",
    ["-v", String(volume), "/System/Library/Sounds/" + sound + ".aiff"],
    { stdio: "ignore" },
  );
  preview.on("error", stopSoundPreview);
}
