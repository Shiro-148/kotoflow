import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

const IDEMPOTENCY_TTL_SECONDS = 300; // 5 minutes
const DEFAULT_LOCK_TTL_SECONDS = 30;
const MAX_MEMORY_LOCKS = 10_000;
const MAX_MEMORY_IDEM_CACHE = 5_000;

@Injectable()
export class SrsRedisService implements OnModuleDestroy {
  private readonly logger = new Logger(SrsRedisService.name);
  private readonly client: Redis;
  private isReady = false;
  private readonly memoryLocks = new Map<string, number>();
  private readonly memoryIdemCache = new Map<
    string,
    { payload: string; expiresAtMs: number }
  >();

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

  buildIdempotencyLockKey(userId: string, key: string): string {
    return `idem:srs:lock:${userId}:${key}`;
  }

  async acquireIdempotencyLock(
    key: string,
    ttlSeconds: number = DEFAULT_LOCK_TTL_SECONDS,
  ): Promise<boolean> {
    const safeTtl = Math.max(1, Math.trunc(ttlSeconds));
    const connected = await this.ensureConnected();
    if (connected) {
      try {
        const result = await this.client.set(key, '1', 'EX', safeTtl, 'NX');
        return result === 'OK';
      } catch (err) {
        this.logger.warn(
          `Failed acquiring idempotency lock in Redis (using memory fallback): ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return this.acquireMemoryLock(key, safeTtl);
  }

  async releaseIdempotencyLock(key: string): Promise<void> {
    this.memoryLocks.delete(key);

    const connected = await this.ensureConnected();
    if (!connected) return;

    try {
      await this.client.del(key);
    } catch (err) {
      this.logger.warn(
        `Failed releasing idempotency lock in Redis: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async getIdempotent<T>(userId: string, key: string): Promise<T | null> {
    const fullKey = this.buildIdempotencyKey(userId, key);
    const connected = await this.ensureConnected();
    if (connected) {
      try {
        const raw = await this.client.get(fullKey);
        if (!raw) return null;
        return JSON.parse(raw) as T;
      } catch (err) {
        this.logger.warn(
          `Failed reading idempotency key from Redis: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const mem = this.memoryIdemCache.get(fullKey);
    if (!mem) return null;
    if (mem.expiresAtMs <= Date.now()) {
      this.memoryIdemCache.delete(fullKey);
      return null;
    }
    try {
      return JSON.parse(mem.payload) as T;
    } catch {
      this.memoryIdemCache.delete(fullKey);
      return null;
    }
  }

  async setIdempotent<T>(
    userId: string,
    key: string,
    value: T,
    ttlSeconds: number = IDEMPOTENCY_TTL_SECONDS,
  ): Promise<void> {
    const fullKey = this.buildIdempotencyKey(userId, key);
    const serialized = JSON.stringify(value);
    const safeTtl = Math.max(1, Math.trunc(ttlSeconds));
    const connected = await this.ensureConnected();
    if (connected) {
      try {
        await this.client.set(fullKey, serialized, 'EX', safeTtl);
        return;
      } catch (err) {
        this.logger.warn(
          `Failed writing idempotency key to Redis: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    this.setMemoryIdemCache(fullKey, serialized, safeTtl);
  }

  private acquireMemoryLock(key: string, ttlSeconds: number): boolean {
    const now = Date.now();
    const existingExpiry = this.memoryLocks.get(key);
    if (existingExpiry !== undefined && existingExpiry > now) {
      return false;
    }
    if (existingExpiry !== undefined) {
      this.memoryLocks.delete(key);
    }
    if (this.memoryLocks.size >= MAX_MEMORY_LOCKS) {
      for (const [k, exp] of this.memoryLocks.entries()) {
        if (exp <= now) this.memoryLocks.delete(k);
      }
      while (this.memoryLocks.size >= MAX_MEMORY_LOCKS) {
        const oldest = this.memoryLocks.keys().next().value;
        if (oldest === undefined) break;
        this.memoryLocks.delete(oldest);
      }
    }
    this.memoryLocks.set(key, now + ttlSeconds * 1000);
    return true;
  }

  private setMemoryIdemCache(
    key: string,
    payload: string,
    ttlSeconds: number,
  ): void {
    const now = Date.now();
    if (this.memoryIdemCache.size >= MAX_MEMORY_IDEM_CACHE) {
      for (const [k, entry] of this.memoryIdemCache.entries()) {
        if (entry.expiresAtMs <= now) this.memoryIdemCache.delete(k);
      }
      while (this.memoryIdemCache.size >= MAX_MEMORY_IDEM_CACHE) {
        const oldest = this.memoryIdemCache.keys().next().value;
        if (oldest === undefined) break;
        this.memoryIdemCache.delete(oldest);
      }
    }
    this.memoryIdemCache.set(key, {
      payload,
      expiresAtMs: now + ttlSeconds * 1000,
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.memoryLocks.clear();
    this.memoryIdemCache.clear();
    try {
      if (this.client.status !== 'end') {
        await this.client.quit();
      }
    } catch {
      this.client.disconnect();
    }
  }
}
