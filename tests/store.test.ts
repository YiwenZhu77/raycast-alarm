import { it, expect } from "vitest";
import * as db from "../src/core/store";
import {
  mkdirSync,
  utimesSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";

import { createAlarmFromFields } from "../src/core/state-machine";
it("recovers stale directory, protects newer changes", () => {
  const dir = join(db.getDataDir(), "store.lock");
  mkdirSync(dir);
  utimesSync(dir, 1, 1);
  const a = createAlarmFromFields({
    title: "x",
    tags: [],
    hour: 1,
    minute: 0,
    second: 0,
    recurrence: { kind: "none" },
    triggerAt: new Date(),
  });
  expect(db.updateStore((rows) => [...rows, a]).revision).toBe(1);
  db.updateStore(() => [{ ...a, triggerToken: "edited" }]);
  expect(db.updateStore(() => [], a).alarms).toHaveLength(1);
  db.updateStore(() => []);
  expect(db.updateStore(() => [a], a).alarms).toHaveLength(0);
});
it("serializes concurrent writers from separate node processes", async () => {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const writer =
    "import {updateStore} from './src/core/store.ts'; updateStore(rows=>[...rows,{id:process.pid}])";
  await Promise.all(
    Array.from({ length: 6 }, () =>
      promisify(execFile)(process.execPath, [
        "--experimental-strip-types",
        "--input-type=module",
        "-e",
        writer,
      ]),
    ),
  );
  expect(db.readStore().alarms).toHaveLength(6);
});
it("honors short timeouts and a configurable stale threshold", () => {
  const dir = join(db.getDataDir(), "test.lock");
  mkdirSync(dir);
  const recent = new Date(Date.now() - 15000);
  utimesSync(dir, recent, recent);
  expect(() => db.withLock(() => true, "test.lock", 0, 30000)).toThrow("busy");
  utimesSync(dir, 1, 1);
  expect(db.withLock(() => true, "test.lock", 0, 30000)).toBe(true);
});

it("does not overwrite a malformed store", () => {
  const path = join(db.getDataDir(), "alarms.json");
  writeFileSync(path, "{}");
  expect(() => db.updateStore(() => [])).toThrow("Invalid alarm data");
  expect(readFileSync(path, "utf8")).toBe("{}");
  rmSync(path);
});
