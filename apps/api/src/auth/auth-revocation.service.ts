import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import type { JwtPayload } from './auth.types';

const DEFAULT_REVOCATION_TTL_SEC = 960; // 16m > 15m access token TTL
const REDIS_RETRY_COOLDOWN_MS = 15_000;
const MAX_MEMORY_ENTRIES = 5_000;

interface MemoryRevokedBeforeEntry {
  beforeMs: number;
  expiresAtMs: number;
}

const MS_TIMESTAMP_THRESHOLD = 1_000_000_000_000;

function normalizeTimestampToMs(value: number): number {
  const truncated = Math.trunc(value);
  return truncated < MS_TIMESTAMP_THRESHOLD ? truncated * 1000 : truncated;
}

@Injectable()
export class AuthRevocationService implements OnModuleDestroy {
  private readonly logger = new Logger(AuthRevocationService.name);
  private readonly client: Redis;
  private isReady = false;
  private lastFailAtMs = 0;
  private readonly memoryRevoked = new Map<string, number>();
  private readonly memoryRevokedJtis = new Map<string, number>();
  private readonly memoryRevokedBefore = new Map<
    string,
    MemoryRevokedBeforeEntry
  >();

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

  private jtiRevocationKey(jti: string): string {
    return `revoked:jti:${jti}`;
  }

  private revokedBeforeKey(userId: string): string {
    return `revoked:before:${userId}`;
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

  private pruneExpiryMap(map: Map<string, number>, nowMs: number): void {
    for (const [key, expiresAtMs] of map.entries()) {
      if (expiresAtMs <= nowMs) {
        map.delete(key);
      }
    }
    while (map.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  private pruneBeforeMap(nowMs: number): void {
    for (const [uid, entry] of this.memoryRevokedBefore.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.memoryRevokedBefore.delete(uid);
      }
    }
    while (this.memoryRevokedBefore.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memoryRevokedBefore.keys().next().value;
      if (oldestKey === undefined) break;
      this.memoryRevokedBefore.delete(oldestKey);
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
      this.pruneExpiryMap(this.memoryRevoked, nowMs);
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

  async revokeJti(
    jti: string,
    ttlSec = DEFAULT_REVOCATION_TTL_SEC,
  ): Promise<void> {
    if (!jti) return;
    const safeTtlSec = Math.max(60, Math.trunc(ttlSec));
    const nowMs = Date.now();
    if (this.memoryRevokedJtis.size >= MAX_MEMORY_ENTRIES) {
      this.pruneExpiryMap(this.memoryRevokedJtis, nowMs);
    }
    this.memoryRevokedJtis.set(jti, nowMs + safeTtlSec * 1000);

    if (!(await this.ensureConnected())) return;
    try {
      await this.client.set(
        this.jtiRevocationKey(jti),
        '1',
        'EX',
        safeTtlSec,
      );
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed setting Redis JTI revocation: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async isJtiRevoked(jti: string | undefined): Promise<boolean> {
    if (!jti) return false;
    const nowMs = Date.now();
    const memExpiry = this.memoryRevokedJtis.get(jti);
    if (memExpiry !== undefined) {
      if (memExpiry > nowMs) {
        return true;
      }
      this.memoryRevokedJtis.delete(jti);
    }

    if (!(await this.ensureConnected())) {
      return false;
    }

    try {
      const exists = await this.client.exists(this.jtiRevocationKey(jti));
      return exists === 1;
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed checking Redis JTI revocation: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }

  async revokeUserTokensBefore(
    userId: string,
    beforeTimestamp: number,
    ttlSec = DEFAULT_REVOCATION_TTL_SEC,
  ): Promise<void> {
    if (!userId || !Number.isFinite(beforeTimestamp) || beforeTimestamp <= 0) {
      return;
    }
    const safeBeforeMs = normalizeTimestampToMs(beforeTimestamp);
    const safeTtlSec = Math.max(60, Math.trunc(ttlSec));
    const nowMs = Date.now();

    if (this.memoryRevokedBefore.size >= MAX_MEMORY_ENTRIES) {
      this.pruneBeforeMap(nowMs);
    }
    const existing = this.memoryRevokedBefore.get(userId);
    const effectiveBeforeMs =
      existing && existing.expiresAtMs > nowMs
        ? Math.max(existing.beforeMs, safeBeforeMs)
        : safeBeforeMs;
    this.memoryRevokedBefore.set(userId, {
      beforeMs: effectiveBeforeMs,
      expiresAtMs: nowMs + safeTtlSec * 1000,
    });

    if (!(await this.ensureConnected())) return;
    try {
      await this.client.set(
        this.revokedBeforeKey(userId),
        String(effectiveBeforeMs),
        'EX',
        safeTtlSec,
      );
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed setting Redis token cutoff revocation for ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async clearUserTokensBefore(userId: string): Promise<void> {
    if (!userId) return;
    this.memoryRevokedBefore.delete(userId);

    if (!(await this.ensureConnected())) return;
    try {
      await this.client.del(this.revokedBeforeKey(userId));
    } catch (err) {
      this.lastFailAtMs = Date.now();
      this.logger.warn(
        `Failed clearing Redis token cutoff revocation for ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async getUserTokensBeforeMs(userId: string): Promise<number | null> {
    if (!userId) return null;
    const nowMs = Date.now();
    let cutoffMs: number | null = null;

    const memEntry = this.memoryRevokedBefore.get(userId);
    if (memEntry !== undefined) {
      if (memEntry.expiresAtMs > nowMs) {
        cutoffMs = memEntry.beforeMs;
      } else {
        this.memoryRevokedBefore.delete(userId);
      }
    }

    if (await this.ensureConnected()) {
      try {
        const raw = await this.client.get(this.revokedBeforeKey(userId));
        if (raw !== null) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) {
            const redisBeforeMs = normalizeTimestampToMs(parsed);
            cutoffMs =
              cutoffMs !== null
                ? Math.max(cutoffMs, redisBeforeMs)
                : redisBeforeMs;
          }
        }
      } catch (err) {
        this.lastFailAtMs = Date.now();
        this.logger.warn(
          `Failed reading Redis token cutoff revocation for ${userId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return cutoffMs;
  }

  async isTokenIssuedBeforeRevocation(
    userId: string,
    iatSec: number | undefined,
    iatMs?: number | undefined,
  ): Promise<boolean> {
    if (!userId) return false;
    const beforeMs = await this.getUserTokensBeforeMs(userId);
    if (beforeMs === null) {
      return false;
    }

    const tokenIssuedMs =
      typeof iatMs === 'number' && Number.isFinite(iatMs)
        ? iatMs
        : typeof iatSec === 'number' && Number.isFinite(iatSec)
          ? iatSec * 1000
          : null;

    if (tokenIssuedMs === null) {
      return true;
    }
    return tokenIssuedMs <= beforeMs;
  }

  async isTokenPayloadRevoked(
    payload: Pick<JwtPayload, 'sub' | 'jti' | 'iat' | 'iatMs'>,
  ): Promise<boolean> {
    if (!payload?.sub) return true;
    const [userRevoked, jtiRevoked, issuedBeforeRevocation] = await Promise.all([
      this.isUserRevoked(payload.sub),
      this.isJtiRevoked(payload.jti),
      this.isTokenIssuedBeforeRevocation(payload.sub, payload.iat, payload.iatMs),
    ]);
    return userRevoked || jtiRevoked || issuedBeforeRevocation;
  }

  async onModuleDestroy(): Promise<void> {
    this.memoryRevoked.clear();
    this.memoryRevokedJtis.clear();
    this.memoryRevokedBefore.clear();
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
