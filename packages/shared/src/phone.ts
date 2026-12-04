/**
 * Normalise a Nigerian mobile number to E.164 (+234XXXXXXXXXX).
 * Accepts 08012345678, 8012345678, 2348012345678, +234 801 234 5678.
 * Returns null if it is not a valid Nigerian mobile number.
 */
export function normaliseNigerianPhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  let national: string;
  if (/^234\d{10}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{10}$/.test(digits)) national = digits.slice(1);
  else if (/^\d{10}$/.test(digits)) national = digits;
  else return null;
  // Nigerian mobile numbers start 7, 8 or 9 after the trunk prefix.
  if (!/^[789][01]\d{8}$/.test(national)) return null;
  return `+234${national}`;
}
