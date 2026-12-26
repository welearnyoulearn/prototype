import type { Fx } from './types'
import { setMuted, sound } from './sound'

export { bindAudioUnlock, isMuted, noteFreq, setMuted, sound } from './sound'
export { burst, type BurstOptions } from './particles'

// Sound starts off; GameShell's toggle turns it on. No haptics on the web (brain-arcade used Capacitor for them).
setMuted(true)

/** The `fx` object games receive. Each call plays a sound (when sound is on). */
export const fx: Fx = {
  tap: () => sound.tap(),
  correct: () => sound.correct(),
  wrong: () => sound.wrong(),
  combo: (step) => sound.combo(step),
  levelUp: () => sound.levelUp(),
  newBest: () => sound.newBest(),
  tick: () => sound.tick(),
  gameOver: () => sound.gameOver(),
  note: (i) => sound.note(i),
  haptic: () => {},
}
