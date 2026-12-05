import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class AiRedisService implements OnModuleDestroy {
  private readonly logger = new Logger(AiRedisService.name);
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

  async getJson<T>(key: string): Promise<T | null> {
    if (!(await this.ensureConnected())) return null;
    try {
      const raw = await this.client.get(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch (err) {
      this.logger.warn(
        `Redis getJson failed for ${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async setJson<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (!(await this.ensureConnected())) return;
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      this.logger.warn(
        `Redis setJson failed for ${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      if (this.isReady && this.client.status === 'ready') {
        await this.client.quit();
      } else {
        this.client.disconnect();
      }
    } catch {
      this.client.disconnect();
    }
  }
}
