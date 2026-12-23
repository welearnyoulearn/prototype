// Platform Admin lives on one address (#605). Set PLATFORM_ADMIN_HOST in Vercel, e.g.
// `admin.welearnyoulearn.com`; Platform Admin sign-in, pages, /api/platform/* and the
// platform session then work only on that host. Unset (local dev, until configured) =
// no restriction. Dependency-free so proxy.ts (Edge) and lib/auth.ts (Node) share it.

function bare(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '')
}

/** The configured Platform Admin host, or null when the lock is off. */
export function platformAdminHost(): string | null {
  const h = process.env.PLATFORM_ADMIN_HOST
  return h && h.trim() ? bare(h) : null
}

/** True when Platform Admin may be used on `host` (the request's Host header). */
export function isPlatformAdminHost(host: string | null | undefined): boolean {
  const want = platformAdminHost()
  if (!want) return true
  const got = bare(host ?? '')
  // Accept the configured host with or without a port, so `localhost:3000` style values work too.
  return got === want || got.split(':')[0] === want
}
