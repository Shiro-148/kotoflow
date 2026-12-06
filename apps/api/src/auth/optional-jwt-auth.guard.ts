import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthRevocationService } from './auth-revocation.service';
import { getJwtAccessSecret } from './auth-secrets';
import type { AuthUser, JwtPayload } from './auth.types';

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly authRevocation: AuthRevocationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const authHeader = request.headers.authorization;
    if (!authHeader) return true;

    const [scheme, token] = authHeader.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return true;

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token.trim(), {
        secret: getJwtAccessSecret(),
        algorithms: ['HS256'],
      });
      if (
        payload?.sub &&
        !(await this.authRevocation.isTokenPayloadRevoked(payload))
      ) {
        request.user = {
          id: payload.sub,
          email: payload.email,
          role: payload.role,
        };
      }
    } catch {
      // Ignore invalid token on optional routes
    }
    return true;
  }
}
