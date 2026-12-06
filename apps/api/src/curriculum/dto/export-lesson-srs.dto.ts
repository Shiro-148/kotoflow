import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

const emptyStringToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

export type ExportLessonItemType = 'vocab' | 'kanji' | 'grammar';

export class ExportLessonSrsDto {
  @ApiPropertyOptional({
    description:
      'UUID bộ thẻ đích thuộc sở hữu của người học. Bỏ trống để tự động tìm/tạo bộ thẻ riêng cho bài học này.',
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsUUID()
  deckId?: string;

  @ApiPropertyOptional({
    description: 'Tên tùy chỉnh cho bộ thẻ riêng của bài học (tối đa 120 ký tự)',
    maxLength: 120,
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsString()
  @MaxLength(120)
  deckName?: string;

  @ApiPropertyOptional({
    description:
      'Các loại mục muốn xuất vào FSRS-5 (mặc định xuất tất cả vocab, kanji, grammar của bài)',
    enum: ['vocab', 'kanji', 'grammar'],
    isArray: true,
    maxItems: 3,
    example: ['vocab', 'kanji', 'grammar'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(['vocab', 'kanji', 'grammar'], { each: true })
  includeTypes?: ExportLessonItemType[];
}
