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
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';

const REFRESH_COOKIE_NAME = 'kf_refresh_token';
const REFRESH_COOKIE_PATH = '/api/v1/auth';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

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
    const rawToken = this.readRefreshCookie(req);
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
    const rawToken = this.readRefreshCookie(req);
    const result = await this.authService.logout(rawToken);
    this.clearRefreshCookie(res);
    return ok(result);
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
