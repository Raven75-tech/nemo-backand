import { TransactionType } from '../generated/prisma/enums.js';

export interface ExtractedStatementRow {
  occurredAt: Date | null;
  description: string | null;
  amountMinor: string | null;
  type: TransactionType | null;
  category: string;
  balanceMinor: string | null;
  validationErrors: string[];
}

interface DateMatch {
  value: string;
}

interface AmountMatch {
  value: string;
  index: number;
  end: number;
  isNegative: boolean;
  isPositive: boolean;
}

const DATE_PATTERNS = [
  /(?<!\d)(\d{4}[/-]\d{1,2}[/-]\d{1,2})(?!\d)/,
  /(?<!\d)(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})(?!\d)/,
  /\b([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})\b/,
  /\b(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b/,
];

const AMOUNT_PATTERN =
  /(?<![\w#])(?:[$€£]\s*)?[-+(]?\s*(?:[$€£]\s*)?\d(?:[\d.,']*\d)?\s*[)-]?(?![\w])/g;

const MONTHS = new Map(
  [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
  ].map((month, index) => [month.slice(0, 3), index + 1]),
);

export function parseStatementText(
  text: string,
  currency: string,
): ExtractedStatementRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const header = lines.slice(0, 40).join(' ').toLowerCase();
  const hasDebitColumn = /\bdebit\b|\bwithdrawals?\b/.test(header);
  const hasCreditColumn = /\bcredit\b|\bdeposits?\b/.test(header);

  return lines.flatMap((line) => {
    const dateMatch = findDate(line);
    if (!dateMatch) {
      return [];
    }

    const lineWithoutDate = line.replace(dateMatch.value, ' ');
    const balanceMatch = findLabeledBalance(lineWithoutDate);
    const matches = findAmounts(lineWithoutDate).filter(
      (match) =>
        !balanceMatch ||
        match.index < balanceMatch.index ||
        match.end > balanceMatch.end,
    );
    const amount =
      matches.length === 1 ? parseMinor(matches[0].value, currency) : null;
    const date = parseDate(dateMatch.value);
    const description = lineWithoutDate
      .replace(AMOUNT_PATTERN, ' ')
      .replace(
        /\b(?:debit|credit|withdrawal|deposit|balance|available)\b/gi,
        ' ',
      )
      .replace(/[|:;]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 5000);
    const type = inferType(
      description,
      matches.length === 1 ? matches[0].isNegative : false,
      matches.length === 1 ? matches[0].isPositive : false,
      matches.length === 1,
      hasDebitColumn,
      hasCreditColumn,
    );
    const validationErrors: string[] = [];

    if (!date) {
      validationErrors.push(
        'A clear transaction date could not be identified.',
      );
    }
    if (amount === null) {
      validationErrors.push(
        matches.length > 1
          ? 'Choose the transaction amount from the values on this row.'
          : 'Enter the transaction amount.',
      );
    }
    if (!type) {
      validationErrors.push(
        'Choose whether this is income, an expense, or a transfer.',
      );
    }

    return [
      {
        occurredAt: date,
        description: description || null,
        amountMinor: amount,
        type,
        category: categorize(description, type),
        balanceMinor: balanceMatch
          ? parseMinor(balanceMatch.value, currency, true)
          : null,
        validationErrors,
      },
    ];
  });
}

function findDate(line: string): DateMatch | null {
  for (const pattern of DATE_PATTERNS) {
    const match = pattern.exec(line);
    if (match?.[1] !== undefined && match.index !== undefined) {
      return { value: match[1] };
    }
  }
  return null;
}

function parseDate(value: string): Date | null {
  const iso = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(value);
  if (iso) {
    return makeUtcDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const numeric = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(value);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    if (first <= 12 && second <= 12) {
      return null;
    }
    const month = first > 12 ? second : first;
    const day = first > 12 ? first : second;
    return makeUtcDate(expandYear(Number(numeric[3])), month, day);
  }

  const named =
    /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(value) ??
    /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(value);
  if (named) {
    const monthToken = /^\d/.test(named[1]) ? named[2] : named[1];
    const dayToken = /^\d/.test(named[1]) ? named[1] : named[2];
    const month = MONTHS.get(monthToken.slice(0, 3).toLowerCase());
    return month
      ? makeUtcDate(Number(named[3]), month, Number(dayToken))
      : null;
  }

  return null;
}

function makeUtcDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date
    : null;
}

function expandYear(year: number): number {
  if (year >= 100) {
    return year;
  }
  return year <= 69 ? 2000 + year : 1900 + year;
}

function findAmounts(line: string): AmountMatch[] {
  const matches: AmountMatch[] = [];
  for (const match of line.matchAll(AMOUNT_PATTERN)) {
    if (match[0] === undefined || match.index === undefined) {
      continue;
    }
    const end = match.index + match[0].length;
    matches.push({
      value: match[0].trim(),
      index: match.index,
      end,
      isNegative:
        match[0].includes('-') ||
        (match[0].includes('(') && match[0].includes(')')),
      isPositive: match[0].includes('+'),
    });
  }
  return matches;
}

function findLabeledBalance(
  line: string,
): (AmountMatch & { value: string }) | null {
  const match =
    /\b(?:available\s+)?balance\b\s*[:=]?\s*([($€£-]*\s*\d[\d.,']*\s*[)-]?)/i.exec(
      line,
    );
  if (!match?.[1] || match.index === undefined) {
    return null;
  }
  const valueIndex = line.indexOf(match[1], match.index);
  return {
    value: match[1].trim(),
    index: valueIndex,
    end: valueIndex + match[1].length,
    isNegative: match[1].includes('-') || match[1].includes('('),
    isPositive: match[1].includes('+'),
  };
}

function parseMinor(
  value: string,
  currency: string,
  preserveSign = false,
): string | null {
  const fractionDigits = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).resolvedOptions().maximumFractionDigits;
  if (fractionDigits === undefined) {
    return null;
  }
  const negative = value.includes('-') || value.includes('(');
  let number = value.replace(/[$€£\s()+-]/g, '').replace(/'/g, '');
  const lastDot = number.lastIndexOf('.');
  const lastComma = number.lastIndexOf(',');
  let decimalSeparator: string | null = null;

  if (lastDot >= 0 && lastComma >= 0) {
    decimalSeparator = lastDot > lastComma ? '.' : ',';
  } else {
    const separator = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
    if (separator) {
      const positions = [...number.matchAll(new RegExp(`\\${separator}`, 'g'))]
        .map((match) => match.index ?? -1)
        .filter((index) => index >= 0);
      const lastSeparatorIndex = positions[positions.length - 1];
      const trailingFraction = number.slice(lastSeparatorIndex + 1);
      const isGroupedInteger = new RegExp(
        `^\\d{1,3}(?:\\${separator}\\d{3})+$`,
      ).test(number);
      if (
        !isGroupedInteger &&
        ((trailingFraction.length > 0 &&
          trailingFraction.length <= fractionDigits) ||
          (fractionDigits === 0 && /^0+$/.test(trailingFraction)))
      ) {
        decimalSeparator = separator;
      }
    }
  }

  let whole = number;
  let fraction = '';
  if (decimalSeparator) {
    const separatorIndex = number.lastIndexOf(decimalSeparator);
    whole = number.slice(0, separatorIndex);
    fraction = number.slice(separatorIndex + 1);
    if (fraction.length > fractionDigits) {
      if (fractionDigits === 0 && /^0+$/.test(fraction)) {
        fraction = '';
      } else {
        return null;
      }
    }
    const otherSeparator = decimalSeparator === '.' ? ',' : '.';
    whole = whole.replace(new RegExp(`\\${otherSeparator}`, 'g'), '');
  }

  if (
    !decimalSeparator &&
    /[.,]/.test(number) &&
    !/^\d{1,3}(?:[.,]\d{3})+$/.test(number)
  ) {
    return null;
  }
  whole = whole.replace(/[.,]/g, '');
  if (!/^\d+$/.test(whole) || (fraction && !/^\d+$/.test(fraction))) {
    return null;
  }

  const minor =
    BigInt(whole) * 10n ** BigInt(fractionDigits) +
    BigInt(
      (fraction + '0'.repeat(fractionDigits)).slice(0, fractionDigits) || '0',
    );
  if (
    minor < 0n ||
    (minor === 0n && !preserveSign) ||
    minor.toString().length > 15
  ) {
    return null;
  }
  return (negative && preserveSign ? -minor : minor).toString();
}

function inferType(
  description: string,
  isNegative: boolean,
  isPositive: boolean,
  hasAmount: boolean,
  hasDebitColumn: boolean,
  hasCreditColumn: boolean,
): TransactionType | null {
  if (hasAmount && isNegative) {
    return TransactionType.EXPENSE;
  }
  if (hasAmount && isPositive) {
    return TransactionType.INCOME;
  }
  if (/\btransfer(?:\s+(?:in|from|out|to))?\b/i.test(description)) {
    if (/\btransfer\s+(?:in|from)\b/i.test(description)) {
      return TransactionType.INCOME;
    }
    if (/\btransfer\s+(?:out|to)\b/i.test(description)) {
      return TransactionType.EXPENSE;
    }
    return TransactionType.TRANSFER;
  }
  if (
    /\b(?:refund|salary|payroll|deposit|interest earned|received)\b/i.test(
      description,
    )
  ) {
    return TransactionType.INCOME;
  }
  if (
    /\b(?:purchase|payment|withdrawal|fee|charge|spent|debit)\b/i.test(
      description,
    )
  ) {
    return TransactionType.EXPENSE;
  }
  if (hasDebitColumn !== hasCreditColumn) {
    return hasDebitColumn ? TransactionType.EXPENSE : TransactionType.INCOME;
  }
  return null;
}

function categorize(description: string, type: TransactionType | null): string {
  const categories: Array<[RegExp, string]> = [
    [/\b(?:rent|mortgage|property)\b/i, 'Housing'],
    [/\b(?:grocery|groceries|supermarket|market)\b/i, 'Groceries'],
    [
      /\b(?:fuel|gas station|transit|transport|uber|lyft|taxi)\b/i,
      'Transportation',
    ],
    [
      /\b(?:electric|electricity|water bill|utility|internet|mobile bill)\b/i,
      'Utilities',
    ],
    [/\b(?:shopping|retail|clothing|store)\b/i, 'Shopping'],
    [/\b(?:movie|cinema|concert|entertainment)\b/i, 'Entertainment'],
    [/\b(?:subscription|streaming|membership)\b/i, 'Subscriptions'],
    [/\b(?:pharmacy|medical|healthcare|clinic|hospital)\b/i, 'Healthcare'],
    [/\b(?:restaurant|cafe|coffee|food delivery)\b/i, 'Dining'],
    [/\btransfer\b/i, 'Transfer'],
  ];
  return (
    categories.find(([pattern]) => pattern.test(description))?.[1] ??
    (type === TransactionType.INCOME ? 'Income' : 'Other')
  );
}
