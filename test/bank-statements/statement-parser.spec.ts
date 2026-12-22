import { TransactionType } from '../../src/generated/prisma/enums.js';
import { parseStatementText } from '../../src/bank-statements/statement-parser.js';

describe('parseStatementText', () => {
  it('extracts a clear transaction without creating an actual transaction', () => {
    const [row] = parseStatementText(
      'Date Description Debit Credit Balance\n2025-03-05 Grocery Market purchase 12.34',
      'USD',
    );

    expect(row).toMatchObject({
      occurredAt: new Date('2025-03-05T00:00:00.000Z'),
      description: 'Grocery Market purchase',
      amountMinor: '1234',
      type: TransactionType.EXPENSE,
      category: 'Groceries',
      validationErrors: [],
    });
  });

  it('keeps ambiguous numeric dates unresolved for user correction', () => {
    const rows = parseStatementText(
      '2025-03-05 Account payment 10.00\n05/03/2025 Electric bill 20.00',
      'USD',
    );
    const row = rows[1];

    expect(row?.occurredAt).toBeNull();
    expect(row?.validationErrors).toContain(
      'A clear transaction date could not be identified.',
    );
  });

  it('separates a labelled running balance from the transaction amount', () => {
    const [row] = parseStatementText(
      '2025-03-05 Grocery purchase 12.34 Balance 0.00',
      'USD',
    );

    expect(row).toMatchObject({
      amountMinor: '1234',
      balanceMinor: '0',
      type: TransactionType.EXPENSE,
    });
  });

  it('handles signed currency amounts and avoids rounding unsupported precision', () => {
    const [negative] = parseStatementText(
      '2025-03-05 Grocery purchase ($12.34)',
      'USD',
    );
    const [unsupportedPrecision] = parseStatementText(
      '2025-03-05 Payment 100.50',
      'JPY',
    );

    expect(negative).toMatchObject({
      amountMinor: '1234',
      type: TransactionType.EXPENSE,
    });

    expect(unsupportedPrecision?.amountMinor).toBeNull();
  });

  it('categorizes income descriptions as income rather than a transfer', () => {
    const [row] = parseStatementText(
      '2025-03-05 Payroll deposit 1200.00',
      'USD',
    );

    expect(row).toMatchObject({
      type: TransactionType.INCOME,
      category: 'Income',
    });
  });

  it('does not guess between debit and credit columns', () => {
    const [row] = parseStatementText(
      'Date Description Debit Credit\n2025-03-05 Online transaction 12.34',
      'USD',
    );

    expect(row?.type).toBeNull();
    expect(row?.validationErrors).toContain(
      'Choose whether this is income, an expense, or a transfer.',
    );
  });
});
