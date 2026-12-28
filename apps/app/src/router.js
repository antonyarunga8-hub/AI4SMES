import { useSyncExternalStore } from 'react';

const listeners = new Set();
const announce = () => listeners.forEach((listener) => listener());
window.addEventListener('popstate', announce);

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function navigate(address, { replace = false } = {}) {
  window.history[replace ? 'replaceState' : 'pushState'](null, '', address);
  window.scrollTo(0, 0);
  announce();
}

/** The current screen's path and the values behind the question mark. */
export function useAddress() {
  const address = useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search);
  const { pathname, searchParams } = new URL(address, window.location.origin);
  return { path: pathname, value: (name) => searchParams.get(name) };
}
