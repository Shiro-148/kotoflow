import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

const IDEMPOTENCY_TTL_SECONDS = 300; // 5 minutes

@Injectable()
export class SrsRedisService implements OnModuleDestroy {
  private readonly logger = new Logger(SrsRedisService.name);
  private readonly client: Redis;
  private isReady = false;

  constructor() {
    const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    this.client.on('ready', () => {
      this.isReady = true;
    });
    this.client.on('close', () => {
      this.isReady = false;
    });
    this.client.on('error', (err) => {
      this.isReady = false;
      this.logger.warn(`Redis warning: ${err.message}`);
    });
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.isReady || this.client.status === 'ready') {
      return true;
    }
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      return this.isReady || (this.client.status as string) === 'ready';
    } catch {
      return false;
    }
  }

  buildIdempotencyKey(userId: string, key: string): string {
    return `idem:srs:${userId}:${key}`;
  }

  async getIdempotent<T>(userId: string, key: string): Promise<T | null> {
    const connected = await this.ensureConnected();
    if (!connected) return null;

    try {
      const raw = await this.client.get(this.buildIdempotencyKey(userId, key));
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch (err) {
      this.logger.warn(
        `Failed reading idempotency key from Redis: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async setIdempotent<T>(
    userId: string,
    key: string,
    value: T,
    ttlSeconds: number = IDEMPOTENCY_TTL_SECONDS,
  ): Promise<void> {
    const connected = await this.ensureConnected();
    if (!connected) return;

    try {
      await this.client.set(
        this.buildIdempotencyKey(userId, key),
        JSON.stringify(value),
        'EX',
        ttlSeconds,
      );
    } catch (err) {
      this.logger.warn(
        `Failed writing idempotency key to Redis: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      if (this.client.status !== 'end') {
        await this.client.quit();
      }
    } catch {
      this.client.disconnect();
    }
  }
}
