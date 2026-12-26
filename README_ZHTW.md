# aiaudiojs

以 Howler.js 為底層的薄 Web Audio 包裝，補上 ai*js 家族慣例：`dispose()` 可重複呼叫、`AbortSignal`、明確的 `unlock()`，以及 `crossfade()`。

> **狀態：0.7.4 - 穩定 1.0 軌道 API。** Howler 維持 peer dependency；此套件只提供 root entry。

## 安裝

```bash
pnpm add aiaudiojs howler@2.2.4
```

Web Audio 播放競態的修正依賴 Howler 私有的 `_onresume` 佇列和 `_playLock` 旗標，iOS 閒置後無聲的修正則依賴 `state`、`_resumeAfterSuspend` 和 `_autoResume()`，因此 peer dependency 鎖定為 2.2.4。放寬版本範圍前，必須使用新版 Howler 重新執行 `test/howler-real.test.ts` 中的「Web Audio playback races」測試。

```ts
import { createAudio } from "aiaudiojs";
```

## 快速開始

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

`autoUnlock` 預設為 `true`，會掛上 `touchend`、`pointerup`、`keydown`（HTML 規範中會觸發 user activation 的事件；`touchstart` 不算，瀏覽器會拒絕從它呼叫的 `resume()`）。每次手勢都會重試 `resume()`，直到 context 進入 running 狀態才移除監聽器。若手勢發生時 Howler 沒有 AudioContext，也會立即移除監聽器。瀏覽器仍要求 resume 發生在真實 user gesture 內；最保險的做法是在第一個可信 UI 事件中呼叫 `audio.unlock()`。

## 核心 API

- `createAudio(options?)` 回傳 `Audio` 控制器。選項包含 `autoUnlock`、`volume`、`resumeOnVisibility`。
- `audio.unlock()` 會嘗試恢復 Howler 共用的 `AudioContext`。即使仍處於暫停狀態，Promise 也可能成功完成。
- `audio.load(url, signal?)` 載入後回傳可重用的 `Sound`；中途 abort 會以 `AbortError` 拒絕。
- `sound.play(options?)` 回傳 Howler 的 sound id。`PlayOptions.volume` 是單次播放增益，預設為 `1`；Audio instance 的 master volume 由 Howler 全域套用。`rate` 不是有限數值時，會在啟動任何 voice 前丟出 `AudioError`。
- `sound.pause(id?)`、`sound.stop(id?)`、`sound.resume(id?)`、`sound.dispose()`。
- `sound.fade(from, to, ms, id?)` 的 `from` / `to` 必須是 `[0, 1]` 範圍內的有限數值，`ms` 必須是 `>= 0` 的有限數值；否則回傳的 promise 會以 `AudioError` 拒絕。它不會同步丟出例外。超過 2^31-1 ms（約 24.8 天）的延遲會被截為上限值。
- `audio.crossfade(from, to, { duration, curve, signal, loop })` 支援 `linear` 與 `equal-power`。`duration`（秒）結束時，會停止呼叫當下正在播放的 `from` voices。`audio.crossfade(from, to, { duration: 2, loop: true })` 讓新開始的 voice 循環播放。`audio.crossfade(s, s, { duration: 2 })` 會以 crossfade 重新播放 `s`。
- `audio.disposeAll()` 卸載所有受管 sound、以 `AudioDisposedError` 拒絕進行中的載入，並移除 unlock / visibility listeners。

## 注意事項

- Howler volume 是全域狀態。多個 `Audio` instance 會互相覆寫 master volume；建議每個 app 或 scene 只保留一個 controller。
- 被 abort 的 `load()` 會以 `AbortError` 拒絕並 unload Howl；abort 之後 Howler 才送出的 late `load` 事件會被忽略，不會建立 `Sound`。
- 若無法使用 Web Audio，或淡入的 voice 沒有增益節點，`equal-power` crossfade 會拋出 `AudioError`。可改用 `linear` 重試。要淡出的 voice 若沒有增益節點，會在 crossfade 結束時直接停止。
- `linear` crossfade 交給 `Howl.fade()`。Abort 只會清掉此 wrapper 的 timer，不能取消 Howler 內部 ramp。
- Crossfade 被 abort 時不會停止任何 voice：abort 之後兩個 voice 都由呼叫端負責；請自行 stop 或重新 fade `from`。
- URL 會直接交給 Howler；不可信輸入必須先自行驗證。
- Howler 會根據網址的副檔名或 `data:` URI 的 MIME 類型判斷音訊格式。`blob:` 網址本身不含這些資訊，因此 `load()` 會以 `AudioError`（`No codec support`）拒絕。若 Blob 內是 WAV 音訊，可在網址末尾加上 `#x.wav`，或使用 `data:audio/wav;base64,...` URI。

  ```ts
  const url = URL.createObjectURL(blob);
  const sound = await audio.load(url + "#x.wav");
  ```

## AI Context

- 給 AI agent 的短指南：[`llms.txt`](llms.txt)
- 完整生成內容：[`llms-full.txt`](llms-full.txt)
- 穩定度契約：[`STABILITY.md`](https://github.com/islumina/aiaudiojs/blob/main/STABILITY.md)
- 目前 review backlog：[`REVIEW.md`](https://github.com/islumina/aiaudiojs/blob/main/REVIEW.md)
- 版本紀錄：[`CHANGELOG.md`](https://github.com/islumina/aiaudiojs/blob/main/CHANGELOG.md)

## License

MIT
