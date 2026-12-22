export function formatMinorAmount(value: string, currency: string): string {
  const fractionDigits =
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const amount = BigInt(value);
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const factor = 10n ** BigInt(fractionDigits);
  const whole = absolute / factor;
  const fraction = (absolute % factor).toString().padStart(fractionDigits, '0');
  return `${currency} ${negative ? '-' : ''}${whole.toString()}${
    fractionDigits > 0 ? `.${fraction}` : ''
  }`;
}
