import { NextResponse, type NextRequest } from 'next/server';

const BLOCKED_SCRAPER_UA_RE =
  /(?:GPTBot|CCBot|ClaudeBot|anthropic-ai|Bytespider|Google-Extended|Scrapy|HTTrack|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|DataForSeoBot|Amazonbot|Omgilibot|Diffbot)/i;

const NOINDEX_ROUTE_PREFIXES = [
  '/admin',
  '/dashboard',
  '/courses',
  '/lessons',
  '/exams',
  '/srs',
  '/ai',
  '/onboarding',
  '/reading',
];

const NOSTORE_ROUTE_PREFIXES = [
  '/admin',
  '/dashboard',
  '/exams',
  '/srs',
  '/ai',
  '/onboarding',
];

function matchesRoutePrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next/static') ||
    pathname.startsWith('/_next/image') ||
    pathname === '/robots.txt' ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  const userAgent = request.headers.get('user-agent') ?? '';
  if (userAgent && BLOCKED_SCRAPER_UA_RE.test(userAgent)) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow, noarchive, noai, noimageai',
      },
    });
  }

  const response = NextResponse.next();

  if (matchesRoutePrefix(pathname, NOINDEX_ROUTE_PREFIXES)) {
    response.headers.set(
      'X-Robots-Tag',
      'noindex, nofollow, noarchive, noai, noimageai',
    );
  }

  if (matchesRoutePrefix(pathname, NOSTORE_ROUTE_PREFIXES)) {
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|robots\\.txt|favicon\\.ico).*)',
  ],
};
