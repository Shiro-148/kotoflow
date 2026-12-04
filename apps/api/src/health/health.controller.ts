import { Controller, Get } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  private readonly redis: Redis;

  constructor(private readonly prisma: PrismaService) {
    this.redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
  }

  @Get()
  async check() {
    const [dbOk, redisOk, nlpOk, counts] = await Promise.all([
      this.checkDb(),
      this.checkRedis(),
      this.checkAiNlp(),
      this.getSeedCounts(),
    ]);

    return {
      success: true,
      data: {
        service: 'kotoflow-api',
        jlptScope: ['N5', 'N4', 'N3', 'N2'],
        status: dbOk && redisOk ? 'ok' : 'degraded',
        dependencies: {
          postgres: { status: dbOk ? 'up' : 'down' },
          redis: { status: redisOk ? 'up' : 'down' },
          aiNlp: { status: nlpOk ? 'up' : 'down' },
        },
        databaseCounts: counts,
      },
      meta: { timestamp: new Date().toISOString() },
      error: null,
    };
  }

  private async checkDb(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    try {
      const pong = await this.redis.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }

  private async checkAiNlp(): Promise<boolean> {
    try {
      const url = `${process.env.AI_NLP_URL || 'http://localhost:8000'}/health`;
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async getSeedCounts() {
    try {
      const [courses, dictEntries, kanjiEntries, readingArticles, exams, aiScenarios, srsCards] =
        await Promise.all([
          this.prisma.course.count(),
          this.prisma.dictEntry.count(),
          this.prisma.kanjiEntry.count(),
          this.prisma.readingArticle.count(),
          this.prisma.exam.count(),
          this.prisma.aiScenario.count(),
          this.prisma.srsCard.count(),
        ]);
      return { courses, dictEntries, kanjiEntries, readingArticles, exams, aiScenarios, srsCards };
    } catch {
      return null;
    }
  }
}
