import { burst, formatNumber, Medal, prefersReducedMotion, type GameProps } from '@/lib/games/core';
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Card, type CardView } from './Card';
import { GLYPH_IDS } from './glyphs';
import { boardLayout } from './layout';
import { easierParams, type FpLevelParams } from './levels';
import { DEAL_MS, FLIP_MS, MISMATCH_HOLD_MS, noteFor } from './logic';
import { createScheduler } from './scheduler';
import {
  endDeal,
  endPeek,
  endShift,
  flip,
  medalWorth,
  movesLeft,
  newLevelRun,
  nextBoard,
  pairsOf,
  resolveMiss,
  toLevelResult,
  totalPairs,
  type LvEvent,
  type LvState,
  type LvStep,
} from './twists';
import './flippairs.css';

// Game-time timings (ms). A demo board runs its twist events at half speed.
const SWAP_MS = 450;
const RING_MS = 1000;
const UNLOCK_MS = 420;
const FLOAT_MS = 700;
const CHIP_MS = 1300;
const BANNER_MS = 1700;
const CALLOUT_MS = 900;
const BOARD_CARD_IN_MS = 450;
const BOARD_CARD_MS = 1500;
const FINISH_MS = 1700;
const FAIL_MS = 1900;
const SKIP_AFTER_MS = 700;
const CLICK_AFTER_POINTER_MS = 1000;
const LOW_MOVES = 3;

interface Float {
  id: number;
  index: number;
  text: string;
}
interface Banner {
  id: number;
  text: string;
  tone: 'medal' | 'bonus' | 'best';
}
type Overlay =
  | { kind: 'board'; title: string; out: boolean }
  | { kind: 'clear'; medal: 1 | 2 | 3; line: string }
  | { kind: 'fail'; line: string };

let uid = 0;

/** The level to play: exactly its params, or the Easier version after 3 fails. */
export function levelParams({ level, run }: Pick<GameProps, 'level' | 'run'>): FpLevelParams {
  const p = level!.params as FpLevelParams;
  return run?.assist ? easierParams(p) : p;
}

/** A Levels run: one board (a boss: three) on a move budget, with the level's twists. No clock. */
export function FlipLevel(props: GameProps) {
  const { seed, paused, t } = props;
  const [params] = useState(() => levelParams(props));
  const stateRef = useRef<LvState>(null as unknown as LvState);
  if (stateRef.current === null) stateRef.current = newLevelRun(params, seed); // pure: StrictMode-safe
  const sched = useRef(createScheduler()).current;
  const [, render] = useReducer((n: number) => n + 1, 0);
  const live = useRef(props);
  live.current = props;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const reduced = useRef(prefersReducedMotion()).current;
  const slow = params.demo ? 2 : 1;

  const [chip, setChip] = useState<{ id: number; text: string } | null>(null);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [floats, setFloats] = useState<Float[]>([]);
  const [callout, setCallout] = useState<{ id: number; text: string; combo: number } | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [rings, setRings] = useState<ReadonlySet<number>>(new Set());
  const [wiggles, setWiggles] = useState<Record<number, number>>({});
  const [unlocking, setUnlocking] = useState<ReadonlySet<number>>(new Set());
  const [revealed, setRevealed] = useState(false);
  const [liveText, setLiveText] = useState('');
  const say = (text: string) => setLiveText((prev) => (prev === text ? `${text}​` : text));
  const [area, setArea] = useState({ w: 360, h: 560 });

  const rt = useRef({
    missTimer: null as number | null,
    shiftTimer: null as number | null,
    slip: false,
    skipFrom: Infinity,
    skip: null as null | (() => void),
    finished: false,
    hud: '',
    resync: false,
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

  // ------------------------------------------------------------ helpers

  function pushHud(force = false) {
    const s = stateRef.current;
    const left = s.cards.filter((c) => c.state !== 'matched').length / 2;
    const done = totalPairs(params) - left - pairsLater(s);
    const score = params.budget == null ? formatNumber(s.moves, t.locale) : `${formatNumber(s.moves, t.locale)}/${formatNumber(params.budget, t.locale)}`;
    const key = `${score}|${done}`;
    if (!force && key === rt.hud) return;
    rt.hud = key;
    live.current.setHud({ score, label: live.current.t('moves'), progress: done / totalPairs(params) });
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

  function boardCentre() {
    const r = areaRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : {};
  }

  function confetti(count: number) {
    const css = getComputedStyle(areaRef.current ?? document.body);
    const colors = ['--game-primary', '--game-accent', '--game-success'].map((v) => css.getPropertyValue(v).trim()).filter(Boolean);
    burst({ ...boardCentre(), colors: [...colors, '#FFC53D', '#ffffff'], count, spread: 200 });
  }

  function setState(next: LvState) {
    const prev = stateRef.current;
    if (next === prev) return;
    stateRef.current = next;
    if (next.phase === 'peek' && prev.phase !== 'peek') {
      live.current.fx.tap();
      sched.at(FLIP_MS + next.spec.peekMs, () => setState(endPeek(stateRef.current)));
    }
    render();
    pushHud();
  }

  function scheduleDeal() {
    if (stateRef.current.phase === 'deal') sched.at(DEAL_MS, () => setState(endDeal(stateRef.current)));
  }

  function finish() {
    if (rt.finished) return;
    rt.finished = true;
    rt.skip = null;
    live.current.onFinish(toLevelResult(stateRef.current, sched.now));
  }

  function armSkip(after: number, fn: () => void) {
    rt.skipFrom = sched.now + after;
    rt.skip = fn;
  }

  function goNextBoard() {
    rt.skip = null;
    rt.skipFrom = Infinity;
    const s = nextBoard(stateRef.current);
    if (s === stateRef.current) return;
    setOverlay(null);
    setFloats([]);
    setRings(new Set());
    setState(s);
    scheduleDeal();
  }

  function startShift(a: number, b: number) {
    const { fx } = live.current;
    fx.tap();
    setRings(new Set([a, b]));
    sched.at(RING_MS * slow + SWAP_MS * slow, () => setRings(new Set()));
    say(live.current.t('liveSwap', { a: a + 1, b: b + 1 }));
    showChip('⇄');
    const ms = reduced ? 0 : SWAP_MS * slow;
    const end = () => {
      rt.shiftTimer = null;
      if (!reduced) fx.tap();
      setState(endShift(stateRef.current));
    };
    if (ms === 0) end();
    else rt.shiftTimer = sched.at(ms, end);
  }

  function onEvent(e: LvEvent) {
    const { fx, t: tr } = live.current;
    switch (e.type) {
      case 'flip':
        fx.note(noteFor(e.key));
        break;
      case 'match': {
        const combo = e.combo;
        sched.at(FLIP_MS, () => (combo >= 2 ? fx.combo(Math.min(combo, 8)) : fx.correct()));
        const id = ++uid;
        setFloats((f) => [...f, { id, index: e.b, text: `+${formatNumber(e.points, tr.locale)}` }]);
        sched.at(FLOAT_MS, () => setFloats((f) => f.filter((x) => x.id !== id)));
        if (combo >= 2) {
          const cid = ++uid;
          setCallout({ id: cid, text: tr(`cheer.${Math.min(combo, 5)}`), combo });
          sched.at(CALLOUT_MS, () => setCallout((c) => (c?.id === cid ? null : c)));
        }
        if (e.joker) {
          showBanner(tr('jokerUsed'), 'bonus');
          say(tr('jokerUsed'));
        } else say(tr('liveMatch'));
        break;
      }
      case 'mismatch':
        sched.cancel(rt.missTimer);
        rt.missTimer = sched.at(MISMATCH_HOLD_MS, () => {
          rt.missTimer = null;
          apply(resolveMiss(stateRef.current));
        });
        rt.slip = e.slip;
        if (e.slip) {
          sched.at(FLIP_MS, () => fx.wrong());
          fx.haptic('light');
        }
        break;
      case 'hide':
        sched.cancel(rt.missTimer);
        rt.missTimer = null;
        rt.slip = false;
        break;
      case 'locked': {
        fx.tap();
        fx.haptic('light');
        setWiggles((w) => ({ ...w, [e.index]: (w[e.index] ?? 0) + 1 }));
        say(tr('cardLocked', { n: e.index + 1 }));
        break;
      }
      case 'unlock':
        setUnlocking(new Set(e.indices));
        sched.at(UNLOCK_MS, () => setUnlocking(new Set()));
        sched.at(FLIP_MS, () => fx.levelUp());
        showBanner(tr('locksOpen'), 'best');
        say(tr('locksOpen'));
        break;
      case 'swap':
        startShift(e.a, e.b);
        break;
      case 'boardClear': {
        if (e.board + 1 >= e.boards) break; // the last board: 'clear' follows
        sched.at(BOARD_CARD_IN_MS, () => {
          fx.levelUp();
          confetti(24);
          setOverlay({ kind: 'board', title: tr('boardOf', { n: e.board + 2, total: e.boards }), out: false });
        });
        sched.at(BOARD_CARD_MS - 150, () => setOverlay((o) => (o?.kind === 'board' ? { ...o, out: true } : o)));
        sched.at(BOARD_CARD_MS, goNextBoard);
        armSkip(SKIP_AFTER_MS, goNextBoard);
        break;
      }
      case 'clear': {
        sched.cancel(rt.missTimer);
        const medal = medalWorth(params, e.moves);
        sched.at(BOARD_CARD_IN_MS, () => {
          fx.levelUp();
          confetti(medal === 3 ? 56 : 36);
          setOverlay({ kind: 'clear', medal, line: tr('resultCleared', { count: e.moves }) });
          say(tr('clear'));
        });
        sched.at(FINISH_MS, finish);
        armSkip(SKIP_AFTER_MS + BOARD_CARD_IN_MS, finish);
        break;
      }
      case 'outOfMoves': {
        sched.cancel(rt.missTimer);
        fx.gameOver();
        setRevealed(true);
        const line = e.pairsLeft === 1 ? tr('soClose') : tr('pairsLeft', { count: e.pairsLeft });
        setOverlay({ kind: 'fail', line });
        say(tr('outOfMoves'));
        sched.at(FAIL_MS, finish);
        armSkip(SKIP_AFTER_MS, finish);
        break;
      }
    }
  }

  function apply(step: LvStep) {
    if (step.state === stateRef.current && step.events.length === 0) return;
    const prevLeft = movesLeft(stateRef.current);
    stateRef.current = step.state;
    for (const e of step.events) onEvent(e);
    const left = movesLeft(step.state);
    if (left != null && left !== prevLeft && left <= LOW_MOVES && left > 0 && step.state.phase === 'playing') {
      say(live.current.t('movesLeft', { count: left }));
    }
    render();
    pushHud();
  }

  // ------------------------------------------------------------ game loop (one rAF drives the scheduler)

  useEffect(() => {
    sched.clear();
    rt.missTimer = null;
    pushHud(true);
    const s = stateRef.current;
    if (s.phase === 'deal') scheduleDeal();
    else if (s.phase === 'peek') sched.at(FLIP_MS + s.spec.peekMs, () => setState(endPeek(stateRef.current)));
    else if (s.phase === 'shift') sched.at(0, () => setState(endShift(stateRef.current)));
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(Math.max(0, now - last), 250);
      last = now;
      const resync = rt.resync || (typeof document !== 'undefined' && document.hidden);
      rt.resync = false;
      if (!pausedRef.current && !resync) sched.tick(dt);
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

  // ------------------------------------------------------------ input

  function tapIndex(index: number) {
    if (pausedRef.current) return;
    const s = stateRef.current;
    if (s.phase === 'between' || s.phase === 'cleared' || s.phase === 'failed') {
      if (rt.skip && sched.now >= rt.skipFrom) rt.skip();
      return;
    }
    if (Number.isNaN(index)) return;
    apply(flip(s, index));
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    rt.lastPointer = performance.now();
    const el = (e.target as HTMLElement).closest<HTMLElement>('.fp-board [data-index]');
    tapIndex(el ? Number(el.dataset.index) : NaN);
  };
  const onPointerUp = () => {
    rt.lastPointer = performance.now();
  };
  const onClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.detail !== 0 && performance.now() - rt.lastPointer < CLICK_AFTER_POINTER_MS) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.fp-board [data-index]');
    if (el) tapIndex(Number(el.dataset.index));
  };

  // ------------------------------------------------------------ render

  const s = stateRef.current;
  const { spec } = s;
  const lay = boardLayout(area.w, area.h, spec.cols, spec.rows, params.demo ? 56 : 0);
  const gridW = spec.cols * lay.w + (spec.cols - 1) * lay.gap;
  const gridH = spec.rows * lay.h + (spec.rows - 1) * lay.gap;
  const worth = medalWorth(params, s.moves);
  const left = movesLeft(s);
  const low = left != null && left <= LOW_MOVES && s.phase !== 'cleared';
  const boss = params.boards.length > 1;
  const twist = params.twist;
  const slide = reduced ? 0 : SWAP_MS * slow;

  const byId = s.cards.map((c, i) => ({ c, i })).sort((x, y) => x.c.id - y.c.id);

  const viewOf = (i: number): CardView => {
    const c = s.cards[i]!;
    if (c.state === 'matched') return 'matched';
    if (paused) return 'down';
    if (s.phase === 'peek' || revealed) return 'up';
    return c.state;
  };
  const labelOf = (i: number, view: CardView) => {
    const c = s.cards[i]!;
    if (view === 'down') return c.locked && !s.locksOpen ? t('cardLocked', { n: i + 1 }) : t('cardDown', { n: i + 1 });
    const name = c.face === 'glyph' ? t(`glyph.${GLYPH_IDS[c.glyph]}`) : t(`glyph.${c.face}`);
    return t('cardUp', { n: i + 1, glyph: name });
  };

  return (
    <div
      className={`fp-root fp-level-run${paused ? ' fp-paused' : ''}${s.phase === 'failed' ? ' fp-over' : ''}${(s.phase === 'ready' || s.phase === 'playing') && s.cards.length <= 20 ? ' fp-idle' : ''}`}
      data-phase={s.phase}
      data-board={s.board}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onClick={onClick}
    >
      <div className="fp-header">
        <span className={`fp-pill fp-level fp-tag${twist ? ` tw-${twist}` : ''}`}>
          {boss ? (
            t('boardOf', { n: s.board + 1, total: params.boards.length })
          ) : (
            <>
              {twist === 'swap' ? '⇄ ' : twist === 'keys' ? '🔑 ' : twist === 'joker' ? '🃏 ' : twist === 'colours' ? '🎨 ' : ''}
              {twist ? t(`twist.${twist}.title`) : t(`world.${props.level?.world ?? 1}`)}
            </>
          )}
        </span>
        <span className="fp-slot-centre" aria-hidden="true">
          {s.phase === 'peek' ? (
            <span className="fp-memorize" key={`peek-${s.board}`}>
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
        <span className="fp-medalmeter" role="img" aria-label={t('medalWorth', { medal: t(`medal.${['', 'bronze', 'silver', 'gold'][worth]}`) })}>
          <span key={worth} className="fp-meter-coin">
            <Medal tier={worth} size={30} shine={worth === 3} />
          </span>
        </span>
        {left != null && (
          <span className={`fp-pill fp-moves${low ? ' low' : ''}`} key={low ? `low-${left}` : 'moves'}>
            {t('movesLeft', { count: left })}
          </span>
        )}
      </div>

      <div className="fp-area" ref={areaRef}>
        <div
          className={`fp-board fp-abs${low ? ' low' : ''}`}
          key={`board-${s.board}`}
          dir="ltr"
          role="group"
          aria-label={t('board')}
          style={
            {
              width: gridW,
              height: gridH,
              '--slide': `${slide}ms`,
              '--game-radius': `${Math.max(8, Math.round(lay.w * 0.16))}px`,
              '--lip': `${lay.w >= 64 ? 6 : 4}px`,
            } as CSSProperties
          }
        >
          <span className="fp-table" key={`table-board-${s.board}`} aria-hidden="true" />
          {/* Stable DOM order (by card id): a swap only changes two transforms, so the slide animates (moving DOM
              nodes would restart their styles and the cards would jump). */}
          {byId.map(({ c, i }) => {
            const view = viewOf(i);
            const x = (i % spec.cols) * (lay.w + lay.gap);
            const y = Math.floor(i / spec.cols) * (lay.h + lay.gap);
            const ring = rings.has(i);
            return (
              <div key={c.id} className={`fp-cell${ring ? ' moving' : ''}`} style={{ transform: `translate(${x}px, ${y}px)`, width: lay.w, height: lay.h }}>
                <Card
                  index={i}
                  glyph={c.glyph}
                  face={c.face}
                  view={view}
                  selected={s.first === i && !paused}
                  slip={rt.slip && !!s.miss && s.miss.includes(i) && !paused}
                  locked={c.locked && !s.locksOpen && c.state !== 'matched'}
                  unlocking={unlocking.has(i)}
                  ring={ring}
                  wiggle={wiggles[i] ?? 0}
                  glow={params.demo && c.face === 'key' && s.phase === 'peek'}
                  w={lay.w}
                  h={lay.h}
                  glyphSize={lay.glyph}
                  deal={Math.min(c.id * 18, 360)}
                  reveal={Math.min(i * 20, 400)}
                  label={labelOf(i, view)}
                />
              </div>
            );
          })}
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
              </span>
            );
          })}
          {low && <span key={`frame-${left}`} className="fp-frame" aria-hidden="true" />}
          {s.phase === 'failed' && <span className="fp-scrim" aria-hidden="true" />}
        </div>
        {params.demo && twist && (
          <div className="fp-caption" aria-hidden="true">
            {t(`twist.${twist}.body`)}
          </div>
        )}


        <div className="fp-banners" aria-hidden="true">
          {banners.map((b) => (
            <span key={b.id} className={`fp-banner ${b.tone}`}>
              {b.text}
            </span>
          ))}
        </div>

        {overlay?.kind === 'board' && (
          <div className={`fp-overlay${overlay.out ? ' out' : ''}`} aria-hidden="true">
            <div className="fp-ocard">
              <div className="fp-otitle">{overlay.title}</div>
              <div className="fp-oline">{t('movesLeft', { count: left ?? 0 })}</div>
            </div>
          </div>
        )}
        {overlay?.kind === 'clear' && (
          <div className="fp-overlay" aria-hidden="true">
            <div className={`fp-ocard fp-ocard-medal tier-${overlay.medal}`}>
              <span className="fp-orays" />
              <Medal tier={overlay.medal} size={84} shine className="fp-omedal-coin" />
              <div className="fp-otitle">{t('clear')}</div>
              <div className="fp-oline">{overlay.line}</div>
            </div>
          </div>
        )}
        {overlay?.kind === 'fail' && (
          <div className="fp-overlay over" aria-hidden="true">
            <div className="fp-ocard">
              <div className="fp-otitle big">{t('outOfMoves')}</div>
              <div className="fp-oline">{overlay.line}</div>
            </div>
          </div>
        )}
      </div>

      <div className="fp-live" aria-live="polite" role="status">
        {liveText}
      </div>
    </div>
  );
}

/** Pairs on boss boards not dealt yet. */
function pairsLater(s: LvState): number {
  let n = 0;
  for (let b = s.board + 1; b < s.params.boards.length; b++) n += pairsOf(s.params.boards[b]!);
  return n;
}
