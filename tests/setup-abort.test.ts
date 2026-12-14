import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAudio } from "../src/index.js";
import { settledWithin } from "../test/fake-web-audio.js";
import { __resetMock } from "../test/howler-mock.js";

vi.mock("howler", () => import("../test/howler-mock.js"));

let audio: ReturnType<typeof createAudio>;
beforeEach(() => {
  vi.useFakeTimers();
  __resetMock();
  audio = createAudio({ autoUnlock: false });
});
afterEach(() => {
  audio.dispose();
  vi.useRealTimers();
});

it.each(["linear", "equal-power"] as const)(
  "%s crossfade honours an abort during setup and never stops the outgoing voice",
  async (curve) => {
    const from = await audio.load("from.mp3");
    const to = await audio.load("to.mp3");
    from.play({ loop: true });
    const controller = new AbortController();
    const stop = vi.spyOn(from.nativeHowl, "stop");
    const completion = audio.crossfade(from, to, {
      curve,
      duration: 1,
      signal: controller.signal,
      get loop() {
        controller.abort();
        return true;
      },
    });
    const immediate = await settledWithin(completion, 0);
    await vi.advanceTimersByTimeAsync(1000);
    expect({ immediate, stops: stop.mock.calls.length }).toEqual({
      immediate: "resolved",
      stops: 0,
    });
  },
);

it("a failed abort registration rejects without arming a delayed completion stop", async () => {
  const from = await audio.load("from.mp3");
  const to = await audio.load("to.mp3");
  from.play({ loop: true });
  const signal = new AbortController().signal;
  const error = new TypeError("abort listener registration failed");
  vi.spyOn(signal, "addEventListener").mockImplementation(() => {
    throw error;
  });
  const stop = vi.spyOn(from.nativeHowl, "stop");
  await expect(audio.crossfade(from, to, { duration: 1, signal })).rejects.toBe(error);
  await vi.advanceTimersByTimeAsync(1000);
  expect(stop).not.toHaveBeenCalled();
});
