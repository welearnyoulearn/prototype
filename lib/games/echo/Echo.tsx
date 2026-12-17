import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { formatNumber, sound, StarIcon, type GameProps, type Vars } from '@/lib/games/core';
import { ClockIcon, EyeIcon, HandIcon, LockIcon, MedalBadge, NoteIcon, RetryIcon, SparkIcon, TwistIcon } from './glyphs';
import { emptyLedger, LEDGER_KEY, normalizeLedger, recordUnlockIntro, type EchoLedger } from './ledger';
import { easierSpec, type EchoLevelParams } from './levels';
import {
  advance,
  beginInput,
  bestSpan,
  celebrationFor,
  CLICK_DEDUPE_MS,
  COMPLETE_HOLD_MS,
  createLevelRun,
  createRun,
  CUE_DELAY_MS,
  EARLY_TAP_WINDOW_MS,
  echoMulberry32,
  FIRST_LEAD_MS,
  GAME_OVER_CUE_MS,
  GAME_OVER_HOLD_MS,
  IDLE_LIMIT_MS,
  IDLE_RESUME_MIN_MS,
  IDLE_WARN_MS,
  idleTick,
  IGNORED_DIP_MS,
  isPadActiveIn,
  isSlowReplay,
  isUnlockEntry,
  MAX_LIVES,
  MISS_HOLD_MS,
  PAD_NOTE,
  PAD_SLOT,
  playbackFor,
  press,
  PRESS_MAX_LIT_MS,
  PRESS_MIN_LIT_MS,
  REVEAL_OFF_MS,
  REVEAL_ON_MS,
  RESUME_LEAD_MS,
  ROUND_LEAD_MS,
  scoreOf,
  startRoundFor,
  TAP_DEBOUNCE_MS,
  timeout,
  toLevelResult,
  toResult,
  UNLOCK_INTRO_FULL_COUNT,
  UNLOCK_INTRO_MS,
  UNLOCK_INTRO_SHORT_MS,
  UNLOCK_ROUND,
  type Celebration,
  type EchoState,
  type MedalId,
  type PressEvent,
  type Step,
} from './logic';
import { Pad, type PadHandlers } from './Pad';
import { PADS } from './palette';
import './echo.css';

type Stage = 'intro' | 'lead' | 'stepOn' | 'stepOff' | 'input' | 'hold' | 'done';
interface Cursor {
  stage: Stage;
  step: number;
  holdMs: number;
  next: 'advance' | 'finish' | null;
}

type PillIcon = 'eye' | 'hand' | 'note' | 'star' | 'retry' | 'clock' | 'spark' | MedalId | null;
type PillTone = 'muted' | 'primary' | 'danger' | 'gold';
interface Pill {
  key: string;
  vars?: Vars;
  icon: PillIcon;
  tone: PillTone;
  /** screen-reader text key (with `count`), when it differs from the visible text */
  aria?: string;
}

const MEDAL_COLOR: Record<MedalId, string> = { bronze: '#E0A070', silver: '#C9D3DD', gold: '#FFC53D' };
const STATUS_H = 48;
const DOTS_H = 20;
const COACH_H = 44;
const GRID_GAP = 14;
const BOTTOM_PAD = 8;
const MIN_PAD_H = 72;
/** Split-screen floor: dots hidden, status row collapsed, pads down to the 44 px tap minimum (never off-screen). */
const TIGHT_STATUS_H = 40;
const MIN_TAP_H = 44;
/** The console plate around the pads (collapses in split-screen). */
const PLATE_PAD = 10;

function restartAnim(el: HTMLElement | null, cls: string) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

export function Echo(props: GameProps) {
  const { mode, seed, paused, t } = props;
  // A level run plays exactly its params (eased when the player chose the Easier version); Classic/Daily as before.
  const [levelSpec] = useState(() => {
    const p = props.run?.kind === 'level' ? (props.level?.params as EchoLevelParams | undefined) : undefined;
    if (!p) return null;
    return props.run?.assist ? easierSpec(p) : p;
  });
  const isLevel = levelSpec != null;
  // Level runs never warm-start or coach from the Endless best.
  const best = isLevel ? null : props.best;

  // Props the scheduler reads live in refs: no effect depends on them.
  const fxRef = useRef(props.fx);
  fxRef.current = props.fx;
  const setHudRef = useRef(props.setHud);
  setHudRef.current = props.setHud;
  const onFinishRef = useRef(props.onFinish);
  onFinishRef.current = props.onFinish;
  const checkpointRef = useRef(props.checkpoint);
  checkpointRef.current = props.checkpoint;
  const storageRef = useRef(props.storage);
  storageRef.current = props.storage;
  const tRef = useRef(t);
  tRef.current = t;

  // A fresh local PRNG from the seed (never props.rng): StrictMode may run this twice, it must give the same melody.
  const [initial] = useState(() =>
    levelSpec ? createLevelRun(levelSpec, seed) : createRun(echoMulberry32(seed), startRoundFor(mode, best)),
  );
  const stateRef = useRef<EchoState>(initial);
  const [view, setView] = useState<EchoState>(initial);
  const bestSpanRef = useRef(bestSpan(best));
  const coachEnabled = !isLevel && mode === 'classic' && props.best === null;

  const [pill, setPill] = useState<Pill>(() => leadPill(initial, true));
  const [dots, setDots] = useState(0);
  const [glowKey, setGlowKey] = useState(0);
  const [vignetteKey, setVignetteKey] = useState(0);
  const [unlockPop, setUnlockPop] = useState(false);
  const [size, setSize] = useState({ w: 360, h: 600 });

  const rootRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const drainRef = useRef<HTMLSpanElement>(null);
  const fxLayerRef = useRef<HTMLDivElement>(null);
  const sparkSeed = useRef(seed >>> 0 || 1);
  const padEls = useRef<(HTMLDivElement | null)[]>([]);

  // scheduler
  const genRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const pausedRef = useRef(paused);
  const cursorRef = useRef<Cursor>({ stage: 'lead', step: 0, holdMs: 0, next: null });
  const firstWatchRef = useRef(true);
  const earlyRef = useRef<{ from: number; to: number } | null>(null);
  const bufferRef = useRef<number | null>(null);
  const idleRef = useRef({ remaining: IDLE_LIMIT_MS, last: 0, timer: 0 });
  const clockRef = useRef<{ acc: number; since: number | null }>({ acc: 0, since: null });
  const visualTimers = useRef(new Set<number>());
  const pressRef = useRef({
    downAt: [0, 0, 0, 0, 0, 0],
    lastDown: [-1e9, -1e9, -1e9, -1e9, -1e9, -1e9],
    /** when the pointer that went down on each pad came up (its click follows right after, however long it was held) */
    lastUp: [-1e9, -1e9, -1e9, -1e9, -1e9, -1e9],
    held: [false, false, false, false, false, false],
    release: [0, 0, 0, 0, 0, 0],
    point: null as { pad: number; x: number; y: number } | null,
  });
  const bestCelebratedRef = useRef(false);
  const practiceRef = useRef(false);
  const ledgerRef = useRef<EchoLedger>(emptyLedger());
  const finishedRef = useRef(false);

  // ---------------------------------------------------------------- helpers

  function watchPill(s: EchoState): Pill {
    return s.rules.ghosts > 0
      ? { key: 'pill.watchGhost', icon: 'eye', tone: 'muted', aria: 'aria.watch' }
      : { key: 'pill.watch', icon: 'eye', tone: 'muted', aria: 'aria.watch' };
  }
  function turnPill(s: EchoState): Pill {
    const tw = s.rules.twists;
    const key = tw.includes('reverse') ? 'pill.turnBack' : tw.includes('mirror') ? 'pill.turnMirror' : 'pill.yourTurn';
    return { key, icon: 'hand', tone: 'primary', aria: 'aria.yourTurn' };
  }

  function leadPill(s: EchoState, first: boolean): Pill {
    if (first && s.rules.targetLen != null) {
      return { key: 'pill.goal', vars: { count: s.rules.targetLen }, icon: 'star', tone: 'primary' };
    }
    if (first) {
      return s.startRound > 1
        ? { key: 'pill.startAt', vars: { count: s.startRound }, icon: 'eye', tone: 'muted' }
        : { key: 'pill.watch', icon: 'eye', tone: 'muted' };
    }
    if (s.roundMisses > 0) {
      return isSlowReplay(s.round, s.roundMisses)
        ? { key: 'pill.slowerWatch', icon: 'eye', tone: 'muted' }
        : { key: 'pill.againWatch', icon: 'eye', tone: 'muted' };
    }
    return watchPill(s);
  }

  function later(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      visualTimers.current.delete(id);
      fn();
    }, ms);
    visualTimers.current.add(id);
    return id;
  }

  function clockStart() {
    if (clockRef.current.since == null) clockRef.current.since = performance.now();
  }
  function clockStop() {
    const c = clockRef.current;
    if (c.since != null) {
      c.acc += performance.now() - c.since;
      c.since = null;
    }
  }
  function clockMs() {
    const c = clockRef.current;
    return c.acc + (c.since != null ? performance.now() - c.since : 0);
  }

  function stopIdle() {
    if (idleRef.current.timer) window.clearInterval(idleRef.current.timer);
    idleRef.current.timer = 0;
  }
  function clearAll() {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    genRef.current++;
    stopIdle();
  }
  /** Run fn at an absolute performance.now() deadline, unless the generation moved on or the game is paused. */
  function at(absMs: number, fn: () => void) {
    const gen = genRef.current;
    timersRef.current.push(
      window.setTimeout(
        () => {
          if (gen !== genRef.current || pausedRef.current) return;
          fn();
        },
        Math.max(0, absMs - performance.now()),
      ),
    );
  }

  function padEl(pad: number) {
    return padEls.current[pad] ?? null;
  }
  function light(pad: number, on: boolean, repeat = false) {
    const el = padEl(pad);
    if (!el) return;
    if (on) {
      el.classList.remove('on', 'relit');
      if (repeat) {
        el.classList.add('relit'); // dip to .96 first so a double reads as two flashes
        void el.offsetWidth;
      }
      el.classList.add('on');
    } else el.classList.remove('on', 'relit');
  }
  /** A ghost note: a hollow dashed ring, no fill change, no scale, no sound, no dot. */
  function lightGhost(pad: number, on: boolean) {
    padEl(pad)?.classList.toggle('ghost-on', on);
  }
  function allPadsOff() {
    for (const el of padEls.current) el?.classList.remove('on', 'relit', 'pressed', 'dip', 'reveal', 'wrong', 'ghost-on');
  }

  function updateDrain() {
    const el = drainRef.current;
    if (!el) return;
    const r = idleRef.current.remaining;
    const show = cursorRef.current.stage === 'input' && r <= IDLE_WARN_MS;
    el.style.opacity = show ? '1' : '0';
    el.style.transform = `scaleX(${show ? Math.max(0, r / IDLE_WARN_MS) : 1})`;
  }
  function startIdle() {
    stopIdle();
    idleRef.current.last = performance.now();
    updateDrain();
    idleRef.current.timer = window.setInterval(() => {
      if (pausedRef.current || cursorRef.current.stage !== 'input') return;
      const now = performance.now();
      const r = idleTick(idleRef.current.remaining, now - idleRef.current.last);
      idleRef.current.last = now;
      idleRef.current.remaining = r.remaining;
      if (stateRef.current.phase !== 'compose') for (let i = 0; i < r.ticks; i++) fxRef.current.tick();
      updateDrain();
      if (r.timedOut) {
        stopIdle();
        apply(timeout(stateRef.current));
      }
    }, 100);
  }
  function resetIdle() {
    idleRef.current.remaining = IDLE_LIMIT_MS;
    idleRef.current.last = performance.now();
    updateDrain();
  }

  // ---------------------------------------------------------------- state changes

  /** The ONLY way the run state changes during play. */
  function apply(step: Step) {
    if (step.event.type === 'ignored') return;
    stateRef.current = step.state;
    setView(step.state);
    onEvent(step.event);
  }

  function pressVisual(pad: number) {
    const el = padEl(pad);
    if (!el) return;
    const p = pressRef.current;
    window.clearTimeout(p.release[pad]);
    el.classList.remove('dip');
    restartAnim(el, 'pressed');
    p.downAt[pad] = performance.now();
    p.release[pad] = later(PRESS_MAX_LIT_MS, () => el.classList.remove('pressed'));
    const pt = p.point;
    if (pt && pt.pad === pad) {
      const box = el.getBoundingClientRect();
      const host = el.querySelector('.echo-pad__ripples');
      if (host) {
        const r = document.createElement('span');
        r.className = 'echo-ripple';
        r.style.left = `${pt.x - box.left}px`;
        r.style.top = `${pt.y - box.top}px`;
        host.appendChild(r);
        later(360, () => r.remove());
      }
    }
    p.point = null;
  }
  function releasePad(pad: number) {
    const el = padEl(pad);
    if (!el || !el.classList.contains('pressed')) return;
    const p = pressRef.current;
    const held = performance.now() - (p.downAt[pad] ?? 0);
    window.clearTimeout(p.release[pad]);
    if (held >= PRESS_MIN_LIT_MS) el.classList.remove('pressed');
    else p.release[pad] = later(PRESS_MIN_LIT_MS - held, () => el.classList.remove('pressed'));
  }
  function dip(pad: number) {
    const el = padEl(pad);
    if (!el || el.classList.contains('on') || el.classList.contains('pressed') || el.classList.contains('reveal')) return;
    el.classList.add('dip');
    later(IGNORED_DIP_MS, () => el.classList.remove('dip'));
  }
  function reveal(pad: number) {
    const now = performance.now();
    const on = () => padEl(pad)?.classList.add('reveal');
    const off = () => padEl(pad)?.classList.remove('reveal');
    at(now, on);
    at(now + REVEAL_ON_MS, off);
    at(now + REVEAL_ON_MS + REVEAL_OFF_MS, on);
    at(now + 2 * REVEAL_ON_MS + REVEAL_OFF_MS, off);
  }
  function wrongVisual(pad: number | null) {
    if (pad == null) return;
    const el = padEl(pad);
    if (!el) return;
    restartAnim(el, 'wrong');
    later(700, () => el.classList.remove('wrong'));
  }

  /** Particles (transform/opacity only; CSS hides them under reduced motion). from = a pad, or -1 for the board centre. */
  function burst(size: 'small' | 'big', from: number) {
    const host = fxLayerRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    const box = root.getBoundingClientRect();
    const el = from >= 0 ? padEl(from) : boardRef.current;
    const b = el?.getBoundingClientRect();
    const x = b ? b.left + b.width / 2 - box.left : box.width / 2;
    const y = b ? b.top + b.height / 2 - box.top : box.height / 2;
    const n = size === 'big' ? 34 : 9;
    const reach = size === 'big' ? 190 : 70;
    const colors = from >= 0 ? [PADS[from]!.lit, PADS[from]!.idle, '#ffffff'] : PADS.map((p) => p.idle).concat('#FFC53D');
    for (let i = 0; i < n; i++) {
      const k = (sparkSeed.current = (sparkSeed.current * 1103515245 + 12345) >>> 0);
      const a = (i / n) * Math.PI * 2 + ((k % 100) / 100) * 0.6;
      const d = reach * (0.55 + ((k >>> 8) % 100) / 220);
      const sp = document.createElement('i');
      sp.className = `echo-spark${size === 'big' ? ' big' : ''}${(k >>> 4) % 3 === 0 ? ' sq' : ''}`;
      sp.style.left = `${x}px`;
      sp.style.top = `${y}px`;
      sp.style.setProperty('--dx', `${Math.round(Math.cos(a) * d)}px`);
      sp.style.setProperty('--dy', `${Math.round(Math.sin(a) * d - (size === 'big' ? 30 : 10))}px`);
      sp.style.setProperty('--c', colors[i % colors.length]!);
      sp.style.setProperty('--r', `${(k >>> 12) % 360}deg`);
      host.appendChild(sp);
      later(size === 'big' ? 1000 : 650, () => sp.remove());
    }
  }

  /** Combo callout: "×4" floats up from the last pad. */
  function callout(combo: number, from: number) {
    const host = fxLayerRef.current;
    const root = rootRef.current;
    const el = from >= 0 ? padEl(from) : boardRef.current;
    if (!host || !root || !el) return;
    const box = root.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const c = document.createElement('b');
    c.className = `echo-callout${combo >= 8 ? ' hot' : combo >= 4 ? ' warm' : ''}`;
    c.textContent = `×${formatNumber(combo, tRef.current.locale)}`;
    c.style.left = `${b.left + b.width / 2 - box.left}px`;
    c.style.top = `${b.top - box.top}px`; // above the pad, never on top of its lit glyph
    host.appendChild(c);
    later(900, () => c.remove());
  }

  function enterHold(holdMs: number, next: 'advance' | 'finish', cue?: { delay: number; fn: () => void }) {
    stopIdle();
    earlyRef.current = null;
    cursorRef.current = { stage: 'hold', step: 0, holdMs, next };
    updateDrain();
    const now = performance.now();
    // One-shot cue: scheduled once; a pause before it fires drops it (never replayed on resume).
    if (cue) at(now + cue.delay, cue.fn);
    at(now + holdMs, () => runNext(next));
  }

  function playCue(c: Celebration) {
    const fx = fxRef.current;
    switch (c.cue) {
      case 'complete':
      case 'newBest':
        return fx.newBest();
      case 'medal':
      case 'milestone':
        return fx.levelUp();
      case 'streak':
        return fx.combo(c.tier);
      default:
        sound.note(0);
        sound.note(5);
    }
  }

  function onEvent(ev: PressEvent) {
    const fx = fxRef.current;
    switch (ev.type) {
      case 'correct':
        pressVisual(ev.pad);
        fx.note(PAD_NOTE[ev.pad] ?? 0);
        setDots(ev.inputIndex);
        resetIdle();
        return;
      case 'answered':
        pressVisual(ev.pad);
        fx.note(PAD_NOTE[ev.pad] ?? 0);
        setDots(ev.round);
        setPill({ key: 'pill.addNote', icon: 'note', tone: 'primary' });
        resetIdle();
        return;
      case 'cleared': {
        if (ev.pad >= 0) {
          pressVisual(ev.pad);
          fx.note(PAD_NOTE[ev.pad] ?? 0);
        }
        setDots(ev.round);
        if (isLevel && ev.complete) {
          setPill({ key: 'pill.levelClear', icon: 'star', tone: 'gold' });
          setGlowKey((k) => k + 1);
          burst('big', -1);
          restartAnim(boardRef.current, 'breathe');
          enterHold(COMPLETE_HOLD_MS, 'finish', { delay: CUE_DELAY_MS, fn: () => fxRef.current.levelUp() });
          return;
        }
        const c = celebrationFor(ev, {
          mode,
          practice: practiceRef.current,
          bestSpan: bestSpanRef.current,
          bestCelebrated: bestCelebratedRef.current,
        });
        if (c.newBest) {
          bestCelebratedRef.current = true;
          setGlowKey((k) => k + 1);
        }
        const icon: PillIcon = c.medal && c.cue === 'medal' ? c.medal : c.cue === 'resolve' ? 'note' : 'star';
        setPill({ key: c.pill, vars: c.vars, icon, tone: c.cue === 'newBest' || c.cue === 'complete' ? 'gold' : 'primary' });
        restartAnim(boardRef.current, 'breathe');
        burst(c.newBest || c.cue === 'complete' || c.cue === 'medal' ? 'big' : 'small', ev.pad);
        if (ev.combo >= 2) callout(ev.combo, ev.pad);
        if (ev.streakTierUp) restartAnim(chipRef.current, 'pop');
        enterHold(c.holdMs, ev.complete ? 'finish' : 'advance', { delay: CUE_DELAY_MS, fn: () => playCue(c) });
        return;
      }
      case 'miss':
      case 'gameOver': {
        fx.wrong();
        wrongVisual(ev.pad);
        reveal(ev.expected);
        setVignetteKey((k) => k + 1);
        if (ev.type === 'gameOver') {
          setPill({ key: 'pill.gameOver', icon: null, tone: 'danger' });
          enterHold(GAME_OVER_HOLD_MS, 'finish', { delay: GAME_OVER_CUE_MS, fn: () => fxRef.current.gameOver() });
        } else {
          setPill(
            ev.reason === 'timeout'
              ? { key: 'pill.tooSlow', icon: 'clock', tone: 'danger' }
              : ev.soClose
                ? { key: 'pill.soClose', vars: { done: ev.inputIndex + 1, total: ev.round }, icon: 'retry', tone: 'danger' }
                : { key: 'pill.again', icon: 'retry', tone: 'danger' },
          );
          enterHold(MISS_HOLD_MS, 'advance');
        }
        return;
      }
    }
  }

  function runNext(next: Cursor['next']) {
    if (next === 'finish') {
      cursorRef.current = { stage: 'done', step: 0, holdMs: 0, next: null };
      if (finishedRef.current) return;
      finishedRef.current = true;
      clockStop();
      const s = stateRef.current;
      onFinishRef.current(isLevel ? toLevelResult(s, clockMs()) : toResult(s, clockMs(), mode));
      return;
    }
    const prev = stateRef.current;
    const s = advance(prev);
    stateRef.current = s;
    setView(s);
    setDots(0);
    if (!isLevel && isUnlockEntry(prev, s)) enter({ stage: 'intro', step: 0, holdMs: 0, next: null }, false);
    else enter({ stage: 'lead', step: 0, holdMs: 0, next: null }, false);
  }

  function enter(c: Cursor, resumed: boolean) {
    cursorRef.current = c;
    const now = performance.now();
    const s = stateRef.current;
    switch (c.stage) {
      case 'intro': {
        if (resumed) return enter({ ...c, stage: 'lead' }, true);
        const full = ledgerRef.current.unlockIntros < UNLOCK_INTRO_FULL_COUNT;
        ledgerRef.current = recordUnlockIntro(ledgerRef.current);
        void storageRef.current?.set(LEDGER_KEY, ledgerRef.current).catch(() => {});
        setUnlockPop(true);
        setPill({ key: 'pill.newPads', icon: 'spark', tone: 'primary' });
        at(now + (full ? 250 : 100), () => {
          sound.note(PAD_NOTE[4] ?? 4);
          sound.note(PAD_NOTE[5] ?? 5);
          fxRef.current.haptic('medium');
        });
        at(now + (full ? UNLOCK_INTRO_MS : UNLOCK_INTRO_SHORT_MS), () => enter({ ...c, stage: 'lead' }, false));
        return;
      }
      case 'lead': {
        const first = firstWatchRef.current;
        setPill(leadPill(s, first));
        const lead = resumed ? RESUME_LEAD_MS : first ? FIRST_LEAD_MS : ROUND_LEAD_MS;
        at(now + lead, () => startSteps(0));
        return;
      }
      case 'stepOn':
        return at(now + RESUME_LEAD_MS, () => startSteps(c.step));
      case 'stepOff':
        return at(now + RESUME_LEAD_MS, () => startSteps(c.step + 1));
      case 'input':
        if (resumed) {
          idleRef.current.remaining = Math.max(idleRef.current.remaining, IDLE_RESUME_MIN_MS);
        }
        startIdle();
        return;
      case 'hold':
        at(now + c.holdMs, () => runNext(c.next));
        return;
      case 'done':
        return;
    }
  }

  function startSteps(from: number) {
    const s = stateRef.current;
    const plan = playbackFor(s);
    if (from >= plan.steps.length) return openInput();
    const t0 = performance.now() - plan.steps[from]!.onAt; // base timestamp: no drift
    const last = plan.steps.length - 1;
    for (let i = from; i <= last; i++) {
      const st = plan.steps[i]!;
      const repeat = i > 0 && plan.steps[i - 1]!.pad === st.pad;
      const ghost = st.kind === 'ghost';
      at(t0 + st.onAt, () => {
        cursorRef.current = { ...cursorRef.current, stage: 'stepOn', step: i };
        if (ghost) lightGhost(st.pad, true);
        else {
          light(st.pad, true, repeat);
          sound.note(PAD_NOTE[st.pad] ?? 0);
          setDots((st.dot ?? 0) + 1);
        }
        if (i === from) {
          firstWatchRef.current = false;
          setPill(watchPill(s));
        }
        if (i === last) earlyRef.current = { from: t0 + st.offAt - EARLY_TAP_WINDOW_MS, to: t0 + st.offAt };
      });
      at(t0 + st.offAt, () => {
        if (ghost) lightGhost(st.pad, false);
        else light(st.pad, false);
        if (i === last) openInput();
        else cursorRef.current = { ...cursorRef.current, stage: 'stepOff', step: i };
      });
    }
  }

  function openInput() {
    earlyRef.current = null;
    const s = beginInput(stateRef.current);
    stateRef.current = s;
    setView(s);
    cursorRef.current = { stage: 'input', step: 0, holdMs: 0, next: null };
    setPill(turnPill(s));
    setDots(0);
    idleRef.current.remaining = IDLE_LIMIT_MS;
    startIdle();
    const buffered = bufferRef.current;
    bufferRef.current = null;
    if (buffered != null) apply(press(stateRef.current, buffered));
  }

  /** Every press (pointerdown, TalkBack click, Enter/Space) lands here. */
  function handlePress(pad: number) {
    if (pausedRef.current) return;
    const s = stateRef.current;
    const c = cursorRef.current;
    if (c.stage === 'input' && (s.phase === 'input' || s.phase === 'compose')) {
      const step = press(s, pad);
      if (step.event.type === 'ignored') dip(pad); // Duet: the blocked pad
      apply(step);
      return;
    }
    if (!isPadActiveIn(s, pad)) return; // locked slot: no response
    const e = earlyRef.current;
    const now = performance.now();
    if (c.stage === 'stepOn' && e && now >= e.from && now <= e.to) {
      if (bufferRef.current == null) bufferRef.current = pad; // first early tap only
      return;
    }
    dip(pad);
  }

  // Stable handlers for the memoized pads.
  const handleRef = useRef(handlePress);
  handleRef.current = handlePress;
  const releaseRef = useRef(releasePad);
  releaseRef.current = releasePad;
  const padHandlers = useMemo<PadHandlers>(
    () => ({
      ref: (pad, el) => {
        padEls.current[pad] = el;
      },
      down: (pad, e: PointerEvent<HTMLDivElement>) => {
        if (e.button > 0) return; // right / middle mouse button: not a tap
        const p = pressRef.current;
        const now = performance.now();
        p.held[pad] = true;
        if (now - (p.lastDown[pad] ?? -1e9) < TAP_DEBOUNCE_MS) return; // touch bounce
        p.lastDown[pad] = now;
        p.point = { pad, x: e.clientX, y: e.clientY };
        handleRef.current(pad);
      },
      up: (pad) => {
        const p = pressRef.current;
        if (p.held[pad]) {
          p.held[pad] = false;
          p.lastUp[pad] = performance.now();
        }
        releaseRef.current(pad);
      },
      click: (pad) => {
        // TalkBack double-tap sends a click without a pointerdown. A long press sends its click at pointerup.
        const p = pressRef.current;
        const now = performance.now();
        if (now - Math.max(p.lastDown[pad] ?? -1e9, p.lastUp[pad] ?? -1e9) < CLICK_DEDUPE_MS) return;
        handleRef.current(pad);
        releaseRef.current(pad);
      },
      key: (pad, e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (e.repeat) return;
        handleRef.current(pad);
        releaseRef.current(pad);
      },
    }),
    [],
  );

  // ---------------------------------------------------------------- effects

  // Mount (and StrictMode re-mount): start from the cursor; cleanup clears every timer.
  useEffect(() => {
    if (!pausedRef.current) {
      clockStart();
      enter(cursorRef.current, false);
    }
    return () => {
      clearAll();
      clockStop();
      allPadsOff();
      visualTimers.current.forEach((id) => window.clearTimeout(id));
      visualTimers.current.clear();
    };
  }, []);

  // Echo's own record (game storage, namespaced per game). The WLYL shell never runs a practice daily (Daily is
  // disabled once done), so brain-arcade's peek at the shell's progress store is gone.
  useEffect(() => {
    let live = true;
    storageRef.current
      ?.get<unknown>(LEDGER_KEY, null)
      .then((raw) => {
        if (live) ledgerRef.current = normalizeLedger(raw);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [mode]);

  // Pause / resume: freeze everything, then continue from the interrupted stage (never from step 1).
  useEffect(() => {
    if (pausedRef.current === paused) return;
    pausedRef.current = paused;
    if (paused) {
      clearAll();
      allPadsOff();
      bufferRef.current = null;
      earlyRef.current = null;
      clockStop();
    } else if (!finishedRef.current) {
      clockStart();
      enter(cursorRef.current, true);
    }
  }, [paused]);

  // HUD: only when score or hearts change. Never timerMs (it would hide the hearts). The same moment checkpoints the
  // full result, so a quit or killed daily records span, level and meta, not just the HUD number.
  const score = scoreOf(view);
  const levelProgress = isLevel ? Math.max(0, view.roundsCleared - (view.startRound - 1)) / Math.max(1, (view.rules.targetLen ?? 1) - view.startRound + 1) : null;
  useEffect(() => {
    setHudRef.current({
      score,
      lives: { left: view.lives, max: MAX_LIVES },
      ...(levelProgress != null ? { progress: levelProgress } : {}),
    });
    if (!isLevel) checkpointRef.current?.(toResult(stateRef.current, clockMs(), mode));
  }, [score, view.lives]);

  // Size the board from the space the shell gives us.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------- render

  const coachRow = coachEnabled && view.round <= 2;
  const showCoach = coachRow && view.phase === 'input';
  const gridW = Math.max(200, Math.min(size.w - 2 * PLATE_PAD, 440));
  const padW = Math.floor((gridW - GRID_GAP) / 2);
  const idealH = Math.round(padW * 0.88);
  const fixed = STATUS_H + DOTS_H + 10 + (coachRow ? COACH_H : 0) + BOTTOM_PAD + 2 * GRID_GAP + 2 * PLATE_PAD;
  const hideDots = size.h < fixed + 3 * MIN_PAD_H;
  const tightFixed = TIGHT_STATUS_H + (coachRow ? COACH_H : 0) + 2 * GRID_GAP;
  const padH = hideDots
    ? Math.max(MIN_TAP_H, Math.min(idealH, Math.floor((size.h - tightFixed) / 3)))
    : Math.max(MIN_PAD_H, Math.min(idealH, Math.floor((size.h - fixed) / 3)));
  const useBar = 16 * view.round - 6 > size.w;
  const over = view.phase === 'over' && !view.complete;
  const inputOpen = view.phase === 'input' || view.phase === 'compose';
  const composing = view.phase === 'compose';
  const blockedPad = composing ? (view.plan?.blocked ?? null) : null;
  const unlocked = !isLevel && view.round >= UNLOCK_ROUND;
  const watching = view.phase === 'watch';
  const coachHandPad = showCoach && view.round === 1 && view.inputIndex === 0 ? view.sequence[0] : -1;

  const pillText = t(pill.key, pill.vars);
  const pillAria = pill.aria ? t(pill.aria, { count: view.round }) : pillText;
  const chipCombo = useRef(0);
  if (view.combo >= 2) chipCombo.current = view.combo;

  const slots = [4, 5, 2, 3, 0, 1]; // grid order: rows top→bottom, LTR columns (PAD_SLOT)

  return (
    <div
      ref={rootRef}
      className={`echo${hideDots ? ' tight' : ''}${isLevel ? ' level' : ''}`}
      style={
        {
          '--pad-w': `${padW}px`,
          '--pad-h': `${padH}px`,
          '--pad-r': `${padW >= 190 ? 28 : 24}px`,
        } as CSSProperties
      }
    >
      <div className="echo-backdrop" aria-hidden="true">
        <i className="echo-orb a" />
        <i className="echo-orb b" />
      </div>
      {vignetteKey > 0 && <div key={`v${vignetteKey}`} className="echo-vignette" aria-hidden="true" />}
      <div ref={fxLayerRef} className="echo-fx" aria-hidden="true" />

      <div className="echo-status">
        {glowKey > 0 && <div key={`g${glowKey}`} className="echo-glow" aria-hidden="true" />}
        <div className={`echo-pill tone-${pill.tone}`} aria-live="polite" data-pill={pill.key}>
          <span key={pillText} className="echo-pill__content" aria-hidden="true">
            <PillGlyph icon={pill.icon} />
            <span className="echo-pill__text">{pillText}</span>
          </span>
          <span className="echo-sr">{pillAria}</span>
          <span ref={drainRef} className="echo-drain" aria-hidden="true" />
        </div>
        <div
          ref={chipRef}
          className={`echo-chip${view.combo >= 2 ? '' : ' gone'}`}
          aria-label={view.combo >= 2 ? t('aria.streak', { n: view.combo }) : undefined}
          aria-hidden={view.combo >= 2 ? undefined : true}
        >
          <StarIcon width={18} height={18} />
          <span>{formatNumber(chipCombo.current, t.locale)}</span>
        </div>
      </div>

      {!hideDots && (
        <div className="echo-dots" aria-hidden="true" dir="ltr">
          {useBar ? (
            <>
              <span className="echo-bar">
                <span className="echo-bar__fill" style={{ transform: `scaleX(${dots / view.round})` }} />
              </span>
              <span className="echo-bar__text">
                {formatNumber(dots, t.locale)} / {formatNumber(view.round, t.locale)}
              </span>
            </>
          ) : (
            Array.from({ length: view.round }, (_, i) => <span key={i} className={`echo-dot${i < dots ? ' on' : ''}`} />)
          )}
        </div>
      )}

      {coachRow && <div className="echo-coach">{showCoach ? t(view.round === 1 ? 'coach.r1' : 'coach.r2') : ''}</div>}

      {isLevel && view.rules.twists.length > 0 && (
        <div className="echo-rules">
          {view.rules.twists.map((tw) => (
            <span key={tw} className={`echo-rule tw-${tw}`}>
              <TwistIcon twist={tw} className="echo-rule__icon" />
              {t(`twist.${tw}.title`)}
            </span>
          ))}
        </div>
      )}

      <div className="echo-spacer" />

      <div ref={boardRef} className="echo-board">
        <div className={`echo-grid${over ? ' over' : ''}${watching ? ' watching' : ''}${composing ? ' composing' : ''}`} dir="ltr">
          {slots.map((pad) => {
            const slot = PAD_SLOT[pad]!;
            const style = { gridRow: slot.row + 1, gridColumn: slot.col + 1 };
            if (!isPadActiveIn(view, pad)) {
              return (
                <div key={`ghost-${pad}`} className="echo-ghost" style={style} aria-hidden="true">
                  <LockIcon className="echo-ghost__lock" />
                  {!isLevel && <span className="echo-ghost__label">{formatNumber(UNLOCK_ROUND, t.locale)}</span>}
                </div>
              );
            }
            const blocked = blockedPad === pad;
            return (
              <div key={`pad-${pad}`} className="echo-slot" style={style}>
                <Pad
                  pad={pad}
                  label={blocked ? `${t(`pad.${PADS[pad]!.name}`)}, ${t('aria.unavailable')}` : t(`pad.${PADS[pad]!.name}`)}
                  disabled={!inputOpen || blocked}
                  blocked={blocked}
                  coachHand={coachHandPad === pad}
                  popIn={unlocked && unlockPop && pad >= 4}
                  h={padHandlers}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PillGlyph({ icon }: { icon: PillIcon }) {
  if (!icon) return null;
  const cls = 'echo-pill__icon';
  switch (icon) {
    case 'eye':
      return <EyeIcon className={cls} />;
    case 'hand':
      return <HandIcon className={cls} />;
    case 'note':
      return <NoteIcon className={cls} />;
    case 'star':
      return <StarIcon className={cls} />;
    case 'retry':
      return <RetryIcon className={cls} />;
    case 'clock':
      return <ClockIcon className={cls} />;
    case 'spark':
      return <SparkIcon className={cls} />;
    default:
      return <MedalBadge className={cls} color={MEDAL_COLOR[icon]} />;
  }
}
