import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import Redis from 'ioredis';
import { isIP } from 'node:net';
import { AuthRevocationService } from '../auth/auth-revocation.service';
import { getJwtAccessSecret } from '../auth/auth-secrets';
import type { AuthUser, JwtPayload } from '../auth/auth.types';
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
  /** If true (or automatically on OptionalJwtAuthGuard routes), enforce max against client IP as well */
  alsoByIp?: boolean;
}

export const RATE_LIMIT_METADATA_KEY = 'kotoflow:rate_limit';

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, options);

const RATE_LIMIT_APPLIED = Symbol('kotoflow:rate_limit_applied');

const DEFAULT_GLOBAL_RATE_LIMIT: RateLimitOptions = {
  windowSec: 60,
  max: 120,
  keyPrefix: 'global',
};

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

interface CounterResult {
  count: number;
  retryAfterSec: number;
}

const MAX_MEMORY_ENTRIES_PER_PREFIX = 2_000;
const MAX_GLOBAL_MEMORY_ENTRIES = 20_000;
const REDIS_RETRY_COOLDOWN_MS = 15_000;

const ATOMIC_INCR_EXPIRE_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  return {current, tonumber(ARGV[1])}
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

function parseIpv6Groups(address: string): number[] | null {
  let normalized = address.toLowerCase();
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.includes('.')) {
    const ipv4Tail = normalized.slice(lastColon + 1);
    if (isIP(ipv4Tail) !== 4) return null;
    const octets = ipv4Tail.split('.').map((part) => Number(part));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const parts = normalized.split('::');
  if (parts.length > 2) return null;

  const left = parts[0] ? parts[0].split(':').filter(Boolean) : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':').filter(Boolean) : [];

  let groupStrings: string[];
  if (parts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    groupStrings = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groupStrings = left;
  }

  const groups = groupStrings.map((seg) => Number.parseInt(seg, 16));
  if (
    groups.length !== 8 ||
    groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)
  ) {
    return null;
  }
  return groups;
}

/**
 * Normalizes a client IP address for rate-limit bucketing:
 * - Unwraps IPv4-mapped IPv6 (`::ffff:127.0.0.1` -> `127.0.0.1`)
 * - Normalizes IPv6 addresses to their canonical `/64` subnet prefix (`2001:0db8:abcd:0012::/64`)
 */
export function normalizeClientIp(rawIp: string | undefined): string {
  if (!rawIp) return 'unknown';
  let cleaned = rawIp.trim();
  if (!cleaned) return 'unknown';

  // Strip IPv6 brackets and optional zone identifier (%eth0)
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  const zoneIdx = cleaned.indexOf('%');
  if (zoneIdx !== -1) {
    cleaned = cleaned.slice(0, zoneIdx);
  }

  const version = isIP(cleaned);
  if (version === 4) {
    return cleaned;
  }

  if (version === 6) {
    const groups = parseIpv6Groups(cleaned);
    if (groups) {
      const isIpv4Mapped =
        groups[0] === 0 &&
        groups[1] === 0 &&
        groups[2] === 0 &&
        groups[3] === 0 &&
        groups[4] === 0 &&
        groups[5] === 0xffff;
      if (isIpv4Mapped) {
        return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
      }
      const prefix = groups
        .slice(0, 4)
        .map((g) => g.toString(16).padStart(4, '0'))
        .join(':');
      return `${prefix}::/64`;
    }
  }

  return cleaned.slice(0, 64);
}

type GuardedRequest = Request & {
  user?: AuthUser;
  [RATE_LIMIT_APPLIED]?: boolean;
};

@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly logger = new Logger(RateLimitGuard.name);
  private readonly redis: Redis;
  private isRedisReady = false;
  private lastRedisFailAtMs = 0;
  private readonly memoryStore = new Map<string, Map<string, MemoryBucket>>();
  private totalMemoryEntries = 0;

  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly jwtService?: JwtService,
    @Optional() private readonly authRevocation?: AuthRevocationService,
  ) {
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
    if (context.getType() !== 'http') {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<GuardedRequest>();
    const res = http.getResponse<Response>();

    // Ensure each HTTP request is checked exactly once even when registered both globally and per-route
    if (req[RATE_LIMIT_APPLIED]) {
      return true;
    }

    const pathname =
      (req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (
      req.method === 'OPTIONS' ||
      pathname === '/api/v1/health' ||
      pathname === '/health'
    ) {
      return true;
    }

    const metadataOptions = this.reflector.getAllAndOverride<
      RateLimitOptions | undefined
    >(RATE_LIMIT_METADATA_KEY, [context.getHandler(), context.getClass()]);

    // Explicitly disabled route metadata (max <= 0 or windowSec <= 0) skips rate limiting
    if (
      metadataOptions &&
      (metadataOptions.max <= 0 || metadataOptions.windowSec <= 0)
    ) {
      req[RATE_LIMIT_APPLIED] = true;
      return true;
    }

    const options = metadataOptions ?? DEFAULT_GLOBAL_RATE_LIMIT;
    req[RATE_LIMIT_APPLIED] = true;

    const normalizedIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);
    const usesOptionalJwt = this.hasOptionalJwtGuard(context);

    let userId: string | null = null;
    if (options.byUser) {
      userId = await this.resolveAuthenticatedUserId(req);
    }

    const identifiers: string[] = [];
    if (options.byUser && userId) {
      identifiers.push(`u:${userId}`);
      if (options.alsoByIp || usesOptionalJwt) {
        identifiers.push(`ip:${normalizedIp}`);
      }
    } else {
      identifiers.push(`ip:${normalizedIp}`);
    }

    const results = await Promise.all(
      identifiers.map((identifier) =>
        this.incrementCounter(options.keyPrefix, identifier, options.windowSec),
      ),
    );

    // Choose the strictest bucket (highest count; on tie, longest retryAfterSec)
    let strictest = results[0];
    for (let i = 1; i < results.length; i += 1) {
      const candidate = results[i];
      if (
        candidate.count > strictest.count ||
        (candidate.count === strictest.count &&
          candidate.retryAfterSec > strictest.retryAfterSec)
      ) {
        strictest = candidate;
      }
    }

    const remaining = Math.max(0, options.max - strictest.count);
    const resetUnixSec = Math.ceil(Date.now() / 1000) + strictest.retryAfterSec;

    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetUnixSec));

    if (strictest.count > options.max) {
      res.setHeader('Retry-After', String(strictest.retryAfterSec));
      throw new ApiException(
        'RATE_LIMIT_EXCEEDED',
        'Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.',
        HttpStatus.TOO_MANY_REQUESTS,
        {
          limit: options.max,
          windowSec: options.windowSec,
          retryAfterSec: strictest.retryAfterSec,
        },
      );
    }

    return true;
  }

  private hasOptionalJwtGuard(context: ExecutionContext): boolean {
    const classGuards: unknown[] =
      Reflect.getMetadata('__guards__', context.getClass()) ?? [];
    const handlerGuards: unknown[] =
      Reflect.getMetadata('__guards__', context.getHandler()) ?? [];
    const allGuards = [...classGuards, ...handlerGuards];
    return allGuards.some((guard) => {
      if (typeof guard === 'function') {
        return guard.name === 'OptionalJwtAuthGuard';
      }
      if (guard && typeof guard === 'object') {
        return (
          (guard as { constructor?: { name?: string } }).constructor?.name ===
          'OptionalJwtAuthGuard'
        );
      }
      return false;
    });
  }

  private async resolveAuthenticatedUserId(
    req: GuardedRequest,
  ): Promise<string | null> {
    if (req.user?.id) {
      return req.user.id;
    }

    if (!this.jwtService) {
      return null;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return null;
    }
    const [scheme, token] = authHeader.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      return null;
    }

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(
        token.trim(),
        {
          secret: getJwtAccessSecret(),
          algorithms: ['HS256'],
        },
      );
      if (!payload?.sub) {
        return null;
      }
      if (
        this.authRevocation &&
        (await this.authRevocation.isTokenPayloadRevoked(payload))
      ) {
        return null;
      }
      return payload.sub;
    } catch {
      return null;
    }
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
    keyPrefix: string,
    identifier: string,
    windowSec: number,
  ): Promise<CounterResult> {
    const redisKey = `rl:${keyPrefix}:${identifier}`;
    const connected = await this.ensureRedisConnected();
    if (connected) {
      try {
        const result = (await this.redis.eval(
          ATOMIC_INCR_EXPIRE_LUA,
          1,
          redisKey,
          String(windowSec),
        )) as [number | string, number | string];
        const rawCount = Number(result?.[0]);
        const count = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 1;
        const rawTtl = Number(result?.[1]);
        const ttl =
          Number.isFinite(rawTtl) && rawTtl >= 0 ? rawTtl : windowSec;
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

    return this.incrementMemory(keyPrefix, identifier, windowSec);
  }

  private isProtectedPrefix(keyPrefix: string): boolean {
    return keyPrefix.startsWith('auth:') || keyPrefix.startsWith('admin:');
  }

  private incrementMemory(
    keyPrefix: string,
    identifier: string,
    windowSec: number,
  ): CounterResult {
    const now = Date.now();
    let prefixMap = this.memoryStore.get(keyPrefix);
    if (!prefixMap) {
      prefixMap = new Map<string, MemoryBucket>();
      this.memoryStore.set(keyPrefix, prefixMap);
    }

    const existing = prefixMap.get(identifier);
    if (existing && existing.resetAtMs > now) {
      existing.count += 1;
      return {
        count: existing.count,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000)),
      };
    }

    if (existing) {
      prefixMap.delete(identifier);
      this.totalMemoryEntries = Math.max(0, this.totalMemoryEntries - 1);
    }

    if (prefixMap.size >= MAX_MEMORY_ENTRIES_PER_PREFIX) {
      this.evictPrefixEntries(prefixMap, now);
    }

    if (this.totalMemoryEntries >= MAX_GLOBAL_MEMORY_ENTRIES) {
      this.evictGlobalEntries(now, keyPrefix);
    }

    const resetAtMs = now + windowSec * 1000;
    prefixMap.set(identifier, { count: 1, resetAtMs });
    this.totalMemoryEntries += 1;
    return { count: 1, retryAfterSec: windowSec };
  }

  private evictPrefixEntries(
    prefixMap: Map<string, MemoryBucket>,
    now: number,
  ): void {
    for (const [k, entry] of prefixMap.entries()) {
      if (entry.resetAtMs <= now) {
        prefixMap.delete(k);
        this.totalMemoryEntries = Math.max(0, this.totalMemoryEntries - 1);
      }
    }
    while (prefixMap.size >= MAX_MEMORY_ENTRIES_PER_PREFIX) {
      const oldestKey = prefixMap.keys().next().value;
      if (oldestKey === undefined) break;
      prefixMap.delete(oldestKey);
      this.totalMemoryEntries = Math.max(0, this.totalMemoryEntries - 1);
    }
  }

  private evictGlobalEntries(now: number, currentPrefix: string): void {
    // 1. Prune all expired entries across all partitions first
    for (const [prefix, map] of this.memoryStore.entries()) {
      for (const [k, entry] of map.entries()) {
        if (entry.resetAtMs <= now) {
          map.delete(k);
          this.totalMemoryEntries = Math.max(0, this.totalMemoryEntries - 1);
        }
      }
      if (map.size === 0 && prefix !== currentPrefix) {
        this.memoryStore.delete(prefix);
      }
    }

    // 2. If still at global cap, evict oldest entries from largest non-protected partition
    //    so flooding public endpoints can NEVER evict auth:* or admin:* buckets.
    while (this.totalMemoryEntries >= MAX_GLOBAL_MEMORY_ENTRIES) {
      let victimPrefix: string | null = null;
      let victimSize = 0;

      for (const [prefix, map] of this.memoryStore.entries()) {
        if (this.isProtectedPrefix(prefix)) continue;
        if (map.size > victimSize) {
          victimSize = map.size;
          victimPrefix = prefix;
        }
      }

      if (!victimPrefix) {
        // Only protected prefixes exist (unlikely, bounded by per-prefix cap)
        break;
      }

      const victimMap = this.memoryStore.get(victimPrefix);
      if (!victimMap || victimMap.size === 0) break;
      const oldestKey = victimMap.keys().next().value;
      if (oldestKey === undefined) break;
      victimMap.delete(oldestKey);
      this.totalMemoryEntries = Math.max(0, this.totalMemoryEntries - 1);
      if (victimMap.size === 0 && victimPrefix !== currentPrefix) {
        this.memoryStore.delete(victimPrefix);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.memoryStore.clear();
    this.totalMemoryEntries = 0;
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
