import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Problem, Section, dayText, money, personName, timeText, today } from '../records.jsx';
import { currencies } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { purchaseStates } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useLoaded } from '../ui.jsx';
import { isDay, shift } from './Marketing.jsx';
import { PurchasingTabs } from './Purchasing.jsx';

const manages = (business) => business.can.includes('purchasing.manage');
const addressOf = (id) => `/purchase-budget?id=${id}`;
const span = ({ startsOn, endsOn }) => `${dayText(startsOn)} to ${dayText(endsOn)}`;
const inIt = (budget, amount) => money({ amount, currency: budget.currency });
// Exact text with the same number of decimals, so it can be compared as whole numbers.
const whole = (amount) => BigInt(amount.replace('.', ''));
const leftText = (budget) => (whole(budget.left) < 0n ? `${inIt(budget, budget.left.slice(1))} over` : `${inIt(budget, budget.left)} left`);
const Over = ({ budget, children }) => <span className={whole(budget.left) < 0n ? 'font-semibold text-red-700 dark:text-red-300' : 'font-semibold'}>{children}</span>;
const othersText = (n) => `${n} ${n === 1 ? 'purchase in another currency is' : 'purchases in other currencies are'} not counted. The app converts nothing.`;

const BudgetFields = ({ business, budget }) => (
  <Columns>
    <Field label="Name" name="name" maxLength={200} defaultValue={budget?.name ?? ''} autoComplete="off" required hint="For example what it is for." />
    <Field label="Amount" name="amount" inputMode="decimal" maxLength={18} defaultValue={budget?.amount ?? ''} autoComplete="off" required hint="Including tax and delivery, like the prices of suppliers." />
    <Field label="First day" name="startsOn" type="date" defaultValue={budget?.startsOn ?? `${today().slice(0, 4)}-01-01`} required />
    <Field label="Last day" name="endsOn" type="date" defaultValue={budget?.endsOn ?? `${today().slice(0, 4)}-12-31`} required />
    {!budget && <Field label="Currency" name="currency" options={currencies} defaultValue={business.currency} hint="It stays as it is." />}
  </Columns>
);

export function PurchaseBudgets({ business }) {
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const records = recordsOf(business);
  const { data, error } = useLoaded(() => records.list('purchase-budgets', { archived: archived ? 1 : 0 }), archived);
  return (
    <>
      <Title intro="Money set aside for purchases. Each purchase can belong to one budget, and counts once it is approved.">Purchasing budgets</Title>
      <PurchasingTabs current="/purchase-budgets" />
      <div className="mt-6">
        {adding ? (
          <Section title="Add a budget">
            <Form button="Save" onSend={async (values) => navigate(addressOf((await records.add('purchase-budgets', values)).id))}><BudgetFields business={business} /></Form>
            <button type="button" className="button button-plain mt-3" onClick={() => setAdding(false)}>Cancel</button>
          </Section>
        ) : manages(business) && <button type="button" className="button button-main" onClick={() => setAdding(true)}>Add a budget</button>}
      </div>
      <label className="mt-4 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={archived} onChange={(event) => setArchived(event.target.checked)} />Archived only</label>
      <div className="mt-2"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.items.length && <p className="muted mt-2">{archived ? 'Nothing found.' : 'No budgets yet.'}</p>}
      {data?.items.length > 0 && (
        <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
          {data.items.map((budget) => (
            <li key={budget.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
              <div className="min-w-0 break-words"><Link to={addressOf(budget.id)}>{budget.name}</Link><p className="muted text-sm">{span(budget)}</p></div>
              <div className="shrink-0 text-sm sm:text-right"><p><Over budget={budget}>{leftText(budget)}</Over></p><p className="muted">of {inIt(budget, budget.amount)}</p></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function PurchaseBudget({ business }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: budget, error, reload } = useLoaded(() => records.one('purchase-budgets', id), id);
  const [saved, setSaved] = useState(false);
  const back = <p className="mb-4 text-sm"><Link to="/purchase-budgets">Back to budgets</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (budget?.id !== id) return <Loading />;
  const change = async (values) => { setSaved(false); await records.change('purchase-budgets', budget, values); reload(); };
  return (
    <>
      {back}
      <Title intro={`${span(budget)}. Added by ${personName(business, budget.createdById)}, ${timeText(budget.createdAt)}`}>{budget.name}</Title>
      {budget.archivedAt && <div className="mb-6"><Notice>This budget is archived. It can no longer be chosen, and its purchases keep it.</Notice></div>}
      <Section title="What is left">
        <dl className="grid gap-5 sm:grid-cols-2">
          {[['Budget', inIt(budget, budget.amount)], ['Ordered', inIt(budget, budget.ordered)], ['Approved, not ordered yet', inIt(budget, budget.planned)], [whole(budget.left) < 0n ? 'Over the budget' : 'Left', <Over key="left" budget={budget}>{inIt(budget, budget.left.replace('-', ''))}</Over>]].map(([label, value]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 break-words">{value}</dd></div>)}
        </dl>
        {budget.others > 0 && <p className="mt-4 text-sm">{othersText(budget.others)}</p>}
        <p className="muted mt-4 text-sm">These are the prices of the orders, not what was paid. Cancelled orders do not count. The app does not stop anyone from going over a budget.</p>
      </Section>
      <Section title="Purchases">
        {budget.purchases.length
          ? <ul className="space-y-2">{budget.purchases.map((one) => <li key={one.id} className="break-words"><Link to={`/purchase?id=${one.id}`}>{one.name}</Link><span className="muted text-sm"> · {[one.number && `Order ${one.number}`, one.quote && money(one.quote), purchaseStates[one.status]].filter(Boolean).join(' · ')}</span></li>)}</ul>
          : <p className="muted text-sm">None yet. Choose this budget on a purchase.</p>}
        {budget.purchaseCount > budget.purchases.length && <p className="muted mt-3 text-sm">The newest {budget.purchases.length} of {budget.purchaseCount} are shown.</p>}
      </Section>
      {manages(business) && !budget.archivedAt && (
        <Section title="Details">
          <Form key={budget.updatedAt} button="Save changes" onSend={async (values) => { await change(values); setSaved(true); }}><BudgetFields business={business} budget={budget} /></Form>
          {saved && <div className="mt-4"><Notice>Saved.</Notice></div>}
        </Section>
      )}
      {manages(business) && (
        <div className="mt-6">{budget.archivedAt
          ? <Confirm key="restore" label="Restore" question={`Restore ${budget.name}?`} yes="Yes, restore" onYes={() => change({ archived: false })} />
          : <Confirm key="archive" label="Archive" question={`Archive ${budget.name}? It can no longer be chosen. Its purchases keep it.`} yes="Yes, archive" onYes={() => change({ archived: true })} />}</div>
      )}
    </>
  );
}

/** Which budget pays for a purchase, and whether it is enough. */
export function BudgetOf({ purchase, business, act }) {
  const [asking, setAsking] = useState(false);
  const may = manages(business) || (business.can.includes('records.write') && purchase.status === 'draft');
  const { data, error } = useLoaded(() => (may ? recordsOf(business).list('purchase-budgets', {}) : Promise.resolve({ items: [] })), `${purchase.id}|${may}`);
  const { budget } = purchase;
  const choices = [...(budget && !data?.items.some(({ id }) => id === budget.id) ? [budget] : []), ...(data?.items ?? [])];
  if (!budget && !error && !choices.length) return null;
  const price = purchase.quotes.find(({ id }) => id === purchase.quoteId);
  const undecided = ['draft', 'review'].includes(purchase.status) && price;
  return (
    <Section title="Budget">
      <Problem error={error} />
      {budget ? <p className="break-words"><Link to={addressOf(budget.id)}>{budget.name}</Link>: <Over budget={budget}>{leftText(budget)}</Over> of {inIt(budget, budget.amount)}</p> : <p className="muted text-sm">None chosen.</p>}
      {budget && undecided && price.currency === budget.currency && whole(price.amount) > whole(budget.left) && <div className="mt-4"><Notice kind="error">This purchase costs {money(price)}. That is more than what is left.</Notice></div>}
      {budget && price && price.currency !== budget.currency && <div className="mt-4"><Notice>The price is in {price.currency} and the budget in {budget.currency}, so this purchase is not counted.</Notice></div>}
      {may && choices.length > 0 && (
        <div className="mt-4">
          {asking ? (
            <>
              <Form button="Save budget" onSend={async (values) => { await act('budget', values); setAsking(false); }}>
                <Field label="Which budget pays for it" name="budgetId" options={choices.map((one) => ({ value: one.id, label: `${one.name}, ${leftText(one)}` }))} choose="None" defaultValue={budget?.id ?? ''} />
              </Form>
              <button type="button" className="button button-plain mt-3" onClick={() => setAsking(false)}>Go back</button>
            </>
          ) : <button type="button" className="button button-plain" onClick={() => setAsking(true)}>{budget ? 'Change budget' : 'Choose a budget'}</button>}
        </div>
      )}
    </Section>
  );
}

const monthText = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** One row for each month or supplier in each currency. */
const Sums = ({ head, rows }) => (
  <table className="w-full text-left text-sm">
    <thead><tr className="muted">{[head, 'Orders', 'Amount'].map((name, n) => <th key={name} scope="col" className={`pb-2 font-normal ${n ? 'pl-4 text-right' : ''}`}>{name}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
      {rows.map(({ key, name, orders, ...sum }) => (
        <tr key={key} className="align-top">
          <th scope="row" className="py-2 font-semibold [overflow-wrap:anywhere]">{name}</th>
          <td className="py-2 pl-4 text-right">{orders}</td>
          <td className="py-2 pl-4 text-right">{money(sum)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

export function PurchaseReport({ business }) {
  const [from, setFrom] = useState(shift(today(), -364));
  const [to, setTo] = useState(today());
  const ready = isDay(from) && isDay(to) && from <= to;
  const days = new URLSearchParams({ from, to });
  const records = recordsOf(business);
  const { data, error } = useLoaded(() => (ready ? records.purchasingReport(days) : Promise.resolve(null)), `${days}`);
  return (
    <>
      <Title intro="What your team ordered, from the orders in this app.">Purchasing report</Title>
      <PurchasingTabs current="/purchase-report" />
      <div className="mt-6">
        <Columns>
          <Field label="Ordered from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <Field label="Until" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </Columns>
      </div>
      <div className="mt-4"><Problem error={error} />{!ready && <Notice kind="error">Choose a first day that is not after the last one.</Notice>}</div>
      {ready && !data && !error && <Loading />}
      {data && !data.totals.length && <p className="muted mt-4">Nothing was ordered in this time.{data.cancelled > 0 && ` Cancelled orders: ${data.cancelled}.`}</p>}
      {data?.totals.length > 0 && (
        <>
          <Section title="Together">
            <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
              {[
                ...data.totals.map((sum) => [`Ordered in ${sum.currency}`, money(sum)]),
                ...(data.paid ?? []).map((sum) => [`Expenses in ${sum.currency}`, money(sum)]),
                ['Orders', data.totals.reduce((sum, { orders }) => sum + orders, 0)], ['Complete', data.received], ['On time', data.onTime], ['Late', data.late], ['Cancelled', data.cancelled]
              ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
            </dl>
            <p className="muted mt-4 text-sm">Cancelled orders are not in the amounts. On time or late needs a promised day and a complete delivery. {data.paid ? 'Expenses are those added to these orders.' : 'Your role does not see expenses.'} The app converts no currency.</p>
          </Section>
          <Section title="By month"><Sums head="Month" rows={data.months.map((row) => ({ ...row, key: row.month + row.currency, name: monthText(row.month) }))} /></Section>
          <Section title="By supplier">
            <Sums head="Supplier" rows={data.suppliers.map((row) => ({ ...row, key: row.id + row.currency, name: <Link to={`/supplier?id=${row.id}`}>{row.name}</Link> }))} />
            {data.suppliers.length === 50 && <p className="muted mt-3 text-sm">At most 50 rows are shown.</p>}
          </Section>
          {manages(business) && <p className="mt-6 text-sm"><a className="link" href={`${records.exportAddress('orders')}?${days}`} download>Download these orders as CSV</a></p>}
        </>
      )}
    </>
  );
}
