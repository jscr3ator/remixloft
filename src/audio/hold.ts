/**
 * Freezes a fade-in at time `t` so a release can follow. Firefox has no cancelAndHoldAtTime, and there cancelling
 * mid-fade removes the whole fade, leaving the note silent, so the part up to `t` is put back.
 */
export function holdAt(gain: AudioParam, t: number, at: number, attack: number, peak: number) {
  if (gain.cancelAndHoldAtTime) return void gain.cancelAndHoldAtTime(t);
  gain.cancelScheduledValues(t);
  if (t <= at + attack) gain.linearRampToValueAtTime(peak * Math.max(0, Math.min(1, (t - at) / attack)), Math.max(t, at));
}

