import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import { getJwtAccessSecret } from './auth-secrets';
import type { JwtPayload } from './auth.types';
import type { LoginDto, RegisterDto } from './dto/auth.dto';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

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

    const user = await this.prisma.$transaction(async (tx) => {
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
      throw new ApiException(
        'AUTH_001',
        'Email hoặc mật khẩu không chính xác',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!user.isActive) {
      throw new ApiException(
        'AUTH_001',
        'Tài khoản đã bị vô hiệu hóa',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new ApiException(
        'AUTH_004',
        'Tài khoản tạm khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau 15 phút.',
        HttpStatus.LOCKED,
        { lockedUntil: user.lockedUntil.toISOString() },
      );
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      const lockedUntil = shouldLock ? new Date(now.getTime() + LOCK_DURATION_MS) : null;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil,
        },
      });

      if (shouldLock) {
        throw new ApiException(
          'AUTH_004',
          'Tài khoản tạm khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau 15 phút.',
          HttpStatus.LOCKED,
          { lockedUntil: lockedUntil!.toISOString() },
        );
      }

      throw new ApiException(
        'AUTH_001',
        'Email hoặc mật khẩu không chính xác',
        HttpStatus.UNAUTHORIZED,
        { remainingAttempts: MAX_FAILED_ATTEMPTS - nextAttempts },
      );
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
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

    // Reuse detection: token was already revoked -> revoke entire family
    if (stored.revokedAt !== null) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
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

  async logout(rawRefreshToken: string | undefined) {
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
    return this.jwtService.signAsync(payload, {
      secret: getJwtAccessSecret(),
      expiresIn: '15m',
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
      totalXp: p?.totalXp ?? 0,
      currentStreak: p?.currentStreak ?? 0,
      longestStreak: p?.longestStreak ?? 0,
      streakFreezeCount: p?.streakFreezeCount ?? 1,
    };
  }
}
