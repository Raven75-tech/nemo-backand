import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateFinancialProfileDto } from './update-financial-profile.dto.js';

describe('UpdateFinancialProfileDto', () => {
  it('keeps blank amounts empty instead of coercing them to zero', async () => {
    const dto = plainToInstance(
      UpdateFinancialProfileDto,
      { incomeAmount: '  ' },
      { enableImplicitConversion: true },
    );

    expect(dto.incomeAmount).toBeNull();
    expect(await validate(dto)).toEqual([]);
  });
});
