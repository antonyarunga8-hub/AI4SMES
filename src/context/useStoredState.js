import { useEffect, useRef, useState } from 'react';

const matchesShape = (value, fallback) =>
  Array.isArray(fallback)
    ? Array.isArray(value)
    : value !== null && typeof value === 'object' && !Array.isArray(value);

function parseStored(raw, fallback) {
  try {
    const value = JSON.parse(raw);
    return matchesShape(value, fallback) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Copies unreadable data to "<key>_damaged_<timestamp>". Returns false if it cannot be copied. */
function backUpDamaged(key, raw) {
  const prefix = `${key}_damaged_`;
  const alreadyCopied = Object.keys(localStorage).some(
    (k) => k.startsWith(prefix) && localStorage.getItem(k) === raw
  );
  if (alreadyCopied) return true;
  try {
    localStorage.setItem(prefix + Date.now(), raw);
    return true;
  } catch (error) {
    console.error(`Could not back up damaged data in ${key}; it will not be overwritten.`, error);
    return false;
  }
}

/**
 * State kept in localStorage under `key`.
 * - Unreadable data is backed up before the fallback replaces it.
 * - Changes made in other tabs are picked up, so tabs do not overwrite each other.
 */
export function useStoredState(key, fallback) {
  const lastStored = useRef(null);
  const mayWrite = useRef(true);

  const [value, setValue] = useState(() => {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const stored = parseStored(raw, fallback);
    if (stored !== undefined) return stored;
    mayWrite.current = backUpDamaged(key, raw);
    return fallback;
  });

  useEffect(() => {
    const raw = JSON.stringify(value);
    if (!mayWrite.current || raw === lastStored.current) return;
    localStorage.setItem(key, raw);
    lastStored.current = raw;
  }, [key, value]);

  useEffect(() => {
    const readFromStorage = () => {
      // Read the current value, not the event's, so that all tabs settle on the same data.
      const raw = localStorage.getItem(key);
      if (!raw || raw === lastStored.current) return;
      const stored = parseStored(raw, fallback);
      if (stored === undefined) return;
      lastStored.current = raw;
      setValue(stored);
    };
    const onStorage = (event) => {
      if (event.key === key) readFromStorage();
    };
    window.addEventListener('storage', onStorage);
    // A page restored by the Back button may have missed changes.
    window.addEventListener('pageshow', readFromStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', readFromStorage);
    };
  }, [key, fallback]);

  return [value, setValue];
}
