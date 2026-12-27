# Changelog

All notable changes to aiaudiojs are summarized here. Older entries are intentionally compact so AI agents read current behavior first.

## [1.0.0] - 2026-12-27

The first stable release. The code is the same as in 0.7.4.

### Documentation

- STABILITY.md states what 1.0 covers.

## [0.7.4] - 2026-12-26

- Docs: Correct the crossfade examples and clarify unlock behaviour and equal-power gain node requirements.
- `engines.node` is now `>=18.0.0` (was `>=22.0.0`). The shipped code runs on Node 18 and 20; only the build and test tools need Node 22. With the old range, `npm install aiaudiojs` on Node 18 or 20 installed 0.6.0 without a warning. CI now loads every entry point on Node 18 and 20.
- Docs: `llms.txt` is now a short guide with imports, an example and the rules that signatures do not show. `llms-full.txt` no longer repeats the changelog and the contributor rules.

## [0.7.3] - 2026-12-26

- Fix silent playback on iOS Safari when Howler tries to suspend an unused AudioContext after 30 idle seconds. Unlocking, a gesture or returning to a visible page now releases queued voices once the context runs.

- Document how to load synthesised WAV audio using a `blob:` URL with a `#x.wav` fragment or a `data:` URI.

## [0.7.2] - 2026-12-23

- A failed or cancelled preload releases its Howl immediately, including when disposal or abort occurs during setup.
- A synchronous playback failure detaches its abort listener. If Howler already started the voice, it remains abortable and disposal releases its listener.
- Changing the loop flag in an end listener keeps cancellation attached until the voice actually ends.
- Aborting an equal-power crossfade skips disposed and recycled voices and freezes the surviving participants.
- A crossfade observes an abort during startup. A failed abort-listener registration rejects without leaving a completion timer that later stops the outgoing voice.
- Document that the volume getter returns the controller’s last setting and the setter updates Howler’s shared gain.
- Document the millisecond overflow check and which outgoing voices receive a linear fade.
- Document that a gesture also removes auto-unlock listeners when Howler has no AudioContext.
- Link the package documentation to stability, review and release notes available outside the npm tarball.

## [0.7.1] - 2026-12-10

- Fixed: `Sound.play({ signal })` now attaches `signal.addEventListener` before starting a Howler voice, and `Audio.load(url, signal)` now attaches `signal.addEventListener` before constructing `new Howl(...)` or registering teardown (detaching it if `new Howl(...)` throws), so a malformed `signal` never orphans a playing voice, constructs an unloaded `Howl`, or throws during `dispose()`.

## [0.7.0] - 2026-12-10

### Breaking

- Narrowed the Howler peer range from `^2.2.4` to `2.2.4` (and pinned `devDependencies.howler` to `2.2.4`). Install `howler@2.2.4` for the Web Audio playback race fixes.
- `engines.node` is now `>=22.0.0` (was `>=18.0.0`). Node 18 and 20 are end-of-life and were never tested in CI. CI now runs Node 22, 24 and 26; releases publish from Node 26 (Active LTS).

### Changes

- Changed: the `dist/index.js` gzip budget rises from 2,600 B to 2,700 B (measured 2,676 B). The two Web Audio playback race fixes below add 68 B (2,668 B), and scoping linear `crossfade()` outgoing fades plus guarding `duration * 1000` finiteness adds 8 B; keeping the fixes minimal took priority over refactoring unrelated code to fit.
- Fixed: a queued Web Audio resume stays pending until its own source starts. An earlier play notification can no longer allow a duplicate start, and a play listener can immediately pause and resume the voice.
- Fixed: disposing a sound while another Web Audio play is waiting to start now stops its active loops and cancels the queued start, even after Howler has dispatched the resume event.
- Fixed: calling `resume()` twice on a paused voice while the `AudioContext` is suspended (Howler autoSuspend, an iOS interruption) no longer starts two buffer sources once the context resumes; the first `resume()` is now tracked like a queued `play()`, so the second skips that voice and returns `-1`, and `stop()` silences the one source that starts.
- Fixed: `Sound.fade(v, v, ms)` and `Sound.fade(from, to, 0)` now set the volume to `to` directly instead of calling `Howl.fade()`, whose zero-length division wrote `NaN` into the voice volume and whose `from === to` fade never completed, leaving a 4 ms interval running; the promise still resolves after `ms`. Through `nativeHowl`, these two calls now emit Howler's `volume` event instead of `fade`.
- Fixed: linear `crossfade()` now fades each captured outgoing voice by id (`from.nativeHowl.fade(1, 0, durationMs, id)`) instead of calling an un-scoped `fade(1, 0, durationMs)`, so `crossfade(s, s, ...)` never double-fades the newly started incoming voice.
- Fixed: `crossfade()` now checks `Number.isFinite(duration * 1000)` before calling `to.play()`, so a huge finite `duration` (e.g. `1e306`) rejects with `AudioError` without starting an orphaned incoming voice.

## [0.6.0] - 2026-09-29

### Breaking

- `Audio.crossfade()`: on normal completion both curves now stop the `from` voices that were playing when the call started, and the linear incoming fade covers only the voice the call starts, instead of leaving `from` at gain 0 forever (a looping track leaked and a later ping-pong crossfade ramped it back up); both curves now read Howler's `_sounds` for this, so an unsupported Howler shape throws `AudioError` on the linear curve too. Migration: if you relied on `from` playing on silently after the crossfade, call `from.play()` once the promise resolves (or crossfade back to it); after an abort nothing is stopped, so stop or re-fade `from` yourself.
- `Sound.fade()`: now rejects with `AudioError` when `from` or `to` is not a finite number in `[0, 1]` or `ms` is not a finite number `>= 0`, before `Howl.fade()` runs, and reports every failure as a rejection, because such values used to reach Web Audio and throw a raw `TypeError` after side effects (or were silently ignored by Howler above `1`). Migration: clamp volumes to `[0, 1]`, pass a finite `ms >= 0`, and handle failures with `.catch()` or `try { await sound.fade(...) }` instead of a synchronous `try`.
- `Audio.dispose()` / `Audio.disposeAll()`: an in-flight `load()` now rejects with `AudioDisposedError` and its Howl is unloaded at dispose time, instead of waiting for Howler's decode (which may never finish), so a decode failure after dispose also reports `AudioDisposedError` rather than `AudioError`. Migration: treat `AudioDisposedError` from `load()` as teardown, and match it wherever you matched `AudioError` for loads that can fail after dispose.

### Changes

- Added: `CrossfadeOptions.loop` (default `false`) starts the incoming voice looping on both curves; `crossfade(s, s)` is supported (the old voices of `s` stop at completion and the new one keeps playing).
- Changed: `AudioError` messages carry the `aiaudiojs: ` prefix (e.g. `aiaudiojs: cannot crossfade a disposed Sound`, `aiaudiojs: crossfade duration must be a finite number > 0`); match on the class plus a regex rather than the exact text.
- Changed: `dist/index.js` size budget raised from 2,500 B to 2,600 B (maintainer-approved for the 0.6.0 minor; measured 2,576 B after trimming) for fade validation, crossfade completion-stop and `loop`, `clampDelay`, and dispose-time load settling; itemised in `scripts/check-size.mjs`.
- Changed: the unit suites share one spec-faithful Howler mock (`test/howler-mock.ts`: play-lock queuing, the bare-`play()` resume branch, sync-emit and `ctx: null` modes, gain params that enforce the Web Audio curve-overlap and non-finite rules), and `pnpm typecheck` now really type-checks `test/`.
- Fixed: `load()` now settles even when Howler emits `load` / `loaderror` synchronously inside `new Howl()` (buffer-cache hits, missing/unsupported codecs, `Howler.noAudio`) — the lifecycle listeners are now passed as constructor options so they are attached before Howler can emit.
- Fixed: `unlock()` and equal-power `crossfade()` now treat `Howler.ctx === null` (real Howler's "no AudioContext" value, not `undefined`) as no context; `unlock()` no longer throws synchronously under the HTML5 fallback, SSR, or a jsdom-style test environment.
- Fixed: `disposeAll()` now rejects an in-flight `load()` with `AudioDisposedError` and unloads its Howl, instead of letting it resolve a live `Sound` that no later `disposeAll()` could reclaim.
- Fixed: an equal-power `crossfade()` whose abort-time gain freeze throws (e.g. an engine that keeps an in-progress `setValueCurveAtTime` on `cancelScheduledValues`) now still settles the returned promise instead of hanging forever.
- Fixed: equal-power `crossfade()` now reports a suspended/not-running `AudioContext` with its own `AudioError` instead of the misleading "HTML5 fallback active" message.
- Fixed: `Sound.play()` now always starts a new voice via the `__default` sprite — a bare Howler `play()` no longer resumes (and clobbers the volume/rate/loop of) the one existing paused voice.
- Fixed: `resume()` no longer replays a voice whose `play()` is still queued behind the AudioContext (play-locked or not yet running), which used to register a second Howler start and orphan the first buffer source.
- Fixed: equal-power `crossfade()` now schedules its sin/cos ramps as piecewise `linearRampToValueAtTime` points instead of `setValueCurveAtTime`, so a Howler gain write during the ramp (`Sound.fade`, `resume`, a following linear `crossfade`, `nativeHowl.volume`/`mute`) no longer throws a raw `NotSupportedError`.
- Fixed: `play({ signal })`'s teardown now reads the live per-id loop flag instead of the flag captured at `play()` time, so flipping `loop` via `nativeHowl` after `play()` no longer tears down (or leaks) the abort wiring at the wrong moment; a per-id `playerror` (HTML5 autoplay rejection) is now also treated as terminal cleanup.
- Fixed: `autoUnlock` now listens on activation-triggering events (`touchend` / `pointerup` / `keydown`) instead of `touchstart`, and keeps retrying on every such gesture until `Howler.ctx.resume()` actually leaves the context running.
- Fixed: `package.json` `exports` nests `types` under `import` and `require` (`require.types` points at `dist/index.d.cts`), so `node16` / `nodenext` CommonJS consumers no longer hit TS1479; `verify-exports` walks nested conditions.
- Fixed: `Sound.fade()` and `crossfade()` delays above 2,147,483,647 ms no longer overflow `setTimeout` and fire at once; one `clampDelay` helper clamps every timer delay (about 24.8 days).
- Fixed: `Sound.play()` throws `AudioError` for a non-finite `rate` before starting a voice, instead of Web Audio throwing a raw `TypeError` after the voice had started.
- Fixed: a `play()` queued behind Howler's play lock and then rejected with `playerror` (HTML5 autoplay) no longer leaves its `play` listener on the Howl.
- Fixed: `crossfade()` with a missing or non-object options argument now rejects with `AudioError`, and a non-`Sound` `from` / `to` throws `AudioError`, instead of a raw `TypeError`.
- Fixed: a non-numeric master `volume` from an untyped JavaScript caller now normalises to `0` like `NaN`, instead of being stored as `NaN`.
- Fixed: `crossfade()`'s completion stop targets the outgoing voice ids captured when the call started, not the captured Howler `Sound` objects' current `_id`; Howler recycles an ended voice's object for the next `play()` with a fresh id, so a `from` voice that ended mid-crossfade and was replaced by a new `from.play()` used to have that new voice stopped at completion.
- Docs: the README / README_ZHTW sharp edge on late Howler `load` events after an abort now says they are ignored (true since 0.5.8); STABILITY.md gains a Behavioral Contract section (no dispatch queue, crossfade completion, timer clamp, error channels, disposal).

## [0.5.9] - 2026-06-29

- Fixed: `resume(id)` no longer replays stopped / naturally-ended pooled voices — the id path now shares the ended-voice guard with the no-arg path.

## [0.5.8] - 2026-06-14

- Fixed: a late Howler `load` / `loaderror` firing after an aborted `load()` no longer adds an orphaned `Sound` to the managed set. `load()` now sets a settled guard and detaches both lifecycle listeners on the first of load/error/abort, so a post-abort event is a no-op.
- Documentation-only slimming pass: README, stability notes, review backlog, and LLM context were condensed without runtime/API changes.

## [0.5.7] - 2026-06-10

- Hardened disposal, resume, and crossfade documentation after the ai*js review wave.
- Clarified `AbortSignal` behavior, Howler peer expectations, and equal-power Web Audio requirements.
- Regenerated `llms-full.txt` from the canonical English docs.

## Older releases

- `0.5.6` added family-aligned SLSA/provenance metadata and release hygiene.
- `0.5.5` through `0.5.1` focused on docs accuracy, dispose semantics, paused-instance resume behavior, and crossfade edge cases.
- `0.4.0` declared the 1.0-track stability surface and kept Howler as the only peer/runtime dependency.
- `0.3.0` introduced equal-power crossfade.
- `0.1.x` established the root API: `createAudio`, `Audio`, `Sound`, `AudioError`, and `AudioDisposedError`.
