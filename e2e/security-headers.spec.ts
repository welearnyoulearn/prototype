import { test, expect } from '@playwright/test'

// #608 — every page and API response carries the browser security headers.
for (const path of ['/', '/login', '/api/auth/me']) {
  test(`security headers on ${path}`, async ({ request }) => {
    const res = await request.get(path, { maxRedirects: 0 })
    const h = res.headers()
    expect(h['x-frame-options']).toBe('SAMEORIGIN')
    expect(h['content-security-policy']).toContain("frame-ancestors 'self'")
    expect(h['x-content-type-options']).toBe('nosniff')
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(h['permissions-policy']).toContain('microphone=(self)')
    expect(h['x-powered-by']).toBeUndefined()
  })
}
