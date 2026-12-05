import { Global, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitGuard } from './rate-limit.guard';

@Global()
@Module({
  providers: [PrismaService, RateLimitGuard],
  exports: [PrismaService, RateLimitGuard],
})
export class PrismaModule {}
