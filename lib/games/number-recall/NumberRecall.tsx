import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Confetti, formatNumber, type GameProps } from '@/lib/games/core';
import {
  clearHoldMs, COACH_ROUNDS, COMPLETE_HOLD_MS, MAX_LIVES, newRun, nextRound, OVER_HOLD_MS, OVER_REVEAL_MS, REVEAL_LOCK_MS,
  runConfig, speedLeft, spanConfig, STRIKE_HOLD_MS, studyTimeout, tapCell, TICK_WINDOW_MS, toResult,
  type GameEvent, type Mode, type RunState, type Step,
} from './logic';
import { useGameClock } from './useGameClock';
import { boardSize, Burst, callout, CLICK_DEDUPE_MS, CONFETTI_COLORS, META_H } from './shared';
import { StageRun } from './StageRun';
import './numberrecall.css';

// ---------------------------------------------------------------- persistence (GDD §4.4, §2.8)
// The record span per mode and the "coached" flag live in the game's storage (wiped by Reset progress and
// Delete my data). It is async, so the run starts once they are read (a few ms; there is no countdown to hide it).

const KEY_SPAN = (mode: Mode) => `bestSpan:${mode}`;
const KEY_COACHED = 'coached';

interface Saved {
  /** What "Record 11" compares against this run. */
  recordSpan: number;
  /** The stored value: only a higher span overwrites it. */
  storedSpan: number;
  coached: boolean;
}

/** `best === null` (fresh install, reset or deleted data) ignores a stored span, so the record self-heals. */
export function savedFrom(span: unknown, coached: unknown, best: number | null): Saved {
  const v = Number(span);
  const storedSpan = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  return { recordSpan: best !== null ? storedSpan : 0, storedSpan, coached: coached === true };
}

// ---------------------------------------------------------------- board sizing (GDD §7.4): shared.tsx

export { boardSize };

// ---------------------------------------------------------------- status slot (GDD §6.3)

type Tone = 'plain' | 'accent' | 'pill' | 'danger';
interface StatusMsg {
  prio: number;
  key: string;
  vars?: Record<string, string | number>;
  tone: Tone;
  /** ms on screen; null = until the next reveal */
  dur: number | null;
  heart?: boolean;
  /** clock time it was queued */
  at: number;
  id: number;
}
const QUEUE_MAX = 2, QUEUE_STALE_MS = 2500;

interface Pop { id: number; points: number; combo: number; big: boolean }
type Card = { kind: 'over'; got: number; n: number; line: string } | { kind: 'complete'; title: string; line: string };

/** Level runs play their own boards (StageRun); Endless (classic) and the Daily are unchanged. */
export function NumberRecall(props: GameProps) {
  if (props.run?.kind === 'level' && props.level) return <StageRun {...props} />;
  return <ClassicRun {...props} />;
}

function ClassicRun(props: GameProps) {
  const { storage, mode, best } = props;
  const [saved, setSaved] = useState<Saved | null>(() => (storage ? null : savedFrom(0, false, best)));
  useEffect(() => {
    if (!storage) return;
    let live = true;
    Promise.all([storage.get<unknown>(KEY_SPAN(mode), 0), storage.get<unknown>(KEY_COACHED, false)]).then(
      ([span, coached]) => live && setSaved(savedFrom(span, coached, best)),
      () => live && setSaved(savedFrom(0, false, best)),
    );
    return () => {
      live = false;
    };
    // read once per run: props are fixed for a mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!saved) return <div className="nr" aria-busy="true" />;
  return <Run {...props} saved={saved} />;
}

function Run({ mode, seed, best, paused, fx, setHud, onFinish, t, checkpoint, storage, practice, saved }: GameProps & { saved: Saved }) {
  // ---- run setup (fixed for the whole run)
  const [setup] = useState(() => {
    const fresh = best === null && !saved.coached;
    return { coachText: fresh, cfg: runConfig(mode, saved.recordSpan, mode === 'classic' && fresh) };
  });
  const { cfg, coachText } = setup;

  const sRef = useRef<RunState | null>(null);
  if (sRef.current === null) sRef.current = newRun(seed, cfg);
  const [view, setView] = useState<RunState>(sRef.current);

  // ---- sizing
  // The chrome sits right above the bottom-anchored board, so the board gets the root's height minus the chrome.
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
  const size = slot && slot.h > 0 ? boardSize(slot.w, slot.h, view.round.cols, view.round.rows) : null;
  // No room at all for the board (the chrome alone fills the window) is "too small" too, not a board-less run.
  const tooSmall = slot != null && (size === null || size.tooSmall);
  const halted = paused || tooSmall;
  const haltedRef = useRef(halted);
  haltedRef.current = halted;

  const clock = useGameClock(halted);

  // ---- UI state that is not game state
  const [status, setStatus] = useState<StatusMsg | null>(null);
  const [secs, setSecs] = useState<number | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [burst, setBurst] = useState<number | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [fade, setFade] = useState(false);
  const [bestChip, setBestChip] = useState(false);
  const [coachRing, setCoachRing] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [nudge, setNudge] = useState<{ cell: number; id: number } | null>(null);

  const fillRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);

  const r = useRef({
    unlockAt: REVEAL_LOCK_MS,
    startAt: REVEAL_LOCK_MS,
    overAt: null as number | null,
    ticks: 0,
    lastSpeed: -1,
    warn: false,
    finished: false,
    newBestPlayed: false,
    celebratedBest: false,
    celebrateAt: -Infinity,
    cur: null as StatusMsg | null,
    curUntil: 0,
    queue: [] as StatusMsg[],
    ids: 0,
    pointerAt: new Map<number, number>(),
    lastSecs: null as number | null,
    persistedSpan: saved.storedSpan,
    coachedSaved: saved.coached,
  });

  // ---- status slot
  const showStatus = useCallback((m: StatusMsg | null) => {
    const st = r.current;
    st.cur = m;
    st.curUntil = m && m.dur != null ? clock.now() + m.dur : Infinity;
    setStatus(m);
  }, [clock]);

  const pushStatus = useCallback(
    (m: Omit<StatusMsg, 'at' | 'id'>) => {
      const st = r.current;
      const msg: StatusMsg = { ...m, at: clock.now(), id: ++st.ids };
      if (!st.cur || msg.prio < st.cur.prio) return showStatus(msg);
      st.queue.push(msg);
      st.queue.sort((a, b) => a.prio - b.prio || a.at - b.at);
      if (st.queue.length > QUEUE_MAX) st.queue.pop(); // drop the lowest priority
    },
    [clock, showStatus],
  );

  const advanceStatus = useCallback(() => {
    const st = r.current;
    const now = clock.now();
    st.queue = st.queue.filter((q) => now - q.at <= QUEUE_STALE_MS);
    showStatus(st.queue.shift() ?? null);
  }, [clock, showStatus]);

  // ---- finish
  const finish = useCallback(() => {
    const st = r.current;
    if (st.finished || !sRef.current) return;
    st.finished = true;
    const end = st.overAt ?? clock.now();
    onFinish(toResult(sRef.current, end - st.startAt));
  }, [clock, onFinish]);

  // ---- round lifecycle
  const startRound = useCallback(
    (s: RunState) => {
      const st = r.current;
      st.unlockAt = clock.now() + REVEAL_LOCK_MS;
      st.ticks = 0;
      st.lastSpeed = -1;
      st.warn = false;
      st.lastSecs = null;
      setSecs(null);
      setCoachRing(false);
      setPop(null);
      // messages scoped to the previous round ("7 of 10 · Try again", "Let's try that again") end here
      st.queue = st.queue.filter((q) => q.dur != null);
      if (st.cur && st.cur.dur == null) advanceStatus();

      const { n, attempt } = s.round;
      if (s.roundsPlayed === 1 && s.warmupCredit > 0) {
        pushStatus({ prio: 6, key: 'status.warmup', vars: { points: s.warmupCredit }, tone: 'plain', dur: 1600 });
      }
      const stageChange = attempt === 0 && s.roundsPlayed > 1 && n > 4 && spanConfig(n).stage !== spanConfig(n - 1).stage;
      const recordAttempt = cfg.recordSpan > 0 && n === cfg.recordSpan + 1;
      if (stageChange) pushStatus({ prio: 7, key: 'status.biggerBoard', tone: 'accent', dur: 900 });
      if (attempt === 0 && (stageChange || recordAttempt) && Math.abs(clock.now() - st.celebrateAt) >= 1000) fx.levelUp();
      if (s.cfg.coach && s.roundsCleared < COACH_ROUNDS) {
        clock.after(REVEAL_LOCK_MS + 1500, () => {
          if (sRef.current?.round === s.round && sRef.current.phase === 'study') setCoachRing(true);
        });
      }
    },
    [advanceStatus, cfg.recordSpan, clock, fx, pushStatus],
  );

  // apply() is called from rAF jobs and handlers; it reads the latest render's helpers through a ref.
  const latest = useRef({ runEvents, afterPhase });
  latest.current = { runEvents, afterPhase };
  const apply = useCallback((step: Step) => {
    const prev = sRef.current!;
    const s = step.state;
    if (s === prev) {
      if (step.events.some((e) => e.type !== 'ignored')) latest.current.runEvents(step.events, s); // nudge
      return;
    }
    sRef.current = s;
    setView(s);
    latest.current.runEvents(step.events, s);
    if (s.phase !== prev.phase || s.round !== prev.round) latest.current.afterPhase(s);
  }, []);

  function runEvents(events: GameEvent[], s: RunState) {
    const st = r.current;
    const now = clock.now();
    const autoThenCorrect = events.length > 1 && events[0]?.type === 'hide' && events[1]?.type === 'correct';
    let cueAt = 0; // ms after now of the last scheduled cue
    let lastWasNewBest = false;
    for (const e of events) {
      switch (e.type) {
        case 'nudge':
          fx.haptic('light');
          pushStatus({ prio: 9, key: 'status.startWith1', tone: 'plain', dur: 900 });
          {
            // the tapped tile shakes and tile 1 pulses once (GDD §2.2)
            const id = ++st.ids;
            setNudge({ cell: e.cell, id });
            clock.after(300, () => setNudge((cur) => (cur?.id === id ? null : cur)));
          }
          break;
        case 'hide':
          if (e.auto && !autoThenCorrect) fx.tap();
          setCoachRing(false);
          break;
        case 'correct':
          fx.note(e.note);
          break;
        case 'clear': {
          cueAt = 120;
          const sting = e.sting;
          clock.after(cueAt, () => fx.combo(sting));
          setPop({ id: st.ids++, points: e.breakdown.total + 10 * e.n, combo: e.combo, big: e.combo >= 5 });
          setBurst(st.ids++);
          if (e.lightning) pushStatus({ prio: 5, key: 'status.lightning', tone: 'accent', dur: 900 });
          // persist the record span and the coached flag at once, so a killed app keeps them
          if (e.n > st.persistedSpan) {
            st.persistedSpan = e.n;
            if (!practice) void storage?.set(KEY_SPAN(s.cfg.mode), e.n);
          }
          if (!st.coachedSaved) {
            st.coachedSaved = true;
            void storage?.set(KEY_COACHED, true);
          }
          const newRecord = events.some((x) => x.type === 'record' && x.kind === 'new');
          const pb = !st.celebratedBest && best != null && best > 0 && s.score > best;
          if (pb) {
            st.celebratedBest = true;
            setBestChip(true);
            pushStatus({ prio: 2, key: 'status.newBest', tone: 'pill', dur: 1200 });
          }
          // a completed run only gets levelUp here; Results plays the newBest fanfare (GDD §6.4)
          if ((newRecord || pb) && !st.newBestPlayed && !s.completed) {
            st.newBestPlayed = true;
            cueAt += 350;
            clock.after(cueAt, () => fx.newBest());
            st.celebrateAt = now + cueAt;
            lastWasNewBest = true;
          }
          break;
        }
        case 'record':
          if (e.kind === 'new') pushStatus({ prio: 1, key: 'status.newRecord', vars: { count: e.span }, tone: 'pill', dur: 1600 });
          else pushStatus({ prio: 4, key: 'status.matched', tone: 'accent', dur: 1000 });
          break;
        case 'heartBack':
          cueAt += lastWasNewBest ? 900 : 350;
          clock.after(cueAt, () => fx.correct());
          st.celebrateAt = now + cueAt;
          pushStatus({ prio: 3, key: 'status.heartBack', tone: 'accent', dur: 1000, heart: true });
          break;
        case 'strike': {
          fx.wrong();
          if (e.livesLeft > 0) {
            const last = e.livesLeft === 1;
            pushStatus({ prio: 8, key: last ? 'status.lastHeart' : 'status.tryAgain', vars: { got: e.got, n: e.n }, tone: last ? 'danger' : 'plain', dur: null, heart: last });
          }
          break;
        }
        case 'coachRetry':
          fx.haptic('warning');
          pushStatus({ prio: 10, key: 'status.coachRetry', tone: 'plain', dur: null });
          break;
        case 'gameOver':
          if (e.completed) {
            fx.levelUp();
          } else if (!s.newRecord && !st.celebratedBest && !(best != null && s.score > best)) {
          // a score past `best` through kept tap points is a new best too: Results plays the fanfare
            clock.after(450, () => fx.gameOver());
          }
          break;
        default:
          break;
      }
    }
  }

  function afterPhase(s: RunState) {
    const st = r.current;
    if (s.phase === 'cleared' || s.phase === 'failed') {
      const hold = s.phase === 'cleared' ? clearHoldMs(s.round.n) : STRIKE_HOLD_MS;
      clock.after(hold, () => {
        const cur = sRef.current!;
        if (cur !== s) return;
        const next = nextRound(cur);
        apply({ state: next, events: [] });
        startRound(next);
      });
    } else if (s.phase === 'over') {
      st.overAt = clock.now();
      setSecs(null);
      if (s.completed) {
        setCard({
          kind: 'complete',
          title: t(s.cfg.mode === 'classic' ? 'card.perfect' : s.boards.every((b) => b === 'F') ? 'card.perfectDay' : 'card.climbed'),
          line: t('card.span', { n: s.maxSpan }),
        });
        setConfetti(true);
        clock.after(COMPLETE_HOLD_MS, finish);
      } else {
        const p = s.lastRoundProgress ?? { got: 0, n: s.round.n };
        const line = s.newRecord
          ? t('card.newRecord', { n: s.maxSpan })
          : s.cfg.recordSpan > 0 && s.maxSpan === s.cfg.recordSpan
            ? t('card.matched')
            : p.got >= p.n - 2
              ? t('card.soClose')
              : t('card.span', { n: s.maxSpan });
        clock.after(OVER_REVEAL_MS, () => {
          setFade(true);
          setCard({ kind: 'over', got: p.got, n: p.n, line });
        });
        clock.after(OVER_HOLD_MS, finish);
      }
    }
  }

  // ---- mount: first round
  useEffect(() => {
    const st = r.current;
    st.unlockAt = clock.now() + REVEAL_LOCK_MS;
    st.startAt = st.unlockAt;
    startRound(sRef.current!);
    // StrictMode re-runs this effect in dev (the clock drops its jobs on cleanup): start the status slot clean.
    return () => {
      st.queue = [];
      st.cur = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- per-frame: study bar, ticks, timeout, status expiry
  useEffect(() => {
    clock.onFrame((now) => {
      const st = r.current;
      if (st.cur && now >= st.curUntil) advanceStatus();
      const s = sRef.current!;
      if (s.phase !== 'study' || now < st.unlockAt) return;
      const roundMs = now - st.unlockAt;
      const limit = s.round.studyLimitMs;
      const remaining = Math.max(0, limit - roundMs);
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${remaining / limit})`;
      const sp = speedLeft(s.round.n, roundMs);
      if (sp !== st.lastSpeed && speedRef.current) {
        st.lastSpeed = sp;
        speedRef.current.textContent = `+${formatNumber(sp, t.locale)}`;
      }
      if (remaining <= TICK_WINDOW_MS) {
        if (!st.warn) {
          st.warn = true;
          barRef.current?.classList.add('warn');
        }
        const sec = Math.ceil(remaining / 1000);
        if (sec !== st.lastSecs) {
          st.lastSecs = sec;
          setSecs(sec);
        }
        const crossed = remaining <= 1000 ? 3 : remaining <= 2000 ? 2 : 1;
        if (crossed > st.ticks) {
          st.ticks = crossed;
          const quiet = s.cfg.coach && s.roundsCleared < COACH_ROUNDS;
          if (!quiet && remaining > 0) {
            fx.tick();
            fx.haptic('light');
          }
        }
      }
      if (roundMs >= limit) apply(studyTimeout(s, roundMs));
    });
  }, [advanceStatus, apply, clock, fx, t.locale]);

  // ---- HUD + checkpoint: only when score, strikes or span change. A counted daily that is quit or killed is
  // recorded from the checkpoint, so it always equals what the HUD shows.
  useEffect(() => {
    setHud({ score: view.score, lives: { left: MAX_LIVES - view.strikes, max: MAX_LIVES } });
    const st = r.current;
    if (!st.finished) checkpoint?.(toResult(sRef.current!, (st.overAt ?? clock.now()) - st.startAt));
  }, [setHud, checkpoint, clock, view.score, view.strikes, view.maxSpan]);

  // ---- a finished run never freezes: pausing (or a too-small window) during the over hold goes straight to Results
  useEffect(() => {
    if (halted && sRef.current?.phase === 'over') finish();
  }, [halted, finish]);

  // ---- input
  const onTap = (cell: number) => {
    const s = sRef.current!;
    if (haltedRef.current || r.current.finished) return;
    const now = clock.now();
    if (now < r.current.unlockAt) return;
    if (s.phase !== 'study' && s.phase !== 'recall') return;
    apply(tapCell(s, cell, now - r.current.unlockAt));
  };

  // ---- render
  const round = view.round;
  const { n } = round;
  const recall = round.hidden;
  const failedLike = (view.phase === 'failed' || view.phase === 'over') && round.wrongCell != null;
  const study = view.phase === 'study';

  // status line content
  const firstRound = coachText && view.roundsCleared === 0;
  let statusKey: string;
  let statusVars: Record<string, string | number> | undefined;
  let tone: Tone = 'plain';
  let heart = false;
  if (status) {
    statusKey = status.key;
    statusVars = status.vars;
    tone = status.tone;
    heart = !!status.heart;
  } else if (study && secs != null) {
    statusKey = 'status.secondsLeft';
    statusVars = { count: n, s: secs };
  } else if (study && cfg.recordSpan > 0 && n === cfg.recordSpan + 1) {
    statusKey = 'status.recordAttempt';
    tone = 'pill';
  } else if (firstRound && study) statusKey = 'status.coachStudy';
  else if (firstRound && view.phase === 'recall') statusKey = 'status.coachRecall';
  else {
    statusKey = 'status.numbers';
    statusVars = { count: n };
  }
  const statusText = t(statusKey, statusVars);

  // meta row
  const metaLeft: { text: string; pill: boolean; star: boolean }[] = [];
  if (cfg.mode === 'daily') metaLeft.push({ text: t('chip.board', { k: n - 4, total: cfg.endSpan - cfg.startSpan + 1 }), pill: false, star: false });
  else if (view.newRecord) metaLeft.push({ text: t('chip.record', { n: view.maxSpan }), pill: true, star: true });
  else if (cfg.recordSpan > 0) metaLeft.push({ text: t('chip.record', { n: cfg.recordSpan }), pill: false, star: false });
  if (bestChip) metaLeft.push({ text: t('chip.best'), pill: true, star: true });
  const heartIn = view.strikes > 0 && view.phase !== 'over' ? t('chip.heartIn', { n: 2 - (view.combo % 2) }) : null;

  const cells: ReactElement[] = [];
  if (size) {
    for (let k = 0; k < round.cells.length; k++) {
      const cell = round.cells[k]!;
      const v = k + 1;
      const col = cell % round.cols, row = Math.floor(cell / round.cols);
      const removed = recall && v < round.next;
      const isWrong = failedLike && cell === round.wrongCell;
      const isExpected = failedLike && v === round.next;
      const revealed = failedLike && !removed;
      const showDigit = !recall || revealed;
      const cls = [
        'nr-tile',
        removed ? 'done' : '',
        recall && !removed && !revealed ? 'hid' : '',
        isWrong ? 'wrong' : '',
        isExpected ? 'expect' : '',
        revealed && !isWrong ? 'reveal' : '',
        coachRing && study && v === 1 ? 'ring' : '',
        nudge && study && cell === nudge.cell ? 'nudge' : '',
        nudge && study && v === 1 ? 'pulse' : '',
      ].filter(Boolean).join(' ');
      const style = {
        gridColumn: col + 1,
        gridRow: row + 1,
        '--d': `${Math.min(cell * 12, 150)}ms`,
        '--idle': `${(cell * 173) % 1200}ms`,
      } as CSSProperties;
      if (removed) {
        cells.push(
          <div key={cell} className={cls} style={style} aria-hidden="true">
            <span className="nr-face">{v}</span>
          </div>,
        );
        continue;
      }
      cells.push(
        <button
          key={cell}
          type="button"
          className={cls}
          style={style}
          data-cell={cell}
          data-value={v}
          aria-label={showDigit ? t('aria.number', { n: v }) : t('aria.hidden')}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            r.current.pointerAt.set(cell, performance.now());
            onTap(cell);
          }}
          onClick={() => {
            // Per tile, so two overlapping thumbs can't turn one tap's trailing click into a second tap.
            const at = r.current.pointerAt.get(cell);
            r.current.pointerAt.delete(cell);
            if (at != null && performance.now() - at < CLICK_DEDUPE_MS) return;
            onTap(cell);
          }}
        >
          <span className="nr-back" />
          <span className="nr-face">{showDigit ? v : ''}</span>
          {isWrong && (
            <svg className="nr-x" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          )}
        </button>,
      );
    }
  }

  const boardStyle = size
    ? ({
        gridTemplateColumns: `repeat(${round.cols}, ${size.tile}px)`,
        gridTemplateRows: `repeat(${round.rows}, ${size.tile}px)`,
        gap: `${size.gap}px`,
        '--tile': `${size.tile}px`,
      } as CSSProperties)
    : undefined;

  return (
    <div ref={rootRef} className={`nr${paused ? ' is-paused' : ''}`} data-phase={view.phase} data-n={n}>
      <div ref={chromeRef} className="nr-chrome">
      <div className="nr-meta">
        <div className="nr-meta-side">
          {metaLeft.map((m) => (
            <span key={m.text} className={`nr-chip${m.pill ? ' pill' : ''}`}>
              {m.star && <span aria-hidden="true">★ </span>}
              {m.text}
            </span>
          ))}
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
          <bdi>{statusText}</bdi>
        </span>
      </div>
      <div className={`nr-bar-row${study ? '' : ' off'}`} dir="ltr" aria-hidden={study ? undefined : true}>
        <div className="nr-bar" ref={barRef} key={`bar-${view.roundsPlayed}`} aria-hidden="true">
          <div className="nr-bar-fill" ref={fillRef} />
        </div>
        <span className="nr-speed-label">Speed bonus</span>
        <span className="nr-speed" ref={speedRef} key={`sp-${view.roundsPlayed}`}>
          +{formatNumber(speedLeft(n, 0), t.locale)}
        </span>
      </div>
      </div>
      <div
        className={`nr-slot${size && !tooSmall ? '' : ' fill'}`}
      >
        {size && !tooSmall && (
          <div
            key={`board-${view.roundsPlayed}`} // prefixed: a bare number can collide with the pop's key below
            className={`nr-board enter${fade ? ' fade' : ''}${round.attempt === 0 && view.roundsPlayed > 1 && n > 4 && spanConfig(n).stage !== spanConfig(n - 1).stage ? ' stage' : ''}`}
            dir="ltr"
            role="group"
            aria-label={t('aria.board')}
            style={boardStyle}
            onContextMenu={(e) => e.preventDefault()}
          >
            {/* a faint slot under every cell, so tapped tiles leave their outline behind */}
            {Array.from({ length: round.cols * round.rows }, (_, i) => (
              <div key={`e${i}`} className="nr-empty" aria-hidden="true" style={{ gridColumn: (i % round.cols) + 1, gridRow: Math.floor(i / round.cols) + 1 }} />
            ))}
            {cells}
          </div>
        )}
        {burst != null && !card && <Burst key={`burst-${burst}`} />}
        {pop && !card && (
          <div key={`pop-${pop.id}`} className={`nr-pop${pop.big ? ' big' : ''}`} aria-hidden="true">
            {callout(pop.combo) && <span className="nr-pop-call">{t(callout(pop.combo)!)}</span>}
            <span className="nr-pop-points">+{formatNumber(pop.points, t.locale)}</span>
            {pop.combo >= 2 && <span className="nr-pop-combo">{t('pop.combo', { c: pop.combo })}</span>}
          </div>
        )}
        {card && (
          <div className="nr-card-wrap">
            <div className="nr-card" role="status">
              <div className="nr-card-title">{card.kind === 'over' ? t('card.progress', { got: card.got, n: card.n }) : card.title}</div>
              <div className="nr-card-line">{card.line}</div>
            </div>
          </div>
        )}
        {paused && <div className="nr-overlay">{t('status.paused')}</div>}
        {!paused && tooSmall && <div className="nr-overlay">{t('status.tooSmall')}</div>}
        {confetti && <Confetti colors={CONFETTI_COLORS} count={40} />}
      </div>
    </div>
  );
}
