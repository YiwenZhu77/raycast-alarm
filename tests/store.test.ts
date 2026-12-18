import { it, expect } from "vitest";
import * as db from "../src/core/store";
import { mkdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS } from "../src/core/types";
import { createAlarmFromFields } from "../src/core/state-machine";
it("recovers stale directory, saves preferences, protects newer changes", () => {
  const dir = join(db.getDataDir(), "store.lock");
  mkdirSync(dir);
  utimesSync(dir, 1, 1);
  db.writeSettings({ ...DEFAULT_SETTINGS, defaultSound: "Ping" });
  expect(db.readSettings().defaultSound).toBe("Ping");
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
  const { buildSync } = await import("esbuild");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const outfile = join(db.getDataDir(), "writer.mjs");
  buildSync({
    stdin: {
      contents:
        "import {updateStore} from './src/core/store'; updateStore(rows=>[...rows,{id:process.pid}])",
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
  });
  await Promise.all(
    Array.from({ length: 6 }, () =>
      promisify(execFile)(process.execPath, [outfile]),
    ),
  );
  expect(db.readStore().alarms).toHaveLength(6);
});
it("honors short timeouts and a longer scheduler stale threshold", () => {
  const dir = join(db.getDataDir(), "schedule.lock");
  mkdirSync(dir);
  const recent = new Date(Date.now() - 15000);
  utimesSync(dir, recent, recent);
  expect(() => db.withLock(() => true, "schedule.lock", 0)).toThrow("busy");
  utimesSync(dir, 1, 1);
  expect(db.withLock(() => true, "schedule.lock", 0)).toBe(true);
});
