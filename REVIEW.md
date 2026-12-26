# aiaudiojs Review

Current review state after the 2026-12-10 ai*js 0.7.0 pass. Historical fixed items were summarised to keep the repo lightweight.

## Current Known Issues / Backlog

| Priority | Area | Status | Notes |
| --- | --- | --- | --- |
| P3 | Multi-instance master volume | Documented | `Howler.volume()` is global, so multiple `Audio` controllers can overwrite master volume. Prefer one controller per app/scene. |
| P3 | Family numeric-validation rule outside `fade` / `crossfade` / `play` rate | Documented | Kept as the 1.0 behaviour. The ai*js 0.6.0 rule says a non-finite numeric argument reports `AudioError`, but three lenient paths remain: the master `volume` (option and setter) normalises `NaN` to `0` and clamps to `[0, 1]` (a documented, tested AUD-S-02 contract); `PlayOptions.volume` outside `[0, 1]` (including `NaN`) is silently ignored by Howler; non-integer sound ids are no-ops in Howler. deferred: each is a new throw on a previously lenient, documented path that the 0.6.0 decisions did not cover, and `play()` volume/rate ranges (`> 1`, `rate <= 0`) need a maintainer call on the contract to freeze at 1.0. Only the crashing case (a non-finite `rate`, which threw a raw Web Audio `TypeError` after the voice had started) was fixed in 0.6.0. |
| P3 | Replacing an active Howler fade | Deferred | A flat fade can leave the stored volume at the previous target. Repeating the setter emits another notification and intervening in a queued setter changes event order. |
| P3 | Mixed HTML5 and Web Audio crossfade | Documented | Kept as the 1.0 behaviour. An HTML5 outgoing voice with a Web Audio incoming voice currently skips the outgoing ramp. Rejecting this combination would add a throw. |
| P3 | Structurally incomplete Sound arguments | Documented | Kept as the 1.0 behaviour. A value with `disposed: false` and missing methods can throw a native TypeError. Enforcing AudioError would change the error class for JavaScript callers. |
| P3 | Crossfade signal registration before playback | Deferred | A throwing signal registration can follow voice startup. Moving registration before a consumer-provided Sound.play changes callback ordering. |
| P3 | Scheduled gain on pool reuse | Documented | Kept as the 1.0 behaviour. Howler can reuse a GainNode carrying a previous equal-power schedule. Clearing it on every new play could also cancel automation installed through nativeHowl. |

## Fixed Summary

- After 30 idle seconds before the first gesture, WebKit leaves Howler 2.2.4 stuck in `suspending`, because `suspend()` never settles for a context that has not run (Howler #1524). Once a requested resume leaves the context running, `resume()` in `src/index.ts` hands a stuck state back to Howler's `_autoResume()`, which releases queued voices once. Auto-suspend stays enabled.

- Link the package documentation to stability, review and release notes available outside the npm tarball.

- Document that a gesture also removes auto-unlock listeners when Howler has no AudioContext.

- Document the millisecond overflow check and which outgoing voices receive a linear fade.

- Document that the volume getter returns the controller’s last setting and the setter updates Howler’s shared gain.

- A crossfade observes an abort during startup. A failed abort-listener registration rejects without leaving a completion timer that later stops the outgoing voice.

- Aborting an equal-power crossfade skips disposed and recycled voices and freezes the surviving participants.

- A synchronous playback failure detaches its abort listener. If Howler already started the voice, it remains abortable and disposal releases its listener.

- `Sound.play({ signal })` and `Audio.load(url, signal)` attach `signal.addEventListener` before starting a voice or constructing `new Howl(...)` (detaching on constructor throw), so a malformed `signal` never orphans a voice, leaks a `Howl`, or breaks `dispose()`.
- Dispose and `disposeAll()` are idempotent, unload managed Howls, and reject every in-flight `load()` with `AudioDisposedError` immediately (0.6.0; earlier releases waited for Howler's decode, which may never finish).
- Web Audio disposal stops active loops and suppresses queued starts even between Howler dispatching a resume and the start callback running (0.7.0). The Howler peer is pinned to 2.2.4 for this and the queued resume fix.
- `load()` owns the Howl before decoding starts. Synchronous preload failures, abort and disposal release it without affecting sibling Howls. Late events cannot add a Sound after cancellation.
- `unlock()` and equal-power crossfade treat Howler's `ctx === null` as "no AudioContext", and `unlock()` never throws synchronously.
- `resume()` filters ended voices, returns `-1` when nothing resumes, and never replays a voice whose `play()` is still queued behind the AudioContext; a queued play rejected with `playerror` no longer leaks its `play` listener (0.6.0).
- `resume()` tracks a replay that Howler queues behind a suspended context like a queued `play()`, so a second `resume()` before the context runs skips that voice instead of starting a second, unstoppable buffer source. The pending Web Audio start completes in its own start callback, so older notifications and pauses inside a play listener cannot misclassify the voice (0.7.0).
- `Sound.play()` starts a new voice and validates rate before startup. Its signal cleanup checks whether the captured voice has ended or been recycled and also handles stop and playerror.
- `Sound.fade()` rejects `AudioError` for `from` / `to` outside finite `[0, 1]` and for a non-finite or negative `ms`, before `Howl.fade()` runs, and never throws synchronously (0.6.0).
- `Sound.fade()` sets `to` directly when `from === to` or `ms === 0`, so Howler's fade can no longer write `NaN` into a voice volume or leave a never-completing interval running (0.7.0).
- Crossfade stops, when the duration elapses, the outgoing voices whose ids it captured before `to` started (ids, not Howler's recyclable `Sound` objects, so a `from` voice started mid-crossfade is left playing), scopes the linear incoming fade to the new voice, supports `crossfade(s, s)` and ping-pong crossfades, and adds `CrossfadeOptions.loop`; abort stops nothing (0.6.0). Linear `crossfade()` now also scopes each outgoing fade to its captured id (`from.nativeHowl.fade(1, 0, durationMs, id)`) so `crossfade(s, s)` never double-fades `toId`, and `crossfade()` checks `Number.isFinite(dur * 1000)` before calling `to.play()` so huge finite durations reject cleanly without starting an orphaned voice (0.7.0).
- Every `setTimeout` delay goes through one `clampDelay` helper (2,147,483,647 ms), so huge fade / crossfade durations no longer fire at once (0.6.0).
- Equal-power crossfade applies master volume exactly once, schedules piecewise `linearRampToValueAtTime` ramps (no `setValueCurveAtTime` window for Howler's gain writes to collide with), freezes cleanly on abort even when the freeze throws, and reports a suspended context with its own `AudioError`.
- HTML5 fallback and unexpected Howler internals throw named `AudioError` rather than orphaning started voices; crossfade reads `from`'s voices before `to` starts (0.6.0).
- `crossfade()` reports a missing options argument or a non-`Sound` with `AudioError` instead of a raw `TypeError`, and every `AudioError` message carries the `aiaudiojs: ` prefix (0.6.0).
- `autoUnlock` listens on activation-triggering events (`touchend` / `pointerup` / `keydown`) and keeps retrying until `resume()` leaves the context running.
- `package.json` `exports` nests `types` under `import` / `require` (`require.types` → `dist/index.d.cts`), fixing TS1479 for `node16` / `nodenext` CommonJS consumers; `verify-exports` walks nested conditions and `test/exports.test.ts` type-checks both (0.6.0).
- The unit suites share one spec-faithful Howler mock (`test/howler-mock.ts`) with play-lock queuing, the bare-`play()` resume branch, sync-emit and `ctx: null` modes, and gain params enforcing the Web Audio curve-overlap and non-finite rules, with a regression test per finding above; `pnpm typecheck` covers `test/` (0.6.0).
- `dist/index.js` budget is 2,700 B (measured 2,698 B); the reasons are itemised in `scripts/check-size.mjs`.
- JSDoc for `PlayOptions`, `AudioOptions.volume`, `Audio.volume`, `CrossfadeOptions`, `Sound.resume`, `Sound.fade`, `Sound.dispose`, `Audio.dispose` / `disposeAll`, `Audio.load` and `Audio.crossfade` matches implemented behaviour.

## Verification Baseline

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm coverage`
- `pnpm verify:docs`
- `pnpm build`
- `pnpm verify:exports`
- `pnpm verify:llms`
- `pnpm check:size`
- `pnpm prepublishOnly` runs all of the above in CI order.
