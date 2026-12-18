import { expect, it } from "vitest";
import { resolveSoundPath, SOUNDS } from "../src/core/sounds";
import manifest from "../package.json";
it("resolves ringtones and legacy names without accepting traversal", () => {
  expect(resolveSoundPath("Radial")).toBe(
    "/System/Library/PrivateFrameworks/ToneLibrary.framework/Versions/A/Resources/Ringtones/Radial-EncoreInfinitum.m4r",
  );
  expect(resolveSoundPath("Basso")).toBe("/System/Library/Sounds/Basso.aiff");
  expect(resolveSoundPath("../Sounds/Glass")).toBe(
    "/System/Library/Sounds/Hero.aiff",
  );
  expect(resolveSoundPath("Missing")).toBe("/System/Library/Sounds/Hero.aiff");
  expect(
    manifest.preferences
      .find((p) => p.name === "defaultSound")
      ?.data?.map((d) => d.value),
  ).toEqual(SOUNDS);
});
