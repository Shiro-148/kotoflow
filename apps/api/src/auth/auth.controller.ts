import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ok } from '../common/api-response';
import { ApiException } from '../common/http-exception.filter';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';

const REFRESH_COOKIE_NAME = 'kf_refresh_token';
const REFRESH_COOKIE_PATH = '/api/v1/auth';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  const origins = (raw || 'http://localhost:3000')
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => entry.length > 0 && entry !== '*');
  return new Set(origins.length > 0 ? origins : ['http://localhost:3000']);
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 5, keyPrefix: 'auth:register' })
  @ApiOperation({ summary: 'Đăng ký tài khoản mới + khởi tạo hồ sơ và bộ thẻ SRS mặc định' })
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    const result = await this.authService.register(dto);
    this.setRefreshCookie(res, result.refreshToken);
    return ok({
      accessToken: result.accessToken,
      user: result.user,
    });
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 15, keyPrefix: 'auth:login' })
  @ApiOperation({ summary: 'Đăng nhập, trả Access Token 15m & set HttpOnly Refresh Cookie' })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    const result = await this.authService.login(dto);
    this.setRefreshCookie(res, result.refreshToken);
    return ok({
      accessToken: result.accessToken,
      user: result.user,
    });
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'auth:refresh' })
  @ApiOperation({ summary: 'Xoay vòng Refresh Token (có phát hiện tái sử dụng)' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    const rawToken = this.readRefreshCookie(req);
    this.assertAllowedCsrfOrigin(req, Boolean(rawToken));
    const result = await this.authService.refresh(rawToken);
    this.setRefreshCookie(res, result.refreshToken);
    return ok({
      accessToken: result.accessToken,
      user: result.user,
    });
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'auth:logout' })
  @ApiOperation({ summary: 'Thu hồi chuỗi Refresh Token hiện tại và xóa cookie' })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    const rawToken = this.readRefreshCookie(req);
    this.assertAllowedCsrfOrigin(req, Boolean(rawToken));
    const rawAccessToken = this.extractBearerToken(req);
    const result = await this.authService.logout(rawToken, rawAccessToken);
    this.clearRefreshCookie(res);
    return ok(result);
  }

  private setNoStoreHeaders(res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Pragma', 'no-cache');
  }

  private assertAllowedCsrfOrigin(req: Request, hasRefreshCookie: boolean) {
    if (!hasRefreshCookie) {
      return;
    }

    const allowedOrigins = parseAllowedOrigins(process.env.CORS_ORIGIN);
    const rawOrigin =
      typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const rawReferer =
      typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
    const secFetchSite =
      typeof req.headers['sec-fetch-site'] === 'string'
        ? req.headers['sec-fetch-site'].trim().toLowerCase()
        : '';

    let candidateOrigin: string | null = null;
    if (rawOrigin) {
      candidateOrigin = rawOrigin.replace(/\/+$/, '');
    } else if (rawReferer) {
      try {
        candidateOrigin = new URL(rawReferer).origin.replace(/\/+$/, '');
      } catch {
        throw new ApiException(
          'CSRF_ORIGIN_FORBIDDEN',
          'Yêu cầu từ nguồn không hợp lệ',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    if (candidateOrigin !== null && !allowedOrigins.has(candidateOrigin)) {
      throw new ApiException(
        'CSRF_ORIGIN_FORBIDDEN',
        'Yêu cầu từ nguồn không hợp lệ',
        HttpStatus.FORBIDDEN,
      );
    }

    if (
      process.env.NODE_ENV === 'production' &&
      secFetchSite === 'cross-site'
    ) {
      throw new ApiException(
        'CSRF_ORIGIN_FORBIDDEN',
        'Yêu cầu cross-site không được phép',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private extractBearerToken(req: Request): string | undefined {
    const authHeader = req.headers.authorization;
    if (!authHeader) return undefined;
    const [scheme, token] = authHeader.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return undefined;
    return token.trim();
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    return cookies?.[REFRESH_COOKIE_NAME] || cookies?.refresh_token;
  }

  private setRefreshCookie(res: Response, token: string) {
    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: REFRESH_COOKIE_PATH,
      maxAge: REFRESH_COOKIE_MAX_AGE_MS,
    });
  }

  private clearRefreshCookie(res: Response) {
    const baseOpts = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: process.env.NODE_ENV === 'production',
    };
    res.clearCookie(REFRESH_COOKIE_NAME, { ...baseOpts, path: REFRESH_COOKIE_PATH });
    // Also clear legacy root-scoped cookie if present
    res.clearCookie(REFRESH_COOKIE_NAME, { ...baseOpts, path: '/' });
  }
}
