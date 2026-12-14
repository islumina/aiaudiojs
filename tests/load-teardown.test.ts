import { type Howl, Howler } from "howler";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AudioDisposedError, AudioError, createAudio } from "../src/index.js";
import {
  installFakeWebAudio,
  loadFlushed,
  quietHowler,
  resetHowler,
  WAV,
} from "../test/fake-web-audio.js";

let fake: ReturnType<typeof installFakeWebAudio>;

beforeEach(() => {
  vi.useFakeTimers();
  fake = installFakeWebAudio();
  quietHowler(Howler);
});

afterEach(() => {
  resetHowler(Howler);
  fake.restore();
  vi.useRealTimers();
});

it("releases a failed preload from Howler without unloading a sibling", async () => {
  const audio = createAudio({ autoUnlock: false });
  const sibling = await loadFlushed(audio, WAV);
  const registry = (Howler as unknown as { _howls: unknown[] })._howls;
  await expect(audio.load("data:audio/wav;base64,@@@")).rejects.toBeInstanceOf(AudioError);
  expect(registry.map((howl) => howl === sibling.nativeHowl)).toEqual([true]);
  audio.dispose();
});

it.each(["abort", "dispose"] as const)("honours %s inside decodeAudioData", async (action) => {
  const audio = createAudio({ autoUnlock: false });
  const controller = new AbortController();
  vi.spyOn(fake.ctx(), "decodeAudioData").mockImplementationOnce(async () => {
    if (action === "abort") controller.abort();
    else audio.dispose();
    return { duration: 10 };
  });
  const load = audio.load(WAV, controller.signal);
  const result = load.catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(10);
  if (action === "abort") expect(await result).toMatchObject({ name: "AbortError" });
  else expect(await result).toBeInstanceOf(AudioDisposedError);
  expect((Howler as unknown as { _howls: unknown[] })._howls).toHaveLength(0);
  audio.dispose();
});

it("constructs no Howl if registration immediately aborts the load", async () => {
  const audio = createAudio({ autoUnlock: false });
  const controller = new AbortController();
  const add = controller.signal.addEventListener.bind(controller.signal);
  vi.spyOn(controller.signal, "addEventListener").mockImplementationOnce((...args) => {
    add(...args);
    controller.abort();
  });
  const registry = (Howler as unknown as { _howls: Howl[] })._howls;
  const push = vi.spyOn(registry, "push");
  const result = audio.load(WAV, controller.signal).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(10);
  expect(await result).toMatchObject({ name: "AbortError" });
  expect(push).not.toHaveBeenCalled();
  audio.dispose();
});

it("unloads a Howl if disposal runs inside its constructor", async () => {
  const audio = createAudio({ autoUnlock: false });
  const registry = (Howler as unknown as { _howls: Howl[] })._howls;
  vi.spyOn(registry, "push").mockImplementationOnce((howl) => {
    const length = Array.prototype.push.call(registry, howl);
    audio.dispose();
    return length;
  });
  const result = audio.load(WAV).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(10);
  expect(await result).toBeInstanceOf(AudioDisposedError);
  expect(registry).toHaveLength(0);
});
