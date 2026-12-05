import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GamificationController } from './gamification.controller';
import { GamificationRedisService } from './gamification-redis.service';
import { GamificationService } from './gamification.service';

@Module({
  imports: [AuthModule],
  controllers: [GamificationController],
  providers: [GamificationRedisService, GamificationService],
  exports: [GamificationService],
})
export class GamificationModule {}
