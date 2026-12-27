import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Records must stay in the browser. The real Firestore module is never loaded in tests,
// and records.test.jsx checks that the app does not call it.
vi.mock('../src/firebase', () => {
  const blocked = async () => ({ success: false, error: 'Firestore is disabled in tests' });
  return {
    dbSaveInvoice: vi.fn(blocked),
    dbSaveLead: vi.fn(blocked),
    dbSaveCampaign: vi.fn(blocked)
  };
});

// jsdom has no canvas.
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

beforeEach(() => {
  window.localStorage.clear();

  // Browser APIs that jsdom does not implement.
  window.scrollTo = vi.fn();
  window.matchMedia = vi.fn((query) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }));
});

afterEach(() => {
  cleanup();
});
