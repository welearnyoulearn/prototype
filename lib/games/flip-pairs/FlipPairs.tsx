import { burst, formatNumber, type GameProps } from '@/lib/games/core';
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Card, type CardView } from './Card';
import { FlipLevel } from './FlipLevel';
import { GLYPH_IDS } from './glyphs';
import {
  advance,
  BIG_BOARD_CARDS,
  DEAL_MS,
  endDeal,
  endPeek,
  flip,
  FLIP_MS,
  MISMATCH_HOLD_MS,
  nearMiss,
  nextLevel,
  newRun,
  noteFor,
  resolveMiss,
  starsWorth,
  toResult,
  FULL_HOUSE_PAIRS,
  medalFor,
  type GameEvent,
  type Medal,
  type RunState,
  type Step,
} from './logic';
import { boardLayout } from './layout';
import { createScheduler } from './scheduler';
import './flippairs.css';

export { boardLayout } from './layout';

/** Flip sound: 'note' = per-glyph pentatonic note (pairs sing the same note); 'tap' = plain tap (GDD §6.2). */
const FLIP_SOUND: 'note' | 'tap' = 'note';

// Component timings, all in game time (GDD §7.4, §2.5).
const SMALL_CLEAR_MS = 300;
const SMALL_NEXT_MS = 600;
const BIG_OVERLAY_MS = 450;
const BIG_STAR_MS = [600, 740, 880];
const BIG_OUT_MS = 1100;
const BIG_NEXT_MS = 1250;
const SKIP_CLEAR_AFTER_MS = 500;
const FINISH_MS = 1400;
const SKIP_FINISH_AFTER_MS = 600;
const NEW_BEST_GAP_MS = 600;
const CHIP_MS = 1300;
const BANNER_MS = 1700;
const FLOAT_MS = 700;
const CLICK_AFTER_POINTER_MS = 1000;
/** Room under the L1 board for the first-run "Tap any card" hint (16 px margin + a ~42 px pill). */
const HINT_H = 60;

interface Chip {
  id: number;
  text: string;
}
interface Banner {
  id: number;
  text: string;
  tone: 'best' | 'medal' | 'bonus';
}
interface Float {
  id: number;
  index: number;
  text: string;
  combo: number;
}
type Overlay =
  | { kind: 'clear'; title: string; perfect: boolean; stars: number; bonus: number; out: boolean }
  | { kind: 'over'; line: string; medal: Medal | null };

let uid = 0;

/** `storage` keys (GameProps.storage, wiped by Reset progress). */
export const HINT_KEY = 'hintSeen';
export const RECORDS_KEY = 'records';
export interface Records {
  /** Furthest level reached in any finished run. */
  level: number;
}

/** The game: a level run plays its level's board (FlipLevel.tsx); Endless and the Daily play the classic ladder. */
export function FlipPairs(props: GameProps) {
  return props.run?.kind === 'level' && props.level ? <FlipLevel {...props} /> : <ClassicBoard {...props} />;
}

const CALLOUT_MS = 900;

function ClassicBoard({ mode, seed, best, paused, fx, setHud, onFinish, t, checkpoint, storage, practice }: GameProps) {
  const stateRef = useRef<RunState>(null as unknown as RunState);
  // Pure: StrictMode-safe, never touches props.rng. Endless gets the smoother grant ramp; the Daily keeps its table.
  if (stateRef.current === null) stateRef.current = newRun(seed, mode === 'classic' ? 'endless' : undefined);
  const sched = useRef(createScheduler()).current;
  const [, render] = useReducer((n: number) => n + 1, 0);

  // Props read from callbacks that outlive a render.
  const props = useRef({ mode, best, fx, setHud, onFinish, t, checkpoint, storage, practice });
  props.current = { mode, best, fx, setHud, onFinish, t, checkpoint, storage, practice };
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Transient UI.
  const [chip, setChip] = useState<Chip | null>(null);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [floats, setFloats] = useState<Float[]>([]);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [callout, setCallout] = useState<{ id: number; text: string; combo: number } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [live, setLiveText] = useState('');
  // A polite live region only speaks when its text changes: alternate an invisible suffix so a second "Match!"
  // in a row is announced too.
  const setLive = (text: string) => setLiveText((prev) => (prev === text ? `${text}\u200B` : text));
  const [area, setArea] = useState({ w: 360, h: 560 });
  // First-run hint: only until the player's first tap ever (storage), and never once they have a best.
  const [hintSeen, setHintSeen] = useState(false);

  const rt = useRef({
    missTimer: null as number | null,
    slip: false,
    skipFrom: Infinity, // game time after which a tap skips the celebration / time-up
    skip: null as null | (() => void),
    skipTimer: null as number | null,
    /** Celebration jobs a skip tap cancels (star notes, overlay fade). */
    celebration: [] as number[],
    firedNewBest: false,
    levelUpAt: -Infinity,
    finished: false,
    hud: { score: -1, tenth: -1, progress: -1 },
    checkpoint: { score: -1, level: -1 },
    /** Wall-clock frame base must be re-read on the next frame (the page was hidden: rAF had stopped). */
    resync: false,
    records: null as Records | null,
    hintStored: false,
    /** Last pointerdown or pointerup: a click this soon after is that press's own click (fired on release). */
    lastPointer: -Infinity,
  }).current;

  const areaRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setArea({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ------------------------------------------------------------ helpers (refs only: safe from any closure)

  function pushHud(force = false) {
    const s = stateRef.current;
    const tenth = Math.ceil(s.clockMs / 100);
    const progress = s.boardMatches / s.spec.pairs;
    const h = rt.hud;
    if (!force && h.score === s.score && h.tenth === tenth && h.progress === progress) return;
    rt.hud = { score: s.score, tenth, progress };
    props.current.setHud({ score: s.score, timerMs: s.clockMs, progress });
    // A counted daily that is quit or killed records the last checkpoint: keep it equal to the HUD score.
    const cp = rt.checkpoint;
    if (force || cp.score !== s.score || cp.level !== s.level) {
      rt.checkpoint = { score: s.score, level: s.level };
      props.current.checkpoint?.(toResult(s, sched.now, props.current.mode));
    }
  }

  function showChip(text: string) {
    const id = ++uid;
    setChip({ id, text });
    sched.at(CHIP_MS, () => setChip((c) => (c?.id === id ? null : c)));
  }

  function showBanner(text: string, tone: Banner['tone']) {
    const id = ++uid;
    setBanners((b) => [...b, { id, text, tone }]);
    sched.at(BANNER_MS, () => setBanners((b) => b.filter((x) => x.id !== id)));
  }

  function medalText(m: Medal) {
    return props.current.t(`dailyMedal.${m}`);
  }

  function confetti(count: number) {
    const el = areaRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const colors = ['--game-primary', '--game-accent', '--game-success'].map((v) => css.getPropertyValue(v).trim()).filter(Boolean);
    burst({ x: r.left + r.width / 2, y: r.top + r.height / 2, colors: [...colors, '#FFC53D', '#ffffff'], count, spread: 200 });
  }

  function checkNewBest() {
    const s = stateRef.current;
    const b = props.current.best;
    if (rt.firedNewBest || b == null || b < 1 || s.score <= b) return;
    rt.firedNewBest = true;
    const now = sched.now;
    const delay = Math.abs(rt.levelUpAt - now) < NEW_BEST_GAP_MS ? rt.levelUpAt + NEW_BEST_GAP_MS - now : 0;
    sched.at(delay, () => {
      props.current.fx.newBest();
      showBanner(props.current.t('newBest'), 'best');
    });
  }

  /** Schedule the stage that the current phase needs (deal → peek → ready). */
  function scheduleBoardStart() {
    const s = stateRef.current;
    if (s.phase === 'deal') sched.at(DEAL_MS, () => setState(endDeal(stateRef.current)));
  }

  function setState(next: RunState) {
    const prev = stateRef.current;
    if (next === prev) return;
    stateRef.current = next;
    if (next.phase === 'peek' && prev.phase !== 'peek') {
      props.current.fx.tap();
      sched.at(FLIP_MS + next.spec.peekMs, () => setState(endPeek(stateRef.current)));
    }
    if (next.phase === 'ready' && prev.phase !== 'ready' && next.level === 1 && props.current.best == null && !rt.hintStored) {
      setLive(props.current.t('tapAnyCard'));
    }
    render();
    pushHud();
  }

  function goNextLevel() {
    rt.skip = null;
    rt.skipFrom = Infinity;
    sched.cancel(rt.skipTimer);
    rt.skipTimer = null;
    for (const id of rt.celebration) sched.cancel(id);
    rt.celebration = [];
    const s = nextLevel(stateRef.current);
    if (s === stateRef.current) return;
    setOverlay(null);
    setFloats([]);
    setState(s);
    const { t } = props.current;
    showChip(t('grantChip', { s: Math.round(s.lastAddedMs / 1000) }));
    if (s.lastOverflowPoints > 0) showBanner(t('timeBonus', { points: s.lastOverflowPoints }), 'bonus');
    checkNewBest();
    scheduleBoardStart();
  }

  function finish() {
    if (rt.finished) return;
    rt.finished = true;
    rt.skip = null;
    sched.cancel(rt.skipTimer);
    const { mode: m, onFinish: done, storage: store, practice: replay } = props.current;
    const s = stateRef.current;
    const result = toResult(s, sched.now, m);
    const rec = rt.records;
    if (rec) {
      // Only a record when there was one to beat (the first run is not "a new record").
      if (rec.level > 0 && s.level > rec.level) result.meta = { ...result.meta, levelRecord: true };
      if (s.level > rec.level) {
        rt.records = { ...rec, level: s.level };
        if (!replay) store?.set(RECORDS_KEY, rt.records).catch(() => {});
      }
    }
    done(result);
  }

  function onEvent(e: GameEvent) {
    const { fx, t } = props.current;
    switch (e.type) {
      case 'flip':
        if (FLIP_SOUND === 'note') fx.note(noteFor(e.glyph));
        else fx.tap();
        break;
      case 'match': {
        const combo = e.combo;
        sched.at(FLIP_MS, () => (combo >= 2 ? fx.combo(Math.min(combo, 8)) : fx.correct()));
        const id = ++uid;
        setFloats((f) => [...f, { id, index: e.b, text: `+${formatNumber(e.points, t.locale)}`, combo }]);
        sched.at(FLOAT_MS, () => setFloats((f) => f.filter((x) => x.id !== id)));
        if (combo >= 3) {
          const cid = ++uid;
          setCallout({ id: cid, text: t(`cheer.${Math.min(combo - 1, 5)}`), combo });
          sched.at(CALLOUT_MS, () => setCallout((c) => (c?.id === cid ? null : c)));
        }
        setLive(t('liveMatch'));
        break;
      }
      case 'mismatch':
        sched.cancel(rt.missTimer);
        rt.missTimer = sched.at(MISMATCH_HOLD_MS, () => {
          rt.missTimer = null;
          apply(resolveMiss(stateRef.current));
        });
        rt.slip = e.recent;
        if (e.recent) sched.at(FLIP_MS, () => fx.wrong());
        break;
      case 'hide':
        sched.cancel(rt.missTimer);
        rt.missTimer = null;
        rt.slip = false;
        break;
      case 'clear': {
        sched.cancel(rt.missTimer);
        const s = stateRef.current;
        const big = s.cards.length >= BIG_BOARD_CARDS;
        const medal = props.current.mode === 'daily' ? e.medal : null;
        setLive(t('liveClear', { n: e.level, stars: e.stars, count: e.stars }));
        if (!big) {
          rt.levelUpAt = sched.now + SMALL_CLEAR_MS;
          sched.at(SMALL_CLEAR_MS, () => {
            fx.levelUp();
            showChip(t('clear'));
            if (medal) showBanner(medalText(medal), 'medal');
          });
          sched.at(SMALL_NEXT_MS, goNextLevel);
        } else {
          rt.levelUpAt = sched.now + BIG_OVERLAY_MS;
          const title = s.spec.pairs === FULL_HOUSE_PAIRS ? t('fullHouse') : t('levelClear', { n: e.level });
          sched.at(BIG_OVERLAY_MS, () => {
            fx.levelUp();
            confetti(e.stars === 3 ? 48 : 28);
            setOverlay({ kind: 'clear', title, perfect: e.stars === 3, stars: e.stars, bonus: e.bonus, out: false });
            if (medal) showBanner(medalText(medal), 'medal');
          });
          rt.celebration = [];
          BIG_STAR_MS.forEach((ms, i) => {
            if (i < e.stars) rt.celebration.push(sched.at(ms, () => fx.note(5 + i)));
          });
          rt.celebration.push(sched.at(BIG_OUT_MS, () => setOverlay((o) => (o && o.kind === 'clear' ? { ...o, out: true } : o))));
          rt.skipTimer = sched.at(BIG_NEXT_MS, goNextLevel);
          rt.skipFrom = sched.now + SKIP_CLEAR_AFTER_MS;
          rt.skip = goNextLevel;
        }
        break;
      }
      case 'tick':
        fx.tick();
        if (e.second <= 3) fx.haptic('light');
        setPulse((p) => p + 1);
        if (e.second === 5) setLive(t('secondsLeft', { count: 5 }));
        break;
      case 'timeUp': {
        sched.cancel(rt.missTimer);
        fx.gameOver();
        const s = stateRef.current;
        const nm = nearMiss(s);
        const line =
          nm.kind === 'one' ? t('soClose') : nm.kind === 'few' ? t('pairsLeft', { count: nm.pairs }) : t('reachedLevel', { n: nm.level });
        setRevealed(true);
        setOverlay({ kind: 'over', line, medal: props.current.mode === 'daily' ? medalFor(s.levelsCleared) : null });
        setLive(t('timesUp'));
        rt.skipTimer = sched.at(FINISH_MS, finish);
        rt.skipFrom = sched.now + SKIP_FINISH_AFTER_MS;
        rt.skip = finish;
        break;
      }
    }
  }

  function apply(step: Step) {
    if (step.state === stateRef.current && step.events.length === 0) return;
    const prevScore = stateRef.current.score;
    stateRef.current = step.state;
    for (const e of step.events) onEvent(e);
    if (step.state.score !== prevScore) checkNewBest();
    // Clock-only frames don't re-render the board: only the HUD (≤ 10 Hz) changes.
    if (step.events.length) render();
    pushHud();
  }

  // ------------------------------------------------------------ game loop + scheduler (one rAF, game time)

  useEffect(() => {
    sched.clear();
    rt.missTimer = null;
    pushHud(true);
    // (Re)arm whatever the current phase is waiting for — also covers StrictMode's mount → unmount → mount.
    const s = stateRef.current;
    if (s.phase === 'deal') scheduleBoardStart();
    else if (s.phase === 'peek') sched.at(FLIP_MS + s.spec.peekMs, () => setState(endPeek(stateRef.current)));
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(Math.max(0, now - last), 250);
      last = now; // while paused this keeps moving, so resuming never sees the paused wall time
      // Back from the background: browsers stop rAF while hidden, and the shell's `paused` may land a frame late,
      // so the first visible frame would bill up to 250 ms of background time. Skip it instead.
      const resync = rt.resync || (typeof document !== 'undefined' && document.hidden);
      rt.resync = false;
      if (!pausedRef.current && !resync) {
        sched.tick(dt);
        apply(advance(stateRef.current, dt));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const onVisibility = () => {
      rt.resync = true;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      sched.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ storage (records, first-run hint)

  useEffect(() => {
    if (!storage) return;
    let live = true;
    storage
      .get<Records>(RECORDS_KEY, { level: 0 })
      .then((r) => {
        if (live) rt.records = { level: typeof r?.level === 'number' && Number.isFinite(r.level) ? r.level : 0 };
      })
      .catch(() => {});
    storage
      .get<boolean>(HINT_KEY, false)
      .then((v) => {
        if (live && v === true) {
          rt.hintStored = true;
          setHintSeen(true);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function markHintSeen() {
    if (rt.hintStored) return;
    rt.hintStored = true;
    setHintSeen(true);
    props.current.storage?.set(HINT_KEY, true).catch(() => {});
  }

  // ------------------------------------------------------------ input

  function tapIndex(index: number) {
    if (pausedRef.current) return;
    const s = stateRef.current;
    if (s.phase === 'cleared' || s.phase === 'over') {
      if (rt.skip && sched.now >= rt.skipFrom) rt.skip(); // the skip tap is consumed, never flips
      return;
    }
    if (Number.isNaN(index)) return;
    const step = flip(s, index);
    if (step.events.some((ev) => ev.type === 'flip')) markHintSeen();
    apply(step);
  }

  // Anywhere on the game area: cards flip, and during a big clear / time up any tap skips (GDD 7.4, 2.5).
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    rt.lastPointer = performance.now();
    const el = (e.target as HTMLElement).closest<HTMLElement>('.fp-board [data-index]');
    tapIndex(el ? Number(el.dataset.index) : NaN);
  };
  // A press held for seconds still clicks on release: time the window from the pointerup too.
  const onPointerUp = () => {
    rt.lastPointer = performance.now();
  };
  // Keyboard and screen-reader activation (TalkBack, VoiceOver) arrive as a click without a pointerdown. A click
  // right after a pointerdown / pointerup is that same tap, already handled.
  const onClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.detail !== 0 && performance.now() - rt.lastPointer < CLICK_AFTER_POINTER_MS) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.fp-board [data-index]');
    if (el) tapIndex(Number(el.dataset.index));
  };

  // ------------------------------------------------------------ render

  const s = stateRef.current;
  const { spec } = s;
  // Reserve the hint's room for the whole of L1 (not only while it shows) so the board never resizes on the first tap.
  const lay = boardLayout(area.w, area.h, spec.cols, spec.rows, s.level === 1 && best == null ? HINT_H : 0);
  const gridW = spec.cols * lay.w + (spec.cols - 1) * lay.gap;
  const gridH = spec.rows * lay.h + (spec.rows - 1) * lay.gap;
  const worth = s.phase === 'deal' || s.phase === 'peek' ? 3 : starsWorth(s);
  const showHint = best == null && !hintSeen && s.level === 1 && s.phase === 'ready';
  const low = s.phase === 'playing' && s.clockMs <= 5000;

  const viewOf = (i: number): CardView => {
    const c = s.cards[i]!;
    if (c.state === 'matched') return 'matched';
    if (paused) return 'down'; // a pause never shows the board
    if (s.phase === 'peek' || revealed) return 'up';
    return c.state;
  };

  return (
    <div
      className={`fp-root${paused ? ' fp-paused' : ''}${s.phase === 'over' ? ' fp-over' : ''}${(s.phase === 'ready' || s.phase === 'playing') && s.cards.length <= 20 ? ' fp-idle' : ''}`}
      data-phase={s.phase}
      data-level={s.level}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onClick={onClick}
    >
      <div className="fp-header">
        <span className="fp-pill fp-level">
          {t('level', { n: s.level }) /* the shell HUD already says "Daily · Score" */}
        </span>
        <span className="fp-slot-centre" aria-hidden="true">
          {s.phase === 'peek' ? (
            <span className="fp-memorize" key={`peek-${s.level}`}>
              <span>{t('memorize')}</span>
              <span className="fp-drain" style={{ '--peek': `${spec.peekMs}ms` } as CSSProperties} />
            </span>
          ) : chip ? (
            <span className="fp-chip" key={chip.id}>
              {chip.text}
            </span>
          ) : callout ? (
            <span className="fp-callout" key={callout.id}>
              <b>{callout.text}</b>
              <i>{t('combo', { n: callout.combo })}</i>
            </span>
          ) : null}
        </span>
        <span className="fp-stars" role="img" aria-label={t('starsWorth', { count: worth })}>
          {[0, 1, 2].map((i) => (
            <svg key={i} viewBox="0 0 24 24" className={i < worth ? 'on' : 'off'} aria-hidden="true">
              <path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />
            </svg>
          ))}
        </span>
        <span className="fp-pill fp-moves">
          <span className="fp-moves-label">{t('moves')}</span>
          <b>{formatNumber(s.boardMoves, t.locale)}</b>
        </span>
      </div>

      <div className="fp-area" ref={areaRef}>
        <div
          className={`fp-board${low ? ' low' : ''}`}
          dir="ltr"
          role="group"
          aria-label={t('board')}
          style={{ width: gridW, height: gridH }}
        >
          <span className="fp-table" key={`table-level-${s.level}`} aria-hidden="true" />
          <div
            className="fp-grid"
            style={{
              gridTemplateColumns: `repeat(${spec.cols}, ${lay.w}px)`,
              gridAutoRows: `${lay.h}px`,
              gap: lay.gap,
              '--game-radius': `${Math.max(8, Math.round(lay.w * 0.16))}px`,
              '--lip': `${lay.w >= 64 ? 6 : 4}px`,
            } as CSSProperties}
          >
            {s.cards.map((c, i) => {
              const view = viewOf(i);
              const glyphName = t(`glyph.${GLYPH_IDS[c.glyph]}`);
              return (
                <Card
                  key={`${s.level}-${i}`}
                  index={i}
                  glyph={c.glyph}
                  view={view}
                  selected={s.first === i && !paused}
                  slip={rt.slip && !!s.miss && (s.miss[0] === i || s.miss[1] === i) && !paused}
                  w={lay.w}
                  h={lay.h}
                  glyphSize={lay.glyph}
                  deal={Math.min(i * 18, 360)}
                  reveal={Math.min(i * 20, 400)}
                  label={view === 'down' ? t('cardDown', { n: i + 1 }) : t('cardUp', { n: i + 1, glyph: glyphName })}
                />
              );
            })}
          </div>
          {floats.map((f) => {
            const col = f.index % spec.cols;
            const row = Math.floor(f.index / spec.cols);
            return (
              <span
                key={f.id}
                className="fp-float"
                aria-hidden="true"
                style={{ left: col * (lay.w + lay.gap) + lay.w / 2, top: row * (lay.h + lay.gap) + lay.h * 0.2 }}
              >
                {f.text}
                {f.combo >= 2 && <i>{t('combo', { n: f.combo })}</i>}
              </span>
            );
          })}
          {low && <span key={pulse} className="fp-frame" aria-hidden="true" />}
          {s.phase === 'over' && <span className="fp-scrim" aria-hidden="true" />}
        </div>
        {showHint && (
          <div className="fp-hint" aria-hidden="true">
            {t('tapAnyCard')}
          </div>
        )}

        <div className="fp-banners" aria-hidden="true">
          {banners.map((b) => (
            <span key={b.id} className={`fp-banner ${b.tone}`}>
              {b.text}
            </span>
          ))}
        </div>

        {overlay?.kind === 'clear' && (
          <div className={`fp-overlay${overlay.out ? ' out' : ''}`} aria-hidden="true">
            <div className="fp-ocard">
              <div className="fp-otitle">{overlay.title}</div>
              <div className="fp-ostars">
                {[0, 1, 2].map((i) => (
                  <svg key={i} viewBox="0 0 24 24" className={i < overlay.stars ? 'on' : 'off'} style={{ animationDelay: `${150 + i * 140}ms` }}>
                    <path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />
                  </svg>
                ))}
              </div>
              {overlay.perfect && <div className="fp-operfect">{t('perfect')}</div>}
              <div className="fp-obonus">+{formatNumber(overlay.bonus, t.locale)}</div>
            </div>
          </div>
        )}
        {overlay?.kind === 'over' && (
          <div className="fp-overlay over" aria-hidden="true">
            <div className="fp-ocard">
              <div className="fp-otitle big">{t('timesUp')}</div>
              <div className="fp-oline">{overlay.line}</div>
              {overlay.medal && <div className={`fp-omedal ${overlay.medal}`}>{medalText(overlay.medal)}</div>}
            </div>
          </div>
        )}
      </div>

      <div className="fp-live" aria-live="polite" role="status">
        {live}
      </div>
    </div>
  );
}
