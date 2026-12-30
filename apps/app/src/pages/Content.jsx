import React, { useEffect, useRef, useState } from 'react';
import { recordsOf } from '../api.js';
import { Blocks } from '../blocks.jsx';
import { Columns, Pages, Problem, Section, choices, personName, timeText, useSearch, userId } from '../records.jsx';
import { navigate, useAddress } from '../router.js';
import { contentStates } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useAction, useLoaded } from '../ui.jsx';
import { FilePicker } from './Files.jsx';

const KINDS = {
  page: { many: 'Pages', one: 'page', write: 'Write a page', body: 'Text' },
  article: { many: 'Articles', one: 'article', write: 'Write an article', body: 'Text' },
  question: { many: 'Questions', one: 'question', write: 'Write a question', body: 'Answer' }
};
const kindOf = (value) => (Object.hasOwn(KINDS, value ?? '') ? value : 'page');
const addressOf = (id) => `/content-item?id=${id}`;
const listOf = (kind) => `/content?show=${kind}`;
/** Where the published text is. Its address can differ from the one in a newer draft. */
const onSite = (site, item) => `/site/${site.address}/${item.kind === 'question' ? 'questions' : encodeURIComponent(item.publication.slug)}`;

/** A moment as a date and time field wants it, in the time of this device. */
const localMoment = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** What visitors see now, which can differ from the current text. */
const onlineText = ({ publication, version }) => (!publication ? '' : publication.number === version ? 'On the website' : 'An older version is on the website');

export function Content({ business }) {
  const kind = kindOf(useAddress().value('show'));
  return <List key={kind} kind={kind} business={business} />;
}

function List({ kind, business }) {
  const { typed, setTyped, words } = useSearch();
  const [status, setStatus] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const { data, error } = useLoaded(() => recordsOf(business).list('content', { kind, search: words, status, page, archived: archived ? 1 : 0 }), `${words}|${status}|${page}|${archived}`);
  const { many, one, write } = KINDS[kind];
  const { data: website } = useLoaded(() => recordsOf(business).site(), business.id);
  const manages = business.can.includes('content.manage');
  return (
    <>
      <Title intro="Write, review, approve and publish texts.">Content</Title>
      {website && (
        <p className="mb-6 text-sm">
          {website.site?.online ? <>Your website is open: <a className="link" href={`/site/${website.site.address}`} target="_blank" rel="noopener">{website.site.name}</a>. </> : `Your website is ${website.site ? 'closed' : 'not set up yet'}, so nothing is online. `}
          {manages && <Link to="/website">{website.site ? 'Website settings' : 'Set up the website'}</Link>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {Object.entries(KINDS).map(([other, { many: label }]) => <Link key={other} to={listOf(other)} aria-current={other === kind ? 'true' : undefined} className={`button ${other === kind ? 'button-main' : 'button-plain'}`}>{label}</Link>)}
        <span className="flex-1" />
        <Link to="/files" className="button button-plain">Images and files</Link>
        {business.can.includes('records.write') && <Link to={`/edit-content?kind=${kind}`} className="button button-main">{write}</Link>}
      </div>
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-60"><Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} /></div>
        <Field label="Status" options={choices(contentStates)} choose="All" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={archived} onChange={(event) => { setArchived(event.target.checked); setPage(1); }} />Archived only</label>
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || status || archived ? 'Nothing found.' : `No ${many.toLowerCase()} yet.`}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? one : many.toLowerCase()}</p>
          <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
            {data.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
                <div className="min-w-0">
                  <Link to={addressOf(item.id)} className="link break-words" dir="auto">{item.title}</Link>
                  <p className="muted break-words text-sm">{[item.category, `changed ${timeText(item.updatedAt)}`, website?.site?.online && onlineText(item), item.publishAt && `planned for ${timeText(item.publishAt)}`].filter(Boolean).join(' · ')}</p>
                </div>
                <span className={`shrink-0 text-sm ${item.status === 'review' ? 'font-semibold' : 'muted'}`}>{contentStates[item.status]}</span>
              </li>
            ))}
          </ul>
          <Pages {...data} onPage={setPage} />
        </>
      )}
      {manages && <p className="mt-6 text-sm"><Link to="/import-questions">Bring questions and answers over from the demo</Link></p>}
    </>
  );
}

/** A text as its reader will see it. */
const Preview = ({ title, summary, body, business }) => (
  <div className="space-y-4">
    <h2 dir="auto" className="text-2xl font-bold">{title || 'No title yet'}</h2>
    {summary && <p dir="auto" className="muted whitespace-pre-line text-lg">{summary}</p>}
    {body ? <Blocks text={body} addressOf={recordsOf(business).fileAddress} /> : <p className="muted">No text yet.</p>}
  </div>
);

export function EditContent({ business }) {
  const { value } = useAddress();
  const id = value('id');
  const records = recordsOf(business);
  const { data, error } = useLoaded(() => (id ? records.one('content', id) : Promise.resolve({ kind: kindOf(value('kind')) })), id ?? value('kind'));
  if (error) return <><Title>Not available</Title><Problem error={error} /></>;
  if (!data || (data.id ?? null) !== id) return <Loading />;
  if (data.archivedAt || !business.can.includes('records.write')) return <><Title>Not available</Title><Notice>{data.archivedAt ? 'Restore this text before you change it.' : 'Your role lets you read content, not change it.'} <Link to={id ? addressOf(id) : '/content'}>Back</Link></Notice></>;
  return <Editor key={id} item={data} business={business} />;
}

function Editor({ item, business }) {
  const { one, write, body: label } = KINDS[item.kind];
  const question = item.kind === 'question';
  const [draft, setDraft] = useState({ title: item.title ?? '', summary: item.summary ?? '', body: item.body ?? '' });
  const typed = (name) => ({ name, value: draft[name], onChange: (event) => setDraft({ ...draft, [name]: event.target.value }) });
  // Where the writer left the text, so that an image lands there. At first, that is its end.
  const cursor = useRef(draft.body.length);
  // Someone may go on writing while a file is on its way.
  const latest = useRef(draft);
  useEffect(() => { latest.current = draft; });
  const addLine = (line) => {
    const { body } = latest.current;
    const start = body.slice(0, cursor.current).trimEnd();
    const end = body.slice(cursor.current).trimStart();
    const upTo = `${start}${start && '\n\n'}${line}`;
    cursor.current = upTo.length;
    setDraft({ ...latest.current, body: `${upTo}${end && '\n\n'}${end}` });
  };
  const save = async (values) => {
    const records = recordsOf(business);
    const saved = item.id ? await records.change('content', item, values) : await records.add('content', { kind: item.kind, ...values });
    navigate(addressOf(saved.id));
  };
  return (
    <>
      <p className="mb-4 text-sm"><Link to={item.id ? addressOf(item.id) : listOf(item.kind)}>{item.id ? 'Back without saving' : `Back to ${KINDS[item.kind].many.toLowerCase()}`}</Link></p>
      <Title>{item.id ? `Change this ${one}` : write}</Title>
      {item.id && item.status !== 'draft' && <div className="mb-6"><Notice>This text is {item.status === 'review' ? 'waiting for a review' : 'approved'}. If you change it, it becomes a draft again.{item.publication && ' Visitors keep seeing the published version until you publish the new one.'}</Notice></div>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className="card" aria-label="Your text">
          <Form button="Save draft" onSend={save}>
            <Field label={question ? 'Question' : 'Title'} maxLength={200} autoComplete="off" dir="auto" required {...typed('title')} />
            {!question && <Field label="Summary" multiline rows={2} maxLength={500} dir="auto" hint="One or two sentences for lists of pages." {...typed('summary')} />}
            <Field label={label} multiline rows={question ? 6 : 16} maxLength={30000} dir="auto" hint="Leave an empty line between paragraphs. Start a line with “## ” for a heading, or “- ” for a list. Write a link as [words](https://example.com)." {...typed('body')} onBlur={(event) => { cursor.current = event.target.selectionStart; }} />
            <FilePicker business={business} onChoose={addLine} />
            <Columns>
              <Field label="Category" name="category" maxLength={100} defaultValue={item.category ?? ''} autoComplete="off" />
              <Field label="Tags" name="tags" maxLength={1000} defaultValue={item.tags?.join(', ') ?? ''} autoComplete="off" hint="Separated by commas." />
            </Columns>
            {!question && (
              <fieldset className="space-y-5">
                <legend className="mb-3 font-bold">Address and search engines</legend>
                <Field label="Web address" name="slug" maxLength={100} defaultValue={item.slug ?? ''} autoComplete="off" autoCapitalize="none" spellCheck={false} hint="The end of the address, for example about-us. Leave it empty to make it from the title." />
                <Field label="Title for search engines" name="searchTitle" maxLength={200} defaultValue={item.searchTitle ?? ''} autoComplete="off" hint="Leave it empty to use the title. Search engines often show about 60 characters." />
                <Field label="Description for search engines" name="searchDescription" maxLength={500} defaultValue={item.searchDescription ?? ''} autoComplete="off" hint="Leave it empty to use the summary. Search engines often show about 160 characters." />
              </fieldset>
            )}
          </Form>
        </section>
        <section className="card lg:sticky lg:top-6 lg:max-h-[90vh] lg:overflow-y-auto" aria-label="Preview" tabIndex={0}>
          <p className="muted mb-4 text-sm">Preview</p>
          <Preview {...draft} business={business} />
        </section>
      </div>
    </>
  );
}

export function ContentItem({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(async () => {
    const [item, versions, { site }] = await Promise.all([records.one('content', id), records.versions(id), records.site()]);
    return { item, versions, site };
  }, id);
  const [asking, setAsking] = useState('');
  if (error) return <><p className="mb-4 text-sm"><Link to="/content">Back to content</Link></p><Title>Not available</Title><Problem error={error} /></>;
  if (data?.item.id !== id) return <Loading />;
  const { item, versions, site } = data;
  const online = item.publication && site?.online;
  const { many, one } = KINDS[item.kind];
  const manages = business.can.includes('content.manage');
  const writes = business.can.includes('records.write') && !item.archivedAt;
  const mine = item.createdById === userId(business, user);
  const act = (step, values) => async () => { await records.decide(item, step, values); setAsking(''); reload(); };
  const archive = (archived) => async () => { await records.change('content', item, { archived }); reload(); };
  const facts = [['Web address', item.slug], ['Category', item.category], ['Tags', item.tags.join(', ')], ['Title for search engines', item.searchTitle], ['Description for search engines', item.searchDescription]].filter(([, value]) => value);
  return (
    <>
      <p className="mb-4 text-sm"><Link to={listOf(item.kind)}>Back to {many.toLowerCase()}</Link></p>
      <Title intro={`${contentStates[item.status]}. Added by ${personName(business, item.createdById)}, ${timeText(item.createdAt)}`}>{item.title}</Title>
      <div className="space-y-4">
        {item.archivedAt && <Notice>This {one} is archived. It is hidden from lists, and nothing was deleted.</Notice>}
        {item.status === 'draft' && item.statusNote && <Notice><strong>To change:</strong> <span className="whitespace-pre-line">{item.statusNote}</span> ({personName(business, item.decidedById)})</Notice>}
        {item.status === 'approved' && !item.publication && !item.publishAt && <Notice>Approved by {personName(business, item.decidedById)}. It is not online.</Notice>}
        {online && <Notice>{onlineText(item)}, since {timeText(item.publication.publishedAt)}{item.publication.number !== item.version && `: version ${item.publication.number}`}. <a className="link" href={onSite(site, item)} target="_blank" rel="noopener">See it there</a></Notice>}
        {item.publication && !online && <Notice>This is published, but your website is closed, so nobody can read it.</Notice>}
        {item.publishAt && (
          <Notice>
            Planned to go online on {timeText(item.publishAt)}, by {personName(business, item.publishById)}.
            {!site?.online && ' Your website is closed, so it waits until you open it.'}
            {site?.online && new Date(item.publishAt) < Date.now() - 120000 && ` That did not work yet. Perhaps ${personName(business, item.publishById)} may no longer publish. Publish it yourself, or choose a new time.`}
          </Notice>
        )}
        {writes && !item.body && <Notice>There is no text yet, so it cannot be reviewed.</Notice>}
        <div className="flex flex-wrap gap-2">
          {writes && <Link to={`/edit-content?id=${id}`} className="button button-plain">Change</Link>}
          {writes && item.status === 'draft' && item.body && <Step label="Ask for a review" main={!manages} run={act('submit')} />}
          {writes && manages && item.status !== 'approved' && item.body && <Step label="Approve" main run={act('approve')} />}
          {writes && manages && item.status === 'approved' && item.publication?.number !== item.version && (site?.online
            ? <Confirm key="publish" label={item.publication ? 'Publish this version' : 'Publish'} question={`Publish ${item.title}? Everyone with the address can read it at once.`} yes="Yes, publish" onYes={act('publish')} />
            : <Link to="/website" className="button button-plain">{site ? 'Open the website to publish' : 'Set up the website to publish'}</Link>)}
          {writes && manages && item.status === 'approved' && item.publication?.number !== item.version && site?.online && asking !== 'plan' && <button type="button" className="button button-plain" onClick={() => setAsking('plan')}>{item.publishAt ? 'Change the time' : 'Publish later'}</button>}
          {writes && manages && item.publishAt && <Step label="Cancel the plan" run={act('schedule', { publishAt: null })} />}
          {manages && item.publication && <Confirm key="withdraw" label="Take offline" question={`Take ${item.title} off the website? The text stays here.${item.publishAt ? ' The plan for the new version is cancelled too.' : ''}`} yes="Yes, take it offline" onYes={act('withdraw')} />}
          {writes && manages && item.status !== 'draft' && asking !== 'return' && <button type="button" className="button button-plain" onClick={() => setAsking('return')}>Send back</button>}
          {writes && !manages && mine && item.status === 'review' && <Step label="Take back" run={act('return')} />}
          {(manages || (mine && business.can.includes('records.write'))) && (item.archivedAt
            ? <Confirm key="restore" label="Restore" question={`Restore ${item.title}?`} yes="Yes, restore" onYes={archive(false)} />
            : !item.publication && <Confirm key="archive" label="Archive" question={`Archive ${item.title}? It disappears from lists, and can be restored.`} yes="Yes, archive" onYes={archive(true)} />)}
        </div>
      </div>
      {asking === 'plan' && (
        <Section title="Publish later">
          <Form button="Save the time" onSend={({ publishAt }) => act('schedule', { publishAt: new Date(publishAt).toISOString() })()}>
            <Field label="Date and time" name="publishAt" type="datetime-local" min={localMoment(new Date())} defaultValue={item.publishAt ? localMoment(new Date(item.publishAt)) : ''} required hint={`In the time of this device (${zone}). It can take a minute longer. If you change the text before that, the plan is cancelled.`} />
          </Form>
          <button type="button" className="button button-plain mt-3" onClick={() => setAsking('')}>Cancel</button>
        </Section>
      )}
      {asking === 'return' && (
        <Section title="Send back">
          <Form button="Send back" onSend={(values) => act('return', values)()}><Field label="What should change" name="note" multiline maxLength={1000} hint="Everyone in the business can read this. No message is sent." /></Form>
          <button type="button" className="button button-plain mt-3" onClick={() => setAsking('')}>Cancel</button>
        </Section>
      )}
      <section className="card mt-6" aria-label="Preview"><Preview {...item} business={business} /></section>
      {facts.length > 0 && <Section title="Details"><dl className="grid gap-5 sm:grid-cols-2">{facts.map(([label, value]) => <div key={label}><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 break-words" dir="auto">{value}</dd></div>)}</dl></Section>}
      <Section title="Versions">
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {versions.map((version) => <Version key={version.number} {...{ version, item, business, writes }} onRestore={act('restore', { number: version.number })} />)}
        </ul>
      </Section>
    </>
  );
}

function Step({ label, main, run: work }) {
  const { busy, error, run } = useAction();
  return <><button type="button" className={`button ${main ? 'button-main' : 'button-plain'}`} disabled={busy} onClick={() => run(work)}>{label}</button>{error && <div className="w-full"><Problem error={error} /></div>}</>;
}

function Version({ version, item, business, writes, onRestore }) {
  const [text, setText] = useState(null);
  const { busy, error, run } = useAction();
  const current = version.number === item.version;
  return (
    <li className="space-y-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><p className="font-semibold">Version {version.number}{current && ' (current)'}</p><p className="muted text-sm">{personName(business, version.savedById)}, {timeText(version.createdAt)}</p></div>
        {!current && <button type="button" className="button button-plain" aria-expanded={Boolean(text)} disabled={busy} onClick={() => (text ? setText(null) : run(async () => setText(await recordsOf(business).version(item.id, version.number))))}>{text ? 'Hide' : 'Read'}<span className="sr-only"> version {version.number}</span></button>}
      </div>
      <Problem error={error} />
      {text && (
        <div className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <Preview {...text} business={business} />
          {writes && <Confirm label="Put this text back" question={`Put version ${version.number} back? It is added as a new draft, so the current text stays in this list.`} yes="Yes, put it back" onYes={onRestore} />}
        </div>
      )}
    </li>
  );
}
