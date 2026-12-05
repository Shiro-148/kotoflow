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
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { ok } from '../common/api-response';
import { DictionaryService } from './dictionary.service';
import { EnrichTermDto } from './dto/dictionary.dto';

@ApiTags('Dictionary & Kanji')
@Controller()
export class DictionaryController {
  constructor(private readonly dictionaryService: DictionaryService) {}

  @Get('dictionary/search')
  @ApiOperation({
    summary: 'Tra cứu đa năng từ điển (Kanji, Kana, Romaji, nghĩa tiếng Việt/Anh)',
  })
  @ApiQuery({ name: 'q', required: false, example: 'taberu' })
  @ApiQuery({ name: 'level', required: false, example: 'N5' })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  async search(
    @Query('q') q?: string,
    @Query('level') level?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.dictionaryService.search({
      q,
      level,
      limit: limit ? Number(limit) : undefined,
    });
    return ok(result.items, {
      total: result.total,
      limit: result.limit,
    });
  }

  @Get('dictionary/lookup')
  @ApiOperation({
    summary: 'Tra cứu nhanh theo dạng nguyên thể (lemma) kèm danh sách Kanji thành phần',
  })
  @ApiQuery({ name: 'lemma', required: true, example: '食べる' })
  async lookup(@Query('lemma') lemma: string) {
    const data = await this.dictionaryService.lookup(lemma);
    return ok(data);
  }

  @Post('dictionary/enrich')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary:
      'Chuẩn hóa từ/cụm từ tiếng Nhật, phân tích lemma & Hiragana qua SudachiPy và tra cứu chính xác từ điển',
  })
  async enrich(@Body() dto: EnrichTermDto) {
    const data = await this.dictionaryService.enrichTerm(dto.text);
    return ok(data);
  }

  @Get('kanji/:character')
  @ApiOperation({
    summary: 'Chi tiết Hán tự (Hán Việt, âm On/Kun, bộ thủ, số nét, SVG KanjiVG & từ ghép ví dụ)',
  })
  async getKanji(@Param('character') character: string) {
    const data = await this.dictionaryService.getKanjiDetail(character);
    return ok(data);
  }
}
