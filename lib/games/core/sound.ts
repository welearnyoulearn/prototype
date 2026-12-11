/** WebAudio-synthesised sounds. No audio files, works offline, ~0 bytes. */

type Wave = OscillatorType;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
let unlockBound = false;

const PENTATONIC = [0, 2, 4, 7, 9]; // major pentatonic semitone offsets
const BASE_FREQ = 261.63; // C4

function audioCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = audioCtor();
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Create/resume the AudioContext on the first user gesture (required by mobile browsers/WebView). */
export function bindAudioUnlock(): void {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const unlock = () => {
    const c = getCtx();
    if (c && c.state === 'suspended') void c.resume();
  };
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true });
}

export function setMuted(m: boolean): void {
  muted = m;
}

export function isMuted(): boolean {
  return muted;
}

/** Suspend audio while backgrounded. */
export function suspendAudio(): void {
  if (ctx && ctx.state === 'running') void ctx.suspend();
}

export function resumeAudio(): void {
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

interface ToneOpts {
  freq: number;
  dur: number;
  type?: Wave;
  gain?: number;
  delay?: number;
  slideTo?: number;
  attack?: number;
}

function tone({ freq, dur, type = 'sine', gain = 0.3, delay = 0, slideTo, attack = 0.008 }: ToneOpts): void {
  if (muted) return;
  const c = getCtx();
  if (!c || !master || c.state !== 'running') return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export function noteFreq(index: number): number {
  const i = Math.max(0, Math.floor(index));
  const octave = Math.floor(i / PENTATONIC.length);
  const semis = (PENTATONIC[i % PENTATONIC.length] ?? 0) + octave * 12;
  return BASE_FREQ * Math.pow(2, semis / 12);
}

export const sound = {
  tap() {
    tone({ freq: 620, dur: 0.06, type: 'triangle', gain: 0.18, slideTo: 520 });
  },
  correct() {
    tone({ freq: 660, dur: 0.09, type: 'sine', gain: 0.25 });
    tone({ freq: 990, dur: 0.14, type: 'sine', gain: 0.2, delay: 0.06 });
  },
  wrong() {
    tone({ freq: 220, dur: 0.22, type: 'square', gain: 0.08, slideTo: 140 });
    tone({ freq: 180, dur: 0.22, type: 'sine', gain: 0.2, slideTo: 110 });
  },
  combo(step: number) {
    const f = noteFreq(5 + Math.min(Math.max(0, step), 14));
    tone({ freq: f, dur: 0.12, type: 'triangle', gain: 0.22 });
    tone({ freq: f * 2, dur: 0.08, type: 'sine', gain: 0.08, delay: 0.02 });
  },
  levelUp() {
    [0, 2, 4, 7].forEach((n, i) => tone({ freq: noteFreq(5 + n), dur: 0.14, type: 'triangle', gain: 0.22, delay: i * 0.08 }));
  },
  newBest() {
    const seq = [5, 7, 9, 10, 12];
    seq.forEach((n, i) => tone({ freq: noteFreq(n), dur: 0.18, type: 'triangle', gain: 0.24, delay: i * 0.09 }));
    tone({ freq: noteFreq(15), dur: 0.6, type: 'sine', gain: 0.22, delay: seq.length * 0.09 });
    tone({ freq: noteFreq(12), dur: 0.6, type: 'sine', gain: 0.14, delay: seq.length * 0.09 });
  },
  tick() {
    tone({ freq: 1200, dur: 0.03, type: 'square', gain: 0.05 });
  },
  gameOver() {
    [7, 5, 3, 0].forEach((n, i) => tone({ freq: noteFreq(n), dur: 0.2, type: 'triangle', gain: 0.2, delay: i * 0.12 }));
  },
  /** Medal ceremony: a coin "ting" that climbs with the tier (1 bronze, 2 silver, 3 gold); 0 = a soft miss. */
  medal(tier: number) {
    if (tier <= 0) {
      [4, 2].forEach((n, i) => tone({ freq: noteFreq(n), dur: 0.22, type: 'sine', gain: 0.16, delay: i * 0.14 }));
      return;
    }
    const top = [0, 9, 12, 15][Math.min(3, tier)] ?? 9;
    [top - 7, top - 3, top].forEach((n, i) => tone({ freq: noteFreq(n), dur: 0.12, type: 'triangle', gain: 0.2, delay: i * 0.07 }));
    tone({ freq: noteFreq(top) * 2, dur: 0.7, type: 'sine', gain: 0.12, delay: 0.21, attack: 0.004 });
    tone({ freq: noteFreq(top) * 3, dur: 0.4, type: 'sine', gain: 0.05, delay: 0.23, attack: 0.004 });
  },
  note(index: number) {
    const f = noteFreq(index);
    tone({ freq: f, dur: 0.45, type: 'sine', gain: 0.3, attack: 0.01 });
    tone({ freq: f * 2, dur: 0.25, type: 'triangle', gain: 0.06, attack: 0.01 });
  },
};
