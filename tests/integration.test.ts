import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRunnerScript } from "../src/backend/runner-source";
import { ensureRunnerDeployed } from "../src/backend/scheduler";
import {
  getDataDir,
  readRunnerLock,
  readStore,
  updateStore,
} from "../src/core/store";
import { createAlarmFromFields } from "../src/core/state-machine";
it.each(["native", "fallback"])(
  "runs standalone with %s UI, batches without firing early, and reloads separately",
  (mode) => {
    const file = ensureRunnerDeployed(buildRunnerScript());
    const mock = join(getDataDir(), "mock.mjs");
    writeFileSync(
      mock,
      `
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {EventEmitter} from 'node:events'
cp.execFileSync=()=>{throw Error("Unexpected subprocess")}
cp.spawn=(file,args,opts)=>{
const proc=Object.assign(new EventEmitter(),{pid:42,stderr:{resume(){}},stdout:new EventEmitter(),exitCode:null,signalCode:null,unref(){},kill(){console.log("kill",file);queueMicrotask(()=>proc.emit("close"))}})
console.log(file,args[0],Date.now(),args[1])
if(file.endsWith("alarm-alert")){
 if("${mode}"==="fallback") queueMicrotask(()=>proc.emit("error",Error("missing")))
 else proc.stdin=Object.assign(new EventEmitter(),{end(input){
   const data=JSON.parse(input)
   console.log(data.badgeText,data.titleText,data.lines[0])
   setTimeout(()=>{proc.stdout.emit("data",JSON.stringify({action:"snooze",minutes:data.snoozeMinutes}));proc.exitCode=0;proc.emit("close")},30)
 }})
}
if(file.endsWith('osascript')){
 console.log(args.slice(args.indexOf("--")+1).join(" "))
 setTimeout(()=>{proc.stdout.emit('data','Snooze 5 min');proc.exitCode=0;proc.emit('close')},30)
}
return proc
}
syncBuiltinESMExports()
`,
    );
    const time = Date.now() + 250;
    updateStore(() =>
      [0, 100].map((delta) =>
        createAlarmFromFields({
          title: 'quote " & 茶',
          tags: [],
          triggerAt: new Date(time + delta),
          hour: 8,
          minute: 0,
          second: 0,
          recurrence: { kind: "none" },
        }),
      ),
    );
    const output = execFileSync(process.execPath, ["--import", mock, file], {
      encoding: "utf8",
      timeout: 4000,
    });
    expect(output).toContain(mode === "native" ? "2 ALARMS" : "2 alarms");
    expect(output).toContain("茶");
    expect(output.match(/osascript -e/g) ?? []).toHaveLength(
      mode === "native" ? 0 : 1,
    );
    expect(Number(output.match(/afplay -v (\d+)/)?.[1])).toBeGreaterThanOrEqual(
      time + 100,
    );
    expect(output).toContain("kill /usr/bin/afplay");
    expect(output).toContain("--reload");
    expect(readStore().alarms.map((a) => a.status)).toEqual([
      "snoozed",
      "snoozed",
    ]);
    expect(readRunnerLock()).toBeNull();
  },
);
it("persists helper failure diagnostics even with detached stderr", () => {
  const file = ensureRunnerDeployed(buildRunnerScript());
  const mock = join(getDataDir(), "fail-reload.mjs");
  writeFileSync(
    mock,
    `import cp from 'node:child_process'
 import {syncBuiltinESMExports} from 'node:module'
 cp.execFileSync=()=>{throw Error("launchctl failure")}
 syncBuiltinESMExports()`,
  );
  expect(() =>
    execFileSync(process.execPath, ["--import", mock, file, "--reload", "0"], {
      stdio: "ignore",
    }),
  ).toThrow();
  expect(
    JSON.parse(
      readFileSync(join(getDataDir(), "scheduler-status.json"), "utf8"),
    ).error,
  ).toContain("launchctl failure");
});
