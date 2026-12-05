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
import { CurriculumService } from './curriculum.service';
import { CompleteLessonDto } from './dto/complete-lesson.dto';
import { ExportLessonSrsDto } from './dto/export-lesson-srs.dto';
import { SearchCourseQueryDto } from './dto/search-course-query.dto';

@ApiTags('Curriculum')
@Controller()
export class CurriculumController {
  constructor(private readonly curriculumService: CurriculumService) {}

  @Get('courses')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Danh sách khóa học JLPT N5–N2 kèm số chương/bài và tiến độ' })
  async listCourses(@CurrentUser('id') userId?: string) {
    const data = await this.curriculumService.listCourses(userId);
    return ok(data);
  }

  @Get('courses/:code/tree')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Cây Chương -> Bài học của một khóa JLPT kèm tiến độ người học' })
  async getCourseTree(
    @Param('code') code: string,
    @CurrentUser('id') userId?: string,
  ) {
    const data = await this.curriculumService.getCourseTree(code, userId);
    return ok(data);
  }

  @Get('courses/:code/search')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Tìm kiếm nhanh từ vựng và ngữ pháp trong toàn bộ khóa học JLPT' })
  async searchCourse(
    @Param('code') code: string,
    @Query() query: SearchCourseQueryDto,
  ) {
    const data = await this.curriculumService.searchCourse(code, query);
    return ok(data);
  }

  @Get('lessons/:id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Nội dung chi tiết bài học (Từ vựng, Kanji, Ngữ pháp, Mini-quiz)' })
  async getLessonDetail(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    const data = await this.curriculumService.getLessonDetail(id, userId);
    return ok(data);
  }

  @Post('lessons/:id/export-srs')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Xuất 1-click toàn bộ Từ vựng / Kanji / Ngữ pháp của bài học vào bộ thẻ FSRS-5',
  })
  async exportLessonToSrs(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @Body() dto: ExportLessonSrsDto,
  ) {
    const data = await this.curriculumService.exportLessonToSrs(id, userId, dto);
    return ok(data);
  }

  @Post('lessons/:id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Nộp mini-quiz cuối bài, đánh dấu hoàn thành, cộng XP/Streak & thêm thẻ SRS' })
  async completeLesson(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CompleteLessonDto,
  ) {
    const data = await this.curriculumService.completeLesson(id, userId, dto);
    return ok(data);
  }
}
