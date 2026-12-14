import { Howler } from "howler";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAudio } from "../src/index.js";
import {
  installFakeWebAudio,
  loadFlushed,
  quietHowler,
  resetHowler,
  WAV,
} from "../test/fake-web-audio.js";

let fake: ReturnType<typeof installFakeWebAudio>;
let audio: ReturnType<typeof createAudio>;

beforeEach(() => {
  vi.useFakeTimers();
  fake = installFakeWebAudio("running");
  audio = createAudio({ autoUnlock: false });
  quietHowler(Howler);
});

afterEach(() => {
  audio.dispose();
  resetHowler(Howler);
  fake.restore();
  vi.useRealTimers();
});

it("detaches the abort listener when Howler cannot start a voice", async () => {
  const sound = await loadFlushed(audio, WAV);
  const controller = new AbortController();
  const add = vi.spyOn(controller.signal, "addEventListener");
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const error = new DOMException("Cannot create source", "InvalidStateError");
  vi.spyOn(fake.ctx(), "createBufferSource").mockImplementationOnce(() => {
    throw error;
  });

  expect(() => sound.play({ signal: controller.signal })).toThrow(error);
  expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[0]?.[1]);
  const stop = vi.spyOn(sound.nativeHowl, "stop");
  controller.abort();
  expect(stop).not.toHaveBeenCalled();
});

it("detaches the abort listener on disposal if configuring a started voice throws", async () => {
  const sound = await loadFlushed(audio, WAV);
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const error = new Error("Cannot set rate");
  vi.spyOn(sound.nativeHowl, "rate").mockImplementationOnce(() => {
    throw error;
  });

  expect(() => sound.play({ signal: controller.signal })).toThrow(error);
  expect(sound.nativeHowl.playing()).toBe(true);
  sound.dispose();
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  const stop = vi.spyOn(sound.nativeHowl, "stop");
  controller.abort();
  expect(stop).not.toHaveBeenCalled();
});

it("keeps a voice abortable when its end listener switches off looping", async () => {
  const sound = await loadFlushed(audio, WAV);
  const controller = new AbortController();
  const id = sound.play({ loop: true, signal: controller.signal });
  sound.nativeHowl.once("end", () => sound.nativeHowl.loop(false, id), id);

  await vi.advanceTimersByTimeAsync(10_001);
  expect(sound.nativeHowl.loop(id)).toBe(false);
  expect(sound.nativeHowl.playing(id)).toBe(true);
  controller.abort();
  expect(sound.nativeHowl.playing(id)).toBe(false);
});
