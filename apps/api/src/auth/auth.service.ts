import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AssistantConfig } from '@kotoflow/shared-types';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeStoredAssistantConfig } from '../users/users.service';
import { AuthRevocationService } from './auth-revocation.service';
import { getJwtAccessSecret } from './auth-secrets';
import type { JwtPayload } from './auth.types';
import type { LoginDto, RegisterDto } from './dto/auth.dto';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_SECONDS = 15 * 60; // 15 minutes
const INVALID_CREDENTIALS_MESSAGE = 'Email hoặc mật khẩu không đúng';
// Valid cost-10 bcrypt hash used for constant-time comparison when account is absent
const DUMMY_BCRYPT_HASH =
  '$2b$10$ADsl24aUsa0ze1kP.6CXVeH53ahh9L15yqcajQElneLiyUPIqQ5gO';

export interface AuthUserSummary {
  id: string;
  email: string;
  role: string;
  displayName: string;
  avatarUrl: string | null;
  currentLevel: string;
  targetLevel: string;
  dailyNewCards: number;
  dailyXpGoal: number;
  furiganaMode: string;
  timezone: string;
  assistantConfig: AssistantConfig | null;
  totalXp: number;
  currentStreak: number;
  longestStreak: number;
  streakFreezeCount: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly authRevocation: AuthRevocationService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ApiException(
        'AUTH_002',
        'Email đã tồn tại trong hệ thống',
        HttpStatus.CONFLICT,
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const displayName = dto.displayName?.trim() || email.split('@')[0] || 'Học viên';
    const currentLevel = dto.currentLevel || 'N5';
    const targetLevel = dto.targetLevel || (currentLevel === 'N5' ? 'N4' : currentLevel);

    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            passwordHash,
            role: 'learner',
            profile: {
              create: {
                displayName,
                currentLevel,
                targetLevel,
                dailyNewCards: 15,
                dailyXpGoal: 50,
                furiganaMode: 'above_level',
                timezone: 'Asia/Ho_Chi_Minh',
              },
            },
            srsDecks: {
              create: {
                name: 'Bộ thẻ chính JLPT N5–N2',
                isDefault: true,
                requestRetention: 0.9,
              },
            },
          },
          include: { profile: true },
        });
        return created;
      });
    } catch (err) {
      const isUniqueViolation =
        (err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002') ||
        (typeof err === 'object' &&
          err !== null &&
          (err as { code?: unknown }).code === 'P2002');
      if (isUniqueViolation) {
        throw new ApiException(
          'AUTH_002',
          'Email đã tồn tại trong hệ thống',
          HttpStatus.CONFLICT,
        );
      }
      throw err;
    }

    const tokens = await this.issueTokenPair(user.id, user.email, user.role);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: this.formatUser(user),
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { profile: true },
    });

    if (!user || !user.passwordHash) {
      await bcrypt.compare(dto.password, DUMMY_BCRYPT_HASH);
      throw new ApiException(
        'AUTH_001',
        INVALID_CREDENTIALS_MESSAGE,
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!user.isActive) {
      await bcrypt.compare(dto.password, user.passwordHash);
      throw new ApiException(
        'AUTH_001',
        INVALID_CREDENTIALS_MESSAGE,
        HttpStatus.UNAUTHORIZED,
      );
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      await bcrypt.compare(dto.password, DUMMY_BCRYPT_HASH);
      throw new ApiException(
        'AUTH_004',
        'Tài khoản tạm khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau 15 phút.',
        HttpStatus.LOCKED,
      );
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      const updatedRows = await this.prisma.$queryRaw<
        Array<{ locked_until: Date | null }>
      >`
        UPDATE users
        SET
          failed_login_attempts = CASE
            WHEN locked_until IS NOT NULL AND locked_until > NOW() THEN failed_login_attempts
            WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1 ELSE failed_login_attempts + 1 END) >= ${MAX_FAILED_ATTEMPTS}::int THEN 0
            ELSE (CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1 ELSE failed_login_attempts + 1 END)
          END,
          locked_until = CASE
            WHEN locked_until IS NOT NULL AND locked_until > NOW() THEN locked_until
            WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1 ELSE failed_login_attempts + 1 END) >= ${MAX_FAILED_ATTEMPTS}::int
              THEN NOW() + (${LOCK_DURATION_SECONDS}::int * INTERVAL '1 second')
            ELSE NULL
          END,
          updated_at = NOW()
        WHERE id = ${user.id}::uuid
        RETURNING locked_until
      `;

      const updatedLockedUntil = updatedRows[0]?.locked_until ?? null;
      if (updatedLockedUntil && updatedLockedUntil > new Date()) {
        throw new ApiException(
          'AUTH_004',
          'Tài khoản tạm khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau 15 phút.',
          HttpStatus.LOCKED,
        );
      }

      throw new ApiException(
        'AUTH_001',
        INVALID_CREDENTIALS_MESSAGE,
        HttpStatus.UNAUTHORIZED,
      );
    }

    const clearedCount = await this.prisma.$executeRaw`
      UPDATE users
      SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
      WHERE id = ${user.id}::uuid
        AND is_active = true
        AND (locked_until IS NULL OR locked_until <= NOW())
    `;

    if (clearedCount === 0) {
      const rechecked = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { isActive: true, lockedUntil: true },
      });
      if (rechecked?.isActive && rechecked.lockedUntil && rechecked.lockedUntil > new Date()) {
        throw new ApiException(
          'AUTH_004',
          'Tài khoản tạm khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau 15 phút.',
          HttpStatus.LOCKED,
        );
      }
      throw new ApiException(
        'AUTH_001',
        INVALID_CREDENTIALS_MESSAGE,
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Ensure profile & default deck exist (defensive for seeded accounts)
    if (!user.profile) {
      await this.prisma.userProfile.create({
        data: {
          userId: user.id,
          displayName: user.email.split('@')[0],
        },
      });
    }

    const tokens = await this.issueTokenPair(user.id, user.email, user.role);
    const refreshedUser = user.profile
      ? user
      : await this.prisma.user.findUniqueOrThrow({
          where: { id: user.id },
          include: { profile: true },
        });

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: this.formatUser(refreshedUser),
    };
  }

  async refresh(rawRefreshToken: string | undefined) {
    if (!rawRefreshToken) {
      throw new ApiException(
        'AUTH_001',
        'Refresh Token không tồn tại hoặc đã hết hạn',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const tokenHash = this.hashToken(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { profile: true },
        },
      },
    });

    if (!stored || !stored.user.isActive) {
      throw new ApiException(
        'AUTH_001',
        'Refresh Token không hợp lệ',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const now = new Date();

    // Reuse detection: token was already revoked -> revoke entire family & invalidate existing access tokens
    if (stored.revokedAt !== null) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.authRevocation.revokeUserTokensBefore(
        stored.userId,
        Date.now(),
      );
      throw new ApiException(
        'AUTH_001',
        'Phát hiện tái sử dụng Refresh Token. Toàn bộ phiên đã bị thu hồi.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (stored.expiresAt <= now) {
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: now },
      });
      throw new ApiException(
        'AUTH_001',
        'Refresh Token đã hết hạn',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const newRawRefreshToken = this.generateRawRefreshToken();
    const newTokenHash = this.hashToken(newRawRefreshToken);
    const newExpiresAt = new Date(now.getTime() + REFRESH_TTL_MS);

    // Atomic single-use claim prevents concurrent refresh replay race conditions
    const claimed = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (claim.count === 0) {
        await tx.refreshToken.updateMany({
          where: { familyId: stored.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        return false;
      }
      await tx.refreshToken.create({
        data: {
          userId: stored.userId,
          tokenHash: newTokenHash,
          familyId: stored.familyId,
          expiresAt: newExpiresAt,
        },
      });
      return true;
    });

    if (!claimed) {
      await this.authRevocation.revokeUserTokensBefore(
        stored.userId,
        Date.now(),
      );
      throw new ApiException(
        'AUTH_001',
        'Phát hiện tái sử dụng Refresh Token. Toàn bộ phiên đã bị thu hồi.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const accessToken = await this.signAccessToken({
      sub: stored.user.id,
      email: stored.user.email,
      role: stored.user.role,
    });

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      user: this.formatUser(stored.user),
    };
  }

  async logout(
    rawRefreshToken: string | undefined,
    rawAccessToken?: string | undefined,
  ) {
    if (rawAccessToken) {
      try {
        const payload = await this.jwtService.verifyAsync<JwtPayload>(
          rawAccessToken,
          {
            secret: getJwtAccessSecret(),
            algorithms: ['HS256'],
          },
        );
        if (payload?.jti) {
          const nowSec = Math.floor(Date.now() / 1000);
          const ttlSec =
            typeof payload.exp === 'number' && payload.exp > nowSec
              ? Math.max(60, payload.exp - nowSec + 60)
              : 960;
          await this.authRevocation.revokeJti(payload.jti, ttlSec);
        }
      } catch {
        // Ignore invalid/expired access token during logout
      }
    }

    if (!rawRefreshToken) {
      return { loggedOut: true };
    }

    const tokenHash = this.hashToken(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (stored) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return { loggedOut: true };
  }

  private async issueTokenPair(userId: string, email: string, role: string) {
    const accessToken = await this.signAccessToken({ sub: userId, email, role });
    const rawRefreshToken = this.generateRawRefreshToken();
    const tokenHash = this.hashToken(rawRefreshToken);
    const familyId = randomUUID();
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        familyId,
        expiresAt,
      },
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }

  private async signAccessToken(payload: JwtPayload): Promise<string> {
    const currentBeforeMs = await this.authRevocation.getUserTokensBeforeMs(
      payload.sub,
    );
    const nowMs = Date.now();
    const iatMs =
      currentBeforeMs !== null ? Math.max(nowMs, currentBeforeMs + 1) : nowMs;
    const tokenPayload: JwtPayload = {
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
      jti: payload.jti ?? randomUUID(),
      iatMs: payload.iatMs ?? iatMs,
    };
    return this.jwtService.signAsync(tokenPayload, {
      secret: getJwtAccessSecret(),
      expiresIn: '15m',
      algorithm: 'HS256',
    });
  }

  private generateRawRefreshToken(): string {
    return randomBytes(48).toString('hex');
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private formatUser(user: {
    id: string;
    email: string;
    role: string;
    profile: {
      displayName: string;
      avatarUrl: string | null;
      currentLevel: string;
      targetLevel: string;
      dailyNewCards: number;
      dailyXpGoal: number;
      furiganaMode: string;
      timezone: string;
      assistantConfig?: unknown;
      totalXp: number;
      currentStreak: number;
      longestStreak: number;
      streakFreezeCount: number;
    } | null;
  }): AuthUserSummary {
    const p = user.profile;
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      displayName: p?.displayName ?? user.email.split('@')[0],
      avatarUrl: p?.avatarUrl ?? null,
      currentLevel: p?.currentLevel ?? 'N5',
      targetLevel: p?.targetLevel ?? 'N4',
      dailyNewCards: p?.dailyNewCards ?? 15,
      dailyXpGoal: p?.dailyXpGoal ?? 50,
      furiganaMode: p?.furiganaMode ?? 'above_level',
      timezone: p?.timezone ?? 'Asia/Ho_Chi_Minh',
      assistantConfig: normalizeStoredAssistantConfig(p?.assistantConfig),
      totalXp: p?.totalXp ?? 0,
      currentStreak: p?.currentStreak ?? 0,
      longestStreak: p?.longestStreak ?? 0,
      streakFreezeCount: p?.streakFreezeCount ?? 1,
    };
  }
}
