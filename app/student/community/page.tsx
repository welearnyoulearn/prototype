'use client'

import { use } from 'react'
import CommunityFeed from './CommunityFeed'
import { lookFrom, type SearchParams } from './kit'

// /student/community?skin=app&embed=1 — `skin=app` wears the Student app colours, `embed=1` drops the portal chrome
// (the Student app opens this in a WebView). The student session is enforced by proxy.ts; the feature by the API.
export default function StudentCommunityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <CommunityFeed look={lookFrom(use(searchParams))} />
}
