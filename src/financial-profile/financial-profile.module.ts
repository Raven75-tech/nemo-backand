import { Module } from '@nestjs/common';
import { FinancialProfileController } from './financial-profile.controller.js';
import { FinancialProfileService } from './financial-profile.service.js';

@Module({
  controllers: [FinancialProfileController],
  providers: [FinancialProfileService],
})
export class FinancialProfileModule {}
