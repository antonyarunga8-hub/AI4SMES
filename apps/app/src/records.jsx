import React, { useEffect, useId, useState } from 'react';
import { recordsOf } from './api.js';
import { errorText } from './texts.js';
import { Notice, useLoaded } from './ui.jsx';

export const choices = (texts) => Object.entries(texts).map(([value, label]) => ({ value, label }));

// Amounts arrive as exact text, and are never turned into a rounded number.
export const money = ({ amount, currency }) => new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'code' }).format(amount);
// A day has no time zone, so it is shown as written.
export const dayText = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
export const timeText = (time) => new Date(time).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
export const today = () => { const now = new Date(); return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const personName = (business, id) => (id ? business.members.find((m) => m.userId === id)?.name ?? 'A former member' : 'Nobody');
export const people = (business) => business.members.map((m) => ({ value: m.userId, label: m.name }));

export const Problem = ({ error }) => error && <Notice kind="error">{errorText(error)}</Notice>;

export function Section({ title, children }) {
  const id = useId();
  return <section className="card mt-6" aria-labelledby={id}><h2 id={id} className="mb-4 text-lg font-bold">{title}</h2>{children}</section>;
}

/** Text that follows typing after a short pause. */
export function useSearch() {
  const [typed, setTyped] = useState('');
  const [words, setWords] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setWords(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  return { typed, setTyped, words };
}

/** Finds and chooses a company or contact. The form sends the id. */
export function Picker({ label, name, kind, business, chosen }) {
  const [choice, setChoice] = useState(chosen ?? null);
  const { typed, setTyped, words } = useSearch();
  const id = useId();
  const { data, error } = useLoaded(() => (words ? recordsOf(business).list(kind, { search: words }) : Promise.resolve(null)), words);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      <input type="hidden" name={name} value={choice?.id ?? ''} />
      {choice ? (
        <div className="flex flex-wrap items-center gap-2">
          <span id={id} className="break-words">{choice.name}</span>
          <button type="button" className="button button-plain" onClick={() => { setChoice(null); setTyped(''); }}>Clear<span className="sr-only"> {label.toLowerCase()}</span></button>
        </div>
      ) : (
        <>
          <input id={id} className="input" placeholder="Type a name to search" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} />
          <div role="status" className="mt-2 text-sm">
            <Problem error={error} />
            {words && data && !data.items.length && <span className="muted">Nothing found.</span>}
          </div>
          {words && data && (
            <ul className="space-y-1">
              {data.items.slice(0, 6).map((item) => (
                <li key={item.id}><button type="button" className="button button-plain w-full justify-start text-left [overflow-wrap:anywhere]" onClick={() => setChoice(item)}>{item.name}{item.company && <span className="muted font-normal">{item.company.name}</span>}</button></li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export const Columns = ({ children }) => <div className="grid items-start gap-5 sm:grid-cols-2">{children}</div>;

export const userId = (business, user) => business.members.find((m) => m.email === user.email)?.userId;

/** Buttons for the pages of a long list. */
export function Pages({ page, total, pageSize, onPage }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return last > 1 && (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-3">
      <button type="button" className="button button-plain" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="text-sm">Page {page} of {last}</span>
      <button type="button" className="button button-plain" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}
