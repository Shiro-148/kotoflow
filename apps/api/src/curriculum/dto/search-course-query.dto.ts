import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const emptyStringToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

export class SearchCourseQueryDto {
  @ApiPropertyOptional({
    description: 'Từ khóa tìm kiếm (Kanji, Hiragana/Katakana, nghĩa tiếng Việt, mẫu ngữ pháp)',
    example: '握手',
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({
    enum: ['all', 'vocab', 'grammar'],
    default: 'all',
    description: 'Lọc loại mục: all | vocab | grammar',
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsIn(['all', 'vocab', 'grammar'])
  type?: 'all' | 'vocab' | 'grammar';

  @ApiPropertyOptional({
    description: 'Giới hạn tìm kiếm trong một Chương / Giáo trình cụ thể (UUID)',
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsUUID()
  unitId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
