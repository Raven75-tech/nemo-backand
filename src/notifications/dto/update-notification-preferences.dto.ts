import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsBoolean()
  notificationsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  monthlyBudgetReminders?: boolean;

  @IsOptional()
  @IsBoolean()
  savingsGoalReminders?: boolean;

  @IsOptional()
  @IsBoolean()
  spendingLimitAlerts?: boolean;

  @IsOptional()
  @IsBoolean()
  monthlyFinancialSummaries?: boolean;

  @IsOptional()
  @IsBoolean()
  pushEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$/)
  expoPushToken?: string | null;
}
