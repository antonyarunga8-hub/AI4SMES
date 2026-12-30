import React, { useEffect, useId, useRef, useState } from 'react';
import { errorText } from './texts.js';
import { navigate } from './router.js';

export function Link({ to, className = 'link', children, onClick, ...rest }) {
  const go = (event) => {
    onClick?.(event);
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    navigate(to);
  };
  return <a href={to} className={className} onClick={go} {...rest}>{children}</a>;
}

/** The heading of a screen. It names the browser tab and takes focus, so a screen change is announced. */
export function Title({ children, intro }) {
  const heading = useRef(null);
  useEffect(() => {
    document.title = `${children} | AI4SMEs`;
    heading.current.focus({ preventScroll: true });
  }, [children]);
  return (
    <div className="mb-6">
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight">{children}</h1>
      {intro && <p className="muted mt-1.5">{intro}</p>}
    </div>
  );
}

export function Notice({ kind = 'info', children }) {
  const look = {
    info: 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100',
    error: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100'
  }[kind];
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${look}`}>{children}</div>;
}

/** Remove this when the app opens to real customers. */
export const TestNotice = () => (
  <p className="mb-6 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100">
    <strong>Test site.</strong> Enter invented data only, never real customers or amounts.
  </p>
);

export function Field({ label, hint, options, choose, multiline, ...input }) {
  const id = useId();
  const shared = { id, className: 'input', 'aria-describedby': hint ? `${id}-hint` : undefined, ...input };
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      {options ? (
        <select {...shared}>
          {choose && <option value="">{choose}</option>}
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : multiline ? <textarea rows={3} {...shared} /> : <input {...shared} />}
      {hint && <p id={`${id}-hint`} className="muted mt-1.5 text-sm">{hint}</p>}
    </div>
  );
}

/** Runs one action at a time, and keeps the error if it fails. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (work) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** A button that does one thing at once, and says so if that fails. */
export function Step({ label, main, run: work }) {
  const { busy, error, run } = useAction();
  return <><button type="button" className={`button ${main ? 'button-main' : 'button-plain'}`} disabled={busy} onClick={() => run(work)}>{label}</button>{error && <div className="w-full"><Notice kind="error">{errorText(error)}</Notice></div>}</>;
}

/** A form whose fields are read when it is sent. */
export function Form({ button, onSend, children, onError }) {
  const { busy, error, run } = useAction();
  const send = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form, event.nativeEvent.submitter)].map(([name, value]) => [name, name.includes('assword') ? value : value.trim()]));
    run(() => onSend(values, form));
  };
  return (
    <form onSubmit={send} className="space-y-5">
      {children}
      {error && (onError?.(error) ?? <Notice kind="error">{errorText(error)}</Notice>)}
      <button className="button button-main w-full sm:w-auto" disabled={busy}>{busy ? 'One moment…' : button}</button>
    </form>
  );
}

/** Asks once more before doing something that cannot simply be undone. */
export function Confirm({ label, question, yes, onYes }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  if (!open) return <button type="button" className="button button-plain" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div role="group" aria-label={question} className="w-full space-y-3 rounded-xl border border-slate-300 p-3 dark:border-slate-700">
      <p className="text-sm">{question}</p>
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button button-danger" disabled={busy} onClick={() => run(onYes)}>{yes}</button>
        <button type="button" autoFocus className="button button-plain" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

export const Loading = () => <p role="status" className="muted p-6">Loading…</p>;

/** Loads something when a screen opens. `reload` loads it again. */
export function useLoaded(load, key) {
  const [state, setState] = useState({ data: null, error: null });
  const [round, setRound] = useState(0);
  const latest = useRef(load);
  useEffect(() => { latest.current = load; });
  useEffect(() => {
    let current = true;
    latest.current().then((data) => current && setState({ data, error: null }), (error) => current && setState({ data: null, error }));
    return () => { current = false; };
  }, [key, round]);
  return { ...state, reload: () => setRound((n) => n + 1) };
}
