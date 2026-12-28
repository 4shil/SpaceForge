import { type NextRequest, NextResponse } from 'next/server'
import { PASCAL_LOCALE_HEADER, resolveUiLocale } from '@/lib/ui-locale'

/**
 * Local-hosted Spaceforge has no login or sign-in gate; forward every request
 * directly with the canonicalized UI locale header.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers)
  headers.set(PASCAL_LOCALE_HEADER, resolveUiLocale(request.nextUrl.searchParams.get('lang')))
  return NextResponse.next({ request: { headers } })
}

export function gateRequest(_request: Request): NextResponse | null {
  return null
}

export const config = {
  // Everything except Next's own assets and the files served from `public/`
  // and `app/favicon.ico`, listed by location. Exclude assets by where they
  // live, never by a file extension, since dynamic route segments accept dots.
  // Keep this in sync with the folders in `public/`.
  matcher: [
    '/((?!_next/|favicon\\.ico$|(?:audios|demos|fonts|hdri|icons|items|material|material-preview)/|[^/]+\\.svg$).*)',
  ],
}
