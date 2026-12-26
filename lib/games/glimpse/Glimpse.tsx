import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { formatNumber, type GameProps, type GameStorage } from '@/lib/games/core';
import {
  beginRecall, beginShow, clearedMsFor, endTransform, missingCells, nextRound, rewind, startAt, startEndless, tap, TIMING, toResult,
  withRecordLevel, type GlimpseState,
} from './logic';
import { initLevelRun, nextLevelRound, rewindLevel, toLevelResult, type LevelRunParams } from './levelRun';
import {
  clearCue, EMPTY_RECORDS, gridLayout, hudFor, isCelebrationStatus, normalizeRecords, noteIndex, readyCue, statusText, subLine,
  transformGlyph, updateRecords, type GlimpseRecords,
} from './presentation';
import { cornerAfter } from './twists';
import { TwistIcon } from './TwistIcon';
import './glimpse.css';

/** The tray around the grid (padding each side), and the room it needs. */
const TRAY_PAD = 10;
/** Narrow phones (a 320 px screen leaves a 280 px box): a slimmer tray so the 6x6 board gets the full width. */
const trayPadFor = (boxW: number) => (boxW < 300 ? 6 : TRAY_PAD);

const advance = (x: GlimpseState) => (x.run ? nextLevelRound(x) : nextRound(x));
const rewindAny = (x: GlimpseState) => (x.run ? rewindLevel(x) : rewind(x));
const resultOf = (x: GlimpseState, ms: number) => (x.run ? toLevelResult(x, ms) : toResult(x, ms));

/** Level runs play `level.params` (eased when `run.assist`); Endless the smoothed ramp; the Daily the frozen v1 curve. */
function initialState({ mode, seed, best, level, run }: Pick<GameProps, 'mode' | 'seed' | 'best' | 'level' | 'run'>): GlimpseState {
  const params = level?.params as LevelRunParams | undefined;
  if (run?.kind === 'level' && params?.slots?.length) return initLevelRun(seed, params, run.assist);
  return mode === 'classic' ? startEndless(seed, best, devStartLevel()) : startAt(seed, best, devStartLevel());
}

// Records live in GameProps.storage (namespaced, wiped by Reset progress / Delete my data). Absent in bare test harnesses.
const loadRecords = async (storage: GameStorage | undefined): Promise<GlimpseRecords> =>
  storage ? normalizeRecords(await storage.get<unknown>('records', null)) : EMPTY_RECORDS;
/** Re-reads before writing so it never overwrites the other mode with a stale copy. Best-effort. */
async function saveRecords(storage: GameStorage | undefined, mode: GameProps['mode'], best: number | null, s: GlimpseState): Promise<void> {
  if (!storage) return;
  try {
    await storage.set('records', updateRecords(await loadRecords(storage), mode, best, s));
  } catch {
    // records are a nice-to-have (ghost / level record)
  }
}

/** QA / screenshots only: `?level=N` in dev builds. Always 1 in production. */
function devStartLevel(): number {
  if (process.env.NODE_ENV === 'production' || typeof location === 'undefined') return 1;
  const n = Number(new URLSearchParams(location.search).get('level'));
  return Number.isFinite(n) && n >= 1 ? Math.min(60, Math.floor(n)) : 1;
}

/** Double rAF: start timing only after the lit frame is on screen. */
function afterPaint(fn: () => void): () => void {
  if (typeof requestAnimationFrame !== 'function') {
    const id = setTimeout(fn, 0);
    return () => clearTimeout(id);
  }
  let b = 0;
  const a = requestAnimationFrame(() => {
    b = requestAnimationFrame(fn);
  });
  return () => {
    cancelAnimationFrame(a);
    if (b) cancelAnimationFrame(b);
  };
}

/** Active (unpaused) ms since mount. */
function useActiveClock(paused: boolean): () => number {
  const acc = useRef(0);
  const since = useRef<number | null>(paused ? null : Date.now());
  useEffect(() => {
    const now = Date.now();
    if (paused && since.current != null) {
      acc.current += now - since.current;
      since.current = null;
    }
    if (!paused && since.current == null) since.current = now;
  }, [paused]);
  return useCallback(() => acc.current + (since.current != null ? Date.now() - since.current : 0), []);
}

/** The root's content box (the 24px bottom pad excluded), re-measured on every resize (split screen, foldables). */
function useContentBox(): [RefObject<HTMLDivElement | null>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (w: number, h: number) => setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    const cs = getComputedStyle(el);
    measure(el.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0'),
      el.clientHeight - parseFloat(cs.paddingTop || '0') - parseFloat(cs.paddingBottom || '0'));
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(([e]) => e && measure(e.contentRect.width, e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

const SPARKS_8 = Array.from({ length: 8 }, (_, i) => i * 45);
const SPARKS_16 = Array.from({ length: 16 }, (_, i) => i * 22.5);

export function Glimpse(props: GameProps) {
  const { mode, best, paused, fx, setHud, onFinish, t, checkpoint, storage, practice } = props;
  const isLevel = props.run?.kind === 'level';

  // One dispatch path: timers and taps read/write sRef synchronously, so a tap in the same tick as the
  // show→recall timer can never be overwritten by a stale state. No fx inside state updaters.
  const [initial] = useState(() => initialState(props));
  const [s, setS] = useState(initial);
  const sRef = useRef(initial);
  const apply = useCallback((fn: (x: GlimpseState) => GlimpseState) => {
    const next = fn(sRef.current);
    if (next !== sRef.current) {
      sRef.current = next;
      setS(next);
    }
  }, []);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const activeMs = useActiveClock(paused);
  const finished = useRef(false);
  const records = useRef<GlimpseRecords>(EMPTY_RECORDS);
  const [rootRef, box] = useContentBox();

  // One-shot timers (clear sound, game over): cleared only on unmount, never by pause.
  const bag = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => {
    bag.current.push(window.setTimeout(fn, ms));
  };
  useEffect(
    () => () => {
      bag.current.forEach(clearTimeout);
      bag.current = [];
    },
    [],
  );

  // Records (ghost + level record). Ignored on a first run / after reset (best null), and in level runs.
  useEffect(() => {
    if (sRef.current.run) return;
    let alive = true;
    void loadRecords(storage).then((rec) => {
      if (!alive) return;
      records.current = rec;
      apply((x) => withRecordLevel(x, best == null ? 0 : rec[mode].bestLevel));
    }, () => {});
    return () => {
      alive = false;
    };
  }, []);

  // (1) Phase timers. Pause cancels; resume restarts the phase with its full duration.
  useEffect(() => {
    if (paused) return;
    let id = 0;
    let stopPaint = () => {};
    const at = (ms: number, fn: () => void) => {
      id = window.setTimeout(fn, ms);
    };
    switch (s.phase) {
      case 'ready':
        at(s.readyMs, () => apply(beginShow));
        break;
      case 'show':
        stopPaint = afterPaint(() =>
          at(s.spec.showMs, () => {
            fx.tick();
            apply(beginRecall);
          }),
        );
        break;
      case 'transform':
        at(s.plan?.transformMs ?? 0, () => apply(endTransform));
        break;
      case 'cleared':
        at(clearedMsFor(s.level), () => apply(advance));
        break;
      case 'failed':
        at(TIMING.failedMs, () => apply(advance));
        break;
    }
    return () => {
      clearTimeout(id);
      stopPaint();
    };
  }, [s.phase, s.roundNo, s.views, paused]);

  // (2) Paused during the flash (or a level run's transform): rewind to a new pattern (no-op in other phases).
  useEffect(() => {
    if (paused) apply(rewindAny);
  }, [paused]);

  // (3) Ready cue, once per round (not on pause/resume or rewind).
  const cuedRound = useRef(0);
  useEffect(() => {
    if (s.phase !== 'ready' || cuedRound.current === s.roundNo) return;
    cuedRound.current = s.roundNo;
    const cue = readyCue(s);
    if (cue) fx[cue]();
  }, [s.phase, s.roundNo]);

  // (4) Game over: ignores pause so a finished run can't be discarded during the outro.
  const overAt = useRef<number | null>(null);
  useEffect(() => {
    if (s.phase !== 'over' || overAt.current != null) return;
    overAt.current = activeMs();
    const won = !!sRef.current.run?.won;
    later(TIMING.overSfxAtMs, () => (won ? fx.levelUp() : fx.gameOver()));
    later(TIMING.overMs, () => {
      if (finished.current) return;
      finished.current = true;
      const result = resultOf(sRef.current, overAt.current ?? activeMs());
      if (!sRef.current.run && !practice) void saveRecords(storage, mode, best, sRef.current);
      onFinish(result);
    });
  }, [s.phase]);

  // (5) HUD + checkpoint when they change.
  useEffect(() => {
    setHud(hudFor(sRef.current, t));
    if (!isLevel) checkpoint?.(toResult(sRef.current, activeMs()));
  }, [s.score, s.lives, s.level, s.roundNo]);

  // (6) Taps.
  const onTile = (cell: number) => {
    if (pausedRef.current || finished.current) return;
    const r = tap(sRef.current, cell);
    if (r.outcome === 'ignored') return;
    apply(() => r.state);
    const tiles = r.state.spec.tiles;
    switch (r.outcome) {
      case 'repeat':
        fx.tap();
        break;
      case 'correct':
        fx.note(noteIndex(r.foundIndex!, tiles));
        break;
      case 'cleared': {
        fx.note(noteIndex(r.foundIndex!, tiles));
        const cue = clearCue(r.state.lastClear!, tiles);
        later(TIMING.clearSfxDelayMs, () => (cue.kind === 'combo' ? fx.combo(cue.step) : cue.kind === 'levelUp' ? fx.levelUp() : fx.correct()));
        break;
      }
      default:
        fx.wrong();
    }
  };

  // Keyboard / switch access: the grid remounts when it grows (keyed by size), so put focus back on the same row/column.
  const size = s.spec.size;
  const gridRef = useRef<HTMLDivElement>(null);
  const focusCell = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    const f = focusCell.current;
    if (!f || (document.activeElement && document.activeElement !== document.body)) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-cell="${f[0] * size + f[1]}"]`)?.focus();
  }, [size]);

  // ---------------------------------------------------------------- render
  const trayPad = trayPadFor(box.w);
  const { side: gridSide, gap, radius } = gridLayout(Math.max(0, box.w - 2 * trayPad), Math.max(0, box.h - 2 * trayPad), size);
  const missed = s.phase === 'failed' || (s.phase === 'over' && !s.run?.won) ? new Set(missingCells(s)) : null;
  const showing = s.phase === 'show' && !paused;
  const litCells = s.plan ? s.plan.lit : s.pattern;
  const decoyCells = showing && s.plan ? s.plan.decoys : [];
  const fmt = (n: number) => formatNumber(n, t.locale);
  const sub = s.run ? null : subLine(s, best == null ? EMPTY_RECORDS[mode] : records.current[mode], fmt, t);
  const celebrating = isCelebrationStatus(s);
  const clear = s.phase === 'cleared' ? s.lastClear : null;
  const won = s.phase === 'over' && !!s.run?.won;
  const sparks = won ? SPARKS_16 : clear?.tier === 'perfect' ? (s.spec.tiles >= 11 ? SPARKS_16 : SPARKS_8) : null;
  const streak = clear?.tier === 'perfect' && s.perfectRun >= 3 ? s.perfectRun : 0;
  const lastFound = s.found[s.found.length - 1];
  const twist = s.plan?.twist ?? null;
  const xf = s.plan?.transform ?? null;
  const corner = xf && s.phase !== 'ready' && s.phase !== 'show' && s.phase !== 'transform' ? cornerAfter(xf) : 0;
  const xfClass = s.phase === 'transform' && xf ? (xf.kind === 'rot' ? ` xf-rot${xf.turns}` : ` xf-flip-${xf.axis}`) : '';
  const glyph = s.phase === 'transform' ? transformGlyph(s) : null;
  const gridClass = [
    'glimpse-grid', `phase-${s.phase}`, s.phase === 'over' ? (won ? 'is-won' : 'is-over') : '', twist === 'negative' ? 'is-negative' : '',
  ].join(' ');

  return (
    <div ref={rootRef} className={`glimpse${paused ? ' is-paused' : ''}`}>
      {s.run && (
        // Level runs: one token per round (its twist, done / now / next). Decorative; the HUD says "Round n/N".
        <div className="glimpse-track" aria-hidden="true">
          {s.run.slots.map((slot, k) => {
            const done = k < s.run!.slot || (k === s.run!.slot && (s.phase === 'cleared' || won));
            const now = !done && k === s.run!.slot;
            return (
              <span key={k} className={`track-token${done ? ' is-done' : now ? ' is-now' : ''}${slot.twist ? '' : ' is-base'}`}>
                {done ? (
                  <svg viewBox="0 0 24 24" className="track-check">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                ) : slot.twist ? (
                  <TwistIcon twist={slot.twist} size={16} />
                ) : (
                  <span className="track-dot" />
                )}
              </span>
            );
          })}
        </div>
      )}
      <div className="glimpse-status" aria-live="polite">
        <span
          key={celebrating ? `c-${s.roundNo}` : `status-${s.phase === 'ready' ? s.roundNo : 0}`}
          className={`glimpse-status-text${celebrating || won ? ' is-pill' : ''}${s.phase === 'ready' && s.roundNo === 1 ? ' is-pulse' : ''}`}
        >
          {statusText(s, t)}
        </span>
        {clear && clear.bonus > 0 && (
          <span key={`b-${s.roundNo}`} className="glimpse-bonus" aria-hidden="true">
            +{fmt(clear.bonus)}
          </span>
        )}
      </div>
      <div className="glimpse-sub">
        {sub != null ? (
          <span className="glimpse-sub-text">{sub}</span>
        ) : twist && (s.phase === 'ready' || s.phase === 'show' || s.phase === 'transform') ? (
          <span key={`tw-${s.roundNo}`} className="glimpse-twist-chip">
            <TwistIcon twist={twist} />
            {t(`twist.${twist}.title`)}
          </span>
        ) : (
          <span className="glimpse-pips" role="img" aria-label={t('pips', { used: s.wrong.length, max: s.spec.missesToFail })}>
            {Array.from({ length: s.spec.missesToFail }, (_, i) => (
              <span key={i} className={`pip${i < s.wrong.length ? ' is-used' : ''}`} />
            ))}
          </span>
        )}
      </div>
      <div className={`glimpse-tray${s.phase === 'failed' ? ' is-hurt' : ''}${showing || s.phase === 'transform' ? ' is-focus' : ''}`} style={{ padding: trayPad, '--r': `${radius}px` } as CSSProperties}>
        <span className="glimpse-sheen" aria-hidden="true" />
        <div className={`glimpse-stage${xfClass}`} style={{ width: gridSide, height: gridSide }}>
          <div
            key={size}
            ref={gridRef}
            dir="ltr"
            role="group"
            aria-label={t('grid')}
            className={gridClass}
            onFocus={(e) => {
              const c = Number((e.target as HTMLElement).dataset.cell);
              if (Number.isInteger(c)) focusCell.current = [Math.floor(c / size), c % size];
            }}
            onBlur={(e) => {
              if (e.relatedTarget) focusCell.current = null; // focus moved on; a removed tile blurs with no target
            }}
            style={{ width: gridSide, height: gridSide, gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${size}, minmax(0, 1fr))`, gap, '--r': `${radius}px` } as CSSProperties}
          >
            {Array.from({ length: size * size }, (_, i) => {
              const row = Math.floor(i / size);
              const col = i % size;
              const isFound = s.found.includes(i);
              const isWrong = !isFound && s.wrong.includes(i);
              const isLit = !isFound && !isWrong && showing && litCells.includes(i);
              const isDecoy = !isLit && decoyCells.includes(i);
              const isMissed = !isFound && !isWrong && !isLit && !!missed?.has(i);
              const cls = isFound ? ' tile--found' : isWrong ? ' tile--wrong' : isLit ? ' tile--lit' : isDecoy ? ' tile--decoy' : isMissed ? ' tile--missed' : '';
              return (
                <button
                  key={i}
                  type="button"
                  className={`tile${cls}`}
                  style={{ '--d': `${25 * (row + col)}ms` } as CSSProperties}
                  data-cell={i}
                  data-decoy={isDecoy || undefined}
                  aria-label={t('tile', { r: row + 1, c: col + 1 })}
                  aria-pressed={isFound}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    onTile(i);
                  }}
                  onClick={(e) => {
                    if (e.detail === 0) onTile(i); // keyboard / switch access / TalkBack; touch clicks have detail ≥ 1
                  }}
                >
                  {isFound && (
                    <svg className="glyph glyph--check" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                  {isWrong && (
                    <svg className="glyph glyph--cross" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
                    </svg>
                  )}
                  {isMissed && (
                    <svg className="glyph glyph--ring" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="8" />
                    </svg>
                  )}
                  {isDecoy && (
                    <svg className="glyph glyph--hollow" viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                  )}
                  {isFound && i === lastFound && (
                    <>
                      <span key={`r-${s.roundNo}-${s.found.length}`} className="ripple" aria-hidden="true" />
                      <span key={`${s.roundNo}-${s.found.length}`} className="floater" aria-hidden="true">
                        +{fmt(10)}
                      </span>
                    </>
                  )}
                </button>
              );
            })}
            {sparks && (
              <span key={`s-${s.roundNo}-${s.phase}`} className={`sparks${won ? ' is-big' : ''}`} aria-hidden="true">
                {sparks.map((a, k) => (
                  <span key={a} className={`spark spark--${k % 3}`} style={{ '--a': `${a}deg` } as CSSProperties} />
                ))}
              </span>
            )}
          </div>
          {xf && <span className={`orient-mark corner-${corner}`} aria-hidden="true" />}
        </div>
        {glyph && (
          <span key={`g-${s.roundNo}`} className="glimpse-xf-pill" aria-hidden="true">
            {glyph}
          </span>
        )}
        {streak > 0 && (
          <span key={`k-${s.roundNo}`} className="glimpse-callout" aria-hidden="true">
            {t('callout.streak', { count: streak })}
          </span>
        )}
      </div>
    </div>
  );
}
