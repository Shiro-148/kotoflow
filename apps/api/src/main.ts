import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser = require('cookie-parser');
import type { Response } from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppModule } from './app.module';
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

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api/v1');

  app.use(cookieParser());

  const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';
  app.enableCors({
    origin: corsOrigin,
    credentials: true,
  });

  const mediaDir = resolveMediaDir();
  fs.mkdirSync(mediaDir, { recursive: true });
  app.useStaticAssets(mediaDir, {
    prefix: '/media/',
    setHeaders: (res: Response) => {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Accept-Ranges', 'bytes');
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

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  console.log(`KotoFlow API listening on http://localhost:${port}/api/v1`);
  console.log(`Swagger Docs available at http://localhost:${port}/api/docs`);
}

bootstrap();
