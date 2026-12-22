import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const AGE_RANGES = [
  'UNDER_18',
  '18_24',
  '25_34',
  '35_44',
  '45_54',
  '55_64',
  '65_PLUS',
  'PREFER_NOT_TO_SAY',
];
const EMPLOYMENT_STATUSES = [
  'EMPLOYED',
  'SELF_EMPLOYED',
  'UNEMPLOYED',
  'STUDENT',
  'RETIRED',
  'OTHER',
];
const INCOME_PERIODS = ['MONTHLY', 'ANNUAL'];
const PAY_FREQUENCIES = [
  'WEEKLY',
  'BIWEEKLY',
  'SEMI_MONTHLY',
  'MONTHLY',
  'IRREGULAR',
];
const FINANCIAL_GOALS = [
  'BUILD_SAVINGS',
  'REDUCE_SPENDING',
  'MANAGE_EXPENSES',
  'REDUCE_DEBT',
  'MAJOR_PURCHASE',
  'FINANCIAL_WELLNESS',
];
const FINANCIAL_CHALLENGES = [
  'DIFFICULTY_SAVING',
  'OVERSPENDING',
  'PAYCHECK_ALLOCATION',
  'MANAGING_EXPENSES',
  'NO_FINANCIAL_PLAN',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function nullifyBlankAmount(property: string): PropertyDecorator {
  return Transform(({ obj, value }) => {
    const rawValue = isRecord(obj) ? obj[property] : undefined;
    return typeof rawValue === 'string' && rawValue.trim() === ''
      ? null
      : value;
  });
}

export class UpdateFinancialProfileDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  name?: string | null;

  @IsOptional()
  @IsIn(AGE_RANGES)
  ageRange?: string | null;

  @IsOptional()
  @IsIn(EMPLOYMENT_STATUSES)
  employmentStatus?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  occupation?: string | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('incomeAmount')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  incomeAmount?: number | null;

  @IsOptional()
  @IsIn(INCOME_PERIODS)
  incomePeriod?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  primaryIncomeSource?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  additionalIncomeSources?: string[];

  @IsOptional()
  @IsIn(PAY_FREQUENCIES)
  payFrequency?: string | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('housingExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  housingExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('groceriesExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  groceriesExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('transportationExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  transportationExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('utilitiesExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  utilitiesExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('shoppingExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  shoppingExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('entertainmentExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  entertainmentExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('subscriptionsExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  subscriptionsExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('healthcareExpense')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  healthcareExpense?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('otherExpenses')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  otherExpenses?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('currentSavings')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  currentSavings?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('existingDebt')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  existingDebt?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('monthlyDebtRepayments')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  monthlyDebtRepayments?: number | null;

  @IsOptional()
  @Type(() => Number)
  @nullifyBlankAmount('otherCommitments')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999.99)
  otherCommitments?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn(FINANCIAL_GOALS, { each: true })
  financialGoals?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(FINANCIAL_CHALLENGES, { each: true })
  financialChallenges?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(7)
  onboardingStep?: number;

  @IsOptional()
  @IsBoolean()
  onboardingCompleted?: boolean;
}
