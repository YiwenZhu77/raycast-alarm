import { EventEmitter } from "node:events";
import { it, expect, vi } from "vitest";
import { spawn } from "node:child_process";
import { previewSound, stopSoundPreview } from "../src/backend/scheduler";
vi.mock("node:child_process", () => ({
  spawn: vi.fn(() => Object.assign(new EventEmitter(), { kill: vi.fn() })),
}));
it("ignores delayed errors from a superseded preview", () => {
  previewSound("Glass", 1);
  previewSound("Ping", 1);
  const [old, current] = vi.mocked(spawn).mock.results.map((r) => r.value);
  expect(old.kill).toHaveBeenCalledOnce();
  expect(spawn).toHaveBeenLastCalledWith(
    "/usr/bin/afplay",
    ["-v", "1", "-t", "4", "/System/Library/Sounds/Ping.aiff"],
    expect.anything(),
  );
  old.emit("error", Error("old"));
  expect(current.kill).not.toHaveBeenCalled();
  stopSoundPreview();
  expect(current.kill).toHaveBeenCalledOnce();
});
