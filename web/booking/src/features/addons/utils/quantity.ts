/** The most of an add-on without a capacity a customer can request. */
export const MAX_QUANTITY = 99;

/** Only the digits the customer typed: the quantity field accepts nothing else. */
export const quantityDigits = (raw: string) => raw.replace(/\D/g, '');

/**
 * The quantity a typed value stands for (§11.2 Add-ons): an empty value or one below 1 is 1, and one above `max` (the remaining
 * capacity, or 99) is `max`. Used for the Booking price while the customer types, and applied to the field on blur.
 */
export function clampQuantity(raw: string, max: number): number {
  const n = Number.parseInt(quantityDigits(raw), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, Math.max(1, max));
}
