import { act } from '@testing-library/react';
import { expect, test } from 'vitest';
import { renderWithSme } from './helpers';

const grouped = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

// Pins current display behaviour until the Money utilities replace it (ADR-006).
test.each([
  ['KES', `KES ${grouped(10000)}`],
  ['USD', '$77'],
  ['NGN', `₦${grouped(125000)}`],
  ['GHS', `GH₵${grouped(1200)}`],
  ['ZAR', `R ${grouped(1400)}`]
])('formats 10,000 stored units in %s', (currency, expected) => {
  const { sme } = renderWithSme();
  expect(sme().formatMoney(10000, currency)).toBe(expected);
});

test('uses the selected currency by default', () => {
  const { sme } = renderWithSme();
  act(() => sme().setCurrency('USD'));
  expect(sme().formatMoney(10000)).toBe('$77');
});

test('outstanding and pipeline totals come from the records', () => {
  const { sme } = renderWithSme();
  expect(sme().outstandingAmount).toBe(45000 + 18500 + 32000);
  expect(sme().pipelineValue).toBe(120000 + 65000 + 95000 + 210000 + 150000);
});

test('KNOWN DEFECT D3: revenue and expenses include invented figures', () => {
  const { sme } = renderWithSme();
  expect(sme().totalRevenue).toBe(25000 + 88000 + 732000);
  expect(sme().totalExpenses).toBe(320000);
});
