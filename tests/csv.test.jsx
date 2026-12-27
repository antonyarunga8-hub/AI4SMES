import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import BookkeepingAssistant from '../src/components/BookkeepingAssistant';
import SalesLeadAgent from '../src/components/SalesLeadAgent';
import { renderWithSme, writeStored } from './helpers';

let link;

beforeEach(() => {
  link = null;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    link = { href: this.getAttribute('href'), filename: this.getAttribute('download') };
  });
});

afterEach(() => vi.restoreAllMocks());

const invoice = (client) => ({
  id: 'INV-2026-090', client, amount: 100, status: 'Pending', date: '2026-11-01', category: 'Consulting', phone: '+1 555 0101'
});

// fetch() reads the link by the URL standard, as a browser does.
async function exportCsv(component) {
  const user = userEvent.setup();
  const view = renderWithSme(component);
  await user.click(screen.getByRole('button', { name: /Export/ }));
  return { ...view, user, text: await (await fetch(link.href)).text() };
}

test('invoice export has every record and escapes commas and quotes', async () => {
  writeStored('invoices', [invoice('Smith, "Bob" & Sons'), invoice('Café Zoë')]);
  const { text } = await exportCsv(<BookkeepingAssistant />);
  expect(link.filename).toMatch(/^ai4smes_invoices_\d{4}-\d{2}-\d{2}\.csv$/);
  expect(text.split('\n')).toEqual([
    'Invoice ID,Client Name,Category,Date,Amount (KES),Status,Phone',
    'INV-2026-090,"Smith, ""Bob"" & Sons","Consulting",2026-11-01,100,Pending,"+1 555 0101"',
    'INV-2026-090,"Café Zoë","Consulting",2026-11-01,100,Pending,"+1 555 0101"'
  ]);
});

test('lead export has a header and every lead', async () => {
  const { text } = await exportCsv(<SalesLeadAgent />);
  const lines = text.split('\n');
  expect(link.filename).toMatch(/^ai4smes_crm_leads_\d{4}-\d{2}-\d{2}\.csv$/);
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe('Company Name,Decision Maker,Location,AI Score,Stage,Estimated Value (KES),Source,Phone,Last Contact');
  expect(lines[1]).toContain('"Safari Tours & Travel","Dennis Mutua","Nairobi",94,Qualified,120000');
});

test('invoice export is complete when a record contains # or %', async () => {
  writeStored('invoices', [invoice('Shop #5, 100% Cotton'), invoice('Second Customer')]);
  const { text } = await exportCsv(<BookkeepingAssistant />);
  expect(text.split('\n')).toHaveLength(3);
  expect(text).toContain('"Shop #5, 100% Cotton"');
  expect(text).toContain('"Second Customer"');
});

test('lead export is complete when a record contains #', async () => {
  writeStored('leads', [
    { id: 1, name: 'Unit #7', contact: 'A', location: 'X', score: 1, stage: 'Discovery', val: 1 },
    { id: 2, name: 'Second Lead', contact: 'B', location: 'Y', score: 1, stage: 'Discovery', val: 1 }
  ]);
  const { text } = await exportCsv(<SalesLeadAgent />);
  expect(text.split('\n')).toHaveLength(3);
  expect(text).toContain('"Unit #7"');
  expect(text).toContain('"Second Lead"');
});

test('KNOWN DEFECT D2: the amount heading changes currency but the amounts do not', async () => {
  writeStored('invoices', [invoice('Acme')]);
  const { sme, user } = await exportCsv(<BookkeepingAssistant />);
  act(() => sme().setCurrency('USD'));
  await user.click(screen.getByRole('button', { name: /Export/ }));
  const lines = (await (await fetch(link.href)).text()).split('\n');
  expect(lines[0]).toContain('Amount (USD)');
  expect(lines[1]).toContain(',100,Pending');
});
