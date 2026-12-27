import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import App from '../src/App';
import BookkeepingAssistant from '../src/components/BookkeepingAssistant';
import BusinessAdvisor from '../src/components/BusinessAdvisor';
import JamboAIAssistant from '../src/components/JamboAIAssistant';
import MpesaStkModal from '../src/components/MpesaStkModal';
import SalesLeadAgent from '../src/components/SalesLeadAgent';
import { readStored, renderWithSme, writeStored } from './helpers';

afterEach(() => vi.restoreAllMocks());

const statusOf = (id) => readStored('invoices').find((i) => i.id === id).status;
const rowFor = (client) => within(screen.getByText(client).closest('tr'));

test('the M-Pesa simulation never asks for a PIN or changes an invoice', async () => {
  const user = userEvent.setup();
  const { container } = renderWithSme(<><BookkeepingAssistant /><MpesaStkModal /></>);
  const before = readStored('invoices');

  await user.click(rowFor('Kazi Tech Solutions').getByRole('button', { name: 'M-Pesa demo' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Show example' }));
  expect(container.querySelectorAll('[role="dialog"] input')).toHaveLength(0);
  await user.click(dialog.getByRole('button', { name: 'Finish simulation' }));
  expect(dialog.getByText('Simulation finished. No money moved, and the invoice has not changed.')).toBeTruthy();

  expect(readStored('invoices')).toEqual(before);
});

test('"Mark as paid" changes the invoice only after confirmation', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const { sme } = renderWithSme(<BookkeepingAssistant />);
  const markPaid = () => user.click(rowFor('Kazi Tech Solutions').getByRole('button', { name: 'Mark as paid' }));

  await markPaid();
  expect(statusOf('INV-2026-083')).toBe('Overdue');
  await markPaid();
  expect(statusOf('INV-2026-083')).toBe('Paid');
  expect(statusOf('INV-2026-082')).toBe('Pending');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(sme().paidTotal).toBe(25000 + 88000 + 45000);
  expect(sme().notifications[0].title).toBe('Invoice marked as paid');
});

test('sample payment numbers are never printed on an invoice', async () => {
  const user = userEvent.setup();
  renderWithSme(<BookkeepingAssistant />);
  await user.click(rowFor('Kazi Tech Solutions').getByRole('button', { name: 'Invoice' }));
  expect(screen.getByText(/This invoice has no payment details/)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/982121|4082210/);
});

test("a business's own payment number is printed, and only that one", async () => {
  const user = userEvent.setup();
  writeStored('profile', { name: 'Own Shop', currency: 'KES', tillNumber: '555111', paybill: '4082210' });
  renderWithSme(<BookkeepingAssistant />);
  await user.click(rowFor('Kazi Tech Solutions').getByRole('button', { name: 'Invoice' }));
  expect(screen.getByText('555111')).toBeTruthy();
  expect(document.body.textContent).not.toContain('4082210');
});

test('reminders and follow-ups say that no message was sent', async () => {
  const user = userEvent.setup();
  const { sme } = renderWithSme(<><BookkeepingAssistant /><SalesLeadAgent /></>);
  await user.click(rowFor('Kazi Tech Solutions').getByRole('button', { name: 'Remind' }));
  expect(screen.getByText('Reminder noted for Kazi Tech Solutions. No message was sent.')).toBeTruthy();
  await user.click(rowFor('Kilifi Organics Store').getByRole('button', { name: 'Note follow-up' }));
  expect(screen.getByText(/Fatuma Ali .* noted\. No message was sent\./)).toBeTruthy();
  for (const n of sme().notifications.slice(0, 2)) expect(n.message).toContain('No message was sent');
});

test('Jambo answers from the stored records', async () => {
  const user = userEvent.setup();
  writeStored('invoices', [
    { id: 'A', client: 'X', amount: 700, status: 'Paid', date: '2026-01-05' },
    { id: 'B', client: 'Y', amount: 300, status: 'Pending', date: '2026-01-06' }
  ]);
  renderWithSme(<JamboAIAssistant />);
  const ask = async (question) => {
    await user.type(screen.getByRole('textbox'), question);
    await user.click(screen.getByRole('button', { name: 'Ask' }));
  };
  await ask('What is my profit?');
  expect(screen.getByText(/Your paid invoices total KES 700\. Expenses aren't tracked yet/)).toBeTruthy();
  await ask('unpaid?');
  expect(screen.getByText('You have 1 unpaid invoice totalling KES 300.')).toBeTruthy();
  await ask('book a flight');
  expect(screen.getByText(/This demo can't do that yet/)).toBeTruthy();
});

test('the summary shows no chart when nothing has been paid', () => {
  writeStored('invoices', []);
  renderWithSme(<BusinessAdvisor theme="light" />);
  expect(screen.getByText('No paid invoices yet.')).toBeTruthy();
});

test('stored notifications and scores are left exactly as they were', () => {
  const notifications = [{ id: 9, title: 'Payment Received', message: 'Old text', time: 'x', type: 'success', read: true }];
  const leads = [{ id: 1, name: 'Old Lead', contact: 'A', location: 'B', score: 97, stage: 'Discovery', val: 5 }];
  writeStored('notifications', notifications);
  writeStored('leads', leads);
  renderWithSme(<SalesLeadAgent />);
  expect(readStored('notifications')).toEqual(notifications);
  expect(readStored('leads')).toEqual(leads);
  expect(screen.queryByText(/97/)).toBeNull();
});

test('displayed prices are unchanged and plans are marked as not on sale', () => {
  render(<App />);
  const pricing = document.getElementById('pricing').textContent;
  for (const text of ['Starter SME', 'KES 2,900/ month ($22)', 'Growth Business', 'KES 7,500/ month ($58)', 'Enterprise & Hubs', 'CustomTailored Plan']) {
    expect(pricing).toContain(text);
  }
  expect(pricing).toContain('Plans are not on sale yet. The demo is free to try, and no payment is taken.');
});
