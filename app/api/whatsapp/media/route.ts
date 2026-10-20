import { NextRequest, NextResponse } from 'next/server'
import { requireWhatsappAdmin } from '@/lib/whatsappAuth'
import { uploadWhatsappMedia } from '@/lib/whatsapp'

// POST /api/whatsapp/media (multipart: file, kind=image|document) — upload a picture or PDF for a
// template's header. It goes straight to Meta (kept 30 days); we keep only Meta's media id.
// 4 MB keeps us under the serverless request-body limit; WhatsApp allows images up to 5 MB.
const MAX_BYTES = 4 * 1024 * 1024
const ALLOWED: Record<'image' | 'document', string[]> = {
  image: ['image/jpeg', 'image/png'],
  document: ['application/pdf'],
}

export async function POST(req: NextRequest) {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  let form: FormData
  try { form = await req.formData() } catch { return NextResponse.json({ error: 'Send the file as form data' }, { status: 400 }) }
  const file = form.get('file')
  const kind = form.get('kind')
  if (kind !== 'image' && kind !== 'document') return NextResponse.json({ error: 'kind must be image or document' }, { status: 400 })
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'Choose a file' }, { status: 400 })
  if (!ALLOWED[kind].includes(file.type)) {
    return NextResponse.json({ error: kind === 'image' ? 'Pictures must be JPG or PNG.' : 'Documents must be PDF.' }, { status: 400 })
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The file is larger than 4 MB.' }, { status: 413 })
  const name = (file instanceof File && file.name ? file.name : kind === 'image' ? 'picture.jpg' : 'circular.pdf').replace(/[^\w.\- ]+/g, '_').slice(0, 120)
  try {
    const mediaId = await uploadWhatsappMedia(file, name, file.type)
    return NextResponse.json({ mediaId, name })
  } catch (err) {
    console.error('[API] whatsapp/media', err)
    return NextResponse.json({ error: 'Could not upload the file to WhatsApp. Try again.' }, { status: 502 })
  }
}
