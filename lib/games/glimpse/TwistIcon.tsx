import type { TwistId } from './twists';

/** 18 px line icons for the twist chip (stroke = currentColor). */
export function TwistIcon({ twist, size = 18 }: { twist: TwistId; size?: number }) {
  return (
    <svg className="twist-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {twist === 'shapes' && <path d="M4 4h7v7H4zM11 11h4v9H6v-5h5" />}
      {twist === 'rotate' && (
        <>
          <path d="M19 12a7 7 0 1 1-2.05-4.95" />
          <path d="M19 4v4h-4" />
        </>
      )}
      {twist === 'decoys' && (
        <>
          <circle cx="7.5" cy="12" r="3" className="fill" />
          <rect x="13" y="8.5" width="7" height="7" rx="1.5" strokeDasharray="2.4 1.8" />
        </>
      )}
      {twist === 'mirror' && (
        <>
          <path d="M12 3v18" strokeDasharray="2.4 2" />
          <path d="M9 7L4 12l5 5zM15 7l5 5-5 5z" />
        </>
      )}
      {twist === 'negative' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="3" className="fill" />
          <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" className="hole" />
        </>
      )}
    </svg>
  );
}
