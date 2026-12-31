import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Problem, Section, dayText, money, personName, timeText } from '../records.jsx';
import { navigate, useAddress } from '../router.js';
import { Confirm, Link, Loading, Notice, Step, Title, useLoaded } from '../ui.jsx';
import { DraftForm } from './Finance.jsx';

const addressOf = (id) => `/recurring-invoice?id=${id}`;
const total = ({ total: amount, currency }) => money({ amount, currency });
const often = ({ every, unit }) => (every === 1 ? `Every ${unit}` : `Every ${every} ${unit}s`);
const stateText = ({ enabled, resting, over }) => (over ? 'Over' : resting ? 'Resting' : enabled ? 'On' : 'Off');
const madeState = ({ issuedAt, voidedAt }) => (voidedAt ? (issuedAt ? 'Void' : 'Discarded') : issuedAt ? 'Issued' : 'Draft, waiting for you');
const drafts = (n) => `${n} ${n === 1 ? 'draft' : 'drafts'}`;

export function RecurringInvoices({ business }) {
  const { data, error } = useLoaded(() => recordsOf(business).list('recurring-invoices', {}), business.id);
  return (
    <>
      <p className="mb-4 text-sm"><Link to="/invoices">Back to invoices</Link></p>
      <Title intro="Each writes a draft on its day. You check the draft and issue it yourself. The app sends nothing.">Recurring invoices</Title>
      <Link to="/edit-recurring-invoice" className="button button-main">Add a recurring invoice</Link>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.items.length && <p className="muted mt-4">None yet.</p>}
      {data?.items.length > 0 && (
        <ul className="card mt-6 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
          {data.items.map((one) => (
            <li key={one.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
              <div className="min-w-0">
                <Link to={addressOf(one.id)} className="link break-words">{one.customerName}</Link>
                <p className="muted text-sm">{often(one)}{one.nextOn && `, next on ${dayText(one.nextOn)}`}</p>
              </div>
              <div className="shrink-0 text-sm sm:text-right">
                <p className="font-semibold">{total(one)}</p>
                <p className="muted">{stateText(one)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function EditRecurring({ business }) {
  const { value } = useAddress();
  const copied = value('copy'); // an invoice to repeat
  const id = value('id');
  const key = id ?? copied;
  const { data, error } = useLoaded(async () => ({ key, found: key ? await recordsOf(business).one(id ? 'recurring-invoices' : 'invoices', key) : null }), key);
  const back = <p className="mb-4 text-sm"><Link to={id ? addressOf(id) : copied ? `/invoice?id=${copied}` : '/recurring-invoices'}>Back</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (!data || data.key !== key) return <Loading />;
  if (id && data.found.enabled) return <>{back}<Title>Not available</Title><Notice>Switch this recurring invoice off before you change it.</Notice></>;
  return <>{back}<Title>{id ? 'Change this recurring invoice' : 'Add a recurring invoice'}</Title><DraftForm key={key ?? 'new'} kind="recurring-invoices" business={business} invoice={data.found} isCopy={!id} /></>;
}

export function Recurring({ business }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: one, error, reload } = useLoaded(() => records.one('recurring-invoices', id), id);
  const [added, setAdded] = useState(null);
  const back = <p className="mb-4 text-sm"><Link to="/recurring-invoices">Back to recurring invoices</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (one?.id !== id) return <Loading />;
  const act = (step) => async () => {
    const answer = await records.decideRecurring(one, step);
    if (step === 'remove') { navigate('/recurring-invoices'); return; }
    setAdded(step === 'start' ? answer.added : null);
    reload();
  };
  return (
    <>
      {back}
      <Title intro={`${often(one)}, ${total(one)}. ${stateText(one)}.`}>{one.customerName}</Title>
      <div className="mb-6 space-y-4">
        {one.resting && !one.over && <Notice kind="error">This rests, because the person who switched it on may no longer work with invoices. Switch it off and on again to continue. Days that passed in the meantime are left out.</Notice>}
        {added !== null && <Notice>It is on. {added ? `It wrote ${drafts(added)}.` : 'Nothing is due today.'}</Notice>}
        {!one.enabled && one.starts && <Notice>It is off. If you switch it on, the first draft is for {dayText(one.starts)}.</Notice>}
        {one.over && <Notice>Its last day has passed, so it writes nothing more.</Notice>}
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        {one.enabled ? <Step key="pause" label="Switch off" run={act('pause')} /> : one.starts && <Step key="start" label="Switch on" main run={act('start')} />}
        {!one.enabled && <Link to={`/edit-recurring-invoice?id=${id}`} className="button button-plain">Change</Link>}
        <Confirm label="Remove" question="Remove this recurring invoice? The invoices it wrote stay." yes="Yes, remove it" onYes={act('remove')} />
      </div>
      <Section title="What it writes">
        <dl className="grid gap-5 sm:grid-cols-2">
          {[
            ['Next draft', one.nextOn ? dayText(one.nextOn) : 'None'],
            ['First day', dayText(one.startsOn)],
            ['Last day', one.endsOn ? dayText(one.endsOn) : 'It goes on'],
            ['Days to pay', String(one.dueInDays)],
            ['Without tax', money({ amount: one.net, currency: one.currency })],
            ['Total', total(one)],
            one.message && ['Message', one.message],
            one.enabled && ['Switched on', `${timeText(one.enabledAt)}, by ${personName(business, one.enabledById)}`]
          ].filter(Boolean).map(([label, text]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{text}</dd></div>)}
        </dl>
        <ul className="mt-5 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {one.lines.map((line, index) => <li key={index} className="py-2 [overflow-wrap:anywhere]">{line.description}<span className="muted block text-sm">{line.quantity} × {money({ amount: line.unitPrice, currency: one.currency })}, tax {line.taxRate}%</span></li>)}
        </ul>
        <p className="muted mt-5 text-sm">The app looks every five minutes. A new day begins at midnight UTC. While it is off, days that pass are left out.</p>
      </Section>
      <Section title="Invoices it wrote">
        {one.invoices.length ? (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {one.invoices.map((invoice) => <li key={invoice.id} className="py-3"><Link to={`/invoice?id=${invoice.id}`}>{invoice.number ?? 'Draft'} for {dayText(invoice.recurringOn)}</Link><span className="muted text-sm"> · {total(invoice)} · {madeState(invoice)}</span></li>)}
          </ul>
        ) : <p className="muted text-sm">None yet.</p>}
        {one.written > one.invoices.length && <p className="muted mt-3 text-sm">The latest {one.invoices.length} of {one.written} are shown.</p>}
      </Section>
    </>
  );
}
