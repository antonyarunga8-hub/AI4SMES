import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { readDemoFile } from '../demo.js';
import { dayText, today } from '../records.jsx';
import { currencies } from '../regions.js';
import { errorText, stages } from '../texts.js';
import { Field, Link, Notice, Title, useAction } from '../ui.jsx';

const BATCH = 20;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const groups = {
  own: ['Your', 'Added by you in the demo.'],
  changed: ['Changed sample', 'They came with the demo, and something in them was changed. Choose them only if they are real.'],
  sample: ['Unchanged sample', 'They came with the demo and are not real.']
};

const KINDS = {
  leads: {
    one: 'lead', many: 'leads', back: ['/customers', 'Back to customers'], after: ['/deals', 'See your deals'],
    about: 'Each lead becomes a company, a contact and a deal.',
    needs: 'records.manage', to: '/import',
    name: (lead) => lead.company,
    details: (lead) => [lead.contact, lead.phone, lead.city, lead.source, stages[lead.stage]],
    remarks: (lead) => [lead.unknownStage && 'Its stage is unknown, so it starts at Discovery.', lead.unreadableAmount && `Its amount “${lead.unreadableAmount}” cannot be used and is left out.`],
    send: ({ key, company, contact, phone, city, source, stage, amount }, currency) => ({ key, company, contact, phone, city, source, stage, amount, currency: amount ? currency : '' })
  },
  invoices: {
    one: 'invoice', many: 'invoices', back: ['/invoices', 'Back to invoices'], after: ['/invoices', 'See your invoices'],
    about: 'Each invoice keeps its number and date, and cannot be changed afterwards. The demo recorded no tax and no due date, so none is added, and nothing counts as overdue.',
    needs: 'finance.manage', to: '/import-invoices',
    name: (invoice) => `${invoice.number} · ${invoice.client}`,
    details: (invoice) => [invoice.issuedOn && dayText(invoice.issuedOn), invoice.category, invoice.phone, invoice.paid ? 'Paid' : 'Not paid'],
    remarks: (invoice) => [invoice.problem && `${invoice.problem} It cannot be brought over.`],
    send: ({ key, number, client, phone, category, issuedOn, amount }, currency, paidOn) => ({ key, number, client, phone, category, issuedOn, amount, currency, paidOn })
  },
  faqs: {
    one: 'question', many: 'questions', back: ['/content?show=question', 'Back to questions'], after: ['/content?show=question', 'See your questions'],
    about: 'Each question arrives with its answer as a draft, so someone can check it first.',
    needs: 'content.manage', to: '/import-questions',
    name: (item) => item.question,
    details: (item) => [item.answer, item.category],
    remarks: (item) => [item.problem && `${item.problem} It cannot be brought over.`],
    send: ({ key, question, answer, category }) => ({ key, question, answer, category })
  },
  campaigns: {
    one: 'campaign', many: 'campaigns', back: ['/posts', 'Back to posts'], after: ['/posts', 'See your posts'],
    about: 'Each one was a text for one channel, so it becomes a post here: a draft without a day. The demo posted nothing.',
    needs: 'content.manage', to: '/import-campaigns',
    name: (item) => item.name,
    details: (item) => [item.platform, item.savedOn && `Saved on ${dayText(item.savedOn)}`],
    remarks: (item) => [item.problem && `${item.problem} It cannot be brought over.`],
    send: ({ key, platform, text, savedOn }) => ({ key, platform, text, savedOn })
  }
};

function Item({ what, item, chosen, currency, shared, paidOn, sharedDay, onChoose, onCurrency, onDay }) {
  const name = what.name(item);
  return (
    <li className="py-3">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={chosen} disabled={Boolean(item.problem)} onChange={(event) => onChoose(event.target.checked)} />
        <span className="min-w-0 break-words">
          <span className="font-semibold">{name}</span>
          <span className="muted block text-sm">{what.details(item).filter(Boolean).join(' · ')}</span>
          {what.remarks(item).filter(Boolean).map((remark) => <span key={remark} className="block text-sm">{remark}</span>)}
        </span>
      </label>
      {item.amount && chosen && (
        <div className="ml-8 mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">{item.amount}</span>
          <select aria-label={`Currency of ${name}`} className="input w-auto max-w-full text-sm" value={currency} onChange={(event) => onCurrency(event.target.value)}>
            <option value="">{shared ? `As chosen above (${shared})` : 'Choose a currency'}</option>
            {currencies.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
          {item.paid && <label className="flex flex-wrap items-center gap-2">Paid on<input type="date" aria-label={`Payment date of ${name}`} className="input w-auto text-sm" max={today()} value={paidOn || sharedDay} onChange={(event) => onDay(event.target.value)} /></label>}
        </div>
      )}
    </li>
  );
}

/** Brings leads or invoices over from the demo's data file. */
export function Import({ kind, business, onChange }) {
  const what = KINDS[kind];
  const [file, setFile] = useState(null);
  const [chosen, setChosen] = useState({});
  const [shared, setShared] = useState('');
  const [own, setOwn] = useState({});
  const [sharedDay, setSharedDay] = useState('');
  const [days, setDays] = useState({});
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
    setDays({});
    setSharedDay('');
    setChosen(Object.fromEntries((content[kind]?.items ?? []).map((item, n) => [n, item.kind === 'own' && !item.problem])));
  };
  const numbered = file?.[kind]?.items.map((item, n) => ({ ...item, n })) ?? [];
  const selected = numbered.filter(({ n }) => chosen[n]);
  const dayOf = ({ n, paid }) => (paid ? days[n] || sharedDay : '');
  const noCurrency = selected.filter(({ n, amount }) => amount && !(own[n] || shared)).length;
  const noDay = selected.filter((item) => item.paid && !dayOf(item)).length;
  const elsewhere = Object.entries(KINDS).filter(([other]) => other !== kind).map(([other, about]) => ({ ...about, n: file?.[other]?.items.filter((item) => item.kind === 'own').length ?? 0 })).filter(({ n }) => n);

  const send = () => run(async () => {
    // The demo lists the newest first. The oldest is added first here.
    const items = selected.map((item) => what.send(item, own[item.n] || shared, dayOf(item))).reverse();
    const total = { added: 0, skipped: 0, sent: items.length, renumbered: [] };
    for (let start = 0; start < items.length; start += BATCH) {
      const { added, skipped, renumbered = [] } = await recordsOf(business).importDemo(kind, items.slice(start, start + BATCH));
      total.added += added;
      total.skipped += skipped;
      total.renumbered.push(...renumbered);
    }
    setResult(total);
    await onChange();
  });

  return (
    <>
      <p className="mb-4 text-sm"><Link to={what.back[0]}>{what.back[1]}</Link></p>
      <Title intro="Your demo and its file stay unchanged. You see everything before anything is saved.">{`Bring ${what.many} over from the demo`}</Title>
      <section className="card max-w-3xl space-y-5">
        <p className="text-sm">In the demo, open Settings and choose “Download my data”. Then choose that file here. {what.about}</p>
        <Field label="Data file from the demo" type="file" accept=".json,application/json" onChange={open} disabled={busy} />
        {file?.wrong && <Notice kind="error">This is not a data file from the AI4SMEs demo. Nothing was read or saved.</Notice>}
        {file?.[kind]?.damaged && <Notice kind="error">Some {what.many} in this file are damaged and cannot be shown here. Keep the file.</Notice>}
        {elsewhere.map(({ n, one, many, needs, to }) => <Notice key={to}>The file also has {count(n, one, many)} of yours. {business.can.includes(needs) ? <Link to={to}>Bring {n === 1 ? 'it' : 'them'} over separately</Link> : 'Your role cannot bring these over.'}</Notice>)}
        {file && !file.wrong && !numbered.length && <p>There are no {what.many} in this file.</p>}
        {result && (
          <Notice>
            {count(result.added, `${what.one} was`, `${what.many} were`)} added.
            {result.skipped > 0 && ` ${result.skipped} had been added before and ${result.skipped === 1 ? 'was' : 'were'} skipped.`}
            {result.renumbered.map(({ from, to }) => ` The number ${from} was already used, so this one is saved as ${to}.`)}
            {result.added + result.skipped !== result.sent && ` ${result.sent} were expected, so please check the list.`} <Link to={what.after[0]}>{what.after[1]}</Link>
          </Notice>
        )}
        {numbered.length > 0 && !result && (
          <>
            {numbered.some(({ amount }) => amount) && <Field label="Currency of the amounts" options={currencies} choose="Choose a currency" value={shared} onChange={(event) => setShared(event.target.value)} hint={`The demo did not save a currency with each amount.${/^[A-Z]{3}$/.test(file.currency) ? ` Its settings last said ${file.currency}, which may not be what you meant.` : ''} You can choose a different one for a single ${what.one} below. Nothing is converted.`} />}
            {selected.some(({ paid }) => paid) && <Field label="Day the paid ones were paid" type="date" max={today()} value={sharedDay} onChange={(event) => setSharedDay(event.target.value)} hint="The demo did not save when a payment arrived. You can choose a different day for a single invoice below." />}
            {Object.entries(groups).map(([group, [title, about]]) => {
              const items = numbered.filter((item) => item.kind === group);
              return items.length > 0 && (
                <section key={group} aria-label={`${title} ${what.many}`}>
                  <h2 className="font-bold">{title} {what.many} ({items.length})</h2>
                  <p className="muted text-sm">{about}</p>
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                    {items.map((item) => (
                      <Item key={item.n} {...{ what, item, shared, sharedDay }} chosen={chosen[item.n]} currency={own[item.n] ?? ''} paidOn={days[item.n] ?? ''}
                        onChoose={(yes) => setChosen({ ...chosen, [item.n]: yes })} onCurrency={(value) => setOwn({ ...own, [item.n]: value })} onDay={(value) => setDays({ ...days, [item.n]: value })} />
                    ))}
                  </ul>
                </section>
              );
            })}
            {error && <Notice kind="error">{errorText(error)} You can safely start again: {what.many} that were already added are skipped.</Notice>}
            {noCurrency > 0 && <p className="text-sm">Choose a currency for {noCurrency === 1 ? 'the amount' : `${noCurrency} amounts`} first.</p>}
            {noDay > 0 && <p className="text-sm">Choose the payment day of {count(noDay, 'paid invoice', 'paid invoices')} first.</p>}
            <button type="button" className="button button-main" disabled={busy || !selected.length || noCurrency > 0 || noDay > 0} onClick={send}>{busy ? 'One moment…' : `Add ${count(selected.length, what.one, what.many)} to ${business.name}`}</button>
          </>
        )}
      </section>
    </>
  );
}
