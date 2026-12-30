// Blob-backed speech must either report an actual ended event or fail.
// Do not infer completion from duration or impose a total speech-length cap.
const POLL_MS = 1000;
const STALL_MS = 12000;
const END_GRACE_MS = 5000;

export function watchAudioCompletion(audio, onStall) {
  let active = true;
  let timer = null;
  let lastPosition = Number.isFinite(audio.currentTime) ? audio.currentTime : null;
  let lastProgress = performance.now();

  const stop = () => {
    active = false;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const check = () => {
    timer = null;
    if (!active) return;
    const now = performance.now();
    const position = audio.currentTime;
    const duration = audio.duration;
    const rate = audio.playbackRate;
    // Metadata can arrive after play() resolves; it is not playback progress.
    // Only a real forward change extends the no-progress deadline.
    if (Number.isFinite(position) && position >= 0 &&
        (lastPosition === null || position > lastPosition)) {
      lastPosition = position;
      lastProgress = now;
    }
    const remaining = Number.isFinite(duration) && duration > 0 &&
      Number.isFinite(position) && position >= 0 &&
      Number.isFinite(rate) && rate > 0
      ? Math.max(0, duration - position) / rate * 1000 : Infinity;
    const allowance = Math.min(STALL_MS, remaining + END_GRACE_MS);
    if (now - lastProgress >= allowance) {
      stop();
      const error = new Error("Audio playback did not complete");
      error.code = "HTML_AUDIO_STALLED";
      onStall(error);
      return;
    }
    timer = setTimeout(check, POLL_MS);
  };
  timer = setTimeout(check, POLL_MS);
  return stop;
}
