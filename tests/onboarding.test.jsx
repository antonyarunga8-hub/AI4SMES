import { expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

const storedProfile = () => JSON.parse(window.localStorage.getItem('ai4smes_profile'));

// Regression test for defect D1 (docs/REPOSITORY_AUDIT.md): launching from the
// onboarding form threw an error, so the dashboard could not be reached.
test('onboarding opens the dashboard and saves the business profile', async () => {
  const user = userEvent.setup();
  render(<App />);
  const profileBefore = storedProfile();

  await user.click(screen.getByRole('button', { name: 'Launch Business OS' }));

  const nameInput = screen.getByPlaceholderText('e.g. Nairobi Fresh Supplies Ltd');
  await user.clear(nameInput);
  await user.type(nameInput, 'Acme Test Traders');
  await user.selectOptions(
    screen.getByRole('option', { name: 'Technology & Logistics' }).closest('select'),
    'Technology & Logistics'
  );
  await user.click(
    [...nameInput.form.querySelectorAll('button')].find((b) => b.type === 'submit')
  );

  expect(screen.getByRole('button', { name: 'AI Bookkeeping & Invoices' })).toBeTruthy();
  expect(screen.queryByText('Enter Your SME Business Details')).toBeNull();
  expect(screen.getAllByText('Acme Test Traders').length).toBeGreaterThan(0);

  // Only the submitted fields change; the rest of the stored profile survives.
  expect(storedProfile()).toEqual({
    ...profileBefore,
    name: 'Acme Test Traders',
    sector: 'Technology & Logistics'
  });
});
