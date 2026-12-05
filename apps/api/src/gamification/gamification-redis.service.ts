import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

const DEFAULT_ZSET_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days

@Injectable()
export class GamificationRedisService implements OnModuleDestroy {
  private readonly logger = new Logger(GamificationRedisService.name);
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

  async ensureConnected(): Promise<boolean> {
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

  async exists(key: string): Promise<boolean> {
    if (!(await this.ensureConnected())) return false;
    try {
      return (await this.client.exists(key)) === 1;
    } catch (err) {
      this.logger.warn(
        `Redis exists failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async zcard(key: string): Promise<number> {
    if (!(await this.ensureConnected())) return 0;
    try {
      return await this.client.zcard(key);
    } catch (err) {
      this.logger.warn(
        `Redis zcard failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    }
  }

  async replaceWeeklyZset(
    zsetKey: string,
    syncFlagKey: string,
    entries: Array<{ member: string; score: number }>,
    syncTtlSeconds = 60,
    zsetTtlSeconds = DEFAULT_ZSET_TTL_SECONDS,
  ): Promise<boolean> {
    if (!(await this.ensureConnected())) return false;
    try {
      const pipeline = this.client.multi();
      pipeline.del(zsetKey);
      if (entries.length > 0) {
        const zaddArgs: (string | number)[] = [];
        for (const entry of entries) {
          zaddArgs.push(entry.score, entry.member);
        }
        pipeline.zadd(zsetKey, ...zaddArgs);
        pipeline.expire(zsetKey, zsetTtlSeconds);
      }
      pipeline.set(syncFlagKey, '1', 'EX', syncTtlSeconds);
      await pipeline.exec();
      return true;
    } catch (err) {
      this.logger.warn(
        `Redis replaceWeeklyZset failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async zincrby(
    zsetKey: string,
    delta: number,
    member: string,
    zsetTtlSeconds = DEFAULT_ZSET_TTL_SECONDS,
  ): Promise<number | null> {
    if (!(await this.ensureConnected())) return null;
    try {
      const newScoreStr = await this.client.zincrby(zsetKey, delta, member);
      await this.client.expire(zsetKey, zsetTtlSeconds);
      return Number(newScoreStr);
    } catch (err) {
      this.logger.warn(
        `Redis zincrby failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async zrevrangeWithScores(
    zsetKey: string,
    start: number,
    stop: number,
  ): Promise<Array<{ member: string; score: number }> | null> {
    if (!(await this.ensureConnected())) return null;
    try {
      const raw = await this.client.zrevrange(zsetKey, start, stop, 'WITHSCORES');
      const result: Array<{ member: string; score: number }> = [];
      for (let i = 0; i < raw.length; i += 2) {
        const member = raw[i];
        const score = Number(raw[i + 1] ?? 0);
        if (member) {
          result.push({ member, score: Number.isFinite(score) ? score : 0 });
        }
      }
      return result;
    } catch (err) {
      this.logger.warn(
        `Redis zrevrangeWithScores failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async zrevrank(zsetKey: string, member: string): Promise<number | null> {
    if (!(await this.ensureConnected())) return null;
    try {
      const rank = await this.client.zrevrank(zsetKey, member);
      return rank === null ? null : rank;
    } catch (err) {
      this.logger.warn(
        `Redis zrevrank failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async zscore(zsetKey: string, member: string): Promise<number | null> {
    if (!(await this.ensureConnected())) return null;
    try {
      const scoreStr = await this.client.zscore(zsetKey, member);
      if (scoreStr === null) return null;
      const parsed = Number(scoreStr);
      return Number.isFinite(parsed) ? parsed : null;
    } catch (err) {
      this.logger.warn(
        `Redis zscore failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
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
