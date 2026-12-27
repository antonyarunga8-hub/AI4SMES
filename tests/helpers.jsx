import { render } from '@testing-library/react';
import { SmeProvider, useSme } from '../src/context/SmeContext';

export const readStored = (name) => JSON.parse(window.localStorage.getItem(`ai4smes_${name}`));

export const writeStored = (name, value) =>
  window.localStorage.setItem(`ai4smes_${name}`, JSON.stringify(value));

/** Renders children inside the real provider; `sme()` returns the live context. */
export function renderWithSme(children = null) {
  let current;
  function Probe() {
    current = useSme();
    return null;
  }
  const view = render(
    <SmeProvider>
      <Probe />
      {children}
    </SmeProvider>
  );
  return { ...view, sme: () => current };
}
