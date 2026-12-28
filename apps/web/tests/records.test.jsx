import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import BookkeepingAssistant from '../src/components/BookkeepingAssistant';
import SalesLeadAgent from '../src/components/SalesLeadAgent';
import { readStored, renderWithSme } from './helpers';

async function submitInvoice(user, { client, amount }) {
  await user.click(screen.getByRole('button', { name: 'Create invoice' }));
  await user.type(screen.getByPlaceholderText('e.g. Mombasa Trading Co.'), client);
  await user.type(screen.getByPlaceholderText('e.g. 35000'), amount);
  await user.click(screen.getByRole('button', { name: 'Save invoice' }));
}

async function submitLead(user, { name, contact, value }) {
  await user.click(screen.getByRole('button', { name: /Add .*Lead/ }));
  await user.type(screen.getByPlaceholderText('e.g. Kisumu Retail Hub'), name);
  await user.type(screen.getByPlaceholderText('e.g. Brian Otieno'), contact);
  if (value) await user.type(screen.getByPlaceholderText('e.g. 75000'), value);
  await user.click(screen.getByRole('button', { name: 'Save Lead' }));
}

test('an invoice is stored in the browser', async () => {
  const user = userEvent.setup();
  renderWithSme(<BookkeepingAssistant />);
  await submitInvoice(user, { client: 'Acme Ltd', amount: '1500' });
  await waitFor(() => expect(readStored('invoices')).toHaveLength(6));
  expect(readStored('invoices')[0]).toMatchObject({
    id: 'INV-2026-090', client: 'Acme Ltd', amount: 1500, status: 'Pending', category: 'General Services'
  });
});

test('a lead is stored in the browser, without an invented score', async () => {
  const user = userEvent.setup();
  renderWithSme(<SalesLeadAgent />);
  await submitLead(user, { name: 'Lead Co', contact: 'Jo Lee', value: '700' });
  await waitFor(() => expect(readStored('leads')).toHaveLength(6));
  expect(readStored('leads')[0]).toMatchObject({
    name: 'Lead Co', contact: 'Jo Lee', val: 700, stage: 'Discovery'
  });
  expect(readStored('leads')[0]).not.toHaveProperty('score');
});

test('campaigns, FAQs and lead stage changes are stored', async () => {
  const { sme } = renderWithSme();
  await act(() => sme().createCampaign({ platform: 'Email', content: 'Hello' }));
  act(() => sme().addFaq({ question: 'Open?', answer: 'Yes' }));
  act(() => sme().updateLeadStage(3, 'Negotiation'));
  expect(readStored('campaigns')[0]).toMatchObject({ platform: 'Email', content: 'Hello' });
  expect(readStored('faqs').at(-1)).toMatchObject({ question: 'Open?', answer: 'Yes' });
  expect(readStored('leads').find((l) => l.id === 3).stage).toBe('Negotiation');
});

test('a lead saved without a value is stored as 0', async () => {
  const user = userEvent.setup();
  renderWithSme(<SalesLeadAgent />);
  await submitLead(user, { name: 'No Value Co', contact: 'Jo Lee' });
  await waitFor(() => expect(readStored('leads')).toHaveLength(6));
  expect(readStored('leads')[0].val).toBe(0);
});

test('KNOWN DEFECT D2: 100 entered with USD selected is shown as $1', async () => {
  const user = userEvent.setup();
  const { sme } = renderWithSme(<BookkeepingAssistant />);
  act(() => sme().setCurrency('USD'));
  await submitInvoice(user, { client: 'Dollar Customer', amount: '100' });
  await waitFor(() => expect(readStored('invoices')).toHaveLength(6));
  expect(readStored('invoices')[0].amount).toBe(100);
  expect(readStored('invoices')[0]).not.toHaveProperty('currency');
  expect(screen.getByText('Dollar Customer').closest('tr').textContent).toContain('$1');
});

// Records stay in the browser until there is a secure backend.
test('new records are not sent to any server', async () => {
  const senders = [
    vi.spyOn(window, 'fetch').mockResolvedValue(new Response()),
    vi.spyOn(window.XMLHttpRequest.prototype, 'send').mockImplementation(() => {}),
    vi.spyOn(window, 'WebSocket').mockImplementation(function WebSocket() {})
  ];
  const { sme } = renderWithSme();
  await act(async () => {
    await sme().createInvoice({ client: 'Local Customer', amount: 1500 });
    await sme().addLead({ name: 'Local Lead', contact: 'Jo', val: 1 });
    await sme().createCampaign({ platform: 'Email', content: 'Local campaign' });
  });
  expect(readStored('invoices')[0]).toMatchObject({ client: 'Local Customer', amount: 1500 });
  expect(readStored('leads')[0]).toMatchObject({ name: 'Local Lead' });
  expect(readStored('campaigns')[0]).toMatchObject({ content: 'Local campaign', status: 'Saved' });
  for (const send of senders) {
    expect(send).not.toHaveBeenCalled();
    send.mockRestore();
  }
});
