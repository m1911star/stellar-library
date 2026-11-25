/**
 * Zero-dependency Web Audio procedural spatial feedback:
 * soft footsteps, elevator arrival chime/hum, and book slide rustle.
 * Lazily unlocks on the first user gesture and never throws if audio is unavailable.
 */
export function createSpatialAudio() {
  let ctx: AudioContext | null = null;
  let muted = localStorage.getItem('stellar-sfx:muted') === 'true';

  function ensureContext(): AudioContext | null {
    if (muted) return null;
    if (!ctx) {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      try { ctx = new AudioCtor(); } catch { return null; }
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  }

  function playFootstep(onStairs = false) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const filter = audio.createBiquadFilter();
    osc.type = 'triangle';
    const baseFreq = onStairs ? 132 : 94;
    osc.frequency.setValueAtTime(baseFreq + (Math.random() - 0.5) * 14, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(onStairs ? 420 : 280, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(filter).connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  function playBookPull() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const length = Math.floor(audio.sampleRate * 0.14);
    const buffer = audio.createBuffer(1, length, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.sin((i / length) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.32;
    }
    const noise = audio.createBufferSource();
    noise.buffer = buffer;
    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.Q.setValueAtTime(1.4, now);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.08, now);
    noise.connect(filter).connect(gain).connect(audio.destination);
    noise.start(now);
  }

  function playElevatorChime(arrived = false) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const notes = arrived ? [523.25, 659.25] : [392.0, 493.88];
    notes.forEach((freq, idx) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      const start = now + idx * 0.11;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.045, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  function playSoftClick() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.04);
    gain.gain.setValueAtTime(0.03, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  return {
    playFootstep,
    playBookPull,
    playElevatorChime,
    playSoftClick,
    get muted() { return muted; },
    setMuted(value: boolean) {
      muted = value;
      try { localStorage.setItem('stellar-sfx:muted', String(muted)); } catch {}
    },
    dispose() {
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
