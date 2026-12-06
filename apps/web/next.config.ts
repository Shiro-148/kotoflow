import type { NextConfig } from 'next';

function extractOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

const isProduction = process.env.NODE_ENV === 'production';

const apiOrigin =
  extractOrigin(process.env.NEXT_PUBLIC_API_URL) ??
  (isProduction ? null : 'http://localhost:4000');
const mediaOrigin =
  extractOrigin(process.env.NEXT_PUBLIC_MEDIA_BASE_URL) ?? apiOrigin;
const extraMediaOrigins = (process.env.NEXT_PUBLIC_EXTRA_MEDIA_ORIGINS ?? '')
  .split(',')
  .map((item) => extractOrigin(item.trim()))
  .filter((origin): origin is string => Boolean(origin));

const connectSources = Array.from(
  new Set(
    [
      "'self'",
      apiOrigin,
      mediaOrigin,
      ...(isProduction
        ? []
        : [
            'http://localhost:4000',
            'http://127.0.0.1:4000',
            'ws://localhost:3000',
            'ws://127.0.0.1:3000',
          ]),
    ].filter((source): source is string => Boolean(source)),
  ),
).join(' ');

const mediaSources = Array.from(
  new Set(
    [
      "'self'",
      'blob:',
      'data:',
      apiOrigin,
      mediaOrigin,
      ...extraMediaOrigins,
      ...(isProduction ? [] : ['http://localhost:4000', 'http://127.0.0.1:4000']),
    ].filter((source): source is string => Boolean(source)),
  ),
).join(' ');

const scriptSources = isProduction
  ? "'self' 'unsafe-inline'"
  : "'self' 'unsafe-inline' 'unsafe-eval'";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSources}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${mediaSources}`,
  `media-src ${mediaSources}`,
  "font-src 'self' data:",
  `connect-src ${connectSources}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), geolocation=(), microphone=(self)',
  },
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  ...(isProduction
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains',
        },
      ]
    : []),
];

// Enable standalone output on Linux/macOS (incl. Docker builds) or when explicitly requested.
// On Windows without symlink privileges, pnpm + standalone triggers EPERM during trace copy.
const enableStandaloneOutput =
  process.platform !== 'win32' ||
  process.env.NEXT_OUTPUT_STANDALONE === '1' ||
  process.env.NEXT_OUTPUT_STANDALONE === 'true';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  ...(enableStandaloneOutput ? { output: 'standalone' as const } : {}),
  transpilePackages: ['@kotoflow/shared-types'],
  onDemandEntries: {
    maxInactiveAge: 10 * 60_000,
    pagesBufferLength: 16,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', '@tanstack/react-query'],
    staleTimes: {
      dynamic: 30,
      static: 300,
    },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
