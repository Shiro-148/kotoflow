import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GamificationModule } from '../gamification/gamification.module';
import { AiController } from './ai.controller';
import { AiRedisService } from './ai-redis.service';
import { AiService } from './ai.service';

@Module({
  imports: [AuthModule, GamificationModule],
  controllers: [AiController],
  providers: [AiRedisService, AiService],
  exports: [AiService],
})
export class AiModule {}
