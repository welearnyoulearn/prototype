import { toast } from 'sonner'

/** Tells the person a save was refused. A lost connection has already been announced by instrumentation-client.ts. */
export async function saveFailed(res: Response, fallback: string): Promise<void> {
  const body = await res.json().catch(() => null) as { error?: unknown; code?: unknown } | null
  if (body?.code === 'NETWORK') return
  toast.error(typeof body?.error === 'string' ? body.error : fallback)
}
