/**
 * A short particle burst (confetti) in plain DOM: at most 60 pieces, transform/opacity only (compositor-friendly
 * on low-end Android WebViews), removed when done. A no-op under prefers-reduced-motion or without a document.
 */
export const MAX_PARTICLES = 60;

export interface BurstOptions {
  /** Origin in viewport px; default: the horizontal centre, a third of the way down. */
  x?: number;
  y?: number;
  colors: string[];
  /** Pieces (capped at MAX_PARTICLES). Default 48. */
  count?: number;
  /** Reach in px. Default 220. */
  spread?: number;
  /** Where the burst is attached (default the `.wlyl-game` root, else body). */
  parent?: HTMLElement | null;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/** Fire a burst. Returns a cleanup that removes it early (safe to ignore). */
export function burst(opts: BurstOptions): () => void {
  if (typeof document === 'undefined' || reducedMotion() || !opts.colors.length) return () => {};
  const parent = opts.parent ?? document.querySelector<HTMLElement>('.wlyl-game') ?? document.body;
  const box = document.createElement('div');
  box.className = 'fx-burst';
  box.setAttribute('aria-hidden', 'true');
  const w = typeof window !== 'undefined' ? window.innerWidth : 400;
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  const x = opts.x ?? w / 2;
  const y = opts.y ?? h / 3;
  const n = Math.max(0, Math.min(MAX_PARTICLES, Math.round(opts.count ?? 48)));
  const spread = opts.spread ?? 220;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    const r = spread * (0.45 + Math.random() * 0.55);
    const size = 6 + Math.random() * 7;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.width = `${size}px`;
    p.style.height = `${Math.random() < 0.35 ? size : size * 1.6}px`;
    p.style.background = opts.colors[i % opts.colors.length] ?? '#fff';
    if (Math.random() < 0.3) p.style.borderRadius = '50%';
    p.style.setProperty('--dx', `${Math.cos(a) * r}px`);
    p.style.setProperty('--dy', `${Math.sin(a) * r * 0.8 - 40}px`);
    p.style.setProperty('--fall', `${120 + Math.random() * 220}px`);
    p.style.setProperty('--rot', `${(Math.random() - 0.5) * 900}deg`);
    p.style.setProperty('--dur', `${1.1 + Math.random() * 0.9}s`);
    p.style.setProperty('--delay', `${Math.random() * 0.12}s`);
    box.appendChild(p);
  }
  parent.appendChild(box);
  const remove = () => box.remove();
  const timer = setTimeout(remove, 2400);
  return () => {
    clearTimeout(timer);
    remove();
  };
}
