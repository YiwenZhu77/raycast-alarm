import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
const dir = mkdtempSync(join(tmpdir(), "alarm-test-"));
process.env.RAYCAST_ALARM_DATA_DIR = dir;
process.env.RAYCAST_ALARM_AGENTS_DIR = join(dir, "LaunchAgents");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
