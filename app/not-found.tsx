import Link from 'next/link'

export default function NotFound() {
  return (
    <main data-testid="not-found" className="flex min-h-screen flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-xl font-bold text-gray-900">We could not find that page</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-600">The link may be old or typed wrong.</p>
      <Link href="/" data-testid="not-found-home" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-strong">Go to the home page</Link>
    </main>
  )
}
