import { expect, it, beforeAll } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { join, resolve } from "node:path";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { getDataDir } from "../src/core/store";

let binary = [
  "assets/compiled_raycast_swift/AlarmHUD",
  "swift/AlarmHUD/.build/release/AlarmHUD",
  "swift/AlarmHUD/.build/debug/AlarmHUD",
].find((p) => existsSync(p));
beforeAll(async () => {
  if (!binary) {
    await promisify(execFile)("/usr/bin/swift", [
      "build",
      "--package-path",
      "swift/AlarmHUD",
      "-c",
      "release",
    ]);
    binary = "swift/AlarmHUD/.build/release/AlarmHUD";
  }
}, 600000);
const sessionId = "batch",
  stateFilePath = join(getDataDir(), "alarms.json");
function write(ids: string[]) {
  writeFileSync(
    stateFilePath,
    JSON.stringify({
      alarms: ids.map((id) => ({
        id,
        status: "ringing",
        ringingSessionId: id === "other" ? "another" : sessionId,
      })),
    }),
  );
}
async function run(timeoutSeconds: number) {
  const payload = {
    sessionId,
    stateFilePath,
    timeText: "10:05",
    titleText: "测试 · Tea",
    badgeText: "2 ALARMS",
    tags: ["#demo"],
    lines: ["Coffee"],
    snoozeMinutes: 5,
    secondSnoozeMinutes: 10,
    timeoutSeconds,
    iconPath: resolve("assets/extension-icon.png"),
    soundPath: "/System/Library/Sounds/Glass.aiff",
    targetVolume: 0,
    autoSnoozeCount: 0,
    items: ["first", "second"].map((id) => ({
      id,
      line: id,
      display: {
        timeText: "10:05",
        titleText: id,
        badgeText: "ALARM",
        tags: [],
        lines: [],
      },
    })),
  };
  if (!binary)
    throw Error("Build AlarmHUD before running the native integration tests");
  const task = promisify(execFile)(
    resolve(binary),
    ["showAlarmHUD", JSON.stringify(JSON.stringify(payload))],
    { timeout: 6000 },
  );
  if (timeoutSeconds > 1) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    const frontmost = execFileSync(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier',
      ],
      { encoding: "utf8" },
    );
    expect(Number(frontmost)).not.toBe(task.child.pid);
  }
  const result = await task;
  return JSON.parse(JSON.parse(result.stdout));
}
it("times out without dismissing a live alarm", async () => {
  write(["first", "second"]);
  expect(await run(0.2)).toEqual({ action: "timeout" });
});
it("stays open for a partial dismissal and exits when the session empties", async () => {
  write(["first", "second", "other"]);
  const hud = run(4);
  const start = Date.now();
  setTimeout(() => write(["second", "other"]), 250);
  setTimeout(() => write(["other"]), 1100);
  expect(await hud).toEqual({ action: "external" });
  expect(Date.now() - start).toBeGreaterThanOrEqual(1100);
});
it("rebuilds the remaining Swift display in due order including title, reminder, tags and lines", () => {
  const source = readFileSync("swift/AlarmHUD/Sources/Batch.swift", "utf8");
  const swift = `
let first = Display(timeText: "08:00", titleText: "Old", badgeText: "ALARM", tags: ["#old"], lines: [])
let second = Display(timeText: "09:00", titleText: "茶", badgeText: "REMINDER 2 OF 5", tags: ["#new"], lines: ["Scheduled for 09:30"])
let items = [BatchItem(id: "a", display: first, line: "Old"), BatchItem(id: "b", display: second, line: "茶"), BatchItem(id: "c", display: first, line: "Coffee")]
let pair = BatchItem.display(for: items, active: ["c", "b"])!
print(pair.titleText, pair.badgeText, pair.lines.joined())
print(BatchItem.display(for: items, active: ["b"]) == second)
print(BatchItem.display(for: items, active: []) == nil)
`;
  expect(
    execFileSync("/usr/bin/swift", ["-"], {
      input: source + "\n" + swift,
      encoding: "utf8",
    }).trim(),
  ).toBe("茶 2 ALARMS Coffee\ntrue\ntrue");
});
