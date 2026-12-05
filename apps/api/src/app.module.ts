import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminModule } from './admin/admin.module';
import { AiModule } from './ai/ai.module';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './common/prisma.module';
import { CurriculumModule } from './curriculum/curriculum.module';
import { DictionaryModule } from './dictionary/dictionary.module';
import { ExamsModule } from './exams/exams.module';
import { GamificationModule } from './gamification/gamification.module';
import { HealthController } from './health/health.controller';
import { OverviewController } from './overview/overview.controller';
import { ReadingModule } from './reading/reading.module';
import { SrsModule } from './srs/srs.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    UsersModule,
    CurriculumModule,
    DictionaryModule,
    SrsModule,
    ReadingModule,
    ExamsModule,
    GamificationModule,
    AiModule,
    AdminModule,
  ],
  controllers: [HealthController, OverviewController],
})
export class AppModule {}
