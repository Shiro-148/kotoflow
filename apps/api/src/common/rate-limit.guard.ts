import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import Redis from 'ioredis';
import type { AuthUser } from '../auth/auth.types';
import { ApiException } from './http-exception.filter';

export interface RateLimitOptions {
  /** Sliding/fixed counter window length in seconds */
  windowSec: number;
  /** Maximum requests allowed within windowSec */
  max: number;
  /** Namespace prefix for Redis/memory keys, e.g. 'auth:login' */
  keyPrefix: string;
  /** If true and request is authenticated, bucket by userId; otherwise by client IP */
  byUser?: boolean;
}

export const RATE_LIMIT_METADATA_KEY = 'kotoflow:rate_limit';

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, options);

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

const MAX_MEMORY_ENTRIES = 10_000;
const REDIS_RETRY_COOLDOWN_MS = 15_000;

@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly logger = new Logger(RateLimitGuard.name);
  private readonly redis: Redis;
  private isRedisReady = false;
  private lastRedisFailAtMs = 0;
  private readonly memoryStore = new Map<string, MemoryBucket>();

  constructor(private readonly reflector: Reflector) {
    const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
    this.redis = new Redis(redisUrl, {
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
      this.logger.warn(`RateLimit Redis warning (using memory fallback): ${err.message}`);
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
      RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!options || options.max <= 0 || options.windowSec <= 0) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: AuthUser }>();
    const res = http.getResponse<Response>();

    const identifier = this.resolveIdentifier(req, Boolean(options.byUser));
    const bucketKey = `rl:${options.keyPrefix}:${identifier}`;

    const { count, retryAfterSec } = await this.incrementCounter(
      bucketKey,
      options.windowSec,
    );

    const remaining = Math.max(0, options.max - count);
    const resetUnixSec = Math.ceil(Date.now() / 1000) + retryAfterSec;

    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetUnixSec));

    if (count > options.max) {
      res.setHeader('Retry-After', String(retryAfterSec));
      throw new ApiException(
        'RATE_LIMIT_EXCEEDED',
        'Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.',
        HttpStatus.TOO_MANY_REQUESTS,
        {
          limit: options.max,
          windowSec: options.windowSec,
          retryAfterSec,
        },
      );
    }

    return true;
  }

  private resolveIdentifier(
    req: Request & { user?: AuthUser },
    byUser: boolean,
  ): string {
    if (byUser && req.user?.id) {
      return `u:${req.user.id}`;
    }
    const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const normalizedIp = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
    return `ip:${normalizedIp.slice(0, 64)}`;
  }

  private async ensureRedisConnected(): Promise<boolean> {
    if (this.isRedisReady || this.redis.status === 'ready') {
      return true;
    }
    const now = Date.now();
    if (now - this.lastRedisFailAtMs < REDIS_RETRY_COOLDOWN_MS) {
      return false;
    }
    try {
      if (this.redis.status === 'wait') {
        await this.redis.connect();
      }
      return this.isRedisReady || (this.redis.status as string) === 'ready';
    } catch {
      this.lastRedisFailAtMs = Date.now();
      return false;
    }
  }

  private async incrementCounter(
    key: string,
    windowSec: number,
  ): Promise<{ count: number; retryAfterSec: number }> {
    const connected = await this.ensureRedisConnected();
    if (connected) {
      try {
        const count = await this.redis.incr(key);
        let ttl = await this.redis.ttl(key);
        if (count === 1 || ttl < 0) {
          await this.redis.expire(key, windowSec);
          ttl = windowSec;
        }
        return {
          count,
          retryAfterSec: Math.max(1, ttl),
        };
      } catch (err) {
        this.lastRedisFailAtMs = Date.now();
        this.logger.warn(
          `RateLimit Redis error (falling back to memory): ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return this.incrementMemory(key, windowSec);
  }

  private incrementMemory(
    key: string,
    windowSec: number,
  ): { count: number; retryAfterSec: number } {
    const now = Date.now();
    const existing = this.memoryStore.get(key);

    if (existing && existing.resetAtMs > now) {
      existing.count += 1;
      return {
        count: existing.count,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000)),
      };
    }

    if (existing) {
      this.memoryStore.delete(key);
    }

    if (this.memoryStore.size >= MAX_MEMORY_ENTRIES) {
      this.evictMemoryEntries(now);
    }

    const resetAtMs = now + windowSec * 1000;
    this.memoryStore.set(key, { count: 1, resetAtMs });
    return { count: 1, retryAfterSec: windowSec };
  }

  private evictMemoryEntries(now: number): void {
    for (const [k, entry] of this.memoryStore.entries()) {
      if (entry.resetAtMs <= now) {
        this.memoryStore.delete(k);
      }
    }
    // If still at capacity, evict oldest entries (Map preserves insertion order)
    while (this.memoryStore.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memoryStore.keys().next().value;
      if (oldestKey === undefined) break;
      this.memoryStore.delete(oldestKey);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.memoryStore.clear();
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
