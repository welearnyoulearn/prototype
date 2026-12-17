'use client'
// Example game: tap the target as many times as you can in 30 seconds. NOT registered: copy this folder to start a
// new game (see wiki/features/student-games.md → "Adding a game"). It shows the whole WlylGameProps contract:
// use `rng` for all randomness, push the HUD with `setHud`, stop the clock while `paused`, call `onFinish` once.
import { useEffect, useRef, useState } from 'react'
import type { WlylGameProps } from '@/lib/games/core'

const ROUND_MS = 30_000

export default function TapTarget({ rng, paused, fx, setHud, onFinish, best }: WlylGameProps) {
  const [score, setScore] = useState(0)
  const [spot, setSpot] = useState(() => ({ x: 50, y: 50 }))
  const left = useRef(ROUND_MS)
  const done = useRef(false)
  const scoreRef = useRef(0)

  // The clock: ticks only while not paused; finishes exactly once.
  useEffect(() => {
    if (paused) return
    let last = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      left.current = Math.max(0, left.current - (now - last))
      last = now
      setHud({ timerMs: left.current, progress: 1 - left.current / ROUND_MS })
      if (left.current === 0 && !done.current) {
        done.current = true
        clearInterval(id)
        fx.gameOver()
        onFinish({ score: scoreRef.current, durationMs: ROUND_MS })
      }
    }, 100)
    return () => clearInterval(id)
  }, [paused, fx, setHud, onFinish])

  useEffect(() => { setHud({ score, label: 'Taps' }) }, [score, setHud])

  const hit = () => {
    if (done.current) return
    fx.correct()
    scoreRef.current += 1
    setScore(scoreRef.current)
    setSpot({ x: 10 + rng() * 80, y: 10 + rng() * 80 })
  }

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      {best !== null && <p style={{ margin: 0, textAlign: 'center', color: 'var(--game-text-muted)' }}>Beat {best}</p>}
      <button
        type="button"
        onClick={hit}
        aria-label="Target"
        data-testid="template-target"
        style={{
          position: 'absolute', left: `${spot.x}%`, top: `${spot.y}%`, width: 64, height: 64, transform: 'translate(-50%, -50%)',
          borderRadius: '50%', border: 'var(--game-border)', background: 'var(--game-accent)', boxShadow: 'var(--game-shadow)',
        }}
      />
    </div>
  )
}
