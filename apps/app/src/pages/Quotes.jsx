import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Pages, Problem, Section, choices, dayText, money, personName, timeText, today, useSearch, userId } from '../records.jsx';
import { navigate, useAddress } from '../router.js';
import { quoteStates } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useLoaded } from '../ui.jsx';
import { DraftForm, Sheet, sellerOf } from './Finance.jsx';

// The server calls these offers, because a quote there is the price of a supplier.
const addressOf = (id) => `/quote?id=${id}`;
const total = ({ total: amount, currency }) => money({ amount, currency });
/** What has expired depends on the day where the person is. */
const stateOf = ({ status, validUntil, invoiceId }) => (status === 'open' && validUntil < today() ? 'expired' : invoiceId ? 'invoiced' : status);
const decides = (business) => business.can.includes('records.manage') || business.can.includes('finance.manage');

const QuoteList = ({ items }) => (
  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
    {items.map((quote) => (
      <li key={quote.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <Link to={addressOf(quote.id)} className="link break-words">{quote.number ?? 'Draft'} · {quote.customerName}</Link>
          <p className="muted text-sm">{dayText(quote.issuedOn)}, valid until {dayText(quote.validUntil)}</p>
        </div>
        <div className="shrink-0 text-sm sm:text-right">
          <p className="font-semibold">{total(quote)}</p>
          <p className="muted">{quoteStates[stateOf(quote)]}</p>
        </div>
      </li>
    ))}
  </ul>
);

export function Quotes({ business }) {
  const { typed, setTyped, words } = useSearch();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useLoaded(() => recordsOf(business).list('offers', { search: words, status, page, today: today() }), `${words}|${status}|${page}`);
  return (
    <>
      <Title intro="Prices you offer to customers. A quote that a customer accepts can become an invoice.">Quotes</Title>
      {business.can.includes('records.write') && <Link to="/edit-quote" className="button button-main">Write a quote</Link>}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} />
        <Field label="Show" options={choices(quoteStates)} choose="All except discarded" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || status ? 'Nothing found.' : 'No quotes yet.'}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? 'quote' : 'quotes'}</p>
          <div className="card mt-2 py-1 sm:py-2"><QuoteList items={data.items} /></div>
          <Pages {...data} onPage={setPage} />
        </>
      )}
    </>
  );
}

/** The quotes for one deal, on the page of the deal. */
export function DealQuotes({ deal, business }) {
  const { data, error } = useLoaded(() => recordsOf(business).list('offers', { deal: deal.id }), deal.id);
  return (
    <Section title="Quotes">
      <Problem error={error} />
      {data && (data.items.length ? <QuoteList items={data.items} /> : <p className="muted text-sm">None yet.</p>)}
      {business.can.includes('records.write') && !deal.archivedAt && <p className="mt-4 text-sm"><Link to={`/edit-quote?deal=${deal.id}`}>Write a quote for this deal</Link></p>}
    </Section>
  );
}

export function EditQuote({ business }) {
  const { value } = useAddress();
  const copied = value('copy');
  const id = value('id') ?? copied;
  const dealId = value('deal');
  const records = recordsOf(business);
  const { data, error } = useLoaded(async () => ({ id, dealId, quote: id ? await records.one('offers', id) : null, deal: dealId ? await records.one('deals', dealId) : null }), `${id}|${dealId}`);
  const back = <p className="mb-4 text-sm"><Link to={id ? addressOf(id) : dealId ? `/deal?id=${dealId}` : '/quotes'}>Back</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (!data || data.id !== id || data.dealId !== dealId) return <Loading />;
  const { quote, deal } = data;
  if (quote && !copied && quote.status !== 'draft') return <>{back}<Title>Not available</Title><Notice>This quote was already issued or discarded, so it cannot be changed.</Notice></>;
  return <>{back}<Title>{quote && !copied ? 'Change draft' : 'Write a quote'}</Title><DraftForm key={id ?? 'new'} kind="offers" business={business} invoice={quote} isCopy={Boolean(copied)} start={deal && { deal, company: deal.company, contact: deal.contact }} /></>;
}

function Answer({ quote, act }) {
  const [answer, setAnswer] = useState('accept');
  return (
    <Section title="What did the customer say?">
      <Form button="Write down the answer" onSend={(values) => act(answer, { decidedOn: values.decidedOn, decisionNote: values.decisionNote })}>
        <p className="muted text-sm">Write down what the customer told you. The app does not ask them.</p>
        {stateOf(quote) === 'expired' && <Notice>This quote was valid until {dayText(quote.validUntil)}. You decide if a later answer still counts.</Notice>}
        <Columns>
          <Field label="Answer" name="answer" options={[{ value: 'accept', label: 'Accepted' }, { value: 'decline', label: 'Declined' }]} value={answer} onChange={(event) => setAnswer(event.target.value)} />
          <Field label="Answered on" name="decidedOn" type="date" defaultValue={today()} required />
        </Columns>
        <Field label="Remark" name="decisionNote" maxLength={300} autoComplete="off" hint="For example who said it, or the number of their order." />
      </Form>
    </Section>
  );
}

const MakeInvoice = ({ act }) => (
  <Section title="Make an invoice">
    <Form button="Make a draft invoice" onSend={(values) => act('invoice', values)}>
      <p className="muted text-sm">This copies the customer and the items into a draft. You can still change it before you issue it.</p>
      <Columns>
        <Field label="Invoice date" name="issuedOn" type="date" defaultValue={today()} required />
        <Field label="Due" name="dueOn" type="date" required />
      </Columns>
    </Form>
  </Section>
);

export function Quote({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: quote, error, reload } = useLoaded(() => records.one('offers', id), id);
  const back = <p className="mb-4 text-sm print:hidden"><Link to="/quotes">Back to quotes</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (quote?.id !== id) return <Loading />;
  const mayWrite = business.can.includes('records.write');
  const mayInvoice = business.can.includes('finance.manage');
  const mayDecide = decides(business);
  const { status, letterhead } = quote;
  const draft = status === 'draft';
  const answered = status === 'accepted' || status === 'declined';
  const seller = quote.number ? sellerOf(quote) : { name: letterhead?.sellerName ?? business.name, address: letterhead?.sellerAddress, taxNumber: letterhead?.taxNumber, taxName: letterhead?.taxName ?? 'Tax' };
  const act = async (step, values) => {
    const changed = await records.decideOffer(quote, step, values);
    if (step === 'invoice') navigate(`/invoice?id=${changed.invoiceId}`);
    else reload();
  };
  return (
    <>
      {back}
      <div className="print:hidden"><Title intro={`${quoteStates[stateOf(quote)]}. Added by ${personName(business, quote.createdById)}, ${timeText(quote.createdAt)}`}>{quote.number ? `Quote ${quote.number}` : 'Draft quote'}</Title></div>
      {answered && <div className="mb-6 print:hidden"><Notice>{status === 'accepted' ? 'Accepted' : 'Declined'} on {dayText(quote.decidedOn)}{quote.decisionNote && `: ${quote.decisionNote}`}</Notice></div>}
      <Sheet title="Quote" invoice={quote} seller={seller} facts={[['Valid until', dayText(quote.validUntil)]]} />
      {quote.deal && <p className="mt-4 text-sm print:hidden">For the deal <Link to={`/deal?id=${quote.deal.id}`}>{quote.deal.name}</Link>.</p>}
      {quote.invoiceId && mayInvoice && <p className="mt-4 text-sm print:hidden"><Link to={`/invoice?id=${quote.invoiceId}`}>See the invoice made from this quote</Link></p>}
      {draft && !mayDecide && mayWrite && <p className="muted mt-4 text-sm">An owner, admin, sales manager or finance manager can issue this quote.</p>}
      <div className="mt-6 flex flex-wrap gap-2 print:hidden">
        {draft && mayDecide && <Confirm label="Issue" question={`Issue this quote over ${total(quote)}, valid until ${dayText(quote.validUntil)}? It gets the next number, and cannot be changed afterwards. The app does not send it.`} yes="Yes, issue it" onYes={() => act('issue')} />}
        {draft && mayWrite && <Link to={`/edit-quote?id=${id}`} className="button button-plain">Change</Link>}
        {quote.number && <button type="button" className="button button-main" onClick={() => window.print()}>Print or save as PDF</button>}
        {mayWrite && <Link to={`/edit-quote?copy=${id}`} className="button button-plain">Copy to a new draft</Link>}
        {draft && (mayDecide || (mayWrite && quote.createdById === userId(business, user))) && <Confirm label="Discard" question="Discard this draft? It cannot be restored, but it can be copied." yes="Yes, discard" onYes={() => act('discard')} />}
        {status === 'open' && mayDecide && <Confirm label="Withdraw" question="Withdraw this quote? It keeps its number, and this cannot be undone. The app does not tell the customer." yes="Yes, withdraw it" onYes={() => act('withdraw')} />}
        {answered && mayWrite && !quote.invoiceId && <Confirm label="Take back the answer" question="Take back this answer, because it was written down by mistake?" yes="Yes, take it back" onYes={() => act('reopen')} />}
      </div>
      <div className="print:hidden">
        {status === 'open' && mayWrite && <Answer key={quote.updatedAt} quote={quote} act={act} />}
        {status === 'accepted' && mayInvoice && !quote.invoiceId && <MakeInvoice act={act} />}
        {status === 'accepted' && !mayInvoice && !quote.invoiceId && <p className="muted mt-6 text-sm">Someone who works with invoices can now make one from this quote.</p>}
      </div>
    </>
  );
}
