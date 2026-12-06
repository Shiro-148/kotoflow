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
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ok } from '../common/api-response';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import {
  CreateCardDto,
  CreateDeckDto,
  DeleteDeckQueryDto,
  GetDueCardsQueryDto,
  ListCardsQueryDto,
  MoveCardsDto,
  ReviewCardDto,
  UpdateCardDto,
  UpdateDeckDto,
} from './dto/srs.dto';
import { SrsService } from './srs.service';

@ApiTags('SRS (FSRS-5)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('srs')
export class SrsController {
  constructor(private readonly srsService: SrsService) {}

  @Get('decks')
  @ApiOperation({ summary: 'List user SRS decks with card and due counts' })
  async listDecks(@CurrentUser('id') userId: string) {
    const decks = await this.srsService.listDecks(userId);
    return ok(decks);
  }

  @Post('decks')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:deck-create', byUser: true })
  @ApiOperation({ summary: 'Create a new custom SRS deck' })
  async createDeck(@CurrentUser('id') userId: string, @Body() dto: CreateDeckDto) {
    const deck = await this.srsService.createDeck(userId, dto);
    return ok(deck);
  }

  @Patch('decks/:id')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:deck-update', byUser: true })
  @ApiOperation({ summary: 'Rename an owned SRS deck or update its target retention' })
  async updateDeck(
    @CurrentUser('id') userId: string,
    @Param('id') deckId: string,
    @Body() dto: UpdateDeckDto,
  ) {
    const deck = await this.srsService.updateDeck(userId, deckId, dto);
    return ok(deck);
  }

  @Delete('decks/:id')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:deck-delete', byUser: true })
  @ApiOperation({
    summary: 'Delete a non-default SRS deck (mode=move transfers cards; mode=delete_cards removes cards)',
  })
  async deleteDeck(
    @CurrentUser('id') userId: string,
    @Param('id') deckId: string,
    @Query() query: DeleteDeckQueryDto,
  ) {
    const result = await this.srsService.deleteDeck(userId, deckId, query ?? {});
    return ok(result);
  }

  @Get('due')
  @ApiOperation({
    summary: 'Get prioritized due SRS cards queue with 4-rating FSRS-5 interval previews',
  })
  async getDue(
    @CurrentUser('id') userId: string,
    @Query() query: GetDueCardsQueryDto,
  ) {
    const result = await this.srsService.getDueQueue(userId, query);
    return ok(result);
  }

  @Post('cards')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:card-create', byUser: true })
  @ApiOperation({ summary: 'Add a new SRS card to explicit or smart auto-routed deck' })
  async createCard(@CurrentUser('id') userId: string, @Body() dto: CreateCardDto) {
    const card = await this.srsService.createCard(userId, dto);
    return ok(card);
  }

  @Post('cards/move')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:card-move', byUser: true })
  @ApiOperation({ summary: 'Bulk move owned SRS cards into another owned deck' })
  async moveCards(@CurrentUser('id') userId: string, @Body() dto: MoveCardsDto) {
    const result = await this.srsService.moveCards(userId, dto);
    return ok(result);
  }

  @Post('cards/:id/review')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 90, keyPrefix: 'srs:review', byUser: true })
  @ApiOperation({ summary: 'Submit FSRS-5 card review rating (1=Again, 2=Hard, 3=Good, 4=Easy)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional UUID to prevent duplicate review submissions within 5 minutes',
  })
  async reviewCard(
    @CurrentUser('id') userId: string,
    @Param('id') cardId: string,
    @Body() dto: ReviewCardDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.srsService.reviewCard(userId, cardId, dto, idempotencyKey);
    return ok(result);
  }

  @Get('cards')
  @ApiOperation({ summary: 'List, filter, and search user SRS cards' })
  async listCards(
    @CurrentUser('id') userId: string,
    @Query() query: ListCardsQueryDto,
  ) {
    const { cards, meta } = await this.srsService.listCards(userId, query);
    return ok(cards, meta);
  }

  @Patch('cards/:id')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:card-update', byUser: true })
  @ApiOperation({ summary: 'Edit SRS card content or toggle suspension' })
  async updateCard(
    @CurrentUser('id') userId: string,
    @Param('id') cardId: string,
    @Body() dto: UpdateCardDto,
  ) {
    const updated = await this.srsService.updateCard(userId, cardId, dto);
    return ok(updated);
  }

  @Delete('cards/:id')
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:card-delete', byUser: true })
  @ApiOperation({ summary: 'Delete an SRS card' })
  async deleteCard(@CurrentUser('id') userId: string, @Param('id') cardId: string) {
    const result = await this.srsService.deleteCard(userId, cardId);
    return ok(result);
  }

  @Post('cards/:id/reset-leech')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 30, keyPrefix: 'srs:reset-leech', byUser: true })
  @ApiOperation({
    summary: 'Reset a leech SRS card back to fresh New state (isLeech=false, lapses=0)',
  })
  async resetLeech(@CurrentUser('id') userId: string, @Param('id') cardId: string) {
    const updated = await this.srsService.resetLeech(userId, cardId);
    return ok(updated);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Get SRS statistics: state breakdown, True Retention Rate, leech count, and 7-day forecast',
  })
  async getStats(@CurrentUser('id') userId: string) {
    const stats = await this.srsService.getStats(userId);
    return ok(stats);
  }

  @Get('summary')
  @ApiOperation({
    summary: 'Alias for SRS statistics summary including leechCount',
  })
  async getSummary(@CurrentUser('id') userId: string) {
    const stats = await this.srsService.getStats(userId);
    return ok(stats);
  }
}
