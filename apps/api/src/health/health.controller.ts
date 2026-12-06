import { Controller, Get, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';

const HEALTH_CACHE_TTL_MS = 5_000;
const REDIS_RETRY_COOLDOWN_MS = 15_000;

interface HealthPayloadData {
  service: string;
  jlptScope: string[];
  status: 'ok' | 'degraded';
  dependencies: {
    postgres: { status: 'up' | 'down' };
    redis: { status: 'up' | 'down' };
    aiNlp: { status: 'up' | 'down' };
  };
}

@Controller('health')
export class HealthController implements OnModuleDestroy {
  private readonly logger = new Logger(HealthController.name);
  private readonly redis: Redis;
  private isRedisReady = false;
  private lastRedisFailAtMs = 0;
  private cache: { data: HealthPayloadData; expiresAt: number } | null = null;
  private pendingCheck: Promise<HealthPayloadData> | null = null;

  constructor(private readonly prisma: PrismaService) {
    this.redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    this.redis.on('ready', () => {
      this.isRedisReady = true;
    });
    this.redis.on('close', () => {
      this.isRedisReady = false;
    });
    this.redis.on('error', (err) => {
      this.isRedisReady = false;
      this.lastRedisFailAtMs = Date.now();
      this.logger.warn(`Health Redis warning: ${err.message}`);
    });
  }

  @Get()
  async check() {
    const nowMs = Date.now();
    let data: HealthPayloadData;

    if (this.cache && this.cache.expiresAt > nowMs) {
      data = this.cache.data;
    } else {
      if (!this.pendingCheck) {
        this.pendingCheck = this.runHealthChecks().finally(() => {
          this.pendingCheck = null;
        });
      }
      data = await this.pendingCheck;
    }

    return {
      success: true,
      data,
      meta: { timestamp: new Date().toISOString() },
      error: null,
    };
  }

  private async runHealthChecks(): Promise<HealthPayloadData> {
    const [dbOk, redisOk, nlpOk] = await Promise.all([
      this.checkDb(),
      this.checkRedis(),
      this.checkAiNlp(),
    ]);

    const data: HealthPayloadData = {
      service: 'kotoflow-api',
      jlptScope: ['N5', 'N4', 'N3', 'N2'],
      status: dbOk && redisOk ? 'ok' : 'degraded',
      dependencies: {
        postgres: { status: dbOk ? 'up' : 'down' },
        redis: { status: redisOk ? 'up' : 'down' },
        aiNlp: { status: nlpOk ? 'up' : 'down' },
      },
    };

    this.cache = {
      data,
      expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
    };
    return data;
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
      if (!this.isRedisReady && this.redis.status !== 'ready') {
        if (Date.now() - this.lastRedisFailAtMs < REDIS_RETRY_COOLDOWN_MS) {
          return false;
        }
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
      }
      const pong = await this.redis.ping();
      return pong === 'PONG';
    } catch {
      this.lastRedisFailAtMs = Date.now();
      return false;
    }
  }

  private async checkAiNlp(): Promise<boolean> {
    try {
      const url = `${(process.env.AI_NLP_URL || 'http://localhost:8000').replace(/\/+$/, '')}/health`;
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      if (this.isRedisReady && this.redis.status === 'ready') {
        await this.redis.quit();
      } else {
        this.redis.disconnect();
      }
    } catch {
      this.redis.disconnect();
    }
  }
}
