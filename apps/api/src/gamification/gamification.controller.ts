import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ok } from '../common/api-response';
import { HeatmapQueryDto, LeaderboardQueryDto } from './dto/gamification.dto';
import { GamificationService } from './gamification.service';

@ApiTags('Gamification')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('gamification')
export class GamificationController {
  constructor(private readonly gamificationService: GamificationService) {}

  @Get('leaderboard')
  @ApiOperation({
    summary: 'Get weekly XP leaderboard backed by Redis ZSET (no PII exposed)',
  })
  async getLeaderboard(
    @CurrentUser('id') userId: string,
    @Query() query: LeaderboardQueryDto,
  ) {
    const data = await this.gamificationService.getLeaderboard(
      userId,
      query.limit ?? 10,
    );
    return ok(data);
  }

  @Get('badges')
  @ApiOperation({
    summary: 'Evaluate live user achievements and return earned & locked badges',
  })
  async getBadges(@CurrentUser('id') userId: string) {
    const data = await this.gamificationService.getBadges(userId);
    return ok(data);
  }

  @Get('heatmap')
  @ApiOperation({
    summary: 'Get daily learning activity heatmap over the last 7..365 days',
  })
  async getHeatmap(
    @CurrentUser('id') userId: string,
    @Query() query: HeatmapQueryDto,
  ) {
    const data = await this.gamificationService.getHeatmap(
      userId,
      query.days ?? 180,
    );
    return ok(data);
  }
}
