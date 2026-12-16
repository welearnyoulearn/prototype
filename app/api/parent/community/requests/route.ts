import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { parentRequests } from '@/lib/community/friends'
import { parentRoute } from '@/lib/community/routes'

// GET /api/parent/community/requests — friendships waiting for this parent's approval for one of their children.
export async function GET() {
  return parentRoute('parent requests', async (parentId, schools) => NextResponse.json(await parentRequests(pool, parentId, schools)))
}
