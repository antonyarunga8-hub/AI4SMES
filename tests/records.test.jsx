import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import BookkeepingAssistant from '../src/components/BookkeepingAssistant';
import SalesLeadAgent from '../src/components/SalesLeadAgent';
import { dbSaveCampaign, dbSaveInvoice, dbSaveLead } from '../src/firebase';
import { readStored, renderWithSme } from './helpers';

const neverAnswers = () => new Promise(() => {});

async function submitInvoice(user, { client, amount }) {
  await user.click(screen.getByRole('button', { name: /New .*Invoice|Create .*Invoice/ }));
  await user.type(screen.getByPlaceholderText('e.g. Mombasa Trading Co.'), client);
  await user.type(screen.getByPlaceholderText('e.g. 35000'), amount);
  await user.click(screen.getByRole('button', { name: 'Generate & Send Invoice' }));
}

async function submitLead(user, { name, contact, value }) {
  await user.click(screen.getByRole('button', { name: /Add .*Lead/ }));
  await user.type(screen.getByPlaceholderText('e.g. Kisumu Retail Hub'), name);
  await user.type(screen.getByPlaceholderText('e.g. Brian Otieno'), contact);
  if (value) await user.type(screen.getByPlaceholderText('e.g. 75000'), value);
  await user.click(screen.getByRole('button', { name: 'Save Lead' }));
}

test('an invoice is stored locally when Firestore rejects it', async () => {
  const user = userEvent.setup();
  renderWithSme(<BookkeepingAssistant />);
  await submitInvoice(user, { client: 'Acme Ltd', amount: '1500' });
  await waitFor(() => expect(readStored('invoices')).toHaveLength(6));
  expect(readStored('invoices')[0]).toMatchObject({
    id: 'INV-2026-090', client: 'Acme Ltd', amount: 1500, status: 'Pending', category: 'General Services'
  });
});

test('a lead is stored locally when Firestore rejects it', async () => {
  const user = userEvent.setup();
  renderWithSme(<SalesLeadAgent />);
  await submitLead(user, { name: 'Lead Co', contact: 'Jo Lee', value: '700' });
  await waitFor(() => expect(readStored('leads')).toHaveLength(6));
  expect(readStored('leads')[0]).toMatchObject({
    name: 'Lead Co', contact: 'Jo Lee', val: 700, stage: 'Discovery'
  });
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

test('KNOWN DEFECT N4: a lead saved without a value is stored as 50000', async () => {
  const user = userEvent.setup();
  renderWithSme(<SalesLeadAgent />);
  await submitLead(user, { name: 'No Value Co', contact: 'Jo Lee' });
  await waitFor(() => expect(readStored('leads')).toHaveLength(6));
  expect(readStored('leads')[0].val).toBe(50000);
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

// The Firestore SDK leaves addDoc() pending while the server is unreachable.
test('KNOWN DEFECT N6: records are not stored while Firestore does not answer', async () => {
  const user = userEvent.setup();
  dbSaveInvoice.mockImplementationOnce(neverAnswers);
  dbSaveLead.mockImplementationOnce(neverAnswers);
  dbSaveCampaign.mockImplementationOnce(neverAnswers);
  const { sme } = renderWithSme(<BookkeepingAssistant />);

  await submitInvoice(user, { client: 'Offline Customer', amount: '1500' });
  act(() => {
    sme().addLead({ name: 'Offline Lead', contact: 'Jo', val: 1 });
    sme().createCampaign({ platform: 'Email', content: 'Offline campaign' });
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));

  expect(dbSaveInvoice).toHaveBeenLastCalledWith(expect.objectContaining({ client: 'Offline Customer' }));
  expect(readStored('invoices')).toHaveLength(5);
  expect(readStored('leads')).toHaveLength(5);
  expect(readStored('campaigns')).toHaveLength(2);
  // The form stays open with no error message.
  expect(screen.getByRole('button', { name: 'Generate & Send Invoice' })).toBeTruthy();
});
