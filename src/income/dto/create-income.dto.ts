import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { IncomeFrequency } from '../../generated/prisma/enums.js';

export class CreateIncomeDto {
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  amountMinor!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  source!: string;

  @IsEnum(IncomeFrequency)
  frequency!: IncomeFrequency;

  @IsDateString()
  receivedAt!: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? null : value,
  )
  @IsString()
  @MaxLength(5000)
  description?: string | null;
}

export class UpdateIncomeDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  amountMinor?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  source?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(IncomeFrequency)
  frequency?: IncomeFrequency;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString()
  receivedAt?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? null : value,
  )
  @IsString()
  @MaxLength(5000)
  description?: string | null;
}
