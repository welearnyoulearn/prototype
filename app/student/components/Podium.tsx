import { Fragment } from 'react'
import Infi from './Infi'

export type PodiumRow = { rank: number; name: string; score: string; isMe: boolean }

const MEDALS = ['🥇', '🥈', '🥉']
const SHOWN = 2

/** The winners' steps above a ranking. Students who share a rank share its step. The full list below carries every name. */
export default function Podium({ rows }: { rows: PodiumRow[] }) {
  const steps = [1, 2, 3].map(rank => ({ rank, on: rows.filter(r => r.rank === rank).sort((a, b) => Number(b.isMe) - Number(a.isMe)) }))
  if (!steps.some(s => s.on.length)) return null
  return (
    <div className="sb-podium" data-testid="podium" role="group" aria-label="Top of the class">
      {[steps[1], steps[0], steps[2]].map(({ rank, on }) => (
        <div key={rank} className="sb-podium-step" data-rank={rank} data-testid={`podium-${rank}`}>
          {on.length > 0 && (
            <Fragment>
              {on[0].isMe && <Infi mood="cheer" size={64} />}
              <span className="sb-podium-medal" role="img" aria-label={`Rank ${rank}`}>{MEDALS[rank - 1]}</span>
              {on.slice(0, SHOWN).map((r, i) => <span key={i} className="sb-podium-name" data-me={r.isMe || undefined}>{r.name}{r.isMe && ' (you)'}</span>)}
              {on.length > SHOWN && <span className="text-xs font-bold">and others</span>}
              <span className="text-xs font-extrabold tabular-nums">{on[0].score}</span>
            </Fragment>
          )}
          <span className="sb-podium-block" aria-hidden="true">{rank}</span>
        </div>
      ))}
    </div>
  )
}
