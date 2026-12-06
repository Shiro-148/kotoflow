import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ok } from '../common/api-response';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { AiService } from './ai.service';
import {
  AssistantChatDto,
  CreateAiSessionDto,
  ExplainSentenceDto,
  GradeWritingDto,
  SendAiMessageDto,
} from './dto/ai.dto';

@ApiTags('AI Tutor')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get('scenarios')
  @ApiOperation({ summary: 'List curated and active DB JLPT N5-N2 AI Roleplay scenarios' })
  async listScenarios() {
    return ok(await this.aiService.listScenarios());
  }

  @Get('quota')
  @ApiOperation({
    summary: 'Get current user daily AI Tutor quota and active AI service mode',
  })
  async getQuota(@CurrentUser('id') userId: string) {
    const quota = await this.aiService.getQuota(userId);
    return ok(quota);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'List current user AI roleplay sessions (max 20)' })
  async listSessions(@CurrentUser('id') userId: string) {
    const sessions = await this.aiService.listSessions(userId);
    return ok(sessions);
  }

  @Post('sessions')
  @RateLimit({ windowSec: 60, max: 15, keyPrefix: 'ai:sessions', byUser: true })
  @ApiOperation({
    summary: 'Create a new AI roleplay session with initial assistant greeting',
  })
  async createSession(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateAiSessionDto,
  ) {
    const data = await this.aiService.createSession(userId, dto);
    return ok(data);
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'Get owned AI roleplay session and full message thread' })
  async getSession(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    const data = await this.aiService.getSession(userId, sessionId);
    return ok(data);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Delete an owned AI roleplay session' })
  async deleteSession(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    const data = await this.aiService.deleteSession(userId, sessionId);
    return ok(data);
  }

  @Post('sessions/:id/messages')
  @RateLimit({ windowSec: 60, max: 20, keyPrefix: 'ai:roleplay', byUser: true })
  @ApiOperation({
    summary:
      'Send a message in an AI roleplay session (SSE stream if Accept: text/event-stream, otherwise JSON)',
  })
  async sendMessage(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
    @Body() dto: SendAiMessageDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const acceptHeader = String(req.headers.accept ?? '');
    if (acceptHeader.includes('text/event-stream')) {
      await this.aiService.streamMessageSse(userId, sessionId, dto, req, res);
      return;
    }

    const result = await this.aiService.sendMessageJson(userId, sessionId, dto);
    res.status(HttpStatus.OK).json(ok(result));
  }

  @Post('writing/grade')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ windowSec: 60, max: 15, keyPrefix: 'ai:writing', byUser: true })
  @ApiOperation({
    summary: 'Grade and correct Japanese writing with 24h Redis cache (0 quota cost on cache hit)',
  })
  async gradeWriting(
    @CurrentUser('id') userId: string,
    @Body() dto: GradeWritingDto,
  ) {
    const result = await this.aiService.gradeWriting(userId, dto);
    return ok(result);
  }

  @Post('explain')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'ai:explain', byUser: true })
  @ApiOperation({
    summary: 'Explain Japanese sentence grammar & nuance with 7d Redis cache (0 quota cost on cache hit)',
  })
  async explainSentence(
    @CurrentUser('id') userId: string,
    @Body() dto: ExplainSentenceDto,
  ) {
    const result = await this.aiService.explainSentence(userId, dto);
    return ok(result);
  }

  @Post('assistant/chat')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'ai:assistant', byUser: true })
  @ApiOperation({
    summary: 'Chat with floating contextual AI Study Buddy (KotoBuddy)',
  })
  async assistantChat(
    @CurrentUser('id') userId: string,
    @Body() dto: AssistantChatDto,
  ) {
    const result = await this.aiService.assistantChat(userId, dto);
    return ok(result);
  }
}
