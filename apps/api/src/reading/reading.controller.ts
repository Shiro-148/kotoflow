import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { ok } from '../common/api-response';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import {
  AnalyzeTextDto,
  ListArticlesQueryDto,
  LogShadowingDto,
} from './dto/reading.dto';
import { ReadingService } from './reading.service';

@ApiTags('Reading & Shadowing')
@Controller('reading')
export class ReadingController {
  constructor(private readonly readingService: ReadingService) {}

  @Get('articles')
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 40, keyPrefix: 'reading:list' })
  @ApiOperation({
    summary:
      'Danh sách bài đọc & hội thoại Shadowing phân cấp N5–N2 kèm tiến độ người học',
  })
  async listArticles(
    @Query() query: ListArticlesQueryDto,
    @CurrentUser('id') userId?: string,
  ) {
    const result = await this.readingService.listArticles(query, userId);
    return ok(result.items, result.meta);
  }

  @Get('articles/:id')
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit({
    windowSec: 60,
    max: 60,
    keyPrefix: 'reading:article-detail',
    byUser: true,
  })
  @ApiOperation({
    summary:
      'Chi tiết bài đọc gồm tokens_json, sentences_json (start_ms/end_ms, tokens, meaning_vi), audioUrl & tiến độ',
  })
  async getArticle(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    const data = await this.readingService.getArticle(id, userId);
    return ok(data);
  }

  @Post('analyze')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 15, keyPrefix: 'reading:analyze', byUser: true })
  @ApiOperation({
    summary:
      'Phân tích đoạn văn tiếng Nhật tự dán (≤ 2.000 ký tự) qua SudachiPy & gán nhãn JLPT/từ điển',
  })
  async analyzeText(@Body() dto: AnalyzeTextDto) {
    const data = await this.readingService.analyzeText(dto);
    return ok(data);
  }

  @Post('articles/:id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'reading:complete', byUser: true })
  @ApiOperation({
    summary:
      'Đánh dấu hoàn thành bài đọc, cộng +25 XP, cập nhật Streak & Daily Quest',
  })
  async completeArticle(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    const data = await this.readingService.completeArticle(id, userId);
    return ok(data);
  }

  @Post('articles/:id/shadowing-log')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({
    windowSec: 60,
    max: 20,
    keyPrefix: 'reading:shadowing-log',
    byUser: true,
  })
  @ApiOperation({
    summary:
      'Ghi nhận phiên luyện Shadowing, cộng XP (tối đa 30 XP/phiên, 150 XP/ngày), cập nhật Streak & Daily Quest',
  })
  async logShadowing(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @Body() dto: LogShadowingDto,
  ) {
    const data = await this.readingService.logShadowing(id, userId, dto);
    return ok(data);
  }

  @Get('shadowing/stats')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Thống kê tổng phiên, thời lượng, số câu đã luyện Shadowing & lịch sử gần đây',
  })
  async getShadowingStats(@CurrentUser('id') userId: string) {
    const data = await this.readingService.getShadowingStats(userId);
    return ok(data);
  }
}
