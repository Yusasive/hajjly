// Money is integer minor units (kobo) everywhere (TRD 4.1). The API sends
// amounts as strings to avoid BigInt precision loss in JavaScript (TRD 10.1).

export interface Money {
  amountMinor: string;
  currency: string;
}

export function toMoney(amountMinor: bigint, currency = 'NGN'): Money {
  return { amountMinor: amountMinor.toString(), currency };
}

/** Format minor units for display, e.g. "45000000" NGN -> "₦450,000.00". */
export function formatMoney(money: Money, locale = 'en-NG'): string {
  const minor = BigInt(money.amountMinor);
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const major = abs / 100n;
  const cents = (abs % 100n).toString().padStart(2, '0');
  const symbol = money.currency === 'NGN' ? '₦' : `${money.currency} `;
  const grouped = new Intl.NumberFormat(locale).format(major);
  return `${negative ? '-' : ''}${symbol}${grouped}.${cents}`;
}

/**
 * Parse a naira amount typed by a person ("450,000", "₦1,250.50") into kobo
 * as a digit string. Returns null if it is not a valid amount.
 */
export function parseNairaToMinor(input: string): string | null {
  const cleaned = input.replace(/[₦,\s]/g, '').replace(/^NGN/i, '');
  const m = cleaned.match(/^(\d{1,13})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const kobo = BigInt(m[1]!) * 100n + BigInt((m[2] ?? '0').padEnd(2, '0'));
  return kobo.toString();
}

/** Kobo digit string to a plain naira string for form inputs, e.g. "45000050" -> "450000.50". */
export function minorToNairaInput(minor: string): string {
  const v = BigInt(minor);
  const cents = v % 100n;
  return cents === 0n ? (v / 100n).toString() : `${v / 100n}.${cents.toString().padStart(2, '0')}`;
}
