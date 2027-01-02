import { NextRequest, NextResponse } from 'next/server'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { r2Config } from '@/lib/r2'
import { getAnySession, requirePlatformAdmin, schoolHasFeature } from '@/lib/auth'
import { studentAiAccess } from '@/lib/aiAddon/store'

// GET /api/materials/file?key=materials/xxx.pdf
//
// Subject materials (textbooks/handbooks) live in R2, not publicly on the
// bucket — this mints a short-lived presigned GET URL for the requested key
// and redirects to it, so the DB just stores a stable link
// (/api/materials/file?key=...) instead of a URL that would otherwise expire.
// Unauthenticated by design: knowing the key is the only gate, matching the
// existing Cloudinary URLs stored in this same column (also unauthenticated
// if you have the link).
// AI Pro from the school, or from the student's own add-on (#697).
async function hasAiPro(schoolId: number, studentId: number): Promise<boolean> {
  return (await studentAiAccess(schoolId, studentId)).tier === 'ai_pro'
}

export async function GET(req: NextRequest) {
  const platform = await requirePlatformAdmin('content')
  if (!platform) {
    const session = await getAnySession()
    if (!session || !(await schoolHasFeature(session.schoolId, 'library') || (session.role === 'student' && await hasAiPro(session.schoolId, Number(session.actorId))))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
  }
  const key = req.nextUrl.searchParams.get('key')
  if (!key || !key.startsWith('materials/')) {
    return NextResponse.json({ error: 'Invalid key' }, { status: 400 })
  }
  try {
    const r2 = r2Config()
    const url = await getSignedUrl(
      r2.client,
      new GetObjectCommand({ Bucket: r2.bucket, Key: key }),
      { expiresIn: 3600 },
    )
    return NextResponse.redirect(url)
  } catch (err) {
    console.error('materials file GET error:', err)
    return NextResponse.json({ error: 'Failed to load file' }, { status: 500 })
  }
}
