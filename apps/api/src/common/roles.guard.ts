import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { ApiException } from './http-exception.filter';

export const ROLES_KEY = 'roles';

export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const userId = request.user?.id;

    if (!userId) {
      throw new ApiException(
        'AUTH_001',
        'Access Token không hợp lệ hoặc đã hết hạn',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Verify live account status and role against DB on privileged @Roles routes
    const liveUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isActive: true, role: true },
    });

    if (!liveUser || !liveUser.isActive) {
      throw new ApiException(
        'AUTH_001',
        'Access Token không hợp lệ hoặc đã hết hạn',
        HttpStatus.UNAUTHORIZED,
      );
    }

    request.user = {
      ...request.user!,
      role: liveUser.role,
    };

    if (!requiredRoles.includes(liveUser.role)) {
      throw new ApiException(
        'FORBIDDEN',
        'Bạn không có quyền truy cập chức năng này',
        HttpStatus.FORBIDDEN,
      );
    }

    return true;
  }
}
