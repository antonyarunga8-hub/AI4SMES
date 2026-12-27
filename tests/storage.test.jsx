import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import App from '../src/App';
import { readStored, renderWithSme, writeStored } from './helpers';

// Tests named "KNOWN DEFECT" pin today's wrong behaviour so that it is visible.
// When a defect is fixed, its test must be changed to the correct expectation.

const userData = {
  profile: { name: 'Acme', currency: 'USD', sector: 'Services & Consulting', phone: '+1 555 0100', country: 'Canada', customField: 'keep me' },
  invoices: [{ id: 'INV-2026-090', client: 'Shop #5', amount: 100.5, status: 'Pending', date: '2026-11-01', category: 'Consulting', phone: '+1 555 0101' }],
  leads: [{ id: 1767000000000, name: 'Lead Co', contact: 'Jo Lee', location: 'Toronto', score: 88, stage: 'Qualified', val: 700, source: 'Direct Referral', phone: '+1 555 0102', lastContact: 'Today' }],
  campaigns: [{ id: 1767000000001, platform: 'Email', content: 'Hello', time: 'Friday', status: 'Scheduled' }],
  faqs: [{ id: 1767000000002, question: 'Open?', answer: 'Yes', category: 'General' }],
  appointments: [{ id: 101, client: 'Jo Lee', service: 'Call', date: 'Friday', status: 'Pending' }],
  notifications: []
};

test('existing user data is unchanged by loading and launching the app', async () => {
  const user = userEvent.setup();
  Object.entries(userData).forEach(([name, value]) => writeStored(name, value));
  window.localStorage.setItem('ai4smes_theme', 'light');
  const before = { ...window.localStorage };

  render(<App />);
  expect({ ...window.localStorage }).toEqual(before);

  await user.click(screen.getByRole('button', { name: 'Launch Business OS' }));
  await user.click(screen.getByRole('button', { name: 'Skip & Use Default Demo' }));
  expect(screen.getByRole('button', { name: 'AI Bookkeeping & Invoices' })).toBeTruthy();
  expect({ ...window.localStorage }).toEqual(before);
});

test('the older three-field profile is preserved', () => {
  const oldProfile = { name: 'Old Shop', currency: 'NGN', sector: 'Retail & Distribution' };
  writeStored('profile', oldProfile);
  const { sme } = renderWithSme();
  expect(readStored('profile')).toEqual(oldProfile);
  expect(sme().currency).toBe('NGN');
});

test('a first visit stores the sample records with their known ids', () => {
  renderWithSme();
  const ids = (name) => readStored(name).map((record) => record.id);
  expect(ids('invoices')).toEqual(['INV-2026-084', 'INV-2026-083', 'INV-2026-082', 'INV-2026-081', 'INV-2026-080']);
  expect(ids('leads')).toEqual([1, 2, 3, 4, 5]);
  expect(ids('campaigns')).toEqual([1, 2]);
  expect(ids('faqs')).toEqual([1, 2, 3]);
  expect(ids('appointments')).toEqual([101, 102, 103]);
  expect(ids('notifications')).toEqual([1, 2, 3]);
  expect(readStored('profile').name).toBe('Safari Ventures Africa');
});

test('KNOWN DEFECT N3: the currency chosen at onboarding is not saved', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: 'Launch Business OS' }));
  const usd = screen.getByRole('option', { name: /US Dollar/ });
  await user.selectOptions(usd.closest('select'), 'USD');
  await user.click(screen.getByRole('button', { name: 'Skip & Use Default Demo' }));
  expect(readStored('profile').currency).toBe('KES');
});

test('KNOWN DEFECT N7: unreadable stored invoices are overwritten by samples', () => {
  const damaged = '[{"id":"INV-2026-090","client":"Real Customer"';
  window.localStorage.setItem('ai4smes_invoices', damaged);
  renderWithSme();
  expect(window.localStorage.getItem('ai4smes_invoices')).not.toContain('Real Customer');
  expect(readStored('invoices')).toHaveLength(5);
});

test('KNOWN DEFECT N7: a second open tab overwrites records from the first', async () => {
  const tabA = renderWithSme();
  const tabB = renderWithSme();
  await act(() => tabA.sme().addLead({ name: 'From tab A', contact: 'A', val: 1 }));
  expect(readStored('leads').map((l) => l.name)).toContain('From tab A');

  await act(() => tabB.sme().addLead({ name: 'From tab B', contact: 'B', val: 1 }));
  const names = readStored('leads').map((l) => l.name);
  expect(names).toContain('From tab B');
  expect(names).not.toContain('From tab A');
});
