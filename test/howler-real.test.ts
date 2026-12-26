// aiaudiojs — regression suite against the REAL howler core.
//
// Environment: happy-dom. Every other test file vi.mock()s howler; this one
// runs howler 2.2.4 itself over a stub AudioContext (see fake-web-audio.ts), so
// it pins wrapper bugs that only show up with Howler's actual event timing,
// buffer cache and play-lock queuing.

import { Howler } from "howler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Audio, Sound } from "../src/index.js";
import { AudioDisposedError, AudioError, createAudio } from "../src/index.js";
import {
  active,
  installFakeWebAudio,
  loadFlushed,
  quietHowler,
  resetHowler,
  settledWithin,
  voices,
  WAV,
  WAV2,
  WAV3,
} from "./fake-web-audio.js";

let fake: ReturnType<typeof installFakeWebAudio> | undefined;

afterEach(() => {
  resetHowler(Howler);
  fake?.restore();
  fake = undefined;
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// R1. load() when Howler emits load / loaderror inside `Howl.load()`
// ---------------------------------------------------------------------------

describe("R1. load() with a synchronous Howler emit inside Howl.load()", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
  });

  it("R1a. a second load() of the same URL (buffer-cache hit) still resolves", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const p1 = audio.load(WAV);
    expect(await settledWithin(p1, 50)).toBe("resolved");
    // Cache hit: loadSound -> _emit('load') runs inside Howl.load().
    const p2 = audio.load(WAV);
    const howls = (Howler as unknown as { _howls: Array<{ state: () => string }> })._howls;
    expect(howls[howls.length - 1]?.state()).toBe("loaded");
    expect(await settledWithin(p2, 5000)).toBe("resolved");
    audio.disposeAll();
  });

  it("R1b. a URL without an extension ('No codec support', emitted synchronously) rejects with AudioError", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = audio.load("/api/sound?id=5");
    p.catch(() => {});
    expect(warn).toHaveBeenCalled();
    expect(await settledWithin(p, 5000)).toBe("rejected");
    await expect(p).rejects.toBeInstanceOf(AudioError);
    audio.disposeAll();
  });

  it("detects WAV from a blob URL fragment or data URI, but not a bare blob URL", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const url = "blob:https://example.org/8b77c063-5414-424b-a902-a5211a596b63";
    // Stub transport only. Howler selects the codec before sending an XHR.
    const send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
      this: XMLHttpRequest,
    ) {
      this.dispatchEvent(new ProgressEvent("load"));
    });
    const failure = audio.load(url);
    const rejected = expect(failure).rejects.toBeInstanceOf(AudioError);
    await vi.advanceTimersByTimeAsync(20);
    await rejected;
    await expect(failure).rejects.toThrow("No codec support");
    expect(send).not.toHaveBeenCalled();
    await loadFlushed(audio, `${url}#x.wav`);
    expect(send).toHaveBeenCalledTimes(1);
    await loadFlushed(audio, WAV);
    audio.disposeAll();
  });

  it("R1c. a malformed base64 data URI (preload throws) rejects with AudioError, not a raw DOMException", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const err = await audio.load("data:audio/wav;base64,@@@not-base64@@@").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AudioError);
    const ac = new AbortController();
    const removeSpy = vi.spyOn(ac.signal, "removeEventListener");
    await expect(
      audio.load("data:audio/wav;base64,@@@not-base64@@@", ac.signal),
    ).rejects.toBeInstanceOf(AudioError);
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R2. unlock() with no AudioContext (HTML5 fallback / SSR / jsdom)
// ---------------------------------------------------------------------------

describe("R2. unlock() without an AudioContext", () => {
  it("R2a. resolves (never throws) when Howler.ctx is null", async () => {
    expect(typeof (globalThis as Record<string, unknown>).AudioContext).toBe("undefined");
    const audio = createAudio({ autoUnlock: false });
    const H = Howler as unknown as { ctx: unknown; usingWebAudio: boolean };
    // Real Howler models "no context" as null, never undefined.
    expect(H.ctx).toBeNull();
    expect(H.usingWebAudio).toBe(false);
    let p: Promise<void> | undefined;
    expect(() => {
      p = audio.unlock();
    }).not.toThrow();
    await expect(p).resolves.toBeUndefined();
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R3. disposeAll() racing an in-flight load()
// ---------------------------------------------------------------------------

describe("R3. disposeAll() racing an in-flight load()", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
  });

  it("R3a. a load started before disposeAll() rejects with AudioDisposedError and unloads its Howl", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const p = audio.load(WAV); // decode in flight
    let state = "pending";
    p.then(
      () => {
        state = "resolved";
      },
      () => {
        state = "rejected";
      },
    );
    audio.disposeAll();
    // Settled by the dispose itself — no timer (Howler's deferred `load`
    // emit) has run yet.
    await Promise.resolve();
    expect(state).toBe("rejected");
    expect(await settledWithin(p, 50)).toBe("rejected");
    await expect(p).rejects.toBeInstanceOf(AudioDisposedError);
    expect((Howler as unknown as { _howls: unknown[] })._howls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// R5. equal-power crossfade while the AudioContext is not running
// ---------------------------------------------------------------------------

describe("R5. equal-power crossfade while the AudioContext is suspended", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // resume() never settles: no user gesture has arrived yet.
    fake = installFakeWebAudio("suspended", () => new Promise<void>(() => {}));
  });

  it("R5a. throws an AudioError that does not blame the HTML5 fallback, and starts no voice", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const H = Howler as unknown as { state: string; usingWebAudio: boolean };
    expect(H.usingWebAudio).toBe(true);
    expect(H.state).toBe("suspended");
    const from = await loadFlushed(audio, WAV);
    const to = await loadFlushed(audio, WAV2);
    expect((from.nativeHowl as unknown as { _webAudio: boolean })._webAudio).toBe(true);
    const fromId = from.play({ loop: true });
    const fv = voices(from).find((v) => v._id === fromId);
    // Queued behind once('resume'): paused but not ended.
    expect(fv?._paused).toBe(true);
    expect(fv?._ended).toBe(false);
    let err: unknown;
    try {
      audio.crossfade(from, to, { duration: 1, curve: "equal-power" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AudioError);
    expect((err as AudioError).message).not.toContain("HTML5 fallback");
    // Nothing was queued on `to`.
    expect(voices(to).every((v) => v._ended)).toBe(true);
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R6. play() with a single paused voice
// ---------------------------------------------------------------------------

describe("R6. play() with a single paused voice", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
  });

  it("R6a. play() starts a NEW voice and leaves the paused one untouched", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const bgm = await loadFlushed(audio, WAV);
    const a = bgm.play({ loop: true, volume: 0.3 });
    await vi.advanceTimersByTimeAsync(1);
    bgm.pause(a);
    const va = voices(bgm).find((v) => v._id === a);
    expect(va).toMatchObject({ _paused: true, _ended: false, _loop: true, _volume: 0.3 });
    const b = bgm.play();
    expect({
      newVoice: b !== a,
      voiceCount: voices(bgm).length,
      aStillPaused: va?._paused,
      aLoop: va?._loop,
      aVolume: va?._volume,
      resumeA: bgm.resume(a),
    }).toEqual({
      newVoice: true,
      voiceCount: 2,
      aStillPaused: true,
      aLoop: true,
      aVolume: 0.3,
      resumeA: a,
    });
    audio.disposeAll();
  });

  it("R6b. a linear crossfade into a Sound with one paused voice starts a fresh voice", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const other = await loadFlushed(audio, WAV);
    const menu = await loadFlushed(audio, WAV2);
    other.play({ loop: true });
    const m = menu.play({ loop: true });
    await vi.advanceTimersByTimeAsync(1);
    menu.pause(m);
    const vm = voices(menu).find((v) => v._id === m);
    audio.crossfade(other, menu, { duration: 1 }).catch(() => {});
    expect(vm).toMatchObject({ _paused: true, _loop: true });
    expect(active(menu)).toHaveLength(1);
    expect(active(menu)[0]?._id).not.toBe(m);
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R9. resume() before the first gesture (play queued behind the context)
// ---------------------------------------------------------------------------

describe("R9. resume() while a play is queued behind a suspended context", () => {
  let resumeNow: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    // One shared deferred = one user gesture.
    const gate = new Promise<void>((r) => {
      resumeNow = () => {
        if (fake !== undefined) fake.ctx().state = "running";
        r();
      };
    });
    fake = installFakeWebAudio("suspended", () => gate);
  });

  async function run(callResume: boolean) {
    const f = fake as NonNullable<typeof fake>;
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const bgm = await loadFlushed(audio, WAV);
    const id = bgm.play({ loop: true });
    const v = voices(bgm).find((x) => x._id === id);
    expect(v?._paused).toBe(true);
    expect(v?._ended).toBe(false);
    // The caller never paused anything.
    const resumeReturned = callResume ? bgm.resume() : undefined;
    const resumeIdReturned = callResume ? bgm.resume(id) : undefined;
    resumeNow();
    await vi.advanceTimersByTimeAsync(10);
    const started = f.ctx().sources.filter((s) => s.start.mock.calls.length > 0);
    bgm.stop(id);
    const stoppedAll = started.every((s) => s.stop.mock.calls.length > 0);
    audio.disposeAll();
    return { resumeReturned, resumeIdReturned, started: started.length, stoppedAll };
  }

  it("R9a. control (no resume()): one buffer source starts and stop() silences it", async () => {
    expect(await run(false)).toEqual({
      resumeReturned: undefined,
      resumeIdReturned: undefined,
      started: 1,
      stoppedAll: true,
    });
  });

  it("R9b. resume() / resume(id) do not re-play a queued voice; one buffer source per voice", async () => {
    expect(await run(true)).toEqual({
      resumeReturned: -1,
      resumeIdReturned: -1,
      started: 1,
      stoppedAll: true,
    });
  });

  it("R9c. once the queued voice has started, a genuine pause + resume() resumes it", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const bgm = await loadFlushed(audio, WAV);
    const id = bgm.play({ loop: true });
    resumeNow();
    await vi.advanceTimersByTimeAsync(10);
    bgm.pause(id);
    expect(bgm.resume()).toBe(id);
    expect(active(bgm).map((v) => v._id)).toEqual([id]);
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R10. Howler gain writes during an equal-power ramp (spec-faithful AudioParam)
// ---------------------------------------------------------------------------

describe("R10. Howler gain writes during an equal-power ramp", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Every FakeParam enforces the spec's curve-overlap rule.
    fake = installFakeWebAudio("running");
  });

  async function setup(): Promise<{ audio: Audio; a: Sound; b: Sound; c: Sound }> {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const a = await loadFlushed(audio, WAV);
    const b = await loadFlushed(audio, WAV2);
    const c = await loadFlushed(audio, WAV3);
    a.play({ loop: true });
    await vi.advanceTimersByTimeAsync(1);
    const p = audio.crossfade(a, b, { duration: 4, curve: "equal-power" });
    p.catch(() => {});
    // 1 s into the 4 s ramp.
    (fake as NonNullable<typeof fake>).ctx().currentTime = 1;
    return { audio, a, b, c };
  }

  it("R10a. Sound.fade() on the incoming sound mid-ramp returns a promise instead of throwing", async () => {
    const { audio, b } = await setup();
    let threw: unknown;
    try {
      b.fade(1, 0.5, 200).catch(() => {});
    } catch (e) {
      threw = e;
    }
    expect(threw).toBeUndefined();
    audio.disposeAll();
  });

  it("R10b. a linear crossfade b -> c mid-ramp does not throw", async () => {
    const { audio, b, c } = await setup();
    let threw: unknown;
    try {
      audio.crossfade(b, c, { duration: 1 }).catch(() => {});
    } catch (e) {
      threw = e;
    }
    expect(threw).toBeUndefined();
    expect(active(c)).toHaveLength(1);
    audio.disposeAll();
  });

  it("R10c. pause + resume of the incoming voice mid-ramp does not throw", async () => {
    const { audio, b } = await setup();
    const id = active(b)[0]?._id as number;
    b.pause(id);
    let threw: unknown;
    try {
      b.resume(id);
    } catch (e) {
      threw = e;
    }
    expect(threw).toBeUndefined();
    audio.disposeAll();
  });

  it("R10d. aborting mid-ramp freezes the gain without throwing and resolves", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const a = await loadFlushed(audio, WAV);
    const b = await loadFlushed(audio, WAV2);
    a.play({ loop: true });
    await vi.advanceTimersByTimeAsync(1);
    const ctrl = new AbortController();
    const p = audio.crossfade(a, b, { duration: 1, curve: "equal-power", signal: ctrl.signal });
    (fake as NonNullable<typeof fake>).ctx().currentTime = 0.4;
    expect(() => ctrl.abort()).not.toThrow();
    expect(await settledWithin(p, 10)).toBe("resolved");
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R11. crossfade completion on the real howler voice pool (0.6.0)
// ---------------------------------------------------------------------------

describe("R11. crossfade completion stops the outgoing voices", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
  });

  for (const curve of ["linear", "equal-power"] as const) {
    it(`R11a (${curve}). a looping \`from\` is stopped at completion; \`loop: true\` keeps the incoming voice looping`, async () => {
      const audio = createAudio({ autoUnlock: false });
      quietHowler(Howler);
      const a = await loadFlushed(audio, WAV);
      const b = await loadFlushed(audio, WAV2);
      const aId = a.play({ loop: true });
      await vi.advanceTimersByTimeAsync(1);
      const p = audio.crossfade(a, b, { duration: 1, curve, loop: true });
      const [bVoice] = active(b);
      expect(await settledWithin(p, 1000)).toBe("resolved");
      expect(voices(a).find((v) => v._id === aId)).toMatchObject({ _ended: true, _paused: true });
      expect(active(a)).toHaveLength(0);
      expect(active(b).map((v) => v._id)).toEqual([bVoice?._id]);
      expect(b.nativeHowl.loop(bVoice?._id as number)).toBe(true);
      audio.disposeAll();
    });

    it(`R11b (${curve}). crossfade(s, s) stops the old voice and keeps the new one`, async () => {
      const audio = createAudio({ autoUnlock: false });
      quietHowler(Howler);
      const s = await loadFlushed(audio, WAV);
      const old = s.play({ loop: true });
      await vi.advanceTimersByTimeAsync(1);
      const p = audio.crossfade(s, s, { duration: 1, curve, loop: true });
      expect(await settledWithin(p, 1000)).toBe("resolved");
      const live = active(s);
      expect(live).toHaveLength(1);
      expect(live[0]?._id).not.toBe(old);
      expect(voices(s).find((v) => v._id === old)?._ended).toBe(true);
      audio.disposeAll();
    });

    it(`R11c (${curve}). an outgoing voice that ends and whose pool slot Howler recycles mid-crossfade is not stopped at completion`, async () => {
      const audio = createAudio({ autoUnlock: false });
      quietHowler(Howler);
      const a = await loadFlushed(audio, WAV);
      const b = await loadFlushed(audio, WAV2);
      const old = a.play();
      await vi.advanceTimersByTimeAsync(1);
      const p = audio.crossfade(a, b, { duration: 1, curve });
      await vi.advanceTimersByTimeAsync(300);
      // The outgoing voice ends early (a natural `end` parks it the same way),
      // and Howler's `_inactiveSound()` then recycles that Sound object for the
      // next play() with a fresh `_id`. The completion stop must target the
      // ids captured at crossfade start, not the objects' current `_id`.
      a.stop(old);
      const fresh = a.play({ loop: true });
      expect(fresh).not.toBe(old);
      expect(voices(a).find((v) => v._id === old)).toBeUndefined();
      expect(await settledWithin(p, 1000)).toBe("resolved");
      expect(active(a).map((v) => v._id)).toEqual([fresh]);
      audio.disposeAll();
    });
  }
});

// ---------------------------------------------------------------------------
// R12. non-finite numbers never reach Web Audio (0.6.0)
// ---------------------------------------------------------------------------

describe("R12. non-finite play rate / fade values", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
  });

  it("R12a. play({ rate: NaN }) throws AudioError and starts no buffer source", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const s = await loadFlushed(audio, WAV);
    const f = fake as NonNullable<typeof fake>;
    const before = f.ctx().sources.length;
    expect(() => s.play({ rate: Number.NaN })).toThrow(AudioError);
    expect(f.ctx().sources.length).toBe(before);
    expect(active(s)).toHaveLength(0);
    audio.disposeAll();
  });

  it("R12b. fade(NaN, ...) rejects AudioError instead of throwing Web Audio's TypeError", async () => {
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const s = await loadFlushed(audio, WAV);
    const id = s.play();
    await vi.advanceTimersByTimeAsync(1);
    let p: Promise<void> | undefined;
    expect(() => {
      p = s.fade(Number.NaN, 0, 100, id);
    }).not.toThrow();
    await expect(p).rejects.toBeInstanceOf(AudioError);
    audio.disposeAll();
  });
});

// ---------------------------------------------------------------------------
// R13. resume() twice on a paused voice while the context is suspended
// ---------------------------------------------------------------------------

describe("R13. repeated resume() of a paused voice behind a suspended context", () => {
  it("R13a. resume() called twice while the context is suspended starts ONE buffer source", async () => {
    vi.useFakeTimers();
    let open!: () => void;
    const gate = new Promise<void>((r) => {
      open = () => {
        if (fake !== undefined) fake.ctx().state = "running";
        r();
      };
    });
    fake = installFakeWebAudio("running", () => gate);
    const f = fake;
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const bgm = await loadFlushed(audio, WAV);
    const id = bgm.play({ loop: true });
    await vi.advanceTimersByTimeAsync(10);
    bgm.pause(id);
    await vi.advanceTimersByTimeAsync(10);
    const before = f.ctx().sources.filter((s) => s.start.mock.calls.length > 0).length;
    f.ctx().state = "suspended";
    (Howler as unknown as { state: string }).state = "suspended";
    bgm.resume(id);
    bgm.resume();
    open();
    await vi.advanceTimersByTimeAsync(10);
    const started = f.ctx().sources.filter((s) => s.start.mock.calls.length > 0);
    bgm.stop(id);
    const orphans = started.filter((s) => s.stop.mock.calls.length === 0).length;
    audio.disposeAll();
    expect({ newStarts: started.length - before, orphans }).toEqual({ newStarts: 1, orphans: 0 });
  });
});

// ---------------------------------------------------------------------------
// R14. a zero-length or flat fade never reaches Howl.fade()
// ---------------------------------------------------------------------------

describe("R14. fade() with from === to or ms === 0", () => {
  it("R14a. fade(v, v, 0) leaves the voice volume finite", async () => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const s = await loadFlushed(audio, WAV);
    const id = s.play({ loop: true, volume: 0.5 });
    await vi.advanceTimersByTimeAsync(10);
    await Promise.all([s.fade(0.5, 0.5, 0, id), vi.advanceTimersByTimeAsync(50)]);
    const vol = voices(s).find((v) => v._id === id)?._volume;
    let err: unknown;
    try {
      s.pause(id);
      s.resume(id);
    } catch (e) {
      err = e;
    }
    audio.disposeAll();
    expect({ vol, err }).toEqual({ vol: 0.5, err: undefined });
  });

  it("R14b. fade(v, v, ms > 0) sets the volume without Howl.fade() and still resolves at ms", async () => {
    vi.useFakeTimers();
    fake = installFakeWebAudio("running");
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const s = await loadFlushed(audio, WAV);
    const id = s.play({ loop: true, volume: 0.25 });
    await vi.advanceTimersByTimeAsync(10);
    const fadeSpy = vi.spyOn(s.nativeHowl, "fade");
    let settled = false;
    void s.fade(0.75, 0.75, 100, id).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(99);
    const early = settled;
    await vi.advanceTimersByTimeAsync(1);
    const vol = voices(s).find((v) => v._id === id)?._volume;
    audio.disposeAll();
    expect({ called: fadeSpy.mock.calls.length, vol, early, settled }).toEqual({
      called: 0,
      vol: 0.75,
      early: false,
      settled: true,
    });
  });
});

describe("Web Audio playback races", () => {
  async function setup() {
    vi.useFakeTimers();
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    fake = installFakeWebAudio("running", () => promise);
    const audio = createAudio({ autoUnlock: false });
    quietHowler(Howler);
    const sound = await loadFlushed(audio, WAV);
    const ctx = fake.ctx();
    const suspend = () => {
      ctx.state = "suspended";
      (Howler as unknown as { state: string }).state = "suspended";
    };
    const unlock = async () => {
      ctx.state = "running";
      resolve();
      await promise;
    };
    return { audio, sound, ctx, suspend, unlock };
  }

  for (const timing of ["before resume", "after resume dispatch"] as const) {
    it(`disposeAll ${timing} stops the loop and cancels the queued start`, async () => {
      const { audio, sound, ctx, suspend, unlock } = await setup();
      sound.play({ loop: true });
      await vi.advanceTimersByTimeAsync(10);
      const loop = ctx.sources.find((source) => source.loop && !source.stop.mock.calls.length);
      const before = ctx.sources.length;
      expect(loop?.start).toHaveBeenCalledOnce();
      suspend();
      sound.play();
      if (timing === "after resume dispatch") await unlock();
      audio.disposeAll();
      if (timing === "before resume") await unlock();
      await vi.advanceTimersByTimeAsync(10);
      expect(loop?.stop).toHaveBeenCalledOnce();
      expect(ctx.sources).toHaveLength(before);
    });
  }

  it("an older play notification cannot clear a pending resume", async () => {
    const { audio, sound, ctx, suspend, unlock } = await setup();
    const id = sound.play();
    sound.pause(id);
    suspend();
    expect(sound.resume(id)).toBe(id);
    await vi.advanceTimersByTimeAsync(10);
    const duplicate = sound.resume(id);
    const before = ctx.sources.length;
    await unlock();
    await vi.advanceTimersByTimeAsync(10);
    sound.stop(id);
    audio.disposeAll();
    const started = ctx.sources.slice(before).filter((source) => source.start.mock.calls.length);
    const active = started.filter((source) => !source.stop.mock.calls.length);
    expect({ duplicate, starts: started.length, active: active.length }).toEqual({
      duplicate: -1,
      starts: 1,
      active: 0,
    });
  });

  it("a play listener can pause and resume the just-started voice", async () => {
    const { audio, sound, suspend, unlock } = await setup();
    suspend();
    const id = sound.play();
    let resumed: number | undefined;
    sound.nativeHowl.once(
      "play",
      () => {
        sound.pause(id);
        resumed = sound.resume(id);
      },
      id,
    );
    await unlock();
    await vi.advanceTimersByTimeAsync(10);
    expect(resumed).toBe(id);
    expect(sound.nativeHowl.playing(id)).toBe(true);
    audio.disposeAll();
  });
});

describe("Web Audio playback races after 30 idle seconds", () => {
  const runtime = Howler as typeof Howler & { state: string; _resumeAfterSuspend?: boolean };
  let audio: Audio;
  let autoUnlock: boolean;
  let autoSuspend: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    autoUnlock = Howler.autoUnlock;
    autoSuspend = Howler.autoSuspend;
    Howler.autoUnlock = false;
    Howler.autoSuspend = true;
  });

  afterEach(() => {
    audio.disposeAll();
    Howler.autoUnlock = autoUnlock;
    Howler.autoSuspend = autoSuspend;
    runtime._resumeAfterSuspend = false;
  });

  async function idle(initial = "suspended") {
    fake = installFakeWebAudio(initial);
    audio = createAudio();
    const ctx = fake.ctx();
    if (initial === "suspended") {
      // WebKit never completes the suspension of a context that has never run.
      vi.spyOn(ctx, "suspend").mockImplementationOnce(() => new Promise<void>(() => {}));
    }
    const sound = await loadFlushed(audio, WAV);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runtime.state).toBe(initial === "suspended" ? "suspending" : "suspended");
    return { sound, ctx };
  }

  it("starts a play immediately after unlock", async () => {
    const { sound, ctx } = await idle();
    await audio.unlock();
    sound.play();
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]?.start).toHaveBeenCalledOnce();
    expect(Howler.autoSuspend).toBe(true);
  });

  it("starts a voice queued during unlock exactly once and can idle again", async () => {
    const { sound, ctx } = await idle();
    const unlocking = audio.unlock();
    sound.play();
    expect(ctx.sources).toHaveLength(0);
    await unlocking;
    await vi.advanceTimersByTimeAsync(10);
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]?.start).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(41_000);
    expect(runtime.state).toBe("suspended");
  });

  for (const event of ["pointerup", "visibilitychange"]) {
    it(`wakes queued playback on ${event}`, async () => {
      const { sound, ctx } = await idle();
      sound.play();
      document.dispatchEvent(new Event(event));
      await vi.advanceTimersByTimeAsync(10);
      expect(ctx.sources).toHaveLength(1);
      expect(ctx.sources[0]?.start).toHaveBeenCalledOnce();
    });
  }

  it("leaves a completed suspension to Howler", async () => {
    const { sound, ctx } = await idle("running");
    await audio.unlock();
    expect(runtime.state).toBe("suspended");
    sound.play();
    await vi.advanceTimersByTimeAsync(10);
    expect(ctx.sources[0]?.start).toHaveBeenCalledOnce();
  });

  it("lets a suspension finish while unlock is pending", async () => {
    fake = installFakeWebAudio("running");
    audio = createAudio();
    const ctx = fake.ctx();
    const sound = await loadFlushed(audio, WAV);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(ctx, "suspend").mockReturnValueOnce(pending);
    vi.spyOn(ctx, "resume").mockReturnValueOnce(pending);
    await vi.advanceTimersByTimeAsync(30_000);
    const unlocking = audio.unlock();
    sound.play();
    expect(runtime.state).toBe("suspending");
    expect(ctx.sources).toHaveLength(0);
    finish();
    await unlocking;
    await vi.advanceTimersByTimeAsync(10);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]?.start).toHaveBeenCalledOnce();
  });

  it("stays best-effort when waking Howler throws", async () => {
    const { ctx } = await idle();
    const resume = ctx.resume.bind(ctx);
    vi.spyOn(ctx, "resume")
      .mockImplementationOnce(resume)
      .mockImplementationOnce(() => {
        throw new Error("refused");
      });
    await expect(audio.unlock()).resolves.toBeUndefined();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
  });

  it("does not start a disposed sound", async () => {
    const { sound, ctx } = await idle();
    sound.play();
    const unlocking = audio.unlock();
    sound.dispose();
    await unlocking;
    await vi.advanceTimersByTimeAsync(10);
    expect(ctx.sources).toHaveLength(0);
  });
});
