import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

const DEFAULT_REVOCATION_TTL_SEC = 960; // 16m > 15m access token TTL
const REDIS_RETRY_COOLDOWN_MS = 15_000;
const MAX_MEMORY_ENTRIES = 5_000;

@Injectable()
export class AuthRevocationService implements OnModuleDestroy {
  private readonly logger = new Logger(AuthRevocationService.name);
  private readonly client: Redis;
  private isReady = false;
  private lastFailAtMs = 0;
  private readonly memoryRevoked = new Map<string, number>();

  constructor() {
    const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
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
      this.lastFailAtMs = Date.now();
      this.logger.warn(`AuthRevocation Redis warning: ${err.message}`);
    });
  }

  private revocationKey(userId: string): string {
    return `revoked:user:${userId}`;
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.isReady || this.client.status === 'ready') {
      return true;
    }
    const now = Date.now();
    if (now - this.lastFailAtMs < REDIS_RETRY_COOLDOWN_MS) {
      return false;
    }
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      return this.isReady || (this.client.status as string) === 'ready';
    } catch {
      this.lastFailAtMs = Date.now();
      return false;
    }
  }

  private pruneMemoryStore(nowMs: number): void {
    for (const [uid, expiresAtMs] of this.memoryRevoked.entries()) {
      if (expiresAtMs <= nowMs) {
        this.memoryRevoked.delete(uid);
      }
    }
    while (this.memoryRevoked.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memoryRevoked.keys().next().value;
      if (oldestKey === undefined) break;
      this.memoryRevoked.delete(oldestKey);
    }
  }

  async revokeUser(
    userId: string,
    ttlSec = DEFAULT_REVOCATION_TTL_SEC,
  ): Promise<void> {
    if (!userId) return;
    const safeTtlSec = Math.max(60, Math.trunc(ttlSec));
    const nowMs = Date.now();
    if (this.memoryRevoked.size >= MAX_MEMORY_ENTRIES) {
      this.pruneMemoryStore(nowMs);
    }
    this.memoryRevoked.set(userId, nowMs + safeTtlSec * 1000);

    if (!(await this.ensureConnected())) return;
    try {
      await this.client.set(
        this.revocationKey(userId),
        '1',
        'EX',
        safeTtlSec,
      );
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed setting Redis user revocation for ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async clearRevocation(userId: string): Promise<void> {
    if (!userId) return;
    this.memoryRevoked.delete(userId);

    if (!(await this.ensureConnected())) return;
    try {
      await this.client.del(this.revocationKey(userId));
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed clearing Redis user revocation for ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async isUserRevoked(userId: string): Promise<boolean> {
    if (!userId) return false;
    const nowMs = Date.now();
    const memExpiry = this.memoryRevoked.get(userId);
    if (memExpiry !== undefined) {
      if (memExpiry > nowMs) {
        return true;
      }
      this.memoryRevoked.delete(userId);
    }

    if (!(await this.ensureConnected())) {
      return false;
    }

    try {
      const exists = await this.client.exists(this.revocationKey(userId));
      return exists === 1;
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed checking Redis user revocation for ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.memoryRevoked.clear();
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
