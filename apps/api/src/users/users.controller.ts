import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ok } from '../common/api-response';
import { RateLimit } from '../common/rate-limit.guard';
import { UpdateUserSettingsDto } from './dto/update-settings.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Lấy thông tin hồ sơ, Streak, XP, số thẻ SRS đến hạn, quota AI & nhiệm vụ ngày' })
  async getMe(@CurrentUser('id') userId: string) {
    const data = await this.usersService.getMe(userId);
    return ok(data);
  }

  @Patch('me/settings')
  @RateLimit({ windowSec: 60, max: 20, keyPrefix: 'users:settings', byUser: true })
  @ApiOperation({ summary: 'Cập nhật mục tiêu JLPT, số thẻ mới/ngày, mục tiêu XP, Furigana & múi giờ' })
  async updateSettings(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateUserSettingsDto,
  ) {
    const data = await this.usersService.updateSettings(userId, dto);
    return ok(data);
  }
}
