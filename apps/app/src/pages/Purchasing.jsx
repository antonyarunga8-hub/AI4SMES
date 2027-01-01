import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Pages, Picker, Problem, Section, choices, dayText, money, personName, timeText, today, useSearch, userId } from '../records.jsx';
import { currencies } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { purchaseStates } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Step, Title, useLoaded } from '../ui.jsx';
import { Documents } from './Documents.jsx';
import { ExpenseFields } from './Finance.jsx';
import { BudgetOf } from './Spending.jsx';

const addressOf = (id) => `/purchase?id=${id}`;
const writes = (business) => business.can.includes('records.write');
const manages = (business) => business.can.includes('purchasing.manage');
const supplierLink = ({ id, name }) => <Link to={`/supplier?id=${id}`}>{name}</Link>;
// Amounts are exact text. In one currency they all have the same decimals, so the longer one is larger.
const byAmount = (a, b) => a.amount.length - b.amount.length || (a.amount < b.amount ? -1 : Number(a.amount > b.amount));

/** Links between the parts of purchasing. */
export const PurchasingTabs = ({ current }) => (
  <nav aria-label="Purchasing" className="flex flex-wrap gap-2">
    {[['/purchases', 'Purchases'], ['/suppliers', 'Suppliers'], ['/purchase-budgets', 'Budgets'], ['/purchase-report', 'Report']].map(([to, label]) => <Link key={to} to={to} aria-current={to === current ? 'true' : undefined} className={`button ${to === current ? 'button-main' : 'button-plain'}`}>{label}</Link>)}
  </nav>
);

export function Purchases({ business }) {
  const { typed, setTyped, words } = useSearch();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useLoaded(() => recordsOf(business).list('purchases', { search: words, status, page }), `${words}|${status}|${page}`);
  return (
    <>
      <Title intro="Ask suppliers for prices, compare them, get an approval and write the order.">Purchasing</Title>
      <div className="flex flex-wrap items-center gap-2">
        <PurchasingTabs current="/purchases" />
        <span className="flex-1" />
        {writes(business) && <Link to="/edit-purchase" className="button button-main">Add purchase</Link>}
      </div>
      <p className="muted mt-4 text-sm">This app contacts no supplier and pays nobody. You do that yourself, and write down here what happened.</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} />
        <Field label="Show" options={choices(purchaseStates)} choose="All except cancelled" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || status ? 'Nothing found.' : 'No purchases yet.'}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? 'purchase' : 'purchases'}</p>
          <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
            {data.items.map((purchase) => (
              <li key={purchase.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
                <div className="min-w-0">
                  <Link to={addressOf(purchase.id)} className="link break-words">{purchase.name}</Link>
                  <p className="muted break-words text-sm">{[purchase.number && `Order ${purchase.number}`, purchase.supplierName ?? purchase.quote?.supplier.name, purchase.neededOn && `needed by ${dayText(purchase.neededOn)}`].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="shrink-0 text-sm sm:text-right">
                  <p className="font-semibold">{purchase.quote ? money(purchase.quote) : `${purchase.asked} ${purchase.asked === 1 ? 'supplier' : 'suppliers'} asked`}</p>
                  <p className="muted">{purchaseStates[purchase.status]}</p>
                </div>
              </li>
            ))}
          </ul>
          <Pages {...data} onPage={setPage} />
        </>
      )}
    </>
  );
}

function Items({ given }) {
  const [items, setItems] = useState(() => given.map((item, key) => ({ ...item, key })));
  const [next, setNext] = useState(given.length);
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-bold">Items</legend>
      <ol className="space-y-4">
        {items.map((item, index) => (
          <li key={item.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_7rem_8rem_auto]">
              <div className="col-span-2 lg:col-span-1"><Field label={`Description ${index + 1}`} name={`${item.key}.description`} defaultValue={item.description} maxLength={300} autoComplete="off" required /></div>
              <Field label={`Quantity ${index + 1}`} name={`${item.key}.quantity`} defaultValue={item.quantity} inputMode="decimal" autoComplete="off" required />
              <Field label={`Unit ${index + 1}`} name={`${item.key}.unit`} defaultValue={item.unit ?? ''} maxLength={30} placeholder="kg, hours" autoComplete="off" />
              {items.length > 1 && <button type="button" className="button button-plain" onClick={() => setItems(items.filter((other) => other !== item))}>Remove<span className="sr-only"> item {index + 1}</span></button>}
            </div>
          </li>
        ))}
      </ol>
      {items.length < 100 && <button type="button" className="button button-plain mt-3" onClick={() => { setItems([...items, { key: next, quantity: '1' }]); setNext(next + 1); }}>Add another item</button>}
    </fieldset>
  );
}

export function EditPurchase({ business }) {
  const id = useAddress().value('id');
  const records = recordsOf(business);
  const { data, error } = useLoaded(() => (id ? records.one('purchases', id) : Promise.resolve(null)), id);
  const back = <p className="mb-4 text-sm"><Link to={id ? addressOf(id) : '/purchases'}>Back</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (id && data?.id !== id) return <Loading />;
  if (!writes(business) || (data && !['draft', 'review', 'approved'].includes(data.status))) return <>{back}<Title>Not available</Title><Notice>This purchase cannot be changed.</Notice></>;
  const save = async (values) => {
    // The fields of the items are named "0.description" and so on.
    const items = {};
    const rest = {};
    for (const [name, value] of Object.entries(values)) {
      const [key, field] = name.split('.');
      if (field) (items[key] ??= {})[field] = value;
      else rest[name] = value;
    }
    const whole = { ...rest, items: Object.values(items) };
    navigate(addressOf((data ? await records.savePurchase(data, whole) : await records.add('purchases', whole)).id));
  };
  return (
    <>
      {back}
      <Title>{data ? 'Change purchase' : 'Add purchase'}</Title>
      {data && data.status !== 'draft' && <div className="mb-6"><Notice>If you change something, this needs a new approval.</Notice></div>}
      {data?.quotes.some((quote) => quote.amount) && <div className="mb-6"><Notice>Suppliers already gave prices for these items. If you change the items, ask them whether the prices still apply.</Notice></div>}
      <section className="card" aria-label="Purchase">
        <Form button="Save" onSend={save}>
          <Columns>
            <Field label="What you want to buy" name="name" maxLength={200} defaultValue={data?.name ?? ''} autoComplete="off" required />
            <Field label="Needed by" name="neededOn" type="date" defaultValue={data?.neededOn ?? ''} />
            <Field label="Why it is needed" name="reason" multiline maxLength={2000} defaultValue={data?.reason ?? ''} hint="For your team only. It is not in the message to suppliers or on the order." />
            <Field label="Where it should be delivered" name="deliverTo" multiline maxLength={500} defaultValue={data?.deliverTo ?? ''} />
          </Columns>
          <Items given={data?.items ?? [{ quantity: '1' }]} />
        </Form>
      </section>
    </>
  );
}

const itemText = ({ quantity, unit, description }) => `${[quantity, unit].filter(Boolean).join(' ')} × ${description}`;

/** A message for the person to send themselves. */
function Request({ purchase, business }) {
  const [copied, setCopied] = useState(null);
  const message = [
    `Hello,\n\nPlease send us your best price for:`, purchase.items.map((item) => `- ${itemText(item)}`).join('\n'),
    [purchase.neededOn && `We need it by ${dayText(purchase.neededOn)}.`, purchase.deliverTo && `Deliver to: ${purchase.deliverTo}`, 'Please tell us the total including tax and delivery, the delivery date, how long the price is valid, and your payment terms.'].filter(Boolean).join('\n'),
    `Thank you,\n${business.name}`
  ].join('\n\n');
  const copy = async () => { try { await navigator.clipboard.writeText(message); setCopied(true); } catch { setCopied(false); } };
  return (
    <details className="mt-5">
      <summary className="cursor-pointer text-sm font-semibold">Text for your message to suppliers</summary>
      <p className="mt-3 whitespace-pre-line break-words rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">{message}</p>
      <button type="button" className="button button-plain mt-3" onClick={copy}>Copy text</button>
      <p role="status" className="mt-2 text-sm">{copied === true && 'Copied. Send it yourself, by email for example.'}{copied === false && 'This browser does not allow copying. Mark the text and copy it yourself.'}</p>
    </details>
  );
}

function Quote({ quote, purchase, business, user, act, open }) {
  const [asking, setAsking] = useState('');
  const [outcome, setOutcome] = useState('price');
  const { supplier } = quote;
  const priced = purchase.quotes.filter((other) => other.amount && other.currency === quote.currency);
  const chosen = purchase.quoteId === quote.id;
  const cheaper = quote.amount && priced.some((other) => byAmount(other, quote) < 0);
  const promised = purchase.quotes.map((other) => other.deliverOn).filter(Boolean).sort();
  const marks = [
    chosen && 'Chosen', quote.amount && priced.length > 1 && !cheaper && `Lowest price in ${quote.currency}`,
    quote.deliverOn && promised.length > 1 && quote.deliverOn === promised[0] && 'Earliest delivery'
  ].filter(Boolean);
  const facts = [
    ['Delivery', quote.deliverOn && <>{dayText(quote.deliverOn)}{purchase.neededOn && quote.deliverOn > purchase.neededOn && <strong className="text-red-700 dark:text-red-300"> (later than needed)</strong>}</>],
    ['Valid until', quote.validUntil && <>{dayText(quote.validUntil)}{open && quote.validUntil < today() && <strong className="text-red-700 dark:text-red-300"> (expired)</strong>}</>],
    ['Terms', quote.terms]
  ].filter(([, value]) => value);
  const send = (path, values) => act(`quotes/${quote.id}/${path}`, values);
  return (
    <li aria-label={supplier.name} className="py-4">
      <div className="flex flex-wrap justify-between gap-x-6 gap-y-1">
        <div className="min-w-0 break-words">
          <p className="font-semibold">{supplierLink(supplier)}</p>
          <p className="muted text-sm">Asked {dayText(quote.askedOn)}{quote.answeredOn && `, answered ${dayText(quote.answeredOn)}`} · {supplier.checkedOn ? 'supplier was checked' : 'supplier not checked'}</p>
        </div>
        <p className="font-semibold">{quote.amount ? money(quote) : quote.answeredOn ? 'Declined' : 'No answer yet'}</p>
      </div>
      {marks.length > 0 && <p className="mt-1 text-sm font-semibold text-emerald-800 dark:text-emerald-300">{marks.join(' · ')}</p>}
      {facts.length > 0 && <dl className="mt-2 space-y-1 text-sm">{facts.map(([label, value]) => <div key={label} className="flex gap-2"><dt className="muted shrink-0">{label}</dt><dd className="min-w-0 whitespace-pre-line break-words">{value}</dd></div>)}</dl>}
      {open && !asking && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!quote.answeredOn && <button type="button" className="button button-plain" onClick={() => setAsking('answer')}>Write down the answer<span className="sr-only"> of {supplier.name}</span></button>}
          {quote.amount && !chosen && (cheaper
            ? <button type="button" className="button button-plain" onClick={() => setAsking('choose')}>Choose<span className="sr-only"> {supplier.name}</span></button>
            : <Step label={<>Choose<span className="sr-only"> {supplier.name}</span></>} run={() => act('choose', { quoteId: quote.id })} />)}
          {!chosen && (manages(business) || quote.createdById === userId(business, user)) && <Confirm label={<>Remove<span className="sr-only"> {supplier.name}</span></>} question={`Remove ${supplier.name} from this purchase? You can ask them again and enter a new answer.`} yes="Yes, remove" onYes={() => send('remove')} />}
        </div>
      )}
      {asking && (
        <div className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          {asking === 'choose' ? (
            <Form button="Choose this quote" onSend={({ reason }) => act('choose', { quoteId: quote.id, reason })}>
              <Field label="Why not the cheapest" name="reason" maxLength={300} autoComplete="off" required hint="Whoever approves this can read it." />
            </Form>
          ) : (
            <Form button="Save the answer" onSend={(values) => send('answer', values)}>
              <Columns>
                <Field label="Answer" name="outcome" options={[{ value: 'price', label: 'They gave a price' }, { value: 'declined', label: 'They declined' }]} value={outcome} onChange={(event) => setOutcome(event.target.value)} />
                <Field label="Answered on" name="answeredOn" type="date" min={quote.askedOn} max={today()} defaultValue={today()} required />
                {outcome === 'price' && (
                  <>
                    <Field label="Total price" name="amount" inputMode="decimal" maxLength={18} autoComplete="off" required hint="For everything, including tax and delivery. For example 1250.50." />
                    <Field label="Currency" name="currency" options={currencies} defaultValue={business.currency} />
                    <Field label="They deliver on" name="deliverOn" type="date" />
                    <Field label="Price valid until" name="validUntil" type="date" />
                  </>
                )}
              </Columns>
              <Field label="Terms and remarks" name="terms" multiline maxLength={2000} />
              <p className="muted text-sm">A saved answer cannot be changed. If something is wrong, remove it and enter it again.</p>
            </Form>
          )}
          <button type="button" className="button button-plain mt-3" onClick={() => setAsking('')}>Cancel</button>
        </div>
      )}
    </li>
  );
}

/** The order as the supplier sees it. */
function Order({ purchase }) {
  const quote = purchase.quotes.find(({ id }) => id === purchase.quoteId);
  return (
    <section aria-label="Purchase order" className="card print:border-0 print:p-0">
      <div className="flex flex-wrap justify-between gap-6">
        <div className="min-w-0 break-words"><p className="font-bold">{purchase.buyerName}</p>{purchase.deliverTo && <><p className="muted mt-2 text-sm">Deliver to</p><p className="whitespace-pre-line text-sm">{purchase.deliverTo}</p></>}</div>
        <div>
          <p className="text-lg font-bold">{purchase.status === 'cancelled' ? 'Purchase order, cancelled' : 'Purchase order'}</p>
          <dl className="text-sm">{[['Number', purchase.number], ['Date', new Date(purchase.orderedAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })], ['Delivery', quote.deliverOn && dayText(quote.deliverOn)]].filter(([, value]) => value).map(([label, value]) => <div key={label} className="flex gap-2"><dt className="muted">{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
        </div>
      </div>
      <div className="mt-6 break-words"><p className="muted text-sm">Supplier</p><p className="font-semibold">{purchase.supplierName}</p></div>
      <table className="mt-6 w-full text-left">
        <thead><tr className="muted border-b border-slate-300 text-sm dark:border-slate-700"><th scope="col" className="py-2 font-semibold">Item</th><th scope="col" className="py-2 text-right font-semibold">Quantity</th></tr></thead>
        <tbody>{purchase.items.map((item, index) => <tr key={index} className="break-inside-avoid border-b border-slate-200 align-top dark:border-slate-800"><td className="py-2 pr-4 [overflow-wrap:anywhere]">{item.description}</td><td className="py-2 text-right">{[item.quantity, item.unit].filter(Boolean).join(' ')}</td></tr>)}</tbody>
      </table>
      <p className="mt-4 text-right text-lg font-bold">Total {money(quote)}</p>
      <p className="muted text-right text-sm">As quoted on {dayText(quote.answeredOn)}, including tax and delivery</p>
      {quote.terms && <div className="mt-6"><p className="muted text-sm">Terms</p><p className="whitespace-pre-line break-words">{quote.terms}</p></div>}
    </section>
  );
}

export function Purchase({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: purchase, error, reload } = useLoaded(() => records.one('purchases', id), id);
  const [asking, setAsking] = useState('');
  const back = <p className="mb-4 text-sm print:hidden"><Link to="/purchases">Back to purchases</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (purchase?.id !== id) return <Loading />;
  const { status, quotes } = purchase;
  const act = async (action, values) => { await records.buy(purchase, action, values); setAsking(''); reload(); };
  const may = writes(business);
  const decides = manages(business);
  const pays = business.can.includes('finance.manage');
  const mine = may && purchase.createdById === userId(business, user);
  const open = ['draft', 'review', 'approved'].includes(status);
  const chosen = quotes.find((quote) => quote.id === purchase.quoteId);
  const ask = (name, label) => asking !== name && <button type="button" className="button button-plain" onClick={() => setAsking(name)}>{label}</button>;
  return (
    <>
      {back}
      <div className="print:hidden"><Title intro={`${purchaseStates[status]}. Added by ${personName(business, purchase.createdById)}, ${timeText(purchase.createdAt)}`}>{purchase.name}</Title></div>
      <div className="mb-6 space-y-4 print:hidden">
        {status === 'draft' && purchase.statusNote && <Notice><strong>To change:</strong> {purchase.statusNote}</Notice>}
        {status === 'cancelled' && <Notice><strong>Cancelled:</strong> {purchase.statusNote}. {purchase.number && 'The app did not tell the supplier.'}</Notice>}
        {status === 'approved' && <Notice>Approved by {personName(business, purchase.decidedById)}.</Notice>}
        {status === 'ordered' && <Notice>The app did not send this order. Print it or save it as a PDF, and send it to {purchase.supplierName} yourself.</Notice>}
        {['review', 'approved'].includes(status) && chosen.validUntil && chosen.validUntil < today() && <Notice kind="error">The chosen price was valid until {dayText(chosen.validUntil)}. Ask the supplier whether it still applies.</Notice>}
        {['review', 'approved'].includes(status) && !chosen.supplier.checkedOn && <Notice>Nobody has noted that {chosen.supplier.name} was checked.</Notice>}
        <div className="flex flex-wrap gap-2">
          {may && status === 'draft' && chosen && <Step label="Ask for approval" main={!decides} run={() => act('submit')} />}
          {decides && ['draft', 'review'].includes(status) && chosen && <Confirm key="approve" label="Approve" question={`Approve buying this from ${chosen.supplier.name} for ${money(chosen)}?`} yes="Yes, approve" onYes={() => act('approve')} />}
          {decides && status === 'approved' && <Confirm key="order" label="Write the order" question={`Write an order to ${chosen.supplier.name} over ${money(chosen)}? It gets a number and cannot be changed afterwards. The app does not send it.`} yes="Yes, write it" onYes={() => act('order')} />}
          {purchase.number && <button type="button" className="button button-main" onClick={() => window.print()}>Print or save as PDF</button>}
          {may && status === 'ordered' && ask('delivery', 'Write down a delivery')}
          {pays && purchase.number && ask('expense', 'Add an expense')}
          {may && open && <Link to={`/edit-purchase?id=${id}`} className="button button-plain">Change</Link>}
          {decides && ['review', 'approved'].includes(status) && ask('return', 'Send back')}
          {!decides && mine && status === 'review' && <Step label="Take back" run={() => act('return')} />}
          {(decides || (mine && ['draft', 'review'].includes(status))) && !['received', 'cancelled'].includes(status) && ask('cancel', 'Cancel purchase')}
        </div>
      </div>
      {asking && (
        <div className="mb-6 print:hidden">
          <Section title={{ expense: 'What was paid', delivery: 'What arrived', return: 'Send back', cancel: 'Cancel this purchase' }[asking]}>
            {asking === 'delivery' && (
              <Form button="Save delivery" onSend={(values) => act('deliveries', values)}>
                <Columns>
                  <Field label="Arrived on" name="arrivedOn" type="date" max={today()} defaultValue={today()} required />
                  <Field label="Is everything here now" name="complete" options={[{ value: 'no', label: 'No, more is to come' }, { value: 'yes', label: 'Yes, the order is complete' }]} />
                </Columns>
                <Field label="Remarks" name="note" multiline maxLength={1000} hint="For example what is missing or damaged. A saved delivery cannot be changed." />
              </Form>
            )}
            {asking === 'expense' && (
              <Form button="Save expense" onSend={async (values) => { await records.add('expenses', { ...values, purchaseId: id }); setAsking(''); reload(); }}>
                <p className="muted text-sm">{purchase.expenses.length ? 'This order already has an expense. Add only what is not there yet.' : 'Filled in from the order. Compare it with the invoice of the supplier.'} The app pays nobody.</p>
                <ExpenseFields business={business} record={{ name: purchase.name, category: 'goods', amount: purchase.expenses.length ? '' : chosen.amount, currency: chosen.currency, paidTo: purchase.supplierName, reference: `Order ${purchase.number}` }} />
              </Form>
            )}
            {asking === 'return' && <Form button="Send back" onSend={(values) => act('return', values)}><Field label="What should change" name="note" maxLength={300} autoComplete="off" hint="Everyone in the business can read this. No message is sent." /></Form>}
            {asking === 'cancel' && <Form button="Cancel it for good" onSend={(values) => act('cancel', values)}><p className="muted text-sm">This cannot be undone.{purchase.number && ' Tell the supplier yourself. The app does not contact them.'}</p><Field label="Reason" name="reason" maxLength={300} autoComplete="off" required /></Form>}
            <button type="button" className="button button-plain mt-3" onClick={() => setAsking('')}>Go back</button>
          </Section>
        </div>
      )}
      {purchase.number ? <Order purchase={purchase} /> : (
        <Section title="What is needed">
          <ul className="list-disc space-y-1 pl-5">{purchase.items.map((item, index) => <li key={index} className="break-words">{itemText(item)}</li>)}</ul>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">{[['Needed by', purchase.neededOn && dayText(purchase.neededOn)], ['Why it is needed', purchase.reason], ['Where it should be delivered', purchase.deliverTo]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{value}</dd></div>)}</dl>
        </Section>
      )}
      <div className="print:hidden">
        {purchase.deliveries.length > 0 && (
          <Section title="Deliveries">
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">{purchase.deliveries.map((delivery) => <li key={delivery.id} className="py-3"><p className="font-semibold">{dayText(delivery.arrivedOn)}, {delivery.complete ? 'order complete' : 'more to come'}</p><p className="muted text-sm">Written down by {personName(business, delivery.createdById)}</p>{delivery.note && <p className="whitespace-pre-line break-words">{delivery.note}</p>}</li>)}</ul>
          </Section>
        )}
        <BudgetOf purchase={purchase} business={business} act={act} />
        {purchase.expenses.length > 0 && (
          <Section title="Expenses">
            <ul className="space-y-2">{purchase.expenses.map((expense) => <li key={expense.id} className="break-words"><Link to={`/expense?id=${expense.id}`}>{expense.name}</Link><span className="muted text-sm"> · {money(expense)} · {dayText(expense.spentOn)}</span></li>)}</ul>
          </Section>
        )}
        <Documents business={business} subject={{ purchaseId: id }} mayAdd={may} />
        <Section title="Suppliers asked">
          {!quotes.length && <p className="muted text-sm">None yet.</p>}
          {new Set(quotes.map((quote) => quote.currency).filter(Boolean)).size > 1 && <Notice>These prices are in different currencies. The app does not convert them.</Notice>}
          {purchase.choiceReason && <p className="mb-2 break-words text-sm"><strong>Why not the cheapest:</strong> {purchase.choiceReason}</p>}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">{quotes.map((quote) => <Quote key={quote.id + purchase.updatedAt} {...{ quote, purchase, business, user, act }} open={may && open} />)}</ul>
          {may && open && (
            <div className="mt-4 border-t border-slate-200 pt-5 dark:border-slate-800">
              {status !== 'draft' && <p className="muted mb-4 text-sm">If you choose another quote, this needs a new approval.</p>}
              <Form key={purchase.updatedAt} button="Add to the list" onSend={(values) => act('quotes', values)}>
                <p className="muted text-sm">For a supplier you have asked, or are about to ask. Not in the list? <Link to="/suppliers">Add the supplier</Link> first.</p>
                <Columns>
                  <Picker label="Supplier" name="supplierId" kind="suppliers" business={business} />
                  <Field label="Asked on" name="askedOn" type="date" max={today()} defaultValue={today()} required />
                </Columns>
              </Form>
              <Request purchase={purchase} business={business} />
            </div>
          )}
        </Section>
      </div>
    </>
  );
}

/** What happened with one supplier so far, on the screen of that supplier. */
export function SupplierHistory({ supplier, business }) {
  const { data, error } = useLoaded(() => recordsOf(business).supplierHistory(supplier.id), supplier.id);
  const facts = data && [['Asked', data.asked], ['Answered', data.answered], ['Declined', data.declined], ['Orders', data.orders], ['Complete', data.received], ['On time', data.onTime], ['Late', data.late]];
  return (
    <Section title="Buying from them">
      <p className="mb-4 text-sm">{supplier.checkedOn ? <><strong>Checked on {dayText(supplier.checkedOn)}:</strong> {supplier.checkNote}</> : 'Nobody has noted that this supplier was checked.'}</p>
      <Problem error={error} />
      {facts && <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">{facts.map(([label, value]) => <div key={label}><dt className="muted text-sm">{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>}
      <p className="muted mt-3 text-sm">Counted from what your team wrote down. On time or late needs a promised day and a complete delivery.</p>
      {supplier.quotes.length > 0 && <ul className="mt-4 space-y-2">{supplier.quotes.map((quote) => <li key={quote.id} className="break-words"><Link to={addressOf(quote.purchase.id)}>{quote.purchase.name}</Link><span className="muted text-sm"> · {quote.amount ? money(quote) : quote.answeredOn ? 'Declined' : 'No answer yet'}{quote.purchase.quoteId === quote.id && ` · chosen, ${purchaseStates[quote.purchase.status].toLowerCase()}`}</span></li>)}</ul>}
    </Section>
  );
}
