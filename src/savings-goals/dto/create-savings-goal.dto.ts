import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class CreateSavingsGoalDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  targetAmountMinor!: string;

  @IsOptional()
  @IsDateString()
  targetDate?: string | null;
}

export class UpdateSavingsGoalDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  targetAmountMinor?: string;

  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsDateString()
  targetDate?: string | null;
}

export class AddSavingsContributionDto {
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  amountMinor!: string;
}
