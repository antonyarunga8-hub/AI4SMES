import { expect, test } from 'vitest';
import { buildDataExport } from '../src/utils/exportData';
import { renderWithSme } from './helpers';

test('the export holds every stored value exactly, including damaged data', () => {
  window.localStorage.setItem('ai4smes_leads', '[{"name":"Cut off');
  window.localStorage.setItem('ai4smes_theme', 'dark');
  window.localStorage.setItem('another_app', 'not ours');
  renderWithSme();

  const stored = Object.fromEntries(
    Object.entries({ ...window.localStorage }).filter(([key]) => key.startsWith('ai4smes_'))
  );
  const result = JSON.parse(JSON.stringify(buildDataExport()));

  expect(result).toMatchObject({ format: 'ai4smes-browser-export', version: 1, origin: window.location.origin });
  expect(Number.isNaN(Date.parse(result.exportedAt))).toBe(false);
  expect(result.data).toEqual(stored);
  expect(Object.keys(result.data)).toHaveLength(9); // 7 data keys, the theme and one backup
  expect(Object.values(result.data)).toContain('[{"name":"Cut off');
  expect(result.data).not.toHaveProperty('another_app');
});
