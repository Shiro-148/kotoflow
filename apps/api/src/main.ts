import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser = require('cookie-parser');
import type { NextFunction, Request, Response } from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppModule } from './app.module';
import { validateAuthSecretsOrThrow } from './auth/auth-secrets';
import { GlobalExceptionFilter } from './common/http-exception.filter';
import { verifySignedMediaRequest } from './common/media-signer';
import { normalizeClientIp } from './common/rate-limit.guard';

function resolveMediaDir(): string {
  if (process.env.MEDIA_DIR) {
    return path.resolve(process.env.MEDIA_DIR);
  }
  const candidates = [
    path.resolve(__dirname, '../../../..', 'data', 'media'), // dist/src/main.js -> repo root
    path.resolve(__dirname, '../../..', 'data', 'media'), // src/main.ts -> repo root
    path.resolve(process.cwd(), 'data', 'media'), // started from repo root
    path.resolve(process.cwd(), '..', '..', 'data', 'media'), // started from apps/api
  ];
  for (const dir of candidates) {
    const parentRepo = path.resolve(dir, '..', '..');
    if (fs.existsSync(path.join(parentRepo, 'pnpm-workspace.yaml'))) {
      return dir;
    }
  }
  return candidates[0];
}

function parseAllowedOrigins(raw: string | undefined): string[] {
  const origins = (raw || 'http://localhost:3000')
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => entry.length > 0 && entry !== '*');
  return origins.length > 0 ? origins : ['http://localhost:3000'];
}

function resolveTrustProxy(): number | 'loopback' {
  const rawHops = process.env.TRUST_PROXY_HOPS?.trim();
  if (rawHops !== undefined && rawHops !== '') {
    if (rawHops.toLowerCase() === 'loopback') {
      return 'loopback';
    }
    if (/^\d+$/.test(rawHops)) {
      const hops = Number(rawHops);
      if (Number.isSafeInteger(hops) && hops >= 0 && hops <= 10) {
        return hops;
      }
    }
  }
  return process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1'
    ? 1
    : 'loopback';
}

const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.wav',
  '.ogg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
]);

const BLOCKED_BOT_UA_REGEX =
  /(?:GPTBot|CCBot|ClaudeBot|anthropic-ai|Bytespider|Google-Extended|Scrapy|HTTrack|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|DataForSeoBot|Amazonbot|Omgilibot|Diffbot)/i;

const MEDIA_RATE_LIMIT_MAX = 120;
const MEDIA_RATE_LIMIT_WINDOW_SEC = 60;
const MEDIA_RATE_LIMIT_MAX_BUCKETS = 10_000;

interface MediaRateBucket {
  count: number;
  resetAtMs: number;
}

function createMediaRateLimiter() {
  const buckets = new Map<string, MediaRateBucket>();

  return (ipKey: string): { count: number; retryAfterSec: number } => {
    const now = Date.now();
    const existing = buckets.get(ipKey);
    if (existing && existing.resetAtMs > now) {
      existing.count += 1;
      return {
        count: existing.count,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000)),
      };
    }

    if (existing) {
      buckets.delete(ipKey);
    }

    if (buckets.size >= MEDIA_RATE_LIMIT_MAX_BUCKETS) {
      for (const [k, entry] of buckets.entries()) {
        if (entry.resetAtMs <= now) {
          buckets.delete(k);
        }
      }
      while (buckets.size >= MEDIA_RATE_LIMIT_MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }

    buckets.set(ipKey, {
      count: 1,
      resetAtMs: now + MEDIA_RATE_LIMIT_WINDOW_SEC * 1000,
    });
    return { count: 1, retryAfterSec: MEDIA_RATE_LIMIT_WINDOW_SEC };
  };
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  // Fail fast in production AFTER ConfigModule.forRoot() has loaded .env
  try {
    validateAuthSecretsOrThrow();
  } catch (err) {
    await app.close().catch(() => undefined);
    throw err;
  }

  const isProduction = process.env.NODE_ENV === 'production';

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.disable('x-powered-by');
  expressApp.set('trust proxy', resolveTrustProxy());

  // Global HTTP security headers, AI-scraper UA block, and Cache-Control policy
  // (compression is intentionally not imported because it is not listed in apps/api/package.json)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const pathname = (req.originalUrl || req.url || '').split('?')[0];
    const normalizedPath = pathname.replace(/\/+$/, '') || '/';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), geolocation=(), microphone=(self)',
    );
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai, noimageai');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    if (pathname.startsWith('/api/v1')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }

    if (!pathname.startsWith('/api/docs')) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; frame-ancestors 'none'",
      );
    }
    if (isProduction) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }

    // Block known AI scrapers & aggressive site crawlers on API and media routes (skip /api/v1/health)
    if (
      req.method !== 'OPTIONS' &&
      normalizedPath !== '/api/v1/health' &&
      (pathname.startsWith('/api/v1') || pathname.startsWith('/media'))
    ) {
      const userAgent =
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent']
          : '';
      if (userAgent && BLOCKED_BOT_UA_REGEX.test(userAgent)) {
        res.status(403).json({
          success: false,
          data: null,
          meta: { timestamp: new Date().toISOString() },
          error: {
            code: 'FORBIDDEN',
            message: 'Truy cập tự động không được phép',
          },
        });
        return;
      }
    }

    // Never allow shared caching of auth endpoints or authenticated Bearer requests
    if (
      pathname.startsWith('/api/v1/auth') ||
      Boolean(req.headers.authorization)
    ) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Pragma', 'no-cache');
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      let cacheControl: string | null = null;
      if (pathname === '/api/v1/dictionary/stats') {
        cacheControl = 'public, max-age=300, stale-while-revalidate=600';
      } else if (
        pathname.startsWith('/api/v1/kanji/') ||
        pathname.startsWith('/api/v1/dictionary/kanji/')
      ) {
        cacheControl = 'public, max-age=3600, stale-while-revalidate=86400';
      } else if (
        pathname === '/api/v1/dictionary/lookup' ||
        pathname === '/api/v1/dictionary/search'
      ) {
        cacheControl = 'public, max-age=120, stale-while-revalidate=300';
      }

      if (cacheControl) {
        const originalWriteHead = res.writeHead.bind(res);
        res.writeHead = ((statusCode: number, ...args: unknown[]) => {
          if (
            statusCode >= 200 &&
            statusCode < 300 &&
            !res.hasHeader('Cache-Control')
          ) {
            res.setHeader('Cache-Control', cacheControl);
          }
          return (originalWriteHead as (...a: unknown[]) => Response)(
            statusCode,
            ...args,
          );
        }) as typeof res.writeHead;
      }
    }

    next();
  });

  // Explicit body size limits to mitigate large-payload DoS
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '1mb' });
  app.use(cookieParser());

  app.setGlobalPrefix('api/v1');

  // Strict origin allowlist CORS (never reflect arbitrary origins with credentials)
  const allowedOrigins = parseAllowedOrigins(process.env.CORS_ORIGIN);
  const allowedOriginSet = new Set(allowedOrigins);
  const allowedOriginHosts = new Set(
    allowedOrigins
      .map((origin) => {
        try {
          return new URL(origin).host.toLowerCase();
        } catch {
          return '';
        }
      })
      .filter(Boolean),
  );

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOriginSet.has(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Accept',
      'Authorization',
      'Cache-Control',
      'Idempotency-Key',
      'X-Requested-With',
    ],
    exposedHeaders: [
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
      'Retry-After',
    ],
  });

  // Hardened static /media serving (signed exam URLs, per-IP rate limit, hotlink guard, traversal/dotfile block)
  const mediaDir = path.resolve(resolveMediaDir());
  if (!fs.existsSync(mediaDir)) {
    try {
      fs.mkdirSync(mediaDir, { recursive: true });
    } catch {
      // Media volume may be mounted read-only in production
    }
  }
  const mediaDirPrefix = mediaDir.endsWith(path.sep)
    ? mediaDir
    : `${mediaDir}${path.sep}`;
  const examMediaDirPrefix = `${path.join(mediaDir, 'exams')}${path.sep}`;
  const examMediaDirPrefixLower = examMediaDirPrefix.toLowerCase();
  const checkMediaRateLimit = createMediaRateLimiter();

  app.use('/media', (req: Request, res: Response, next: NextFunction) => {
    const reqOrigin = req.headers.origin?.replace(/\/+$/, '');
    res.setHeader('Vary', 'Origin');
    if (reqOrigin && allowedOriginSet.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    } else if (!reqOrigin && allowedOrigins[0]) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigins[0]);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai, noimageai');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    // Per-IP rate limit on /media/*
    const normalizedIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);
    const { count, retryAfterSec } = checkMediaRateLimit(normalizedIp);
    const remaining = Math.max(0, MEDIA_RATE_LIMIT_MAX - count);
    const resetUnixSec = Math.ceil(Date.now() / 1000) + retryAfterSec;
    res.setHeader('X-RateLimit-Limit', String(MEDIA_RATE_LIMIT_MAX));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetUnixSec));
    if (count > MEDIA_RATE_LIMIT_MAX) {
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        success: false,
        data: null,
        meta: { timestamp: new Date().toISOString() },
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Bạn tải tài nguyên quá nhanh. Vui lòng thử lại sau giây lát.',
          details: {
            limit: MEDIA_RATE_LIMIT_MAX,
            windowSec: MEDIA_RATE_LIMIT_WINDOW_SEC,
            retryAfterSec,
          },
        },
      });
      return;
    }

    // Hotlink protection: block cross-site requests and disallowed Referer hosts
    const secFetchSite =
      typeof req.headers['sec-fetch-site'] === 'string'
        ? req.headers['sec-fetch-site'].trim().toLowerCase()
        : '';
    const rawReferer =
      typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
    const requestHost =
      typeof req.headers.host === 'string'
        ? req.headers.host.trim().toLowerCase()
        : '';

    let refererAllowed = false;
    if (rawReferer) {
      try {
        const refUrl = new URL(rawReferer);
        const refOrigin = refUrl.origin.replace(/\/+$/, '');
        const refHost = refUrl.host.toLowerCase();
        refererAllowed =
          allowedOriginSet.has(refOrigin) ||
          allowedOriginHosts.has(refHost) ||
          (Boolean(requestHost) && refHost === requestHost);
      } catch {
        refererAllowed = false;
      }
      if (!refererAllowed) {
        res.status(403).json({
          success: false,
          data: null,
          meta: { timestamp: new Date().toISOString() },
          error: {
            code: 'FORBIDDEN',
            message: 'Truy cập tài nguyên từ nguồn này không được phép',
          },
        });
        return;
      }
    }

    if (
      secFetchSite === 'cross-site' &&
      !refererAllowed &&
      !(reqOrigin && allowedOriginSet.has(reqOrigin))
    ) {
      res.status(403).json({
        success: false,
        data: null,
        meta: { timestamp: new Date().toISOString() },
        error: {
          code: 'FORBIDDEN',
          message: 'Truy cập tài nguyên cross-site không được phép',
        },
      });
      return;
    }

    const rawPathname = (req.originalUrl || req.url || '').split('?')[0];
    let decodedPathname: string;
    try {
      decodedPathname = decodeURIComponent(rawPathname);
    } catch {
      res.status(400).json({
        success: false,
        data: null,
        meta: { timestamp: new Date().toISOString() },
        error: { code: 'BAD_REQUEST', message: 'Đường dẫn tài nguyên không hợp lệ' },
      });
      return;
    }

    const hasTraversalOrDotfile =
      rawPathname.includes('\0') ||
      decodedPathname.includes('\0') ||
      rawPathname.includes('\\') ||
      decodedPathname.includes('\\') ||
      /(?:^|\/)\.\.(?:\/|$)/.test(rawPathname) ||
      /(?:^|\/)\.\.(?:\/|$)/.test(decodedPathname) ||
      /(?:^|\/)\.[^/]+/.test(decodedPathname);

    if (hasTraversalOrDotfile) {
      res.status(403).json({
        success: false,
        data: null,
        meta: { timestamp: new Date().toISOString() },
        error: { code: 'FORBIDDEN', message: 'Truy cập tài nguyên bị từ chối' },
      });
      return;
    }

    const relativeSubPath = decodedPathname.replace(/^\/media\/?/, '');
    const resolvedTarget = path.resolve(mediaDir, relativeSubPath);
    const ext = path.extname(relativeSubPath).toLowerCase();
    if (
      relativeSubPath.length === 0 ||
      relativeSubPath.endsWith('/') ||
      !resolvedTarget.startsWith(mediaDirPrefix) ||
      !ALLOWED_MEDIA_EXTENSIONS.has(ext)
    ) {
      res.status(403).json({
        success: false,
        data: null,
        meta: { timestamp: new Date().toISOString() },
        error: { code: 'FORBIDDEN', message: 'Truy cập tài nguyên bị từ chối' },
      });
      return;
    }

    // Enforce short-lived HMAC-SHA256 signed URLs for copyrighted /media/exams/* assets
    // Case-insensitive check prevents bypasses on case-insensitive filesystems (Windows/macOS)
    if (
      decodedPathname.toLowerCase().startsWith('/media/exams/') ||
      rawPathname.toLowerCase().startsWith('/media/exams/') ||
      resolvedTarget.toLowerCase().startsWith(examMediaDirPrefixLower)
    ) {
      const query = req.query as Record<string, unknown> | undefined;
      const expParam = query?.exp;
      const sigParam = query?.sig;
      const validSignature =
        verifySignedMediaRequest(decodedPathname, expParam, sigParam) ||
        (rawPathname !== decodedPathname &&
          verifySignedMediaRequest(rawPathname, expParam, sigParam));
      if (!validSignature) {
        res.status(403).json({
          success: false,
          data: null,
          meta: { timestamp: new Date().toISOString() },
          error: {
            code: 'FORBIDDEN',
            message: 'Liên kết tài nguyên đề thi không hợp lệ hoặc đã hết hạn',
          },
        });
        return;
      }
    }

    next();
  });

  app.useStaticAssets(mediaDir, {
    prefix: '/media/',
    dotfiles: 'deny',
    index: false,
    redirect: false,
    maxAge: '1d',
    setHeaders: (res: Response, filePath: string) => {
      if (filePath.toLowerCase().endsWith('.m4a')) {
        res.setHeader('Content-Type', 'audio/mp4');
      }
      const isExamMedia = path
        .resolve(filePath)
        .toLowerCase()
        .startsWith(examMediaDirPrefixLower);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai, noimageai');
      res.setHeader(
        'Cache-Control',
        isExamMedia ? 'private, max-age=3600' : 'public, max-age=86400',
      );
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    },
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.useGlobalFilters(new GlobalExceptionFilter());

  if (!isProduction || process.env.ENABLE_SWAGGER === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('KotoFlow Core API')
      .setDescription(
        'JLPT N5–N2 Japanese Learning Platform (FSRS-5, Shadowing, AI Tutor)',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  console.log(`KotoFlow API listening on http://localhost:${port}/api/v1`);
  if (!isProduction || process.env.ENABLE_SWAGGER === 'true') {
    console.log(`Swagger Docs available at http://localhost:${port}/api/docs`);
  }
}

bootstrap();
