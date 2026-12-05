import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { ok } from '../common/api-response';
import {
  ExportExamSrsDto,
  ListExamsQueryDto,
  ListMyAttemptsQueryDto,
  SaveExamAnswersDto,
  StartExamDto,
} from './dto/exams.dto';
import { ExamsService } from './exams.service';

@ApiTags('JLPT Mock Exams')
@Controller('exams')
export class ExamsController {
  constructor(private readonly examsService: ExamsService) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary:
      'Danh sách đề thi thử JLPT (N5–N2) đã xuất bản kèm thông tin phần thi và lượt thi gần nhất của người dùng',
  })
  async listExams(
    @Query() query: ListExamsQueryDto,
    @CurrentUser('id') userId?: string,
  ) {
    const items = await this.examsService.listExams(query, userId);
    return ok(items, { total: items.length });
  }

  @Get('my-attempts')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Lịch sử các lượt thi thử JLPT gần đây của người dùng hiện tại',
  })
  async listMyAttempts(
    @CurrentUser('id') userId: string,
    @Query() query: ListMyAttemptsQueryDto,
  ) {
    const items = await this.examsService.listMyAttempts(userId, query);
    return ok(items, { total: items.length });
  }

  @Post(':id/start')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Bắt đầu hoặc tiếp tục lượt thi thử JLPT (strict/practice); ẩn tuyệt đối đáp án đúng, giải thích và script nghe',
  })
  async startExam(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @Body() dto: StartExamDto,
  ) {
    const data = await this.examsService.startExam(id, userId, dto ?? {});
    return ok(data);
  }

  @Put('attempts/:id/answers')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Tự động lưu nháp hàng loạt đáp án và số lần nghe audio của lượt thi',
  })
  async saveAnswers(
    @Param('id') attemptId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: SaveExamAnswersDto,
  ) {
    const data = await this.examsService.saveAnswers(attemptId, userId, dto);
    return ok(data);
  }

  @Post('attempts/:id/submit')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Khóa chống nộp bài trùng lặp (idempotent)',
  })
  @ApiOperation({
    summary:
      'Nộp bài thi thử, chấm 3 phần theo chuẩn JLPT 180đ + điểm liệt 19/60, cộng XP & Streak',
  })
  async submitAttempt(
    @Param('id') attemptId: string,
    @CurrentUser('id') userId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const data = await this.examsService.submitAttempt(
      attemptId,
      userId,
      idempotencyKey,
    );
    return ok(data);
  }

  @Get('attempts/:id/result')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Xem báo cáo chẩn đoán chi tiết, điểm liệt từng phần, đáp án đúng, giải thích tiếng Việt và script nghe',
  })
  async getAttemptResult(
    @Param('id') attemptId: string,
    @CurrentUser('id') userId: string,
  ) {
    const data = await this.examsService.getAttemptResult(attemptId, userId);
    return ok(data);
  }

  @Post('attempts/:id/export-srs')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Đẩy các câu làm sai trong bài thi vào bộ thẻ FSRS mặc định (tự động bỏ qua thẻ đã tồn tại)',
  })
  async exportMissedToSrs(
    @Param('id') attemptId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: ExportExamSrsDto,
  ) {
    const data = await this.examsService.exportMissedToSrs(
      attemptId,
      userId,
      dto ?? {},
    );
    return ok(data);
  }
}
