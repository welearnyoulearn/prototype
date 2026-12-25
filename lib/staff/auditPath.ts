// Turns a Platform API path into audit-log fields (#618). Kept free of imports so it can be unit-tested.
// /api/platform/subjects/12/chapters, PATCH → { action: 'patch subjects/:id/chapters', entityType: 'subjects', entityId: 12 }

const INT_MAX = 2_147_483_647

export function auditFieldsFor(method: string, pathname: string): { action: string; entityType: string; entityId: number | null } {
  const rest = pathname.replace(/^\/api\/platform\/?/, '').replace(/\/+$/, '')
  const parts = rest ? rest.split('/') : []
  let entityId: number | null = null
  const shape = parts.map(p => {
    if (/^\d+$/.test(p)) {
      const n = Number(p)
      if (entityId === null && n <= INT_MAX) entityId = n
      return ':id'
    }
    return p
  })
  const entityType = (parts.find(p => !/^\d+$/.test(p)) || 'platform').slice(0, 50)
  const action = `${method.toLowerCase()} ${shape.join('/') || '/'}`.slice(0, 50)
  return { action, entityType, entityId }
}
