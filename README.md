# aiaudiojs

Thin Web Audio shell over Howler.js with ai*js lifecycle conventions: idempotent `dispose()`, `AbortSignal` support, explicit `unlock()`, and first-class `crossfade()`.

> **Status: 0.7.3 - stable 1.0-track surface.** Howler remains a peer dependency; the package ships the root entry only.

## Install

```bash
pnpm add aiaudiojs howler@2.2.4
```

The Howler peer is pinned to 2.2.4 because the Web Audio playback race fixes rely on its private `_onresume` queue and `_playLock` flag, and the iOS idle fix on `state`, `_resumeAfterSuspend` and `_autoResume()`. Before widening the range, rerun the “Web Audio playback races” tests in `test/howler-real.test.ts` against the new Howler version.

```ts
import { createAudio } from "aiaudiojs";
```

## Quick Start

```ts
const audio = createAudio({ volume: 0.8 });

button.addEventListener("click", async () => {
  await audio.unlock();
  const laser = await audio.load("/sfx/laser.ogg");
  const id = laser.play({ volume: 0.5 });
  laser.fade(0.5, 0, 250, id);
});

window.addEventListener("beforeunload", () => audio.disposeAll());
```

`autoUnlock` defaults to `true` and attaches `touchend`, `pointerup`, and `keydown` listeners (activation-triggering events per the HTML spec — `touchstart` is not one, so browsers refuse `resume()` from it). Each gesture retries `resume()` until the context is running. If Howler has no AudioContext when a gesture arrives, the listeners detach immediately. Browsers still require the resume attempt to happen inside a real user gesture; call `audio.unlock()` from your first trusted UI event when in doubt.

## Core API

- `createAudio(options?)` returns an `Audio` controller. Options: `autoUnlock`, `volume`, `resumeOnVisibility`.
- `audio.unlock()` tries to resume Howler's shared `AudioContext`. The promise can resolve even if the context is still suspended.
- `audio.load(url, signal?)` resolves to a reusable `Sound`; `AbortSignal` rejects with `AbortError`.
- `sound.play(options?)` returns Howler's numeric sound id. `PlayOptions.volume` is per-sound gain and defaults to `1`; the Audio instance master volume is applied globally by Howler. A non-finite `rate` throws `AudioError` before any voice starts.
- `sound.pause(id?)`, `sound.stop(id?)`, `sound.resume(id?)`, `sound.dispose()`.
- `sound.fade(from, to, ms, id?)` needs `from` / `to` as finite numbers in `[0, 1]` and `ms` as a finite number `>= 0`; otherwise the promise rejects with `AudioError`. It never throws synchronously. Delays above 2^31-1 ms (about 24.8 days) are clamped.
- `audio.crossfade(from, to, { duration, curve, signal, loop })` supports `linear` and `equal-power`. When `duration` (seconds) elapses it stops the `from` voices that were playing when it started. `audio.crossfade(from, to, { duration: 2, loop: true })` starts the incoming voice looping. `audio.crossfade(s, s, { duration: 2 })` restarts `s` under a crossfade.
- `audio.disposeAll()` unloads every managed sound, rejects in-flight loads with `AudioDisposedError`, and removes unlock/visibility listeners.

## Sharp Edges

- Howler volume is global. Multiple `Audio` instances can overwrite each other's master volume; prefer one controller per app or scene.
- An aborted `load()` rejects with `AbortError` and unloads the Howl; a late Howler `load` event after the abort is ignored, so no `Sound` is created.
- An `equal-power` crossfade throws `AudioError` if Web Audio is unavailable or the incoming voice has no gain node. You can retry with `linear`. An outgoing voice without a gain node stops at the end without fading.
- The `linear` crossfade path delegates to `Howl.fade()`. Aborting clears this wrapper's timer, but Howler's internal ramp cannot be cancelled.
- Aborting a crossfade stops nothing: after an abort the caller owns both voices; stop or re-fade `from` yourself.
- URLs are passed directly to Howler. Validate untrusted URLs before calling `load()`.
- Howler detects the codec from the URL extension or the MIME type of a `data:` URI. A bare `blob:` URL provides neither, so `load()` rejects with `AudioError` (`No codec support`). For a WAV blob, append `#x.wav` or use a `data:audio/wav;base64,...` URI.

  ```ts
  const url = URL.createObjectURL(blob);
  const sound = await audio.load(url + "#x.wav");
  ```

## AI Context

- Short guide for AI agents: [`llms.txt`](llms.txt)
- Full generated context: [`llms-full.txt`](llms-full.txt)
- Stability contract: [`STABILITY.md`](https://github.com/islumina/aiaudiojs/blob/main/STABILITY.md)
- Current review backlog: [`REVIEW.md`](https://github.com/islumina/aiaudiojs/blob/main/REVIEW.md)
- Release history: [`CHANGELOG.md`](https://github.com/islumina/aiaudiojs/blob/main/CHANGELOG.md)

## License

MIT
