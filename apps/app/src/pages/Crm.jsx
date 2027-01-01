import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Pages, Picker, Problem, Section, choices, dayText, money, people, personName, timeText, today, useSearch, userId } from '../records.jsx';
import { countries, countryName, currencies } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { noteKinds, roles, stages } from '../texts.js';
import { Attention } from './Automations.jsx';
import { Unpaid } from './Finance.jsx';
import { DealQuotes } from './Quotes.jsx';
import { Documents } from './Documents.jsx';
import { PurchasingTabs, SupplierHistory } from './Purchasing.jsx';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useAction, useLoaded } from '../ui.jsx';

const KINDS = {
  contacts: { one: 'contact', field: 'contactId', add: 'Add contact' },
  companies: { one: 'company', field: 'companyId', add: 'Add company' },
  deals: { one: 'deal', field: 'dealId', add: 'Add deal' },
  suppliers: { one: 'supplier', field: 'supplierId', add: 'Add supplier' }
};
const mayManage = (business, kind) => business.can.includes(kind === 'suppliers' ? 'purchasing.manage' : 'records.manage');
const addressOf = (kind, id) => `/${KINDS[kind].one}?id=${id}`;

function Fields({ kind, business, record = {}, me }) {
  const text = (name, label, rest) => <Field label={label} name={name} maxLength={200} defaultValue={record[name] ?? ''} autoComplete="off" {...rest} />;
  if (kind === 'companies') return (
    <Columns>
      {text('name', 'Name', { required: true })}
      {text('website', 'Website', { inputMode: 'url' })}
      {text('email', 'Email', { type: 'email' })}
      {text('phone', 'Phone', { type: 'tel' })}
      {text('city', 'City', { maxLength: 100 })}
      <Field label="Country" name="countryCode" options={countries} choose="No country" defaultValue={record.countryCode ?? ''} />
    </Columns>
  );
  if (kind === 'contacts') return (
    <Columns>
      {text('name', 'Name', { required: true })}
      {text('jobTitle', 'Job title', { maxLength: 100 })}
      {text('email', 'Email', { type: 'email' })}
      {text('phone', 'Phone', { type: 'tel' })}
      {text('source', 'Source', { maxLength: 100, hint: 'Where they came from, for example a referral.' })}
      <Picker label="Company" name="companyId" kind="companies" business={business} chosen={record.company} />
    </Columns>
  );
  if (kind === 'suppliers') return (
    <Columns>
      {text('name', 'Name', { required: true })}
      {text('category', 'Category', { maxLength: 100, hint: 'For example packaging or cleaning.' })}
      <Field label="Products and services" name="offers" multiline maxLength={2000} defaultValue={record.offers ?? ''} />
      {text('paymentTerms', 'Payment terms', { maxLength: 300, hint: 'For example 30 days after the invoice.' })}
      {text('contactName', 'Contact person')}
      {text('email', 'Email', { type: 'email' })}
      {text('phone', 'Phone', { type: 'tel' })}
      {text('website', 'Website', { inputMode: 'url' })}
      {text('city', 'City', { maxLength: 100 })}
      <Field label="Country" name="countryCode" options={countries} choose="No country" defaultValue={record.countryCode ?? ''} />
      {mayManage(business, kind) && <Field label="Checked on" name="checkedOn" type="date" max={today()} defaultValue={record.checkedOn ?? ''} hint="Only if you checked yourself that this supplier is real. The app cannot do that." />}
      {mayManage(business, kind) && text('checkNote', 'How you checked', { maxLength: 300, hint: 'For example a visit, or an official register.' })}
    </Columns>
  );
  const members = people(business);
  if (record.ownerId && !members.some((m) => m.value === record.ownerId)) members.push({ value: record.ownerId, label: 'A former member' });
  return (
    <Columns>
      {text('name', 'Name', { required: true, hint: 'What you are selling, for example “Website for Hotel Adler”.' })}
      {text('amount', 'Amount', { inputMode: 'decimal', maxLength: 18, hint: 'For example 1250.50. Leave it empty if you do not know yet.' })}
      <Field label="Currency" name="currency" options={currencies} defaultValue={record.currency ?? business.currency} />
      <Field label="Stage" name="stage" options={choices(stages)} defaultValue={record.stage ?? 'discovery'} />
      {record.stage === 'lost' && text('lostReason', 'Why it was lost')}
      <Field label="Expected close" name="expectedClose" type="date" defaultValue={record.expectedClose ?? ''} />
      {text('source', 'Source', { maxLength: 100 })}
      <Field label="Responsible" name="ownerId" options={members} choose="Nobody" defaultValue={record.id ? record.ownerId ?? '' : me} />
      <Picker label="Company" name="companyId" kind="companies" business={business} chosen={record.company} />
      <Picker label="Contact" name="contactId" kind="contacts" business={business} chosen={record.contact} />
      <Picker label="Campaign that brought it" name="campaignId" kind="campaigns" business={business} chosen={record.campaign} />
    </Columns>
  );
}

/** The same details for someone who cannot change them. */
function Facts({ kind, business, record }) {
  const link = (to, item) => item && <Link to={addressOf(to, item.id)}>{item.name}</Link>;
  const facts = {
    companies: () => [['Website', record.website], ['Email', record.email], ['Phone', record.phone], ['City', record.city], ['Country', record.countryCode && countryName(record.countryCode)]],
    suppliers: () => [['Category', record.category], ['Products and services', record.offers], ['Payment terms', record.paymentTerms], ['Contact person', record.contactName], ['Email', record.email], ['Phone', record.phone], ['Website', record.website], ['City', record.city], ['Country', record.countryCode && countryName(record.countryCode)]],
    contacts: () => [['Job title', record.jobTitle], ['Email', record.email], ['Phone', record.phone], ['Source', record.source], ['Company', link('companies', record.company)]],
    deals: () => [['Amount', record.amount && money(record)], ['Stage', stages[record.stage]], ['Why it was lost', record.lostReason], ['Expected close', record.expectedClose && dayText(record.expectedClose)], ['Source', record.source],
      ['Responsible', personName(business, record.ownerId)], ['Company', link('companies', record.company)], ['Contact', link('contacts', record.contact)], ['Campaign that brought it', record.campaign && <Link to={`/campaign?id=${record.campaign.id}`}>{record.campaign.name}</Link>]]
  }[kind]().filter(([, value]) => value);
  return facts.length
    ? <dl className="grid gap-5 sm:grid-cols-2">{facts.map(([label, value]) => <div key={label}><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 break-words">{value}</dd></div>)}</dl>
    : <p className="muted text-sm">Nothing more is saved.</p>;
}

// A currency without an amount says nothing.
const clean = ({ allowDuplicate, ...values }) => ({ ...values, ...('amount' in values && !values.amount ? { currency: '' } : {}), ...(allowDuplicate ? { allowDuplicate: true } : {}) });

function AddRecord({ kind, business, user, onCancel }) {
  const add = async (values) => navigate(addressOf(kind, (await recordsOf(business).add(kind, clean(values))).id));
  const duplicate = (error) => error.code === 'DUPLICATE' && (
    <Notice kind="error">
      This may already be saved as <Link to={addressOf(kind, error.existing.id)}>{error.existing.name}</Link>. Nothing was added.
      <button name="allowDuplicate" value="yes" className="button button-plain mt-3">Add it anyway</button>
    </Notice>
  );
  return (
    <Section title={KINDS[kind].add}>
      <Form button="Save" onSend={add} onError={(error) => duplicate(error) || <Problem error={error} />}>
        <Fields kind={kind} business={business} me={userId(business, user)} />
      </Form>
      <button type="button" className="button button-plain mt-3" onClick={onCancel}>Cancel</button>
    </Section>
  );
}

export function Customers({ business, user }) {
  const kind = useAddress().value('show') === 'companies' ? 'companies' : 'contacts';
  return <CustomerList key={kind} {...{ kind, business, user }} />;
}

export const Suppliers = (props) => <CustomerList {...props} kind="suppliers" />;

function CustomerList({ kind, business, user }) {
  const { typed, setTyped, words } = useSearch();
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const { data, error } = useLoaded(() => recordsOf(business).list(kind, { search: words, page, archived: archived ? 1 : 0 }), `${words}|${page}|${archived}`);
  return (
    <>
      <Title>{kind === 'suppliers' ? 'Suppliers' : 'Customers'}</Title>
      <div className="flex flex-wrap items-center gap-2">
        {kind === 'suppliers' ? <PurchasingTabs current="/suppliers" /> : ['contacts', 'companies'].map((other) => <Link key={other} to={`/customers?show=${other}`} aria-current={other === kind ? 'true' : undefined} className={`button ${other === kind ? 'button-main' : 'button-plain'}`}>{other === 'contacts' ? 'Contacts' : 'Companies'}</Link>)}
        <span className="flex-1" />
        {!adding && business.can.includes('records.write') && <button type="button" className="button button-main" onClick={() => setAdding(true)}>{KINDS[kind].add}</button>}
      </div>
      {adding && <AddRecord {...{ kind, business, user }} onCancel={() => setAdding(false)} />}
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-60"><Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={archived} onChange={(event) => { setArchived(event.target.checked); setPage(1); }} />Archived only</label>
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || archived ? 'Nothing found.' : `No ${kind} yet.`}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? KINDS[kind].one : kind}</p>
          <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
            {data.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
                <Link to={addressOf(kind, item.id)} className="link min-w-0 break-words">{item.name}</Link>
                <span className="muted min-w-0 break-words text-sm">{[item.company?.name, item.category, item.city, item.countryCode && countryName(item.countryCode), item.email ?? item.phone, kind === 'suppliers' && item.checkedOn && 'checked'].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
          <Pages {...data} onPage={setPage} />
        </>
      )}
      {kind !== 'suppliers' && business.can.includes('records.manage') && <><p className="mt-6 text-sm"><Link to={`/import-${kind}`}>Import {kind} from a CSV file</Link></p><p className="mt-3 text-sm"><Link to="/import">Bring leads over from the demo</Link></p></>}
      {mayManage(business, kind) && !archived && data?.total > 0 && <p className="mt-3 text-sm"><a className="link" href={recordsOf(business).exportAddress(kind)} download>Download all {kind} as CSV</a></p>}
    </>
  );
}

function Task({ task, business, onChange }) {
  const { busy, error, run } = useAction();
  const subject = [['deals', task.deal], ['contacts', task.contact], ['companies', task.company], ['suppliers', task.supplier]].find(([, item]) => item);
  const late = !task.doneAt && task.dueOn && task.dueOn < today();
  return (
    <li className="py-3">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={Boolean(task.doneAt)} disabled={busy || !business.can.includes('records.write')} onChange={(event) => { const done = event.target.checked; run(async () => { await recordsOf(business).change('tasks', task, { done }); onChange(); }); }} />
        <span className="min-w-0 break-words font-semibold">{task.name}</span>
      </label>
      <p className="muted ml-8 text-sm">
        {task.dueOn && <span className={late ? 'font-semibold text-red-700 dark:text-red-300' : ''}>{late ? 'Overdue since' : 'Due'} {dayText(task.dueOn)} · </span>}
        {personName(business, task.assigneeId)}
        {subject && <> · <Link to={addressOf(subject[0], subject[1].id)}>{subject[1].name}</Link></>}
      </p>
      <Problem error={error} />
    </li>
  );
}

const TaskList = ({ tasks, ...rest }) => <ul className="divide-y divide-slate-200 dark:divide-slate-800">{tasks.map((task) => <Task key={task.id + task.updatedAt} task={task} {...rest} />)}</ul>;

function AddTask({ business, user, subject = {}, onChange }) {
  return (
    <Form button="Add task" onSend={async (values, form) => { await recordsOf(business).add('tasks', { ...values, ...subject }); form.reset(); onChange(); }}>
      <Field label="New task" name="name" maxLength={200} autoComplete="off" required />
      <Columns>
        <Field label="Due" name="dueOn" type="date" />
        <Field label="Assigned to" name="assigneeId" options={people(business)} choose="Nobody" defaultValue={userId(business, user)} />
      </Columns>
    </Form>
  );
}

export function Tasks({ business, user }) {
  const [mine, setMine] = useState(true);
  const [done, setDone] = useState(false);
  const { data, error, reload } = useLoaded(() => recordsOf(business).list('tasks', { mine: mine ? 1 : 0, done: done ? 1 : 0 }), `${mine}|${done}`);
  const box = (label, checked, change) => <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={checked} onChange={(event) => change(event.target.checked)} />{label}</label>;
  return (
    <>
      <Title>Tasks</Title>
      <p className="mb-4 text-sm"><Link to="/automations">Automatic tasks</Link></p>
      <div className="flex flex-wrap gap-6">{box('Only mine', mine, setMine)}{box('Completed', done, setDone)}</div>
      <Problem error={error} />
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-2">{done ? 'No completed tasks.' : 'No open tasks.'}</p>}
      {data?.total > 0 && <div className="card mt-2 py-1 sm:py-2"><TaskList tasks={data.items} business={business} onChange={reload} /></div>}
      {data?.total > data?.items.length && <p className="muted mt-2 text-sm">The first {data.items.length} of {data.total} are shown.</p>}
      {business.can.includes('records.write') && <Section title="Add a task"><AddTask {...{ business, user }} onChange={reload} /></Section>}
    </>
  );
}

function DealCard({ deal, business, onChange }) {
  const { busy, error, run } = useAction();
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-night-card">
      <Link to={addressOf('deals', deal.id)} className="link break-words">{deal.name}</Link>
      <p className="muted break-words text-sm">{[deal.company?.name, deal.contact?.name].filter(Boolean).join(' · ')}</p>
      {deal.amount && <p className="mt-1 text-sm font-semibold">{money(deal)}</p>}
      {deal.expectedClose && !deal.closedAt && <p className="muted text-sm">Expected {dayText(deal.expectedClose)}</p>}
      {business.can.includes('records.write') && <select aria-label={`Stage of ${deal.name}`} className="input mt-2 text-sm" value={deal.stage} disabled={busy} onChange={(event) => { const stage = event.target.value; run(async () => { await recordsOf(business).change('deals', deal, { stage }); onChange(); }); }}>
        {choices(stages).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>}
      <Problem error={error} />
    </li>
  );
}

export function Pipeline({ business, user }) {
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(50);
  const { data, error, reload } = useLoaded(() => recordsOf(business).pipeline(limit), limit);
  const more = data?.some((s) => s.deals.length < s.count);
  return (
    <>
      <Title>Deals</Title>
      {!adding && business.can.includes('records.write') && <button type="button" className="button button-main" onClick={() => setAdding(true)}>Add deal</button>}
      {adding && <AddRecord kind="deals" {...{ business, user }} onCancel={() => setAdding(false)} />}
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && (
        <div className="mt-2 grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {data.map(({ stage, count, totals, deals }) => (
            <section key={stage} aria-label={stages[stage]} className="min-w-0 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900">
              <h2 className="font-bold">{stages[stage]} <span className="muted font-normal">({count})</span></h2>
              {totals.map((total) => <p key={total.currency} className="text-sm">{money(total)}</p>)}
              <ul className="mt-3 space-y-2">{deals.map((deal) => <DealCard key={deal.id + deal.updatedAt} deal={deal} business={business} onChange={reload} />)}</ul>
            </section>
          ))}
        </div>
      )}
      {more && (limit < 500 ? <button type="button" className="button button-plain mt-4" onClick={() => setLimit(limit + 50)}>Show more</button> : <p className="muted mt-4 text-sm">The newest 500 deals of each stage are shown.</p>)}
      {business.can.includes('records.manage') && data?.some((s) => s.count) && <p className="mt-6 text-sm"><a className="link" href={recordsOf(business).exportAddress('deals')} download>Download all deals as CSV</a></p>}
    </>
  );
}

const Related = ({ kind, items }) => (items.length
  ? <ul className="space-y-2">{items.map((item) => <li key={item.id} className="break-words"><Link to={addressOf(kind, item.id)}>{item.name}</Link>{item.stage && <span className="muted text-sm"> · {stages[item.stage]}{item.amount && ` · ${money(item)}`}</span>}</li>)}</ul>
  : <p className="muted text-sm">None yet.</p>);

/** One contact, company, deal or supplier, with everything that belongs to it. */
export function Record({ kind, business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.one(kind, id), `${kind}|${id}`);
  const [saved, setSaved] = useState(null);
  const back = <p className="mb-4 text-sm"><Link to={{ deals: '/deals', suppliers: '/suppliers' }[kind] ?? `/customers?show=${kind}`}>Back to {kind}</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (data?.id !== id) return <Loading />;
  const subject = { [KINDS[kind].field]: id };
  const mayChange = business.can.includes('records.write');
  const mayArchive = mayManage(business, kind) || (mayChange && data.createdById === userId(business, user));
  const mayAdd = mayChange && !data.archivedAt;
  const archive = (archived) => async () => { await records.change(kind, data, { archived }); setSaved(null); reload(); };
  return (
    <>
      {back}
      <Title intro={`Added by ${personName(business, data.createdById)}, ${timeText(data.createdAt)}`}>{data.name}</Title>
      {data.archivedAt && (
        <div className="space-y-4"><Notice>{data.mergedInto ? <>This {KINDS[kind].one} was merged into <Link to={addressOf(kind, data.mergedInto.id)}>{data.mergedInto.name}</Link>. Its deals, tasks, history and documents are there.</> : <>This {KINDS[kind].one} is archived. It is hidden from lists, and nothing was deleted.</>}</Notice>{mayArchive && <Confirm label="Restore" question={`Restore ${data.name}?${data.mergedInto ? ` What was moved stays with ${data.mergedInto.name}.` : ''}`} yes="Yes, restore" onYes={archive(false)} />}</div>
      )}
      {mayAdd ? (
        <Section title="Details">
          <Form key={data.updatedAt} button="Save changes" onSend={async (values) => { setSaved(null); await records.change(kind, data, clean(values)); setSaved(id); reload(); }}>
            <Fields kind={kind} business={business} record={data} />
          </Form>
          {saved === id && <div className="mt-4"><Notice>Saved.</Notice></div>}
        </Section>
      ) : <Section title="Details"><Facts kind={kind} business={business} record={data} /></Section>}
      {kind === 'suppliers' && <SupplierHistory supplier={data} business={business} />}
      {kind !== 'deals' && <Documents business={business} subject={subject} mayAdd={mayAdd} />}
      {data.contacts && <Section title="Contacts"><Related kind="contacts" items={data.contacts} /></Section>}
      {data.deals && <Section title="Deals"><Related kind="deals" items={data.deals} /></Section>}
      {kind === 'deals' && <DealQuotes deal={data} business={business} />}
      <Section title="Open tasks">
        {data.tasks.length ? <TaskList tasks={data.tasks} business={business} onChange={reload} /> : <p className="muted text-sm">None.</p>}
        {mayAdd && <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800"><AddTask {...{ business, user, subject }} onChange={reload} /></div>}
      </Section>
      <Section title="History">
        {mayAdd && (
          <Form button="Add to history" onSend={async (values, form) => { await records.add('notes', { ...values, ...subject }); form.reset(); reload(); }}>
            <Field label="Type" name="kind" options={choices(noteKinds)} hint="This writes down what happened. It does not call or send anything." />
            <Field label="What happened" name="text" multiline maxLength={5000} required />
          </Form>
        )}
        <ol className="mt-5 divide-y divide-slate-200 dark:divide-slate-800">
          {data.notes.map((note) => (
            <li key={note.id} className="py-3">
              <p className="muted text-sm">{noteKinds[note.kind]} · {personName(business, note.createdById)} · {timeText(note.createdAt)}</p>
              <p className="whitespace-pre-wrap break-words">{note.text}</p>
            </li>
          ))}
        </ol>
        {!data.notes.length && <p className="muted text-sm">Nothing written down yet.</p>}
      </Section>
      {!data.archivedAt && ['companies', 'contacts'].includes(kind) && mayManage(business, kind) && <p className="mt-6 text-sm"><Link to={`/merge-${kind}?id=${id}`}>Saved twice? Merge with another {KINDS[kind].one}</Link></p>}
      {!data.archivedAt && mayArchive && <div className="mt-6"><Confirm label="Archive" question={`Archive ${data.name}? It disappears from lists, and can be restored.`} yes="Yes, archive" onYes={archive(true)} /></div>}
    </>
  );
}

export function Home({ user, business }) {
  const records = recordsOf(business);
  const sales = useLoaded(() => records.pipeline(1), business.id);
  const tasks = useLoaded(() => records.list('tasks', { mine: 1 }), business.id);
  const facts = [['Country', countryName(business.countryCode)], ['Currency', business.currency], ['Your role', roles[business.role].name], ['Members', business.members.length]];
  return (
    <>
      <Title intro={`Welcome, ${user.name}.`}>{business.name}</Title>
      <dl className="card grid grid-cols-2 gap-5 lg:grid-cols-4">
        {facts.map(([label, value]) => <div key={label}><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 break-words font-semibold">{value}</dd></div>)}
      </dl>
      <Attention business={business} />
      <Section title="Deals">
        <Problem error={sales.error} />
        {sales.data && (sales.data.some((s) => s.count) ? (
          <dl className="grid grid-cols-2 gap-5 lg:grid-cols-5">
            {sales.data.map(({ stage, count, totals }) => (
              <div key={stage}>
                <dt className="muted text-sm">{stages[stage]}</dt>
                <dd className="font-semibold">{count}</dd>
                {totals.map((total) => <dd key={total.currency} className="text-sm">{money(total)}</dd>)}
              </div>
            ))}
          </dl>
        ) : <p className="muted text-sm">No deals yet.{business.can.includes('records.write') && <> <Link to="/deals">Add the first one</Link>.</>}</p>)}
      </Section>
      <Section title="Your next tasks">
        <Problem error={tasks.error} />
        {tasks.data && (tasks.data.total ? <TaskList tasks={tasks.data.items.slice(0, 5)} business={business} onChange={tasks.reload} /> : <p className="muted text-sm">You have no open tasks.</p>)}
        {tasks.data?.total > 5 && <p className="mt-3 text-sm"><Link to="/tasks">All {tasks.data.total} tasks</Link></p>}
      </Section>
      {business.can.includes('finance.manage') && <Section title="Unpaid invoices"><Unpaid business={business} /></Section>}
      <p className="muted mt-6 max-w-prose text-sm">AI is not here yet.</p>
      {business.can.includes('business.manage') && business.members.length === 1 && <Link to="/members" className="button button-main mt-5">Invite someone</Link>}
    </>
  );
}
