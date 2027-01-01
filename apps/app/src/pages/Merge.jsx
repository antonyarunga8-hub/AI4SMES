import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Picker, Problem, Section, timeText } from '../records.jsx';
import { countryName } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { labels } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useLoaded } from '../ui.jsx';

const KINDS = {
  companies: { one: 'company', screen: '/company', fields: ['name', 'website', 'email', 'phone', 'city', 'countryCode'] },
  contacts: { one: 'contact', screen: '/contact', fields: ['name', 'jobTitle', 'email', 'phone', 'source', 'companyId'] }
};
const shown = (record, field) => (field === 'companyId' ? record.company?.name : field === 'countryCode' ? record.countryCode && countryName(record.countryCode) : record[field]) ?? '';
const MOVES = { contacts: ['contact', 'contacts'], deals: ['deal', 'deals'], tasks: ['task', 'tasks'], notes: ['entry in the history', 'entries in the history'], documents: ['document', 'documents'] };
const listed = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]);

/** Two records of the same customer become one: choose the other, choose which stays, look, then merge. */
export function Merge({ kind, business }) {
  const address = useAddress();
  const [id, other] = [address.value('id') ?? '', address.value('with') ?? ''];
  const what = KINDS[kind];
  const { data: record, error } = useLoaded(() => recordsOf(business).one(kind, id), id);
  const [same, setSame] = useState(false);
  if (error) return <><Title>Not available</Title><Problem error={error} /></>;
  if (record?.id !== id) return <Loading />;
  return (
    <>
      <p className="mb-4 text-sm"><Link to={`${what.screen}?id=${id}`}>Back to {record.name}</Link></p>
      <Title intro={`For a ${what.one} that was saved twice. You see everything before anything changes.`}>{`Merge ${record.name}`}</Title>
      {other ? <Choice key={`${id}|${other}`} {...{ kind, business, id, other }} /> : (
        <Section title={`Which ${what.one} is the same?`}>
          <Form button="Continue" onSend={async ({ other: chosen }) => { setSame(chosen === id); if (chosen && chosen !== id) navigate(`/merge-${kind}?id=${id}&with=${chosen}`); }}>
            <Picker label={`Other ${what.one}`} name="other" kind={kind} business={business} />
          </Form>
          {same && <div className="mt-4"><Notice kind="error">This is the record you came from. Choose the other one.</Notice></div>}
        </Section>
      )}
    </>
  );
}

function Choice({ kind, business, id, other }) {
  const what = KINDS[kind];
  const records = recordsOf(business);
  const [swapped, setSwapped] = useState(false);
  const [keepId, fromId] = swapped ? [other, id] : [id, other];
  const { data, error } = useLoaded(() => records.lookAtMerge(kind, keepId, fromId), keepId);
  const [chosen, setChosen] = useState({});
  if (error) return <Problem error={error} />;
  if (data?.keep.id !== keepId) return <Loading />;
  const { keep, from, moves } = data;
  // Values that only one of the two has are simply kept. A choice is remembered as the id of the record it comes from.
  const [clear, open] = [[], []];
  for (const field of what.fields) {
    const values = [keep, from].map((record) => shown(record, field));
    if (values[0] && values[1] && (values[0] !== values[1] || (field === 'companyId' && keep.companyId !== from.companyId))) open.push(field);
    else if (values[0] || values[1]) clear.push([field, values[0] || values[1]]);
  }
  const take = what.fields.filter((field) => (open.includes(field) ? chosen[field] === from.id : !shown(keep, field) && shown(from, field)));
  const parts = Object.entries(moves).filter(([, n]) => n).map(([name, n]) => `${n} ${MOVES[name][n === 1 ? 0 : 1]}`);
  return (
    <>
      <Section title="Which record stays?">
        <fieldset className="min-w-0 space-y-3">
          <legend className="sr-only">Which record stays?</legend>
          {(swapped ? [from, keep] : [keep, from]).map((record) => (
            <label key={record.id} className="flex items-start gap-3">
              <input type="radio" name="keep" className="mt-1 h-5 w-5 shrink-0" checked={record.id === keepId} onChange={() => setSwapped(record.id === other)} />
              <span className="min-w-0 break-words"><span className="font-semibold">{record.name}</span><span className="muted block text-sm">{[...what.fields.slice(1).map((field) => shown(record, field)).filter(Boolean), `added ${timeText(record.createdAt)}`].join(' · ')}</span></span>
            </label>
          ))}
        </fieldset>
      </Section>
      <Section title="Values">
        {open.length > 0 && (
          <div className="space-y-5">
            <p className="text-sm">These are different. Choose which one to keep. The other one is written into the history.</p>
            {open.map((field) => (
              <Field key={field} label={field === 'companyId' ? 'Company' : labels[field]} value={chosen[field] ?? keep.id} onChange={(event) => setChosen({ ...chosen, [field]: event.target.value })}
                options={[keep, from].map((record) => ({ value: record.id, label: shown(record, field) }))} />
            ))}
          </div>
        )}
        {clear.length > 0 && <dl className={`grid gap-5 sm:grid-cols-2 ${open.length ? 'mt-6' : ''}`}>{clear.map(([field, value]) => <div key={field} className="min-w-0"><dt className="muted text-sm">{field === 'companyId' ? 'Company' : labels[field]}</dt><dd className="mt-0.5 break-words">{value}</dd></div>)}</dl>}
      </Section>
      <Section title="What happens">
        <ul className="list-disc space-y-2 break-words pl-5 text-sm">
          <li>{parts.length ? `${listed(parts)} of ${from.name} ${Object.values(moves).reduce((a, b) => a + b) === 1 ? 'moves' : 'move'} to ${keep.name}. Archived and finished ones are included.` : `${from.name} has no deals, tasks, history or documents to move.`}</li>
          <li>{from.name} is archived, not deleted. You can restore it, but what was moved stays with {keep.name}.</li>
          <li>Invoices and quotes stay exactly as they were written.</li>
        </ul>
        <div className="mt-5">
          <Confirm key={keepId} label="Merge" question={`Merge ${from.name} into ${keep.name}? There is no single step to undo this.`} yes="Yes, merge" onYes={async () => { await records.merge(kind, keep, from, take); navigate(`${what.screen}?id=${keep.id}`); }} />
        </div>
      </Section>
    </>
  );
}
