let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, startOffsetSec: number, durationSec: number, peakGain: number) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore audio errors in headless or restricted environments
  }
}

export function playCorrectChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(587.33, 0, 0.11, 0.055);
  playTone(880, 0.055, 0.16, 0.05);
}

export function playHintTick(enabled: boolean): void {
  if (!enabled) return;
  playTone(440, 0, 0.09, 0.035);
}

export function playCompleteChord(enabled: boolean): void {
  if (!enabled) return;
  playTone(523.25, 0, 0.24, 0.05);
  playTone(659.25, 0.07, 0.24, 0.05);
  playTone(783.99, 0.14, 0.34, 0.055);
}

export function playTimeUpTone(enabled: boolean): void {
  if (!enabled) return;
  playTone(523.25, 0, 0.16, 0.055);
  playTone(392.0, 0.12, 0.28, 0.055);
}
