import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ok } from '../common/api-response';
import { RateLimit } from '../common/rate-limit.guard';
import { Roles, RolesGuard } from '../common/roles.guard';
import { AdminService } from './admin.service';
import {
  AdminListUsersQueryDto,
  UpdateExamPublishDto,
  UpdateUserStatusDto,
} from './dto/admin.dto';

@ApiTags('Admin CMS')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@RateLimit({ windowSec: 60, max: 40, keyPrefix: 'admin:api', byUser: true })
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get system-wide CMS KPIs and record counts (Admin only)' })
  async getOverview() {
    const data = await this.adminService.getOverview();
    return ok(data);
  }

  @Get('users')
  @ApiOperation({ summary: 'List paginated user accounts with safe fields only (Admin only)' })
  async listUsers(@Query() query: AdminListUsersQueryDto) {
    const result = await this.adminService.listUsers(query);
    return ok(result, {
      page: result.page,
      limit: result.limit,
      total: result.total,
    });
  }

  @Patch('users/:id/status')
  @ApiOperation({ summary: 'Activate or suspend a user account (forbids self-disable)' })
  async updateUserStatus(
    @CurrentUser('id') adminUserId: string,
    @Param('id') targetUserId: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    const updated = await this.adminService.updateUserStatus(
      adminUserId,
      targetUserId,
      dto.isActive,
    );
    return ok(updated);
  }

  @Get('exams')
  @ApiOperation({ summary: 'List all JLPT exams (published + unpublished) with counts' })
  async listExams() {
    const exams = await this.adminService.listExams();
    return ok(exams, { total: exams.length });
  }

  @Patch('exams/:id/publish')
  @ApiOperation({ summary: 'Toggle JLPT exam publish visibility' })
  async updateExamPublish(
    @Param('id') examId: string,
    @Body() dto: UpdateExamPublishDto,
  ) {
    const updated = await this.adminService.updateExamPublish(
      examId,
      dto.isPublished,
    );
    return ok(updated);
  }

  @Get('readings')
  @ApiOperation({ summary: 'List all reading articles for CMS management' })
  async listReadings() {
    const readings = await this.adminService.listReadings();
    return ok(readings, { total: readings.length });
  }

  @Delete('readings/:id')
  @ApiOperation({ summary: 'Delete a reading article cleanly' })
  async deleteReading(@Param('id') articleId: string) {
    const result = await this.adminService.deleteReading(articleId);
    return ok(result);
  }
}
