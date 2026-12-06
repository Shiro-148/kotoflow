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

  const trustProxy =
    process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1'
      ? 1
      : 'loopback';
  expressApp.set('trust proxy', trustProxy);

  // Global HTTP security headers + lightweight Cache-Control for static/public reference GETs
  // (compression is intentionally not imported because it is not listed in apps/api/package.json)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const pathname = (req.originalUrl || req.url || '').split('?')[0];
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), geolocation=(), microphone=(self)',
    );
    res.setHeader('X-DNS-Prefetch-Control', 'off');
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

    if (req.method === 'GET' || req.method === 'HEAD') {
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

  // Hardened static /media serving (blocks path traversal, dotfiles, and directory listing)
  const mediaDir = path.resolve(resolveMediaDir());
  fs.mkdirSync(mediaDir, { recursive: true });
  const mediaDirPrefix = mediaDir.endsWith(path.sep)
    ? mediaDir
    : `${mediaDir}${path.sep}`;

  app.use('/media', (req: Request, res: Response, next: NextFunction) => {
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

    const reqOrigin = req.headers.origin?.replace(/\/+$/, '');
    if (reqOrigin && allowedOriginSet.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    } else if (!reqOrigin && allowedOrigins[0]) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigins[0]);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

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
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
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
