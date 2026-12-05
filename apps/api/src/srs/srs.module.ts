import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GamificationModule } from '../gamification/gamification.module';
import { FsrsEngine } from './fsrs.engine';
import { SrsController } from './srs.controller';
import { SrsRedisService } from './srs-redis.service';
import { SrsService } from './srs.service';

@Module({
  imports: [AuthModule, GamificationModule],
  controllers: [SrsController],
  providers: [FsrsEngine, SrsRedisService, SrsService],
  exports: [SrsService, FsrsEngine],
})
export class SrsModule {}
