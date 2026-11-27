let ctx: AudioContext | null = null;

/** Sons courts de repère (début / fin d'écoute) — essentiels sans retour visuel. */
export function earcon(kind: 'start' | 'stop' | 'error') {
  ctx ??= new AudioContext();
  const freq = { start: 880, stop: 440, error: 220 }[kind];
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.15, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.15);
}
