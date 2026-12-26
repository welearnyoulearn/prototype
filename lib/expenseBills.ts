// Expense bill files on Cloudinary (#614). New bills are uploaded as `authenticated` assets, which
// Cloudinary will not show without a signature; the app opens them through
// GET /api/expenses/attachments/{id}, which checks fee access and redirects to a short-lived link.
// Bills uploaded before #614 are ordinary public `upload` assets and are opened as they are.

export const EXPENSE_BILL_LINK_SECONDS = 10 * 60

export type BillAsset = {
  resourceType: 'image' | 'raw' | 'video'
  deliveryType: 'upload' | 'authenticated'
  publicId: string   // without extension for image/video; raw keeps its extension (Cloudinary's rule)
  format: string     // '' for raw
}

// The URL pattern a bill for this school may have: our cloud, the school's own folder, nothing else.
export function expenseBillUrlPattern(cloud: string, schoolId: number): RegExp {
  const c = cloud.replace(/[^a-zA-Z0-9_-]/g, '')
  return new RegExp(
    `^https://res\\.cloudinary\\.com/${c}/(image|raw|video)/(upload|authenticated)/(s--[A-Za-z0-9_-]+--/)?(v\\d+/)?expense-bills/school-${Number(schoolId)}/[^/?#]+$`,
  )
}

// Splits a stored bill URL into what Cloudinary needs to sign a download. Returns null for anything
// that is not one of our expense-bill URLs.
export function parseBillUrl(url: string, cloud: string): BillAsset | null {
  const c = cloud.replace(/[^a-zA-Z0-9_-]/g, '')
  const m = new RegExp(
    `^https://res\\.cloudinary\\.com/${c}/(image|raw|video)/(upload|authenticated)/(?:s--[A-Za-z0-9_-]+--/)?(?:v\\d+/)?(expense-bills/school-\\d+/[^/?#]+)$`,
  ).exec(url)
  if (!m) return null
  const resourceType = m[1] as BillAsset['resourceType']
  const deliveryType = m[2] as BillAsset['deliveryType']
  const path = m[3]
  if (resourceType === 'raw') return { resourceType, deliveryType, publicId: path, format: '' }
  const dot = path.lastIndexOf('.')
  const slash = path.lastIndexOf('/')
  if (dot <= slash) return { resourceType, deliveryType, publicId: path, format: '' }
  return { resourceType, deliveryType, publicId: path.slice(0, dot), format: path.slice(dot + 1) }
}
