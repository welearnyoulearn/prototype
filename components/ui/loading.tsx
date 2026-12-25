import { LoopLoader } from '@/components/brand/WlylMark'

/** The waiting state for a panel or list. `inline` sits in a line of text. */
export function Loading({ label = 'Loading…', inline = false }: { label?: string; inline?: boolean }) {
  if (inline) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoopLoader className="h-3.5 w-auto text-role" />{label}</p>
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-muted-foreground">
      <LoopLoader className="h-6 w-auto text-role" />
      {label}
    </div>
  )
}
