import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Pages, Picker, Problem, Section, choices, dayText, money, personName, timeText, today, useSearch } from '../records.jsx';
import { currencies } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { categories, invoiceStates, methods } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useLoaded } from '../ui.jsx';

const addressOf = (id) => `/invoice?id=${id}`;
/** The server knows what is paid. What is overdue depends on the day where the person is. */
const stateOf = ({ status, dueOn }) => (status === 'open' && dueOn && dueOn < today() ? 'overdue' : status);
const Figure = ({ label, amount, currency, alarm }) => (
  <div><dt className="muted text-sm">{label}</dt><dd className={`mt-0.5 font-semibold ${alarm ? 'text-red-700 dark:text-red-300' : ''}`}>{money({ amount, currency })}</dd></div>
);
const isMore = (amount) => /[1-9]/.test(amount);

function Owed({ sums }) {
  const owed = sums.filter(({ unpaid }) => isMore(unpaid));
  if (!owed.length) return <p className="muted text-sm">Nothing is owed to you.</p>;
  return owed.map(({ currency, unpaid, overdue }) => (
    <dl key={currency} className="mt-3 grid grid-cols-2 gap-5 first:mt-0">
      <Figure label="Unpaid" amount={unpaid} currency={currency} />
      <Figure label="Of this, overdue" amount={overdue} currency={currency} alarm={isMore(overdue)} />
    </dl>
  ));
}

/** What customers owe today, for the home screen. */
export function Unpaid({ business }) {
  const { data, error } = useLoaded(() => recordsOf(business).finance('summary', { today: today() }), business.id);
  return <><Problem error={error} />{data && <Owed sums={data} />}<p className="mt-3 text-sm"><Link to="/invoices">See invoices</Link></p></>;
}

/** Money in and out during one month. */
function Month({ business }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const move = (by) => { const [y, m] = month.split('-').map(Number); setMonth(new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)); };
  const [year, number] = month.split('-').map(Number);
  const to = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  const { data, error } = useLoaded(() => recordsOf(business).finance('summary', { today: today(), from: `${month}-01`, to }), month);
  const busy = data?.filter((s) => ['invoiced', 'received', 'spent'].some((name) => isMore(s[name])));
  return (
    <Section title="By month">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" className="button button-plain" onClick={() => move(-1)}>Previous month</button>
        <span role="status" className="font-semibold">{new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</span>
        <button type="button" className="button button-plain" onClick={() => move(1)}>Next month</button>
      </div>
      <Problem error={error} />
      {busy && !busy.length && <p className="muted text-sm">Nothing in this month.</p>}
      {busy?.map(({ currency, ...sums }) => (
        <dl key={currency} aria-label={currency} className="mt-4 grid grid-cols-2 gap-5 lg:grid-cols-3">
          <Figure label="Invoiced" amount={sums.invoiced} currency={currency} />
          <Figure label="Received" amount={sums.received} currency={currency} />
          <Figure label="Spent" amount={sums.spent} currency={currency} />
          <Figure label="Tax on invoices" amount={sums.invoicedTax} currency={currency} />
          <Figure label="Tax in expenses" amount={sums.spentTax} currency={currency} />
          <Figure label="Received minus spent" amount={sums.difference} currency={currency} />
        </dl>
      ))}
      <p className="muted mt-4 text-sm">This adds up what is written down here. It is not a profit figure or a tax return.</p>
    </Section>
  );
}

export function Invoices({ business }) {
  const { typed, setTyped, words } = useSearch();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const records = recordsOf(business);
  const { data, error } = useLoaded(() => records.list('invoices', { search: words, status, page, today: today() }), `${words}|${status}|${page}`);
  const { data: sums } = useLoaded(() => records.finance('summary', { today: today() }), business.id);
  return (
    <>
      <Title>Invoices</Title>
      <div className="flex flex-wrap gap-2">
        <Link to="/edit-invoice" className="button button-main">Write an invoice</Link>
        <Link to="/invoice-settings" className="button button-plain">Invoice settings</Link>
      </div>
      {sums && <Section title="Owed to you today"><Owed sums={sums} /></Section>}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} />
        <Field label="Show" options={choices(invoiceStates).filter(({ value }) => value !== 'discarded').map((o) => (o.value === 'void' ? { ...o, label: 'Void and discarded' } : o))} choose="All current" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || status ? 'Nothing found.' : 'No invoices yet.'}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? 'invoice' : 'invoices'}</p>
          <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
            {data.items.map((invoice) => {
              const state = stateOf(invoice);
              return (
                <li key={invoice.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <Link to={addressOf(invoice.id)} className="link break-words">{invoice.number ?? 'Draft'} · {invoice.customerName}</Link>
                    <p className="muted text-sm">{dayText(invoice.issuedOn)}{state !== 'paid' && invoice.dueOn && <>, due {dayText(invoice.dueOn)}</>}</p>
                  </div>
                  <div className="shrink-0 text-sm sm:text-right">
                    <p className="font-semibold">{money({ amount: invoice.total, currency: invoice.currency })}</p>
                    <p className={state === 'overdue' ? 'font-semibold text-red-700 dark:text-red-300' : 'muted'}>{invoiceStates[state]}{invoice.status === 'open' && isMore(invoice.paid) && `, ${money({ amount: invoice.due, currency: invoice.currency })} left`}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <Pages {...data} onPage={setPage} />
        </>
      )}
      <Month business={business} />
      <p className="mt-6 text-sm"><Link to="/import-invoices">Bring invoices over from the demo</Link></p>
      <p className="mt-3 text-sm"><a className="link" href={records.exportAddress('invoices')} download>Download all issued invoices as CSV</a></p>
    </>
  );
}

const LINE = ['description', 'quantity', 'unitPrice', 'taxRate'];

function Lines({ given, currency }) {
  const [lines, setLines] = useState(() => given.map((line, key) => ({ ...line, key })));
  const [next, setNext] = useState(given.length);
  const add = () => { setLines([...lines, { key: next, quantity: '1' }]); setNext(next + 1); };
  return (
    <fieldset>
      <legend className="mb-1 text-lg font-bold">Items</legend>
      <p className="muted mb-4 text-sm">Prices are without tax, in {currency}. Enter 0 if no tax applies. For a discount, add an item with a minus price. The app does not know the tax rules of your country.</p>
      <ol className="space-y-4">
        {lines.map((line, index) => (
          <li key={line.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_6rem_9rem_6rem_auto]">
              <div className="col-span-2 lg:col-span-1"><Field label={`Description ${index + 1}`} name={`${line.key}.description`} defaultValue={line.description} maxLength={300} autoComplete="off" required /></div>
              <Field label={`Quantity ${index + 1}`} name={`${line.key}.quantity`} defaultValue={line.quantity} inputMode="decimal" autoComplete="off" required />
              <Field label={`Price ${index + 1}`} name={`${line.key}.unitPrice`} defaultValue={line.unitPrice} inputMode="text" autoComplete="off" required />
              <Field label={`Tax % ${index + 1}`} name={`${line.key}.taxRate`} defaultValue={line.taxRate} inputMode="decimal" autoComplete="off" required />
              {lines.length > 1 && <button type="button" className="button button-plain" onClick={() => setLines(lines.filter((other) => other !== line))}>Remove<span className="sr-only"> item {index + 1}</span></button>}
            </div>
          </li>
        ))}
      </ol>
      {lines.length < 100 && <button type="button" className="button button-plain mt-3" onClick={add}>Add another item</button>}
    </fieldset>
  );
}

function InvoiceForm({ business, invoice, isCopy }) {
  const [currency, setCurrency] = useState(invoice?.currency ?? business.currency);
  const records = recordsOf(business);
  const save = async (values) => {
    // The fields of the items are named "0.description" and so on.
    const lines = {};
    const rest = {};
    for (const [name, value] of Object.entries(values)) {
      const [key, field] = name.split('.');
      if (field) (lines[key] ??= {})[field] = value;
      else rest[name] = value;
    }
    const draft = { ...rest, lines: Object.values(lines) };
    const saved = invoice && !isCopy ? await records.saveDraft(invoice, draft) : await records.add('invoices', draft);
    navigate(addressOf(saved.id));
  };
  const lines = invoice?.lines.map((line) => Object.fromEntries(LINE.map((field) => [field, line[field]]))) ?? [{ quantity: '1' }];
  return (
    <section className="card" aria-label="Invoice">
      <Form button="Save draft" onSend={save}>
        <Columns>
          <Picker label="Company" name="companyId" kind="companies" business={business} chosen={invoice?.company} />
          <Picker label="Contact" name="contactId" kind="contacts" business={business} chosen={invoice?.contact} />
          <Field label="Name on the invoice" name="customerName" maxLength={200} defaultValue={invoice?.customerName ?? ''} autoComplete="off" hint="Leave it empty to use the name of the company or contact." />
          <Field label="Their tax number" name="customerTaxNumber" maxLength={50} defaultValue={invoice?.customerTaxNumber ?? ''} autoComplete="off" />
          <Field label="Their address" name="customerAddress" multiline maxLength={500} defaultValue={invoice?.customerAddress ?? ''} />
          <Field label="Currency" name="currency" options={currencies} value={currency} onChange={(event) => setCurrency(event.target.value)} />
          <Field label="Invoice date" name="issuedOn" type="date" defaultValue={isCopy || !invoice ? today() : invoice.issuedOn} required />
          <Field label="Due" name="dueOn" type="date" defaultValue={isCopy ? '' : invoice?.dueOn ?? ''} required />
        </Columns>
        <Lines given={lines} currency={currency} />
        <Field label="Message on the invoice" name="message" multiline maxLength={2000} defaultValue={invoice?.message ?? ''} />
        <p className="muted text-sm">The total is worked out when you save. Nothing is final until you issue the invoice.</p>
      </Form>
    </section>
  );
}

export function EditInvoice({ business }) {
  const { value } = useAddress();
  const copied = value('copy');
  const id = value('id') ?? copied;
  const { data, error } = useLoaded(() => (id ? recordsOf(business).one('invoices', id) : Promise.resolve(null)), id);
  const back = <p className="mb-4 text-sm"><Link to={id ? addressOf(id) : '/invoices'}>Back</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (id && data?.id !== id) return <Loading />;
  if (id && !copied && data.status !== 'draft') return <>{back}<Title>Not available</Title><Notice>This invoice was already issued or discarded, so it cannot be changed.</Notice></>;
  return <>{back}<Title>{id && !copied ? 'Change draft' : 'Write an invoice'}</Title><InvoiceForm key={id ?? 'new'} business={business} invoice={data} isCopy={Boolean(copied)} /></>;
}

/** The invoice as the customer sees it. A draft shows today's settings. */
function Sheet({ invoice, seller }) {
  const { currency } = invoice;
  // An imported invoice may not say whether tax was in it.
  const knowsTax = invoice.taxes.length > 0;
  const amount = (value) => money({ amount: value, currency });
  const heading = { draft: 'Draft, not an invoice yet', discarded: 'Discarded draft', void: 'Invoice, void' }[invoice.status] ?? 'Invoice';
  const sum = (label, value, strong) => <div className={`flex flex-wrap justify-between gap-x-4 ${strong ? 'text-lg font-bold' : ''}`}><dt>{label}</dt><dd className="ml-auto">{amount(value)}</dd></div>;
  return (
    <section aria-label="Invoice" className="card print:border-0 print:p-0">
      <div className="flex flex-wrap justify-between gap-6">
        <div className="min-w-0 break-words">
          <p className="font-bold">{seller.name}</p>
          <p className="whitespace-pre-line text-sm">{seller.address}</p>
          {seller.taxNumber && <p className="text-sm">{seller.taxName} number: {seller.taxNumber}</p>}
        </div>
        <div>
          <p className="text-lg font-bold">{heading}</p>
          <dl className="text-sm">
            {[['Number', invoice.number], ['Date', dayText(invoice.issuedOn)], ['Due', invoice.dueOn && dayText(invoice.dueOn)]].filter(([, value]) => value).map(([label, value]) => <div key={label} className="flex gap-2"><dt className="muted">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
          </dl>
        </div>
      </div>
      <div className="mt-6 break-words">
        <p className="muted text-sm">For</p>
        <p className="font-semibold">{invoice.customerName}</p>
        <p className="whitespace-pre-line text-sm">{invoice.customerAddress}</p>
        {invoice.customerTaxNumber && <p className="text-sm">Tax number: {invoice.customerTaxNumber}</p>}
      </div>
      <table className="mt-6 w-full text-left">
        <thead><tr className="muted border-b border-slate-300 text-sm dark:border-slate-700"><th scope="col" className="py-2 font-semibold">Item</th><th scope="col" className="py-2 text-right font-semibold">{knowsTax ? 'Without tax' : 'Amount'}</th></tr></thead>
        <tbody>
          {invoice.lines.map((line, index) => (
            <tr key={index} className="break-inside-avoid border-b border-slate-200 align-top dark:border-slate-800">
              <td className="py-2 pr-4 [overflow-wrap:anywhere]">{line.description}<span className="muted block text-sm">{line.quantity} × {amount(line.unitPrice)}{line.taxRate !== null && `, ${seller.taxName} ${line.taxRate}%`}</span></td>
              <td className="whitespace-nowrap py-2 text-right">{amount(line.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto mt-4 max-w-sm break-inside-avoid space-y-1">
        {knowsTax && sum('Without tax', invoice.net)}
        {invoice.taxes.map(({ rate, net, tax }) => <React.Fragment key={rate}>{sum(`${seller.taxName} ${rate}% on ${amount(net)}`, tax)}</React.Fragment>)}
        {sum('Total', invoice.total, true)}
        {isMore(invoice.paid) && <>{sum('Paid', invoice.paid)}{sum('Left to pay', invoice.due, true)}</>}
      </dl>
      {invoice.message && <p className="mt-6 whitespace-pre-line break-words">{invoice.message}</p>}
      {seller.paymentDetails && <div className="mt-6 break-words"><p className="muted text-sm">How to pay</p><p className="whitespace-pre-line">{seller.paymentDetails}</p></div>}
    </section>
  );
}

function Payments({ invoice, business, act }) {
  return (
    <Section title="Payments">
      {!invoice.payments.length && <p className="muted text-sm">None written down yet.</p>}
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {invoice.payments.map((payment) => (
          <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 break-words">
              <p className={`font-semibold ${payment.cancelledAt ? 'line-through' : ''}`}>{money(payment)}</p>
              <p className="muted text-sm">{[dayText(payment.paidOn), methods[payment.method], payment.reference, `entered by ${personName(business, payment.createdById)}`, payment.cancelledAt && 'cancelled'].filter(Boolean).join(' · ')}</p>
            </div>
            {!payment.cancelledAt && <Confirm label={<>Cancel<span className="sr-only"> the payment of {money(payment)}</span></>} question="Cancel this payment, because it was entered by mistake? It stays visible, and no money is sent back." yes="Yes, cancel it" onYes={() => act(`payments/${payment.id}/cancel`)} />}
          </li>
        ))}
      </ul>
      {invoice.status === 'open' && (
        <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800">
          <Form key={invoice.updatedAt} button="Write down payment" onSend={(values) => act('payments', values)}>
            <p className="muted text-sm">For money you have already received. This does not collect any.</p>
            <Columns>
              <Field label={`Amount in ${invoice.currency}`} name="amount" inputMode="decimal" defaultValue={invoice.due} autoComplete="off" required />
              <Field label="Received on" name="paidOn" type="date" defaultValue={today()} required />
              <Field label="How" name="method" options={choices(methods)} />
              <Field label="Reference" name="reference" maxLength={100} autoComplete="off" hint="For example the number on your bank statement." />
            </Columns>
          </Form>
        </div>
      )}
    </Section>
  );
}

export function Invoice({ business }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(async () => ({ invoice: await records.one('invoices', id), settings: await records.finance('settings') }), id);
  const [voiding, setVoiding] = useState(false);
  const back = <p className="mb-4 text-sm print:hidden"><Link to="/invoices">Back to invoices</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (data?.invoice.id !== id) return <Loading />;
  const { invoice, settings } = data;
  const draft = invoice.status === 'draft';
  const seller = invoice.number
    ? { name: invoice.sellerName, address: invoice.sellerAddress, taxNumber: invoice.sellerTaxNumber, taxName: invoice.taxName, paymentDetails: invoice.paymentDetails }
    : { name: settings.sellerName ?? business.name, address: settings.sellerAddress, taxNumber: settings.taxNumber, taxName: settings.taxName, paymentDetails: settings.paymentDetails };
  const act = async (action, values) => { await records.act(invoice, action, values); setVoiding(false); reload(); };
  const state = stateOf(invoice);
  return (
    <>
      {back}
      <div className="print:hidden"><Title intro={`${invoiceStates[state]}. Added by ${personName(business, invoice.createdById)}, ${timeText(invoice.createdAt)}`}>{invoice.number ? `Invoice ${invoice.number}` : 'Draft invoice'}</Title></div>
      {invoice.status === 'void' && <div className="mb-6 print:hidden"><Notice>This invoice is void: {invoice.voidReason}. It keeps its number, and nothing is owed.</Notice></div>}
      {draft && !settings.sellerAddress && <div className="mb-6"><Notice>Your address is missing. Many countries require it on an invoice, often with a tax number. <Link to="/invoice-settings">Add your details</Link></Notice></div>}
      <Sheet invoice={invoice} seller={seller} />
      <div className="mt-6 flex flex-wrap gap-2 print:hidden">
        {draft && <Confirm label="Issue" question={`Issue this invoice over ${money({ amount: invoice.total, currency: invoice.currency })}, dated ${dayText(invoice.issuedOn)}? It gets the next number, and cannot be changed afterwards. The app does not send it.`} yes="Yes, issue it" onYes={() => act('issue')} />}
        {draft && <Link to={`/edit-invoice?id=${id}`} className="button button-plain">Change</Link>}
        {!draft && invoice.number && <button type="button" className="button button-main" onClick={() => window.print()}>Print or save as PDF</button>}
        <Link to={`/edit-invoice?copy=${id}`} className="button button-plain">Copy to a new draft</Link>
        {draft && <Confirm label="Discard" question="Discard this draft? It cannot be restored, but it can be copied." yes="Yes, discard" onYes={() => act('void')} />}
        {invoice.status === 'open' && !isMore(invoice.paid) && !voiding && <button type="button" className="button button-plain" onClick={() => setVoiding(true)}>Make void</button>}
      </div>
      <div className="print:hidden">
        {voiding && (
          <Section title="Make this invoice void">
            <p className="muted mb-4 text-sm">For an invoice that should not have been issued. Some countries require a credit note instead, which the app cannot write yet. This cannot be undone.</p>
            <Form button="Make void" onSend={(values) => act('void', values)}><Field label="Reason" name="reason" maxLength={300} autoComplete="off" required /></Form>
            <button type="button" className="button button-plain mt-3" onClick={() => setVoiding(false)}>Keep the invoice</button>
          </Section>
        )}
        {invoice.number && (invoice.status !== 'void' || invoice.payments.length > 0) && <Payments {...{ invoice, business, act }} />}
      </div>
    </>
  );
}

export function InvoiceSettings({ business }) {
  const [saved, setSaved] = useState(false);
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.finance('settings'), business.id);
  const save = async ({ nextNumber, ...values }) => {
    setSaved(false);
    // Someone may have issued an invoice since this screen was opened.
    await records.saveFinanceSettings(nextNumber === String(data.nextNumber) ? values : { ...values, nextNumber });
    setSaved(true);
    reload();
  };
  return (
    <>
      <p className="mb-4 text-sm"><Link to="/invoices">Back to invoices</Link></p>
      <Title intro="What appears on your invoices. Invoices that were already issued stay as they are.">Invoice settings</Title>
      <Problem error={error} />
      {!data && !error && <Loading />}
      {data && (
        <section className="card space-y-5">
          <Form key={data.updatedAt} button="Save" onSend={save}>
            <Columns>
              <Field label="Your name on invoices" name="sellerName" maxLength={200} defaultValue={data.sellerName ?? ''} hint={`Leave it empty to use “${business.name}”.`} />
              <Field label="Your address" name="sellerAddress" multiline maxLength={500} defaultValue={data.sellerAddress ?? ''} />
              <Field label="Your tax number" name="taxNumber" maxLength={50} defaultValue={data.taxNumber ?? ''} autoComplete="off" />
              <Field label="Name of the tax" name="taxName" maxLength={20} defaultValue={data.taxName} autoComplete="off" required hint="For example VAT or GST." />
              <Field label="How to pay" name="paymentDetails" multiline maxLength={1000} defaultValue={data.paymentDetails ?? ''} hint="Your bank details, for example. Customers see this. Never enter a password or PIN." />
              <div className="space-y-5">
                <Field label="Text before the number" name="numberPrefix" maxLength={20} defaultValue={data.numberPrefix} autoComplete="off" />
                <Field label="Next number" name="nextNumber" inputMode="numeric" maxLength={9} defaultValue={String(data.nextNumber)} autoComplete="off" required hint="It can only go up. Raise it if you already used numbers elsewhere." />
              </div>
            </Columns>
          </Form>
          {saved && <Notice>Saved.</Notice>}
        </section>
      )}
    </>
  );
}

const ExpenseFields = ({ business, record = {} }) => (
  <Columns>
    <Field label="What for" name="name" maxLength={200} defaultValue={record.name ?? ''} autoComplete="off" required />
    <Field label="Category" name="category" options={choices(categories)} choose="Choose a category" defaultValue={record.category ?? ''} required />
    <Field label="Amount" name="amount" inputMode="decimal" maxLength={18} defaultValue={record.amount ?? ''} autoComplete="off" required hint="What you paid, including tax." />
    <Field label="Currency" name="currency" options={currencies} defaultValue={record.currency ?? business.currency} />
    <Field label="Tax in it" name="tax" inputMode="decimal" maxLength={18} defaultValue={record.tax ?? ''} autoComplete="off" hint="As shown on the receipt. Leave it empty if you do not know." />
    <Field label="Date" name="spentOn" type="date" defaultValue={record.spentOn ?? today()} required />
    <Field label="Paid to" name="paidTo" maxLength={200} defaultValue={record.paidTo ?? ''} autoComplete="off" />
    <Field label="Reference" name="reference" maxLength={100} defaultValue={record.reference ?? ''} autoComplete="off" hint="For example the number of the receipt." />
    <Picker label="Campaign it was for" name="campaignId" kind="campaigns" business={business} chosen={record.campaign} />
  </Columns>
);

export function Expenses({ business }) {
  const { typed, setTyped, words } = useSearch();
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.list('expenses', { search: words, page, archived: archived ? 1 : 0 }), `${words}|${page}|${archived}`);
  return (
    <>
      <Title>Expenses</Title>
      {adding ? (
        <Section title="Add expense">
          <Form button="Save" onSend={async (values) => { await records.add('expenses', values); setAdding(false); reload(); }}><ExpenseFields business={business} /></Form>
          <button type="button" className="button button-plain mt-3" onClick={() => setAdding(false)}>Cancel</button>
        </Section>
      ) : <button type="button" className="button button-main" onClick={() => setAdding(true)}>Add expense</button>}
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-60"><Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={archived} onChange={(event) => { setArchived(event.target.checked); setPage(1); }} />Archived only</label>
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || archived ? 'Nothing found.' : 'No expenses yet.'}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? 'expense' : 'expenses'}</p>
          <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
            {data.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
                <div className="min-w-0 break-words">
                  <Link to={`/expense?id=${item.id}`}>{item.name}</Link>
                  <p className="muted text-sm">{[dayText(item.spentOn), categories[item.category], item.paidTo].filter(Boolean).join(' · ')}</p>
                </div>
                <p className="shrink-0 text-sm font-semibold">{money(item)}</p>
              </li>
            ))}
          </ul>
          <Pages {...data} onPage={setPage} />
          {!archived && <p className="mt-6 text-sm"><a className="link" href={records.exportAddress('expenses')} download>Download all expenses as CSV</a></p>}
        </>
      )}
    </>
  );
}

export function Expense({ business }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.one('expenses', id), id);
  const [saved, setSaved] = useState(false);
  const back = <p className="mb-4 text-sm"><Link to="/expenses">Back to expenses</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (data?.id !== id) return <Loading />;
  const change = async (values) => { setSaved(false); await records.change('expenses', data, values); reload(); };
  return (
    <>
      {back}
      <Title intro={`Added by ${personName(business, data.createdById)}, ${timeText(data.createdAt)}`}>{data.name}</Title>
      {data.archivedAt ? (
        <div className="space-y-4">
          <Notice>This expense of {money(data)} from {dayText(data.spentOn)} is archived. It does not count in any sum, and nothing was deleted.</Notice>
          <Confirm label="Restore" question={`Restore ${data.name}?`} yes="Yes, restore" onYes={() => change({ archived: false })} />
        </div>
      ) : (
        <>
          <Section title="Details">
            <Form key={data.updatedAt} button="Save changes" onSend={async (values) => { await change(values); setSaved(true); }}><ExpenseFields business={business} record={data} /></Form>
            {saved && <div className="mt-4"><Notice>Saved.</Notice></div>}
          </Section>
          <div className="mt-6"><Confirm label="Archive" question={`Archive ${data.name}? It no longer counts, and can be restored.`} yes="Yes, archive" onYes={() => change({ archived: true })} /></div>
        </>
      )}
    </>
  );
}
