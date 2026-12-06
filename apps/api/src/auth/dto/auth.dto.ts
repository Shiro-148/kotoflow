import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2'] as const;

export class RegisterDto {
  @ApiProperty({ example: 'minhanh@example.com' })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'SecurePass123!', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8, { message: 'Mật khẩu phải có tối thiểu 8 ký tự' })
  @MaxLength(72, { message: 'Mật khẩu tối đa 72 ký tự' })
  password: string;

  @ApiPropertyOptional({ example: 'Minh Anh' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string;

  @ApiPropertyOptional({ enum: JLPT_LEVELS, default: 'N5' })
  @IsOptional()
  @IsIn(JLPT_LEVELS)
  currentLevel?: (typeof JLPT_LEVELS)[number];

  @ApiPropertyOptional({ enum: JLPT_LEVELS, default: 'N4' })
  @IsOptional()
  @IsIn(JLPT_LEVELS)
  targetLevel?: (typeof JLPT_LEVELS)[number];
}

export class LoginDto {
  @ApiProperty({ example: 'learner@kotoflow.local' })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Learner123!' })
  @IsString()
  @MinLength(1, { message: 'Vui lòng nhập mật khẩu' })
  @MaxLength(128)
  password: string;
}
