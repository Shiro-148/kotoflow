import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CompleteLessonDto {
  @ApiPropertyOptional({
    description: 'Mảng chỉ số đáp án người học chọn theo thứ tự câu hỏi trong quizJson',
    example: [0, 2, 1],
    type: [Number],
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(10, { each: true })
  answers?: number[];

  @ApiPropertyOptional({
    description: 'Tự động tạo thẻ SRS cho các mục từ vựng/Kanji trong bài học (không tạo trùng)',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  addToSrs?: boolean;

  @ApiPropertyOptional({
    description: 'Danh sách ID mục cụ thể muốn thêm vào SRS (bỏ trống để thêm toàn bộ từ vựng & Kanji của bài)',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedItemIds?: string[];
}
