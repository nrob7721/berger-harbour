import { describe, expect, it } from 'vitest';
import { clampQuantity, quantityDigits } from './quantity';

describe('add-on quantity', () => {
  it('keeps only digits', () => expect(quantityDigits(' 1a2-')).toBe('12'));

  it('treats empty and below 1 as 1, and caps at the maximum', () => {
    expect(clampQuantity('', 6)).toBe(1);
    expect(clampQuantity('0', 6)).toBe(1);
    expect(clampQuantity('4', 6)).toBe(4);
    expect(clampQuantity('9', 6)).toBe(6);
    expect(clampQuantity('150', 99)).toBe(99);
  });
});
