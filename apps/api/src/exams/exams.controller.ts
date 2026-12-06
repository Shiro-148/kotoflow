import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import {
  CreateExamNoteDto,
  ExportExamNotesSrsDto,
  ExportExamSrsDto,
  ListExamNotesQueryDto,
  ListExamsQueryDto,
  ListMyAttemptsQueryDto,
  SaveExamAnswersDto,
  StartExamDto,
  UpdateExamNoteDto,
} from './dto/exams.dto';
import { ExamsService } from './exams.service';

@ApiTags('JLPT Mock Exams')
@Controller('exams')
export class ExamsController {
  constructor(private readonly examsService: ExamsService) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'exams:list' })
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
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 3600, max: 15, keyPrefix: 'exams:start', byUser: true })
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
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 120, keyPrefix: 'exams:answers', byUser: true })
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
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 3600, max: 20, keyPrefix: 'exams:submit', byUser: true })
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
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 3600, max: 40, keyPrefix: 'exams:result', byUser: true })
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
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 20, keyPrefix: 'exams:export-srs', byUser: true })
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

  // ======================================================
  // Exam Word Notes & Batch FSRS-5 Deck Export
  // ======================================================

  @Get(':examId/notes')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Lấy danh sách Sổ từ vựng đã ghim của người dùng trong đề thi và bộ thẻ SRS liên kết',
  })
  async getExamNotes(
    @Param('examId') examId: string,
    @CurrentUser('id') userId: string,
    @Query() query: ListExamNotesQueryDto,
  ) {
    const data = await this.examsService.getExamNotes(examId, userId, query ?? {});
    return ok(data);
  }

  @Post(':examId/notes')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 25, keyPrefix: 'exams:notes-create', byUser: true })
  @ApiOperation({
    summary:
      'Ghim một từ/cụm từ vào Sổ từ của đề thi (tự động chống trùng; tắt autoEnrich trong chế độ Strict)',
  })
  async createExamNote(
    @Param('examId') examId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateExamNoteDto,
  ) {
    const data = await this.examsService.createExamNote(examId, userId, dto);
    return ok(data);
  }

  @Post(':examId/notes/enrich')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 10, keyPrefix: 'exams:notes-enrich', byUser: true })
  @ApiOperation({
    summary:
      'Tự động bổ sung lemma, cách đọc Hiragana và nghĩa từ điển hàng loạt cho các từ chưa được tra (ví dụ ghim trong Strict mode)',
  })
  async enrichExamNotes(
    @Param('examId') examId: string,
    @CurrentUser('id') userId: string,
  ) {
    const data = await this.examsService.enrichExamNotes(examId, userId);
    return ok(data);
  }

  @Post(':examId/notes/export-srs')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 20, keyPrefix: 'exams:notes-export-srs', byUser: true })
  @ApiOperation({
    summary:
      'Xuất hàng loạt Sổ từ của đề thi sang bộ thẻ Flashcard FSRS-5 riêng (idempotent, hỗ trợ sửa nhanh trước khi xuất)',
  })
  async exportExamNotesToSrs(
    @Param('examId') examId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: ExportExamNotesSrsDto,
  ) {
    const data = await this.examsService.exportExamNotesToSrs(
      examId,
      userId,
      dto ?? {},
    );
    return ok(data);
  }

  @Patch(':examId/notes/:noteId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'exams:notes-update', byUser: true })
  @ApiOperation({
    summary: 'Cập nhật nội dung một từ trong Sổ từ của đề thi',
  })
  async updateExamNote(
    @Param('examId') examId: string,
    @Param('noteId') noteId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateExamNoteDto,
  ) {
    const data = await this.examsService.updateExamNote(
      examId,
      noteId,
      userId,
      dto,
    );
    return ok(data);
  }

  @Delete(':examId/notes/:noteId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'exams:notes-delete', byUser: true })
  @ApiOperation({
    summary: 'Xóa một từ khỏi Sổ từ của đề thi',
  })
  async deleteExamNote(
    @Param('examId') examId: string,
    @Param('noteId') noteId: string,
    @CurrentUser('id') userId: string,
  ) {
    const data = await this.examsService.deleteExamNote(examId, noteId, userId);
    return ok(data);
  }
}
