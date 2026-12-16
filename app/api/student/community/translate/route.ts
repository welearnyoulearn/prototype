import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { translateInput } from '@/lib/community/rules'
import { translate } from '@/lib/community/service'
import { bodyOf, studentRoute } from '@/lib/community/routes'

// POST /api/student/community/translate { targetType: post|comment, targetId, lang: en|te|hi } → { text }, cached.
export async function POST(req: Request) {
  return studentRoute('translate', async me => NextResponse.json(await translate(pool, me, await bodyOf(req, translateInput))))
}
