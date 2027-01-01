import React, { useId, useState } from 'react';
import { ApiError, recordsOf } from '../api.js';
import { Columns, Problem, Section, choices, dayText, personName, timeText, today, userId } from '../records.jsx';
import { navigate, useAddress } from '../router.js';
import { documentKinds } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useLoaded } from '../ui.jsx';
import { prepare, sizeText } from './Files.jsx';

// Small print has to stay readable, so these are kept larger than the images of a text.
const LONGEST_SIDE = 2600;
const validity = ({ validUntil }) => validUntil && `${validUntil < today() ? 'ended on' : 'valid until'} ${dayText(validUntil)}`;

function AddDocument({ business, subject, onAdded }) {
  const id = useId();
  const [file, setFile] = useState(null);
  const save = async ({ name, ...values }) => {
    if (!file) throw new ApiError(0, 'NOT_A_FILE');
    const data = await prepare(file, LONGEST_SIDE);
    if (data.size > 5e6) throw new ApiError(0, 'TOO_LARGE');
    const about = { ...subject, ...values, name: name || file.name.slice(-200) };
    onAdded(await recordsOf(business).addDocument(data, Object.fromEntries(Object.entries(about).filter(([, value]) => value))));
  };
  return (
    <Form button="Save document" onSend={save}>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">Image or PDF</label>
        <input id={id} type="file" accept="image/*,application/pdf" required className="input text-sm" aria-describedby={`${id}-hint`} onChange={(event) => setFile(event.target.files[0] ?? null)} />
        <p id={`${id}-hint`} className="muted mt-1.5 text-sm">Up to 5 MB. Everyone in this business can open it. It never appears on the website.</p>
      </div>
      <Columns>
        <Field label="Type" name="kind" options={choices(documentKinds)} choose="Choose a type" defaultValue="" required />
        <Field label="Name" name="name" maxLength={200} autoComplete="off" hint="Leave it empty to use the name of the file." />
        <Field label="Valid until" name="validUntil" type="date" hint="For example the last day of a contract. The home page shows it 30 days before." />
      </Columns>
      <Field label="Remarks" name="note" multiline maxLength={500} />
    </Form>
  );
}

/** The papers of one supplier, purchase, company or contact. */
export function Documents({ business, subject, mayAdd }) {
  const [adding, setAdding] = useState(false);
  const { data, error, reload } = useLoaded(() => recordsOf(business).list('documents', subject), JSON.stringify(subject));
  return (
    <Section title="Documents">
      <Problem error={error} />
      {data && !data.items.length && <p className="muted text-sm">None yet.</p>}
      {data?.items.length > 0 && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {data.items.map((item) => (
            <li key={item.id} className="py-3 [overflow-wrap:anywhere]">
              <Link to={`${item.companyId || item.contactId ? '/customer-document' : '/document'}?id=${item.id}`}>{item.name}</Link>
              <p className="muted text-sm">{[documentKinds[item.kind], validity(item), `added on ${timeText(item.createdAt)}`].filter(Boolean).join(' · ')}</p>
            </li>
          ))}
        </ul>
      )}
      {mayAdd && (
        <div className="mt-4">
          {adding ? (
            <>
              <AddDocument business={business} subject={subject} onAdded={() => { setAdding(false); reload(); }} />
              <button type="button" className="button button-plain mt-3" onClick={() => setAdding(false)}>Go back</button>
            </>
          ) : <button type="button" className="button button-plain" onClick={() => setAdding(true)}>Add a document</button>}
        </div>
      )}
    </Section>
  );
}

export function OneDocument({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: item, error } = useLoaded(() => records.one('documents', id), id);
  if (error) return <><Title>Not available</Title><Problem error={error} /></>;
  if (item?.id !== id) return <Loading />;
  const place = ['supplier', 'purchase', 'company', 'contact'].find((name) => item[name]);
  const [owner, home] = [item[place], `/${place}?id=${item[place].id}`];
  const mayDelete = business.can.includes(['company', 'contact'].includes(place) ? 'records.manage' : 'purchasing.manage') || (business.can.includes('records.write') && item.createdById === userId(business, user));
  const address = records.documentAddress(id);
  return (
    <>
      <p className="mb-4 break-words text-sm"><Link to={home}>Back to {owner.name}</Link></p>
      <Title intro={`${documentKinds[item.kind]}, ${sizeText(item.size)}. Added by ${personName(business, item.createdById)}, ${timeText(item.createdAt)}`}>{item.name}</Title>
      <section className="card space-y-4" aria-label="Document">
        {item.validUntil && (item.validUntil < today() ? <Notice>This ended on {dayText(item.validUntil)}.</Notice> : <p>Valid until {dayText(item.validUntil)}.</p>)}
        {item.note && <p className="whitespace-pre-line [overflow-wrap:anywhere]" dir="auto">{item.note}</p>}
        {item.type !== 'application/pdf' && <img src={address} alt={item.name} className="h-auto max-w-full rounded-xl" />}
        <a className="button button-main" href={address} download={item.name}>Download</a>
        <p className="muted text-sm">The app does not check files for viruses. Open only what you expected to get.</p>
      </section>
      {mayDelete && <div className="mt-6"><Confirm label="Delete" question={`Delete ${item.name} for good? It cannot be brought back.`} yes="Yes, delete it" onYes={async () => { await records.removeDocument(id); navigate(home); }} /></div>}
    </>
  );
}
