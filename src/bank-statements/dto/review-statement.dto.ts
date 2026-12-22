import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { TransactionType } from '../../generated/prisma/enums.js';

export class ReviewStatementTransactionDto {
  @IsString()
  @Matches(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  )
  id!: string;

  @IsBoolean()
  isExcluded!: boolean;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  occurredAt?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? null : value,
  )
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  amountMinor?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsEnum(TransactionType)
  type?: TransactionType | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? null : value,
  )
  @IsString()
  @MaxLength(100)
  category?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^-?\d{1,15}$/)
  balanceMinor?: string | null;
}

export class ReviewStatementDto {
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ReviewStatementTransactionDto)
  transactions!: ReviewStatementTransactionDto[];
}
