/** Currencies a person can choose. */
export const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

/** How many decimals a currency has: 2 for EUR, 0 for JPY, 3 for KWD. */
const decimals = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** "12.5" EUR becomes 1250n. Undefined if the text is not an exact amount in this currency. It never rounds. */
export function toMinor(text: string, currency: string): bigint | undefined {
  const [, whole, fraction = ''] = text.match(/^(\d{1,12})(?:\.(\d+))?$/) ?? [];
  const places = decimals(currency);
  if (!whole || fraction.length > places) return undefined;
  return BigInt(whole + fraction.padEnd(places, '0'));
}

/** 1250n EUR becomes "12.50". */
export function fromMinor(minor: bigint, currency: string): string {
  if (minor < 0n) return `-${fromMinor(-minor, currency)}`;
  const places = decimals(currency);
  const digits = String(minor).padStart(places + 1, '0');
  return places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
}
