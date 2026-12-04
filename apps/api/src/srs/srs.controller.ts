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
import {
  CreateCardDto,
  CreateDeckDto,
  GetDueCardsQueryDto,
  ListCardsQueryDto,
  ReviewCardDto,
  UpdateCardDto,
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
  @ApiOperation({ summary: 'Create a new SRS deck' })
  async createDeck(@CurrentUser('id') userId: string, @Body() dto: CreateDeckDto) {
    const deck = await this.srsService.createDeck(userId, dto);
    return ok(deck);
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
  @ApiOperation({ summary: 'Add a new SRS card to default or specified deck' })
  async createCard(@CurrentUser('id') userId: string, @Body() dto: CreateCardDto) {
    const card = await this.srsService.createCard(userId, dto);
    return ok(card);
  }

  @Post('cards/:id/review')
  @HttpCode(HttpStatus.OK)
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
  @ApiOperation({ summary: 'Delete an SRS card' })
  async deleteCard(@CurrentUser('id') userId: string, @Param('id') cardId: string) {
    const result = await this.srsService.deleteCard(userId, cardId);
    return ok(result);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Get SRS statistics: state breakdown, True Retention Rate, and 7-day forecast',
  })
  async getStats(@CurrentUser('id') userId: string) {
    const stats = await this.srsService.getStats(userId);
    return ok(stats);
  }
}
