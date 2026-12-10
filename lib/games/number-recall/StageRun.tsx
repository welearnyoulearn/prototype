import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Confetti, formatNumber, type GameProps, type Translator } from '@/lib/games/core';
import { clearHoldMs, clearSting, COMPLETE_HOLD_MS, MAX_LIVES, OVER_HOLD_MS, OVER_REVEAL_MS, REVEAL_LOCK_MS, STRIKE_HOLD_MS, TICK_WINDOW_MS } from './logic';
import { easierBoards, PER_WORLD, type NrLevelParams } from './levels';
import { isOpen, newStage, stageNext, stageTap, stageTimeout, stageToResult, type StageEvent, type StageState, type StageStep } from './stage';
import { faceText, type NrBoard } from './twists';
import { useGameClock } from './useGameClock';
import { boardSize, Burst, callout, CONFETTI_COLORS, CLICK_DEDUPE_MS, META_H } from './shared';

// ---------------------------------------------------------------- status line per twist (depth doc §2.0)

export interface Line {
  key: string;
  vars?: Record<string, string | number>;
}

/** The board's status line: the first twist's line, plus a short tag for a second twist. */
export function twistLine(b: NrBoard): { main: Line; tag: Line | null } {
  const [first, second] = b.plan.mods;
  const count = b.n;
  const d = b.decoyCells.length;
  let main: Line;
  switch (first) {
    case 'countdown':
      main = { key: 'status.countdown', vars: { count } };
      break;
    case 'either':
      main = { key: b.dir === 'down' ? 'status.countDown' : 'status.countUp' };
      break;
    case 'gaps':
    case 'gapsNeg':
      main = { key: b.dir === 'down' ? 'status.largestFirst' : 'status.smallestFirst' };
      break;
    case 'decoy':
      main = { key: 'status.traps', vars: { count, d } };
      break;
    case 'look':
      main = { key: 'status.fakes', vars: { count, d } };
      break;
    case 'flash':
    case 'snap':
      main = { key: 'status.flash' };
      break;
    default:
      main = { key: 'status.numbers', vars: { count } };
  }
  let tag: Line | null = null;
  if (second === 'hold') tag = { key: 'tag.hold', vars: { s: b.holdMs / 1000 } };
  else if (second === 'countdown' && first !== 'gaps' && first !== 'gapsNeg') tag = { key: 'tag.countdown' };
  else if (second === 'decoy') tag = { key: 'tag.traps', vars: { count: d } };
  else if (second === 'gaps') tag = { key: b.dir === 'down' ? 'status.largestFirst' : 'status.smallestFirst' };
  return { main, tag };
}

function lineText(t: Translator, l: { main: Line; tag: Line | null }): string {
  const m = t(l.main.key, l.main.vars);
  return l.tag ? `${m} · ${t(l.tag.key, l.tag.vars)}` : m;
}

type Tone = 'plain' | 'accent' | 'pill' | 'danger';
interface Msg extends Line {
  tone: Tone;
  /** clock time it ends; Infinity = until the next board */
  until: number;
  heart?: boolean;
}
interface Pop {
  id: number;
  points: number;
  combo: number;
  big: boolean;
}
type Card = { won: boolean; title: string; line: string };

/** A Levels run: plays `level.params.boards` (eased when `run.assist`). */
export function StageRun({ level, run, paused, fx, setHud, onFinish, t }: GameProps) {
  const [setup] = useState(() => {
    const p = level!.params as NrLevelParams;
    const assist = run?.assist === true;
    const l = level!.index - (level!.world - 1) * PER_WORLD;
    const boards = assist ? easierBoards(p.boards) : p.boards;
    return newStage({ world: level!.world, level: l, levelTry: run?.levelTry ?? 0, assist, studyScale: p.studyScale }, boards);
  });
  const sRef = useRef<StageState>(setup);
  const [view, setView] = useState<StageState>(setup);
  const total = view.plans.length;

  // ---- sizing (as Classic)
  const rootRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setSlot({ w: el.clientWidth, h: el.clientHeight - (chromeRef.current?.offsetHeight ?? 0) - META_H });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const size = slot && slot.h > 0 ? boardSize(slot.w, slot.h, view.board.cols, view.board.rows) : null;
  const tooSmall = slot != null && (size === null || size.tooSmall);
  const halted = paused || tooSmall;
  const haltedRef = useRef(halted);
  haltedRef.current = halted;
  const clock = useGameClock(halted);

  const [msg, setMsg] = useState<Msg | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [burst, setBurst] = useState<number | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [confetti, setConfetti] = useState(false);
  const [holding, setHolding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [nudge, setNudge] = useState<{ cell: number; id: number } | null>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const r = useRef({
    unlockAt: REVEAL_LOCK_MS,
    startAt: REVEAL_LOCK_MS,
    overAt: null as number | null,
    ticks: 0,
    warn: false,
    holdOpenSeen: false,
    finished: false,
    msgUntil: Infinity,
    ids: 0,
    pointerAt: new Map<number, number>(),
  });

  const say = useCallback(
    (m: Omit<Msg, 'until'> & { dur: number | null }) => {
      const until = m.dur == null ? Infinity : clock.now() + m.dur;
      r.current.msgUntil = until;
      setMsg({ key: m.key, vars: m.vars, tone: m.tone, heart: m.heart, until });
    },
    [clock],
  );

  const finish = useCallback(() => {
    const st = r.current;
    if (st.finished) return;
    st.finished = true;
    onFinish(stageToResult(sRef.current, (st.overAt ?? clock.now()) - st.startAt));
  }, [clock, onFinish]);

  const startBoard = useCallback(() => {
    const st = r.current;
    st.unlockAt = clock.now() + REVEAL_LOCK_MS;
    st.ticks = 0;
    st.warn = false;
    st.holdOpenSeen = false;
    barRef.current?.classList.remove('warn');
    setHolding(false);
    setLeaving(false);
    setPop(null);
    setMsg((m) => (m && m.until === Infinity ? null : m));
  }, [clock]);

  const latest = useRef({ runEvents, afterPhase });
  latest.current = { runEvents, afterPhase };
  const apply = useCallback((step: StageStep) => {
    const prev = sRef.current;
    const s = step.state;
    if (s === prev) {
      if (step.events.some((e) => e.type !== 'ignored')) latest.current.runEvents(step.events, s);
      return;
    }
    sRef.current = s;
    setView(s);
    latest.current.runEvents(step.events, s);
    if (s.phase !== prev.phase || s.board !== prev.board) latest.current.afterPhase(s, prev);
  }, []);

  function runEvents(events: StageEvent[], s: StageState) {
    const st = r.current;
    for (const e of events) {
      switch (e.type) {
        case 'nudge': {
          fx.haptic('light');
          if (e.reason === 'decoy') say({ key: 'status.trap', tone: 'plain', dur: 1000 });
          else say({ key: 'status.startWith', vars: { v: faceText(s.board.faces[0]!) }, tone: 'plain', dur: 1000 });
          const id = ++st.ids;
          setNudge({ cell: e.cell, id });
          clock.after(300, () => setNudge((cur) => (cur?.id === id ? null : cur)));
          break;
        }
        case 'hide':
          if (e.auto) fx.tap();
          if (s.board.holdMs > 0) {
            setHolding(true);
            say({ key: 'status.hold', tone: 'accent', dur: s.board.holdMs });
          }
          break;
        case 'correct':
          fx.note(e.note);
          break;
        case 'clear': {
          clock.after(120, () => fx.combo(clearSting(e.n, e.combo)));
          setPop({ id: ++st.ids, points: e.breakdown.total + 10 * e.n, combo: e.combo, big: e.combo >= 4 });
          setBurst(++st.ids);
          break;
        }
        case 'heartBack':
          clock.after(350, () => fx.correct());
          say({ key: 'status.heartBack', tone: 'accent', dur: 1000, heart: true });
          break;
        case 'strike': {
          fx.wrong();
          if (e.livesLeft > 0) {
            const last = e.livesLeft === 1;
            say({
              key: e.cause === 'decoy' ? 'status.trapHit' : last ? 'status.lastHeart' : 'status.tryAgain',
              vars: { got: e.got, n: e.n },
              tone: last ? 'danger' : 'plain',
              dur: null,
              heart: last,
            });
          }
          break;
        }
        case 'end':
          if (e.won) {
            clock.after(300, () => fx.levelUp());
          } else clock.after(450, () => fx.gameOver());
          break;
        default:
          break;
      }
    }
  }

  function afterPhase(s: StageState, prev: StageState) {
    const st = r.current;
    if (s.board !== prev.board) return; // a new board: startBoard already ran
    if (s.phase === 'cleared' || s.phase === 'failed') {
      const hold = s.phase === 'cleared' ? clearHoldMs(s.board.n) : STRIKE_HOLD_MS;
      clock.after(Math.max(0, hold - 180), () => {
        if (sRef.current === s) setLeaving(true);
      });
      clock.after(hold, () => {
        if (sRef.current !== s) return;
        const next = stageNext(s);
        startBoard();
        apply({ state: next, events: [] });
      });
    } else if (s.phase === 'won') {
      st.overAt = clock.now();
      setCard({ won: true, title: t('card.levelClear'), line: s.misses === 0 ? t('card.flawless') : t('card.misses', { count: s.misses }) });
      setConfetti(true);
      clock.after(COMPLETE_HOLD_MS, finish);
    } else if (s.phase === 'over') {
      st.overAt = clock.now();
      const got = s.next - 1;
      clock.after(OVER_REVEAL_MS, () => setCard({ won: false, title: t('card.progress', { got, n: s.board.n }), line: t('card.outOfHearts') }));
      clock.after(OVER_HOLD_MS, finish);
    }
  }

  // ---- mount
  useEffect(() => {
    const st = r.current;
    st.unlockAt = clock.now() + REVEAL_LOCK_MS;
    st.startAt = st.unlockAt;
    if (setup.ctx.assist) say({ key: 'status.easier', tone: 'pill', dur: 1600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- per frame: study / flash bar, hold bar, ticks, timeout, message expiry
  useEffect(() => {
    clock.onFrame((now) => {
      const st = r.current;
      if (now >= st.msgUntil) {
        st.msgUntil = Infinity;
        setMsg(null);
      }
      const s = sRef.current;
      if (now < st.unlockAt) return;
      const roundMs = now - st.unlockAt;
      const b = s.board;
      if (s.phase === 'study') {
        const remaining = Math.max(0, b.studyLimitMs - roundMs);
        if (fillRef.current) fillRef.current.style.transform = `scaleX(${remaining / b.studyLimitMs})`;
        if (b.timed && remaining <= TICK_WINDOW_MS) {
          if (!st.warn) {
            st.warn = true;
            barRef.current?.classList.add('warn');
          }
          const crossed = remaining <= 1000 ? 3 : remaining <= 2000 ? 2 : 1;
          if (crossed > st.ticks && remaining > 0) {
            st.ticks = crossed;
            fx.tick();
          }
        }
        if (roundMs >= b.studyLimitMs) apply(stageTimeout(s, roundMs));
      } else if (s.phase === 'recall' && s.recallOpenMs != null && !st.holdOpenSeen) {
        const left = Math.max(0, s.recallOpenMs - roundMs);
        if (fillRef.current) fillRef.current.style.transform = `scaleX(${left / b.holdMs})`;
        if (isOpen(s, roundMs)) {
          st.holdOpenSeen = true;
          setHolding(false);
          fx.tick();
          fx.haptic('light');
        }
      }
    });
  }, [apply, clock, fx]);

  useEffect(() => {
    setHud({ score: view.score, lives: { left: MAX_LIVES - view.strikes, max: MAX_LIVES }, progress: view.boardsCleared / total });
  }, [setHud, view.score, view.strikes, view.boardsCleared, total]);

  useEffect(() => {
    if (halted && (sRef.current.phase === 'over' || sRef.current.phase === 'won')) finish();
  }, [halted, finish]);

  const onTap = (cell: number) => {
    const s = sRef.current;
    if (haltedRef.current || r.current.finished) return;
    const now = clock.now();
    if (now < r.current.unlockAt) return;
    if (s.phase !== 'study' && s.phase !== 'recall') return;
    apply(stageTap(s, cell, now - r.current.unlockAt));
  };

  // ---- render
  const b = view.board;
  const recall = view.hidden;
  const study = view.phase === 'study';
  const failedLike = (view.phase === 'failed' || view.phase === 'over') && view.wrongCell != null;
  const line = twistLine(b);
  let statusText: string;
  let tone: Tone = 'plain';
  let heart = false;
  if (msg) {
    statusText = t(msg.key, msg.vars);
    tone = msg.tone;
    heart = !!msg.heart;
  } else statusText = lineText(t, line);
  const showBar = study || holding;
  const heartIn = view.strikes > 0 && view.phase !== 'over' ? t('chip.heartIn', { n: 2 - (view.combo % 2) }) : null;

  const cells: ReactElement[] = [];
  if (size) {
    const tileProps = (cell: number, cls: string, label: string, content: ReactElement | string, extra?: Record<string, string | number>) => {
      const col = cell % b.cols, row = Math.floor(cell / b.cols);
      const style = { gridColumn: col + 1, gridRow: row + 1, '--d': `${Math.min(cell * 12, 150)}ms`, '--idle': `${(cell * 173) % 1200}ms` } as CSSProperties;
      return (
        <button
          key={cell}
          type="button"
          className={cls}
          style={style}
          data-cell={cell}
          {...extra}
          aria-label={label}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            r.current.pointerAt.set(cell, performance.now());
            onTap(cell);
          }}
          onClick={() => {
            const at = r.current.pointerAt.get(cell);
            r.current.pointerAt.delete(cell);
            if (at != null && performance.now() - at < CLICK_DEDUPE_MS) return;
            onTap(cell);
          }}
        >
          <span className="nr-back" />
          <span className="nr-face">{content}</span>
          {cell === view.wrongCell && failedLike && (
            <svg className="nr-x" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          )}
        </button>
      );
    };
    for (let k = 0; k < b.cells.length; k++) {
      const cell = b.cells[k]!;
      const idx = k + 1;
      const face = faceText(b.faces[k]!);
      const removed = recall && idx < view.next;
      const isWrong = failedLike && cell === view.wrongCell;
      const revealed = failedLike && !removed;
      const showFace = !recall || revealed;
      if (removed) {
        const col = cell % b.cols, row = Math.floor(cell / b.cols);
        cells.push(
          <div key={cell} className="nr-tile done" style={{ gridColumn: col + 1, gridRow: row + 1 }} aria-hidden="true">
            <span className="nr-face">{face}</span>
          </div>,
        );
        continue;
      }
      const cls = [
        'nr-tile',
        face.length >= 3 ? 'wide' : face.length === 2 ? 'mid' : '',
        recall && !revealed ? 'hid' : '',
        isWrong ? 'wrong' : '',
        failedLike && idx === view.next ? 'expect' : '',
        revealed && !isWrong ? 'reveal' : '',
        nudge && study && cell === nudge.cell ? 'nudge' : '',
        nudge && study && idx === 1 ? 'pulse' : '',
      ].filter(Boolean).join(' ');
      cells.push(tileProps(cell, cls, showFace ? t('aria.number', { n: face }) : t('aria.hidden'), showFace ? face : '', { 'data-value': idx, 'data-face': face }));
    }
    b.decoyCells.forEach((cell, i) => {
      const fake = b.decoyFaces[i];
      const showFace = !recall || failedLike;
      const isWrong = failedLike && cell === view.wrongCell;
      const cls = ['nr-tile', fake == null ? 'trap' : 'look', recall && !showFace ? 'hid' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
      const label = !showFace ? t('aria.hidden') : fake == null ? t('aria.trap') : t('aria.fake', { n: faceText(fake) });
      cells.push(tileProps(cell, cls, label, showFace && fake != null ? faceText(fake) : '', { 'data-decoy': i }));
    });
  }

  const boardStyle = size
    ? ({
        gridTemplateColumns: `repeat(${b.cols}, ${size.tile}px)`,
        gridTemplateRows: `repeat(${b.rows}, ${size.tile}px)`,
        gap: `${size.gap}px`,
        '--tile': `${size.tile}px`,
      } as CSSProperties)
    : undefined;
  const call = pop ? callout(pop.combo) : null;

  return (
    <div
      ref={rootRef}
      className={`nr nr-level${paused ? ' is-paused' : ''}`}
      data-phase={view.phase}
      data-n={b.n}
      data-board={view.boardIndex + 1}
      data-boards={total}
      data-open={view.phase === 'recall' && !holding ? 'true' : 'false'}
    >
      <div ref={chromeRef} className="nr-chrome">
        <div className="nr-meta">
          <div className="nr-meta-side">
            <span className="nr-chip nr-steps" aria-label={t('chip.board', { k: view.boardIndex + 1, total })}>
              {view.plans.map((_, i) => (
                <span key={i} className={`nr-step${i < view.boardsCleared ? ' done' : i === view.boardIndex ? ' now' : ''}`} aria-hidden="true" />
              ))}
              <span className="nr-steps-text">{t('chip.board', { k: view.boardIndex + 1, total })}</span>
            </span>
            {view.ctx.assist && <span className="nr-chip pill">{t('chip.easier')}</span>}
          </div>
          {heartIn && <span className="nr-chip heart">{heartIn}</span>}
        </div>
        <div className="nr-status" aria-live="polite">
          <span key={statusText} className={`nr-status-text tone-${tone}`}>
            {heart && (
              <svg className="nr-heart" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.1 5.2 3 1.6-1.9 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" />
              </svg>
            )}
            {(!msg || msg.key === 'status.hold') && (b.plan.mods[0] === 'either' || b.plan.mods[0] === 'countdown') && (
              <span className={`nr-dir ${b.dir}`} aria-hidden="true">
                {b.dir === 'down' ? '▼' : '▲'}
              </span>
            )}
            <bdi>{statusText}</bdi>
          </span>
        </div>
        <div className={`nr-bar-row${showBar ? '' : ' off'}`} dir="ltr" aria-hidden="true">
          <div className={`nr-bar${holding ? ' hold' : b.timed ? '' : ' flash'}`} ref={barRef} key={`bar-${view.boardIndex}-${view.boardRetry}-${holding}`}>
            <div className="nr-bar-fill" ref={fillRef} />
          </div>
        </div>
      </div>
      <div className={`nr-slot${size && !tooSmall ? '' : ' fill'}`}>
        {size && !tooSmall && (
          <div
            key={`board-${view.boardIndex}-${view.boardRetry}`}
            className={`nr-board enter${holding ? ' holding' : ''}${leaving ? ' leaving' : ''}${card && !card.won ? ' fade' : ''}`}
            dir="ltr"
            role="group"
            aria-label={t('aria.board')}
            style={boardStyle}
            onContextMenu={(e) => e.preventDefault()}
          >
            {Array.from({ length: b.cols * b.rows }, (_, i) => (
              <div key={`e${i}`} className="nr-empty" aria-hidden="true" style={{ gridColumn: (i % b.cols) + 1, gridRow: Math.floor(i / b.cols) + 1 }} />
            ))}
            {cells}
          </div>
        )}
        {burst != null && !card && <Burst key={`burst-${burst}`} />}
        {pop && !card && (
          <div key={`pop-${pop.id}`} className={`nr-pop${pop.big ? ' big' : ''}`} aria-hidden="true">
            {call && <span className="nr-pop-call">{t(call)}</span>}
            <span className="nr-pop-points">+{formatNumber(pop.points, t.locale)}</span>
            {pop.combo >= 2 && <span className="nr-pop-combo">{t('pop.combo', { c: pop.combo })}</span>}
          </div>
        )}
        {card && (
          <div className="nr-card-wrap">
            <div className={`nr-card${card.won ? ' won' : ''}`} role="status">
              <div className="nr-card-title">{card.title}</div>
              <div className="nr-card-line">{card.line}</div>
            </div>
          </div>
        )}
        {paused && <div className="nr-overlay">{t('status.paused')}</div>}
        {!paused && tooSmall && <div className="nr-overlay">{t('status.tooSmall')}</div>}
        {confetti && <Confetti colors={CONFETTI_COLORS} count={50} />}
      </div>
    </div>
  );
}

