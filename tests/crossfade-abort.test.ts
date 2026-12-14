import { Howler } from "howler";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAudio } from "../src/index.js";
import {
  active,
  installFakeWebAudio,
  loadFlushed,
  quietHowler,
  resetHowler,
  WAV,
  WAV2,
} from "../test/fake-web-audio.js";

let fake: ReturnType<typeof installFakeWebAudio>;
let audio: ReturnType<typeof createAudio>;

beforeEach(() => {
  vi.useFakeTimers();
  fake = installFakeWebAudio();
  quietHowler(Howler);
  audio = createAudio({ autoUnlock: false });
});

afterEach(() => {
  audio.dispose();
  resetHowler(Howler);
  fake.restore();
  vi.useRealTimers();
});

async function startCrossfade() {
  const from = await loadFlushed(audio, WAV);
  const to = await loadFlushed(audio, WAV2);
  const id = from.play({ loop: true });
  const controller = new AbortController();
  const completion = audio.crossfade(from, to, {
    curve: "equal-power",
    duration: 2,
    signal: controller.signal,
  });
  fake.ctx().currentTime = 0.5;
  return { from, to, id, controller, completion };
}

it("aborting after outgoing disposal freezes the surviving incoming voice", async () => {
  const { from, to, controller, completion } = await startCrossfade();
  const gain = active(to)[0]!._node.gain;
  gain.cancelScheduledValues.mockClear();
  from.dispose();
  expect(() => controller.abort()).not.toThrow();
  expect(gain.cancelScheduledValues).toHaveBeenCalledWith(0.5);
  await completion;
});

it("aborting leaves a replacement voice's fade running in the recycled pool slot", async () => {
  const { from, id, controller, completion } = await startCrossfade();
  const gain = active(from)[0]!._node.gain;
  from.stop(id);
  const replacement = from.play();
  expect(replacement).not.toBe(id);
  expect(active(from)[0]!._node.gain).toBe(gain);
  const fade = from.fade(1, 0.25, 1000, replacement);
  const fadeEnd = gain.events.at(-1);
  expect(fadeEnd).toMatchObject({ time: 1.5, type: "ramp" });
  controller.abort();
  expect(gain.events.at(-1)).toEqual(fadeEnd);
  await completion;
  await vi.advanceTimersByTimeAsync(1000);
  await fade;
});
