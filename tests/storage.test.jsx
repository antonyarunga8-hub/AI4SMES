import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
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

const backups = (name) =>
  Object.keys(window.localStorage).filter((key) => key.startsWith(`ai4smes_${name}_damaged_`));

test.each([
  ['cut-off JSON', '[{"id":"INV-2026-090","client":"Real Customer"'],
  ['the wrong kind of value', '{"client":"Real Customer"}'],
  ['null', 'null']
])('unreadable invoices (%s) are backed up exactly before samples load', (_, damaged) => {
  window.localStorage.setItem('ai4smes_invoices', damaged);
  renderWithSme();
  expect(readStored('invoices')).toHaveLength(5);
  expect(backups('invoices').map((key) => window.localStorage.getItem(key))).toEqual([damaged]);

  // Loading again neither repeats nor removes the backup.
  cleanup();
  renderWithSme();
  expect(backups('invoices')).toHaveLength(1);
});

test('an unreadable profile is backed up and does not crash the app', () => {
  window.localStorage.setItem('ai4smes_profile', 'null');
  const { sme } = renderWithSme();
  expect(sme().businessProfile.name).toBe('Safari Ventures Africa');
  expect(backups('profile')).toHaveLength(1);
});

test('unreadable data is left in place when it cannot be backed up', () => {
  const damaged = '[{"client":"Real Customer"';
  window.localStorage.setItem('ai4smes_invoices', damaged);
  const setItem = Storage.prototype.setItem;
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key.includes('_damaged_')) throw new DOMException('Storage is full', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  try {
    renderWithSme();
    expect(window.localStorage.getItem('ai4smes_invoices')).toBe(damaged);
    expect(logged).toHaveBeenCalled();
  } finally {
    full.mockRestore();
    logged.mockRestore();
  }
});

// The real two-tab case is covered in e2e/data.spec.js.
test('a change made in another tab is loaded and kept', async () => {
  const { sme } = renderWithSme();
  const other = [{ id: 99, name: 'From another tab', contact: 'A', val: 1 }, ...readStored('leads')];
  writeStored('leads', other);
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'ai4smes_leads' })));
  expect(sme().leads[0].name).toBe('From another tab');

  await act(() => sme().addLead({ name: 'From this tab', contact: 'B', val: 1 }));
  expect(readStored('leads').slice(0, 2).map((l) => l.name)).toEqual(['From this tab', 'From another tab']);
});

test('a page restored by the Back button loads changes it missed', () => {
  const { sme } = renderWithSme();
  writeStored('leads', []);
  act(() => window.dispatchEvent(new Event('pageshow')));
  expect(sme().leads).toEqual([]);
});
