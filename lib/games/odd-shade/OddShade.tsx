import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { formatNumber, prefersReducedMotion, type GameProps, type GameResult, type LevelDef } from '@/lib/games/core';
import {
  CARD_PAD,
  END_TOTAL_MS,
  GAP_BY_GRID,
  GRACE_MS,
  INPUT_LOCK_MS,
  MAX_LIVES,
  NEW_BEST_DELAY_MS,
  NEW_BEST_PILL_MS,
  PILL_MS,
  REVEAL_MS,
  REVEAL_RECOLOUR_MS,
  SHIELD_BEFORE_STAGE,
  TAP_DEBOUNCE_MS,
  TICKS_AT_MS,
  TUTORIAL_HINT_MS,
  comboMultiplier,
  comboSoundStep,
  createRun,
  crossedBest,
  isTutorialBoard,
  rankFor,
  resolveTap,
  shieldActive,
  tapTile,
  timeoutBoard,
  toResult,
  type Board,
  type LevelPlan,
  type RunEvent,
  type RunState,
} from './logic';
import type { ShadeLevelParams } from './levels';
import { boardTargets, canRecolour } from './twists';
import { useGameClock } from './useGameClock';
import './oddshade.css';

/** Strip (32) + gap (8) + fuse (10) + gap (14) + caption line (28). */
const CHROME_PX = 92;
const MAX_BOARD_PX = 456;
const MIN_BOARD_PX = 300;
/** Used until the game area has been laid out (and in jsdom, where nothing is). */
const FALLBACK_BOARD_PX = 336;
const RING_MS = 300;
const FLOAT_MS = 600;
const FLOAT_STATIC_MS = 400;
const SHIELD_GLYPH_MS = 200;
const PILL_OUT_MS = 180;
/** Initial fill; afterwards only the clock's onFrame and the board-change callbacks write the transform. */
const FULL_FUSE: CSSProperties = { transform: 'scaleX(1)' };

/** A reveal caption: `lighter`/`darker`/`hint` or a twist's `os.cap.<key>`. */
type Caption = string | null;
/** Level clear: the board stays up this long (real ms) with its celebration before Results. */
const CLEAR_MS = 1250;
/** Streaks that earn a callout above the board (then every 10). */
const CALLOUT_AT = [5, 10, 15, 20];
const CALLOUT_MS = 900;
const BURST_MS = 900;
type ShieldGlyph = 'ready' | 'pop' | 'fade' | null;

interface View {
  board: Board;
  phase: 'locked' | 'active' | 'reveal' | 'ending';
  over: boolean;
  /** The board whose odd tile is ringed (reveal). */
  revealOf: Board | null;
  recolour: boolean;
  hint: boolean;
  caption: Caption;
  wrongIndex: number | null;
  shakeKey: number;
  stage: number;
  combo: number;
  chip: 'up' | 'drop' | null;
  chipKey: number;
  lvPop: number;
  gridGrew: boolean;
  shield: ShieldGlyph;
  flashKey: number;
  lastHeart: boolean;
  /** Targets already found on this board (multi-target boards: persistent rings). */
  found: number[];
  /** Level runs: misses so far (the medal forecast). */
  misses: number;
  cleared: boolean;
}
interface Ring { id: number; index: number; grid: number }
interface Callout { id: number; text: string }
interface Burst { id: number; big: boolean }
interface Float { id: number; text: string; extra: 'clutch' | 'fast' | null }
interface Pill { id: number; text: string; best: boolean; out: boolean }

/** Tile corner radius for a board of `size` px: clamp(round(tile × 0.2), 8, 18). */
function tileRadius(size: number, grid: number): number {
  const gap = GAP_BY_GRID[grid] ?? 5;
  const tile = (size - 2 * CARD_PAD - (grid - 1) * gap) / grid;
  return Math.min(18, Math.max(8, Math.round(tile * 0.2)));
}

/** The run's level plan, or null in Classic and Daily. */
export function planFor(level: LevelDef | undefined, assist: boolean): LevelPlan | null {
  const p = level?.params as ShadeLevelParams | undefined;
  if (!p || !Array.isArray(p.boards) || !p.boards.length) return null;
  return { specs: p.boards, palette: p.palette, easier: assist };
}

/** Grid placement of a ring around `targets`: one ring around a Patch block, else one per target. */
function ringCells(board: Board, targets: readonly number[]): { col: string; row: string }[] {
  const n = board.grid;
  if (board.twist === 'patch' && targets.length > 1) {
    const cols = targets.map((t) => t % n), rows = targets.map((t) => Math.floor(t / n));
    const c0 = Math.min(...cols), r0 = Math.min(...rows);
    return [{ col: `${c0 + 1} / span ${Math.max(...cols) - c0 + 1}`, row: `${r0 + 1} / span ${Math.max(...rows) - r0 + 1}` }];
  }
  return targets.map((t) => ({ col: String((t % n) + 1), row: String(Math.floor(t / n) + 1) }));
}

/** Sparks around the card edge (they start under the white card, so nothing is ever drawn over a tile). */
function sparks(id: number, big: boolean, size: number): CSSProperties[] {
  const count = big ? 36 : 16;
  const half = size / 2;
  const out: CSSProperties[] = [];
  let h = (id * 2654435761) >>> 0;
  const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296);
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2 + rnd() * 0.4;
    const edge = half / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    const from = Math.min(edge, half * 1.2) - 10;
    const to = from + (big ? 48 : 28) + rnd() * (big ? 72 : 36);
    out.push({
      '--a': `${(a * 180) / Math.PI}deg`,
      '--from': `${from}px`,
      '--to': `${to}px`,
      '--s': (big ? 0.8 : 0.6) + rnd() * 0.7,
      animationDelay: `${Math.round(rnd() * 90)}ms`,
    } as CSSProperties);
  }
  return out;
}

function boardSize(w: number, h: number): number {
  if (w <= 0 || h <= 0) return FALLBACK_BOARD_PX;
  return Math.floor(Math.min(w + 16, h - CHROME_PX, MAX_BOARD_PX));
}

export function OddShade(props: GameProps) {
  const { t, paused } = props;
  const propsRef = useRef(props);
  propsRef.current = props;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState(FALLBACK_BOARD_PX);
  const tooSmall = size < MIN_BOARD_PX;

  const stateRef = useRef<RunState | null>(null);
  const gate = useRef({ open: false, board: null as Board | null, t0: 0, lastTapAt: -1e9 });
  const fuseTimers = useRef<Array<() => void>>([]);
  const realTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const finished = useRef(false);
  const reduced = useRef(false);
  const ids = useRef(0);
  const pillRef = useRef<{ current: Pill | null; waiting: Pill | null }>({ current: null, waiting: null });

  const [view, setView] = useState<View | null>(null);
  const [rings, setRings] = useState<Ring[]>([]);
  const [floats, setFloats] = useState<Float[]>([]);
  const [pill, setPill] = useState<Pill | null>(null);
  const [callout, setCallout] = useState<Callout | null>(null);
  const [bursts, setBursts] = useState<Burst[]>([]);

  const clockRef = useGameClock(paused || tooSmall, (now) => {
    const g = gate.current;
    const s = stateRef.current;
    if (g.open && g.board && s && !isTutorialBoard(s) && fillRef.current)
      fillRef.current.style.transform = `scaleX(${Math.max(0, 1 - (now - g.t0) / g.board.limitMs)})`;
  });

  // ------------------------------------------------------------ helpers (refs only: safe from any timer)
  const later = (ms: number, fn: () => void) => clockRef.current?.after(ms, fn) ?? (() => {});
  const cancelFuse = () => {
    fuseTimers.current.forEach((cancel) => cancel());
    fuseTimers.current = [];
  };
  const resetFuse = (full: boolean) => {
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${full ? 1 : 0})`;
    trackRef.current?.classList.remove('warn', 'danger', 'blink');
  };

  /** HUD and checkpoint together, so a quit or killed daily records exactly the score the HUD showed. */
  const pushHud = () => {
    const s = stateRef.current;
    if (!s) return;
    const { best, setHud, checkpoint } = propsRef.current;
    const total = s.plan?.specs.length ?? 0;
    setHud({
      score: s.score,
      lives: { left: s.lives, max: MAX_LIVES },
      progress: total
        ? Math.min(1, s.finds / total)
        : best !== null && best > 0
          ? Math.min(1, s.score / best)
          : undefined,
    });
    checkpoint?.(toResult(s, clockRef.current?.now() ?? 0));
  };

  const showPill = (p: Pill) => {
    const q = pillRef.current;
    if (q.current) {
      if (!q.waiting?.best) q.waiting = p;
      return;
    }
    q.current = p;
    setPill(p);
    later(p.best ? NEW_BEST_PILL_MS : PILL_MS, () => {
      if (pillRef.current.current !== p) return;
      setPill({ ...p, out: true });
      later(PILL_OUT_MS, () => {
        const r = pillRef.current;
        if (r.current !== p) return;
        r.current = null;
        setPill(null);
        const next = r.waiting;
        r.waiting = null;
        if (next) showPill(next);
      });
    });
  };
  const pillText = (text: string, best = false): Pill => ({ id: ++ids.current, text, best, out: false });

  const addFloat = (f: Omit<Float, 'id'>) => {
    const id = ++ids.current;
    setFloats((list) => [...list, { ...f, id }].slice(-2));
    later(reduced.current ? FLOAT_STATIC_MS : FLOAT_MS, () => setFloats((list) => list.filter((x) => x.id !== id)));
  };
  const addBurst = (big: boolean) => {
    if (reduced.current) return;
    const id = ++ids.current;
    setBursts((list) => [...list, { id, big }].slice(-2));
    later(BURST_MS, () => setBursts((list) => list.filter((x) => x.id !== id)));
  };
  const showCallout = (text: string) => {
    const id = ++ids.current;
    setCallout({ id, text });
    later(CALLOUT_MS, () => setCallout((c) => (c && c.id === id ? null : c)));
  };
  const addRing = (index: number, grid: number) => {
    if (reduced.current) return;
    const id = ++ids.current;
    setRings((list) => [...list, { id, index, grid }]);
    later(RING_MS, () => setRings((list) => list.filter((x) => x.id !== id)));
  };

  const finishOnce = (r: GameResult) => {
    if (finished.current) return;
    finished.current = true;
    propsRef.current.onFinish(r);
  };

  // ------------------------------------------------------------ board lifecycle
  function activate(board: Board) {
    const c = clockRef.current;
    const s = stateRef.current;
    if (!c || !s || s.board !== board || s.phase !== 'playing') return;
    const g = gate.current;
    g.board = board;
    g.t0 = c.now();
    g.open = true;
    if (isTutorialBoard(s)) fuseTimers.current.push(c.after(TUTORIAL_HINT_MS, showHint));
    else {
      for (const left of TICKS_AT_MS)
        if (board.limitMs - left > 0) fuseTimers.current.push(c.after(board.limitMs - left, () => onTick(board, left)));
      fuseTimers.current.push(c.after(board.limitMs + GRACE_MS, () => onTimeout(board)));
    }
    setView((v) => (v ? { ...v, phase: 'active' } : v));
  }

  function showBoard(board: Board) {
    resetFuse(true);
    later(INPUT_LOCK_MS, () => activate(board));
  }

  function showHint() {
    const s = stateRef.current;
    if (!s || !isTutorialBoard(s)) return;
    setView((v) => (v && v.board === s.board ? { ...v, hint: true, caption: 'hint' } : v));
  }

  function onTick(board: Board, left: number) {
    const g = gate.current;
    if (!g.open || g.board !== board) return;
    const { fx } = propsRef.current;
    fx.tick();
    const track = trackRef.current;
    if (left <= 1000) {
      fx.haptic('light');
      track?.classList.remove('warn');
      track?.classList.add('danger');
    } else track?.classList.add('warn');
  }

  function onTimeout(board: Board) {
    const g = gate.current;
    const s = stateRef.current;
    if (!s || !g.open || g.board !== board || s.board !== board) return;
    g.open = false;
    cancelFuse();
    const step = timeoutBoard(s);
    stateRef.current = step.state;
    if (step.event) handleEvent(step.event, s);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const c = clockRef.current;
    const g = gate.current;
    const s = stateRef.current;
    if (!c || !s || !g.open || !c.running() || s.board !== g.board) return;
    const at = c.clockAt(e.timeStamp); // when the finger touched, in game time
    if (at < g.t0 || at - g.lastTapAt < TAP_DEBOUNCE_MS) return; // before activation, or a bounce
    // The finger landed after the grace window, but the frame that fires the timeout hasn't run yet (jank):
    // it is the timeout, whatever tile was touched.
    if (!isTutorialBoard(s) && at - g.t0 > s.board.limitMs + GRACE_MS) return onTimeout(s.board);
    const rect = e.currentTarget.getBoundingClientRect();
    const n = s.board.grid;
    const idx = resolveTap(
      e.clientX - rect.left,
      e.clientY - rect.top,
      { size: rect.width, pad: CARD_PAD, gap: GAP_BY_GRID[n] ?? 5, n },
      s.board.targets ? boardTargets(s.board).filter((t) => !s.found.includes(t)) : s.board.oddIndex,
    );
    if (idx < 0) return;
    g.lastTapAt = at;
    const step = tapTile(s, idx, at - g.t0);
    if (!step.event) return;
    stateRef.current = step.state;
    if (step.event.type !== 'saved' && step.event.type !== 'part') {
      g.open = false; // the board is changing: shut the gate first
      cancelFuse();
    }
    handleEvent(step.event, s);
  }

  function handleEvent(ev: RunEvent, prev: RunState) {
    const s = stateRef.current!;
    const { fx, best } = propsRef.current;

    if (ev.type === 'part') {
      // One of several targets: ring it for good, the fuse keeps running, no points yet.
      setView((v) => v && { ...v, found: [...s.found] });
      addRing(ev.index, s.board.grid);
      fx.correct();
      return;
    }

    if (ev.type === 'find' && ev.cleared) {
      // Level cleared: the last ring, a burst behind the card, a callout; Results after CLEAR_MS (real time).
      const tr = propsRef.current.t;
      const flawless = s.wrongTaps + s.timeouts === 0;
      setView((v) => v && { ...v, phase: 'ending', found: [...boardTargets(ev.prevBoard)], combo: s.combo, cleared: true, caption: null });
      addRing(ev.index, ev.prevBoard.grid);
      addBurst(true);
      showCallout(tr(flawless ? 'os.flawless' : 'os.cleared'));
      fx.levelUp();
      pushHud();
      const end = clockRef.current?.now() ?? 0;
      realTimers.current.push(setTimeout(() => finishOnce(toResult(stateRef.current!, end)), CLEAR_MS));
      return;
    }

    if (ev.type === 'find') {
      const next = s.board;
      const gridUp = ev.gridUp;
      const lvMoment = gridUp || ev.milestone;
      const shieldFades = prev.shield === 'ready' && s.stage === SHIELD_BEFORE_STAGE;
      setView((v) =>
        v && {
          ...v,
          board: next,
          phase: 'locked',
          revealOf: null,
          recolour: false,
          hint: false,
          caption: null,
          wrongIndex: null,
          stage: s.stage,
          combo: s.combo,
          chip: ev.multUp ? 'up' : v.chip,
          chipKey: ev.multUp ? v.chipKey + 1 : v.chipKey,
          lvPop: lvMoment ? v.lvPop + 1 : v.lvPop,
          gridGrew: gridUp && !reduced.current,
          shield: shieldFades ? 'fade' : v.shield,
          lastHeart: s.lives <= 1,
          found: [],
        },
      );
      if (shieldFades) later(SHIELD_GLYPH_MS, () => setView((v) => v && { ...v, shield: null }));
      addRing(ev.index, ev.prevBoard.grid);
      addFloat({ text: `+${formatNumber(ev.points, propsRef.current.t.locale)}`, extra: ev.clutch ? 'clutch' : ev.fast ? 'fast' : null });
      if (!isTutorialBoard(prev) && (CALLOUT_AT.includes(ev.streak) || (ev.streak > 20 && ev.streak % 10 === 0))) {
        const k = ev.streak >= 20 ? 20 : ev.streak;
        showCallout(propsRef.current.t(`os.callout.${k}`));
        addBurst(ev.streak >= 10);
      }
      if (ev.milestone) {
        const rank = rankFor(s.stage);
        const tr = propsRef.current.t;
        showPill(pillText(ev.rankUp ? tr('os.rankUp', { emoji: rank.emoji, rank: tr(`os.rank.${rank.id}`) }) : tr('os.level', { n: s.stage })));
      }
      // One sound and one haptic per event (GDD 7.3). Core's fx sounds each fire their own haptic, so no
      // extra fx.haptic() here: it would buzz twice.
      if (lvMoment) fx.levelUp();
      else if (ev.combo >= 3) fx.combo(comboSoundStep(ev.combo));
      else fx.correct();
      pushHud();
      if (!s.plan && crossedBest(prev.score, s.score, best)) {
        later(NEW_BEST_DELAY_MS, () => {
          const p = propsRef.current;
          p.fx.newBest();
          showPill(pillText(p.t('os.newBest'), true));
        });
      }
      showBoard(next);
      return;
    }

    if (ev.type === 'saved') {
      fx.wrong();
      const tutorial = ev.reason === 'tutorial';
      setView((v) =>
        v && {
          ...v,
          wrongIndex: ev.index,
          shakeKey: v.shakeKey + 1,
          hint: tutorial ? true : v.hint,
          caption: tutorial ? 'hint' : v.caption,
          shield: ev.reason === 'shield' ? 'pop' : v.shield,
        },
      );
      if (ev.reason === 'shield') {
        showPill(pillText(propsRef.current.t('os.shieldSaved')));
        later(SHIELD_GLYPH_MS, () => setView((v) => v && { ...v, shield: null }));
      }
      pushHud();
      return;
    }

    // wrong or timeout
    const b = ev.prevBoard;
    const comboDropped = ev.comboAfter !== prev.combo;
    if (ev.type === 'timeout') {
      if (fillRef.current) fillRef.current.style.transform = 'scaleX(0)';
      trackRef.current?.classList.remove('warn', 'danger');
      trackRef.current?.classList.add('blink');
    }
    setView((v) =>
      v && {
        ...v,
        board: b,
        phase: 'reveal',
        over: ev.over,
        revealOf: b,
        recolour: false,
        hint: false,
        caption:
          ev.type === 'wrong' && ev.decoy
            ? b.prompt! > 0
              ? 'decoyDarker'
              : 'decoyLighter'
            : (b.caption ?? (b.sign > 0 ? 'lighter' : 'darker')),
        wrongIndex: ev.type === 'wrong' ? ev.index : null,
        shakeKey: v.shakeKey + 1,
        combo: s.combo,
        chip: comboDropped ? 'drop' : v.chip,
        chipKey: comboDropped ? v.chipKey + 1 : v.chipKey,
        flashKey: reduced.current ? v.flashKey : v.flashKey + 1,
        lastHeart: s.lives === 1,
        misses: s.wrongTaps + s.timeouts,
      },
    );
    fx.wrong();
    pushHud();

    if (!ev.over) {
      later(REVEAL_MS - REVEAL_RECOLOUR_MS, () => setView((v) => (v && v.revealOf === b && canRecolour(b) ? { ...v, recolour: true } : v)));
      later(REVEAL_MS, () => {
        const cur = stateRef.current!;
        setView((v) => v && { ...v, board: cur.board, phase: 'locked', revealOf: null, recolour: false, caption: null, wrongIndex: null, gridGrew: false, found: [] });
        showBoard(cur.board);
      });
      return;
    }

    // The end runs on real time so pausing can't hold up (or void) the result.
    const end = clockRef.current?.now() ?? 0;
    const rt = realTimers.current;
    rt.push(setTimeout(() => setView((v) => v && { ...v, recolour: canRecolour(b) }), REVEAL_MS - REVEAL_RECOLOUR_MS));
    rt.push(
      setTimeout(() => {
        setView((v) => v && { ...v, phase: 'ending' });
        const p = propsRef.current;
        p.fx.gameOver();
      }, REVEAL_MS),
    );
    rt.push(setTimeout(() => finishOnce(toResult(stateRef.current!, end + END_TOTAL_MS)), END_TOTAL_MS));
  }

  // ------------------------------------------------------------ mount (after useGameClock's effects)
  useLayoutEffect(() => {
    reduced.current = prefersReducedMotion();
    const { seed, mode, best, level, run } = propsRef.current;
    const plan = run?.kind === 'level' || (!run && level) ? planFor(level, run?.assist === true) : null;
    const s = createRun(seed, { mode, tutorial: !plan && mode === 'classic' && (best === null || best === 0), plan });
    stateRef.current = s;
    gate.current = { open: false, board: null, t0: 0, lastTapAt: -1e9 };
    fuseTimers.current = [];
    finished.current = false;
    pillRef.current = { current: null, waiting: null };
    pushHud();
    setView({
      board: s.board,
      phase: 'locked',
      over: false,
      revealOf: null,
      recolour: false,
      hint: false,
      caption: null,
      wrongIndex: null,
      shakeKey: 0,
      stage: s.stage,
      combo: s.combo,
      chip: null,
      chipKey: 0,
      lvPop: 0,
      gridGrew: false,
      shield: shieldActive(s) ? 'ready' : null,
      flashKey: 0,
      lastHeart: false,
      found: [],
      misses: 0,
      cleared: false,
    });
    setRings([]);
    setFloats([]);
    setPill(null);
    showBoard(s.board);
    return () => {
      realTimers.current.forEach(clearTimeout);
      realTimers.current = [];
      gate.current.open = false;
    };
  }, []); // mount-only: each run is a fresh mount

  // Board size from the game area (GDD 3.5).
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize(boardSize(r.width, r.height));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ------------------------------------------------------------ render
  if (!view) return <div className="os-root" ref={rootRef} />;

  const board = view.board;
  const n = board.grid;
  const radius = tileRadius(size, n);
  const mult = comboMultiplier(view.combo);
  const dots = mult >= 4 ? view.stage % 5 : view.combo % 5;
  const hideTiles = paused && !view.over;
  const breathe = view.lastHeart && !reduced.current && (typeof navigator === 'undefined' || (navigator.hardwareConcurrency ?? 8) > 4);
  const oddIndex = board.oddIndex;
  const targets = boardTargets(board);
  const plan = stateRef.current?.plan ?? null;
  const total = plan?.specs.length ?? 0;
  const levelKind = (props.level as LevelDef | undefined)?.kind;
  const gridStyle = (grid: number): CSSProperties => ({
    gridTemplateColumns: `repeat(${grid}, 1fr)`,
    gridTemplateRows: `repeat(${grid}, 1fr)`,
    gap: `${GAP_BY_GRID[grid] ?? 5}px`,
  });
  const place = (index: number, grid: number): CSSProperties => ({
    gridColumn: (index % grid) + 1,
    gridRow: Math.floor(index / grid) + 1,
    borderRadius: tileRadius(size, grid),
  });
  const placeCell = (c: { col: string; row: string }, grid: number): CSSProperties => ({
    gridColumn: c.col,
    gridRow: c.row,
    borderRadius: tileRadius(size, grid),
  });

  // Caption line: a reveal or hint wins; on a twist board it states the rule (Which Way: the asked direction).
  let captionText = '';
  if (view.caption === 'lighter') captionText = t('os.lighter');
  else if (view.caption === 'darker') captionText = t('os.darker');
  else if (view.caption === 'hint') captionText = t('os.hint');
  else if (view.caption) captionText = t(`os.cap.${view.caption}`);
  else if (plan && board.twist && board.twist !== 'core' && !view.cleared) {
    const key = board.twist === 'way' ? (board.prompt! > 0 ? 'wayLighter' : 'wayDarker') : `${board.twist}${board.tier ?? 1}`;
    captionText = t(`os.rule.${key}`);
    if (board.rule === 'all') captionText += ` · ${formatNumber(view.found.length, t.locale)}/${formatNumber(targets.length, t.locale)}`;
  }
  const ruleLine = !view.caption && !!captionText;
  // Medal forecast for level runs: gold until the first miss, silver after one, bronze after that.
  const forecast = view.misses === 0 ? 3 : view.misses === 1 ? 2 : 1;
  const boardNo = Math.min(view.stage, total);

  return (
    <div className="os-root" ref={rootRef}>
      <div className="os-space-top" />
      {tooSmall && <div className="os-too-small">{t('os.tooSmall')}</div>}
      {/* Hidden, not unmounted, while too small: the fuse fill and its warn/danger state live in the DOM. */}
      <div className={`os-stack${tooSmall ? ' gone' : ''}`} style={{ width: size }}>
        <div className="os-strip">
          <div className="os-strip-start">
            {plan ? (
              <>
                <span key={`lv-${view.lvPop}`} className="os-lv" dir="ltr">
                  {formatNumber(boardNo, t.locale)}
                  <small>/{formatNumber(total, t.locale)}</small>
                </span>
                {(levelKind === 'hard' || levelKind === 'boss') && (
                  <span className={`os-kind ${levelKind}`}>{t(`lv.kind.${levelKind}`)}</span>
                )}
              </>
            ) : (
              <span key={`lv-${view.lvPop}`} className={`os-lv${view.lvPop ? ' pop' : ''}`}>
                {t('os.level', { n: view.stage })}
              </span>
            )}
            {view.shield && (
              <span className={`os-shield ${view.shield}`} role="img" aria-label={t('os.shieldReady')}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" fill="currentColor" />
                </svg>
              </span>
            )}
          </div>
          <div className="os-floats" aria-hidden="true">
            {floats.map((f) => (
              <span key={f.id} className={`os-float${reduced.current ? ' static' : ''}`}>
                <span className="os-float-pts">{f.text}</span>
                {f.extra && <span className={`os-float-extra ${f.extra}`}>{t(f.extra === 'clutch' ? 'os.clutch' : 'os.fast')}</span>}
              </span>
            ))}
          </div>
          <div className="os-strip-end" aria-hidden="true">
            <span key={`chip-${view.chipKey}`} dir="ltr" className={`os-chip${mult > 1 ? ' hot' : ''}${view.chip ? ` ${view.chip}` : ''}`}>
              ×{formatNumber(mult, t.locale)}
            </span>
            {plan ? (
              <span className="os-forecast">
                {[1, 2, 3].map((tier) => (
                  <i key={tier} className={`os-coin c${tier}${tier > forecast ? ' off' : ''}`} />
                ))}
              </span>
            ) : (
              <span className="os-dots">
                {Array.from({ length: 5 }, (_, i) => (
                  <i key={i} className={i < dots ? 'on' : ''} />
                ))}
              </span>
            )}
          </div>
          {/* Always mounted: a live region must exist before its text changes to be announced. */}
          <div className="os-pill-slot" aria-live="polite">
            {pill && (
              <span key={pill.id} className={`os-pill${pill.out ? ' out' : ''}${reduced.current ? ' static' : ''}`}>
                {pill.text}
              </span>
            )}
          </div>
          <div className="os-callout-slot" aria-live="polite">
            {callout && (
              <span key={callout.id} className={`os-callout${reduced.current ? ' static' : ''}`}>
                {callout.text}
              </span>
            )}
          </div>
        </div>

        <div className="os-fuse-track" ref={trackRef}>
          <div className="os-fuse-fill" ref={fillRef} style={FULL_FUSE} />
        </div>

        <div className="os-card-wrap" style={{ width: size, height: size }}>
          <div className="os-bursts" aria-hidden="true">
            {bursts.map((b) => (
              <div key={b.id} className={`os-burst${b.big ? ' big' : ''}`}>
                {sparks(b.id, b.big, size).map((st, k) => (
                  <i key={k} className={`os-spark k${k % 4}`} style={st} />
                ))}
              </div>
            ))}
          </div>
          <div
            className={`os-card${view.phase === 'ending' ? ' ending' : ''}${view.cleared ? ' cleared' : ''}`}
            style={{ width: size, height: size }}
            role="application"
            aria-label={t('os.board.aria')}
            dir="ltr"
            data-grid={n}
            data-phase={view.phase}
            onPointerDown={onPointerDown}
          >
            <div className={`os-tiles-wrap${hideTiles ? ' hidden' : ''}`}>
              <div
                key={`${board.stage}-${board.attempt}`}
                className={`os-tiles${view.gridGrew ? ' grew' : ''}`}
                style={{ ...gridStyle(n), '--os-r': `${radius}px` } as CSSProperties}
              >
                {Array.from({ length: board.cells }, (_, i) => {
                  const odd = targets.includes(i);
                  const wrong = view.wrongIndex === i;
                  const row = Math.floor(i / n);
                  const col = i % n;
                  const style: CSSProperties = {
                    backgroundColor: board.colors?.[i] ?? (odd ? (view.recolour ? board.reveal : board.odd) : board.base),
                    borderRadius: radius,
                  };
                  if (odd && board.oddScale !== undefined) style.scale = String(board.oddScale);
                  if (view.gridGrew) style.animationDelay = `${Math.round(((row + col) * 60) / (2 * n - 2))}ms`;
                  return (
                    <div key={wrong ? `${i}-${view.shakeKey}` : i} className={`os-tile${wrong ? ' shake' : ''}`} style={style} aria-hidden="true">
                      {wrong && (
                        <svg className="os-x" viewBox="0 0 24 24" aria-hidden="true">
                          <path className="sh" d="M6 7l12 12M18 7 6 19" />
                          <path d="M6 6l12 12M18 6 6 18" />
                        </svg>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className={`os-fx${hideTiles ? ' hidden' : ''}`} aria-hidden="true">
              {rings.map((r) => (
                <div key={r.id} className="os-fx-grid" style={gridStyle(r.grid)}>
                  <div className={`os-ring find${r.grid >= 6 ? ' small' : ''}`} style={place(r.index, r.grid)} />
                </div>
              ))}
              {view.found.length > 0 && (
                <div className="os-fx-grid" style={gridStyle(n)}>
                  {ringCells(board, view.found).map((c, k) => (
                    <div key={k} className="os-ring found" style={placeCell(c, n)} />
                  ))}
                </div>
              )}
              {view.hint && !view.revealOf && (
                <div className="os-fx-grid" style={gridStyle(n)}>
                  <div className="os-ring hint" style={place(oddIndex, n)} />
                </div>
              )}
              {view.revealOf && (
                <div className="os-fx-grid" style={gridStyle(view.revealOf.grid)}>
                  {ringCells(view.revealOf, boardTargets(view.revealOf).filter((x) => !view.found.includes(x))).map((c, k) => (
                    <div key={k} className="os-ring reveal" style={placeCell(c, view.revealOf!.grid)} />
                  ))}
                </div>
              )}
            </div>
            <div className="os-end-veil" />
          </div>
        </div>

        <div className={`os-caption${view.caption === 'hint' ? ' hint' : ''}${ruleLine ? ' rule' : ''}`} aria-live="polite">
          {captionText}
        </div>
      </div>
      <div className="os-space-bottom" />
      <div className={`os-vignette${view.lastHeart ? ' last' : ''}${breathe ? ' breathe' : ''}`} aria-hidden="true" />
      {view.flashKey > 0 && <div key={view.flashKey} className="os-vignette flash" aria-hidden="true" />}
    </div>
  );
}
