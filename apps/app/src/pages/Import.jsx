import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { readDemoFile } from '../demo.js';
import { currencies } from '../regions.js';
import { errorText, stages } from '../texts.js';
import { Field, Link, Notice, Title, useAction } from '../ui.jsx';

const BATCH = 20;
const groups = {
  own: ['Your leads', 'Added by you in the demo.'],
  changed: ['Sample leads that were changed', 'They came with the demo, and something in them was changed. Choose them only if they are real.'],
  sample: ['Unchanged sample leads', 'They came with the demo and are not real customers.']
};
const others = { invoices: 'invoices', campaigns: 'campaigns', faqs: 'questions and answers' };

function Lead({ lead, chosen, currency, shared, onChoose, onCurrency }) {
  return (
    <li className="py-3">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={chosen} onChange={(event) => onChoose(event.target.checked)} />
        <span className="min-w-0 break-words">
          <span className="font-semibold">{lead.company}</span>
          <span className="muted block text-sm">{[lead.contact, lead.phone, lead.city, lead.source, stages[lead.stage]].filter(Boolean).join(' · ')}</span>
          {lead.unknownStage && <span className="block text-sm">Its stage is unknown, so it starts at Discovery.</span>}
          {lead.unreadableAmount && <span className="block text-sm">Its amount “{lead.unreadableAmount}” cannot be used and is left out.</span>}
        </span>
      </label>
      {lead.amount && chosen && (
        <div className="ml-8 mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">{lead.amount}</span>
          <select aria-label={`Currency of ${lead.company}`} className="input w-auto max-w-full text-sm" value={currency} onChange={(event) => onCurrency(event.target.value)}>
            <option value="">{shared ? `As chosen above (${shared})` : 'Choose a currency'}</option>
            {currencies.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      )}
    </li>
  );
}

export function Import({ business, onChange }) {
  const [file, setFile] = useState(null);
  const [chosen, setChosen] = useState({});
  const [shared, setShared] = useState('');
  const [own, setOwn] = useState({});
  const [result, setResult] = useState(null);
  const { busy, error, run } = useAction();

  const open = async (event) => {
    const picked = event.target.files[0];
    if (!picked) return;
    const content = readDemoFile(await picked.text()) ?? { wrong: true };
    setFile(content);
    setResult(null);
    setOwn({});
    setShared('');
    setChosen(Object.fromEntries((content.leads ?? []).map((lead, n) => [n, lead.kind === 'own'])));
  };
  const numbered = file?.leads?.map((lead, n) => ({ ...lead, n })) ?? [];
  const selected = numbered.filter(({ n }) => chosen[n]);
  const missing = selected.filter(({ n, amount }) => amount && !(own[n] || shared));

  const send = () => run(async () => {
    const leads = selected.map(({ n, key, company, contact, phone, city, source, stage, amount }) => ({ key, company, contact, phone, city, source, stage, amount, currency: amount ? own[n] || shared : '' }));
    const total = { added: 0, skipped: 0, sent: leads.length };
    for (let start = 0; start < leads.length; start += BATCH) {
      const { added, skipped } = await recordsOf(business).importLeads(leads.slice(start, start + BATCH));
      total.added += added;
      total.skipped += skipped;
    }
    setResult(total);
    await onChange();
  });

  return (
    <>
      <p className="mb-4 text-sm"><Link to="/customers">Back to customers</Link></p>
      <Title intro="Your demo and its file stay unchanged. You see everything before anything is saved.">Bring leads over from the demo</Title>
      <section className="card max-w-3xl space-y-5">
        <p className="text-sm">In the demo, open Settings and choose “Download my data”. Then choose that file here.</p>
        <Field label="Data file from the demo" type="file" accept=".json,application/json" onChange={open} disabled={busy} />
        {file?.wrong && <Notice kind="error">This is not a data file from the AI4SMEs demo. Nothing was read or saved.</Notice>}
        {file?.unreadable && <Notice kind="error">Some leads in this file are damaged and cannot be shown here. Keep the file.</Notice>}
        {file?.others?.length > 0 && <Notice>The file also has {file.others.map(({ name, count }) => `${count} ${others[name]}`).join(', ')} of yours. They cannot be brought over yet, so keep the file.</Notice>}
        {file?.leads && !file.leads.length && <p>There are no leads in this file.</p>}
        {result && (
          <Notice>
            {result.added === 1 ? '1 lead was added.' : `${result.added} leads were added.`}
            {result.skipped > 0 && ` ${result.skipped} had been added before and ${result.skipped === 1 ? 'was' : 'were'} skipped.`}
            {result.added + result.skipped !== result.sent && ` ${result.sent} were expected, so please check the list.`} <Link to="/deals">See your deals</Link>
          </Notice>
        )}
        {numbered.length > 0 && !result && (
          <>
            {numbered.some(({ amount }) => amount) && <Field label="Currency of the amounts" options={currencies} choose="Choose a currency" value={shared} onChange={(event) => setShared(event.target.value)} hint={`The demo did not save a currency with each amount.${/^[A-Z]{3}$/.test(file.currency) ? ` Its settings last said ${file.currency}, which may not be what you meant.` : ''} You can choose a different one for a single lead below. Nothing is converted.`} />}
            {Object.entries(groups).map(([kind, [title, about]]) => {
              const leads = numbered.filter((lead) => lead.kind === kind);
              return leads.length > 0 && (
                <section key={kind} aria-label={title}>
                  <h2 className="font-bold">{title} ({leads.length})</h2>
                  <p className="muted text-sm">{about}</p>
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                    {leads.map((lead) => <Lead key={lead.n} lead={lead} shared={shared} chosen={chosen[lead.n]} currency={own[lead.n] ?? ''} onChoose={(yes) => setChosen({ ...chosen, [lead.n]: yes })} onCurrency={(value) => setOwn({ ...own, [lead.n]: value })} />)}
                  </ul>
                </section>
              );
            })}
            {error && <Notice kind="error">{errorText(error)} You can safely start again: leads that were already added are skipped.</Notice>}
            {missing.length > 0 && <p className="text-sm">Choose a currency for {missing.length === 1 ? 'the amount' : `${missing.length} amounts`} first.</p>}
            <button type="button" className="button button-main" disabled={busy || !selected.length || missing.length > 0} onClick={send}>{busy ? 'One moment…' : `Add ${selected.length} ${selected.length === 1 ? 'lead' : 'leads'} to ${business.name}`}</button>
          </>
        )}
      </section>
    </>
  );
}
