import { describe, expect, it } from 'vitest';
import { formatMobile, isValidMobile, splitNumber, toE164, unvalidatedNumber } from './phone';

describe('mobile numbers', () => {
  it('accepts mobiles and rejects landlines', () => {
    expect(isValidMobile('0412 345 678')).toBe(true);
    expect(isValidMobile('02 9876 5432')).toBe(false);
    expect(isValidMobile('+1 650 253 0000')).toBe(true); // FIXED_LINE_OR_MOBILE
    expect(toE164('0412 345 678')).toBe('+61412345678');
    expect(formatMobile('+61412345678')).toBe('0412 345 678');
    expect(formatMobile('+447911123456')).toBe('+44 7911 123456');
  });
});

describe('splitting a number for editing', () => {
  it('splits a valid number into its country and national number', () => {
    expect(splitNumber('+61412345678')).toEqual({ country: 'AU', national: '0412 345 678' });
  });

  it('gives back the digits of an unvalidated number exactly as typed, with its country', () => {
    expect(unvalidatedNumber('AU', '0412 34')).toBe('+61 0412 34');
    expect(splitNumber('+61 0412 34')).toEqual({ country: 'AU', national: '0412 34' });
    expect(splitNumber(unvalidatedNumber('CA', '416 55'), 'CA')).toEqual({ country: 'CA', national: '416 55' });
    expect(isValidMobile('+61 0412 34')).toBe(false);
  });

  it('starts empty in Australia', () => expect(splitNumber('')).toEqual({ country: 'AU', national: '' }));
});

