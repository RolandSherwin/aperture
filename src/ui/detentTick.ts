const TICK = { hz: 2400, settleHz: 900, gain: 0.035, seconds: 0.03 } as const;

let audio: AudioContext | null = null;
let muted = false;

export function playDetentTick(): void {
  if (muted) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {
      muted = true;
    });
    const at = audio.currentTime;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(TICK.hz, at);
    oscillator.frequency.exponentialRampToValueAtTime(TICK.settleHz, at + TICK.seconds);
    envelope.gain.setValueAtTime(TICK.gain, at);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + TICK.seconds);
    oscillator.connect(envelope).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + TICK.seconds);
  } catch {
    muted = true;
  }
}
