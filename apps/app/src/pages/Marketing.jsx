import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Pages, Picker, Problem, Section, choices, dayText, money, people, personName, timeText, today, useSearch, userId } from '../records.jsx';
import { currencies } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { channels, formats, postStates, stages } from '../texts.js';
import { PostImages } from './Files.jsx';
import { Confirm, Field, Form, Link, Loading, Notice, Step, Title, useLoaded } from '../ui.jsx';

const DAY = 86400000;
export const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const between = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const weekday = (day) => (new Date(day).getUTCDay() + 6) % 7; // 0 is Monday
const written = (day, options) => new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
export const isDay = (value) => /^\d{4}-\d\d-\d\d$/.test(value ?? '') && !Number.isNaN(Date.parse(value));
/** The day of a moment, where this device is. */
const localDay = (time) => { const date = new Date(time); return new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const ofPost = (id) => `/post?id=${id}`;
const ofCampaign = (id) => `/campaign?id=${id}`;
const plannedText = ({ plannedOn, plannedTime }) => (plannedOn ? `${dayText(plannedOn)}${plannedTime ? `, ${plannedTime}` : ''}` : 'No day yet');

const TABS = [['/marketing', 'Calendar'], ['/posts', 'Posts'], ['/campaigns', 'Campaigns'], ['/marketing-results', 'Results'], ['/marketing-plan', '90-day plan']];
const Tabs = ({ here }) => <nav aria-label="Marketing" className="mb-6 flex flex-wrap gap-2">{TABS.map(([to, label]) => <Link key={to} to={to} aria-current={to === here ? 'page' : undefined} className={`button ${to === here ? 'button-main' : 'button-plain'}`}>{label}</Link>)}</nav>;
const writes = (business) => business.can.includes('records.write');
const manages = (business) => business.can.includes('content.manage');

/** What a plan says about one day. */
function planOn(plans, day) {
  const plan = plans.find(({ startsOn }) => day >= startsOn && between(startsOn, day) < 90);
  if (!plan) return null;
  const n = between(plan.startsOn, day);
  return { theme: plan.themes[Math.floor(n / 30)], objective: plan.objectives[Math.floor(n / 7)] };
}

const VIEWS = {
  month: {
    label: 'Month', name: (day) => written(day, { month: 'long', year: 'numeric' }),
    move: (day, n) => { const date = new Date(`${day.slice(0, 7)}-01`); date.setUTCMonth(date.getUTCMonth() + n); return date.toISOString().slice(0, 10); },
    days: (day) => { const first = `${day.slice(0, 7)}-01`; const last = shift(VIEWS.month.move(day, 1), -1); return [shift(first, -weekday(first)), shift(last, 6 - weekday(last))]; }
  },
  week: { label: 'Week', name: (day) => { const [from, to] = VIEWS.week.days(day); return `${dayText(from)} to ${dayText(to)}`; }, move: (day, n) => shift(day, 7 * n), days: (day) => [shift(day, -weekday(day)), shift(day, 6 - weekday(day))] },
  day: { label: 'Day', name: (day) => written(day, { dateStyle: 'full' }), move: shift, days: (day) => [day, day] }
};
const ON_ONE_DAY = 3;

export function Calendar({ business }) {
  const { value } = useAddress();
  const view = Object.hasOwn(VIEWS, value('view') ?? '') ? value('view') : 'month';
  const day = isDay(value('day')) ? value('day') : today();
  const { name, move, days } = VIEWS[view];
  const [from, to] = days(day);
  const { data, error } = useLoaded(() => recordsOf(business).calendar(from, to), `${from}|${to}`);
  const address = (nextView, nextDay) => `/marketing?view=${nextView}&day=${nextDay}`;
  const all = Array.from({ length: between(from, to) + 1 }, (_, n) => shift(from, n));
  const shown = data && {
    ...data,
    on: Object.fromEntries(all.map((one) => [one, [
      ...data.posts.filter((post) => post.plannedOn === one).map((post) => ({ id: post.id, to: ofPost(post.id), name: post.name, time: post.plannedTime, about: [channels[post.channel], postStates[post.status]], more: [formats[post.format], post.campaign?.name, post.assigneeId && personName(business, post.assigneeId)] })),
      ...data.texts.map((text) => ({ ...text, at: text.publishAt ?? text.publication?.firstPublishedAt })).filter(({ at }) => at && localDay(at) === one).map((text) => ({ id: text.id, to: `/content-item?id=${text.id}`, name: text.title, about: ['Website', text.publishAt ? 'Goes online' : 'Went online'], more: [] }))
    ]]))
  };
  const plan = data ? all.map((one) => planOn(data.plans, one)) : [];
  const distinct = (field) => [...new Set(plan.map((one) => one?.[field]).filter(Boolean))];
  const month = view === 'month';
  return (
    <>
      <Title intro="Plan what you post, and when. This app is not connected to any social network: you post yourself, and write it down here.">Marketing</Title>
      <Tabs here="/marketing" />
      <div className="flex flex-wrap items-center gap-2">
        <Link to={address(view, move(day, -1))} className="button button-plain">Previous</Link>
        <Link to={address(view, today())} className="button button-plain">Today</Link>
        <Link to={address(view, move(day, 1))} className="button button-plain">Next</Link>
        <span className="flex-1" />
        <div role="group" aria-label="View" className="flex gap-2">{Object.entries(VIEWS).map(([other, { label }]) => <Link key={other} to={address(other, day)} aria-current={other === view ? 'true' : undefined} className={`button ${other === view ? 'button-main' : 'button-plain'}`}>{label}</Link>)}</div>
      </div>
      <h2 className="mt-6 text-xl font-bold" aria-live="polite">{name(day)}</h2>
      <div className="mt-2"><Problem error={error} /></div>
      {!shown && !error && <Loading />}
      {shown && (
        <>
          {(distinct('theme').length > 0 || distinct('objective').length > 0 || shown.campaigns.length > 0) && (
            <dl className="card mt-3 grid gap-4 text-sm sm:grid-cols-3" aria-label="What these days are about">
              {[['Theme', distinct('theme')], ['Objective of the week', distinct('objective')]].map(([label, items]) => items.length > 0 && <div key={label} className="min-w-0"><dt className="muted">{label}</dt>{items.map((item) => <dd key={item} className="mt-0.5 break-words font-semibold" dir="auto">{item}</dd>)}</div>)}
              {shown.campaigns.length > 0 && <div className="min-w-0"><dt className="muted">Campaigns</dt>{shown.campaigns.map((one) => <dd key={one.id} className="mt-0.5 break-words"><Link to={ofCampaign(one.id)}>{one.name}</Link></dd>)}</div>}
            </dl>
          )}
          {shown.more && <div className="mt-3"><Notice>There are more posts than can be shown here. Choose a shorter time.</Notice></div>}
          {!all.some((one) => shown.on[one].length) && <p className={`muted mt-4 ${month ? 'sm:hidden' : ''}`}>Nothing is planned.</p>}
          <ol className={`mt-4 ${month ? 'grid gap-2 sm:grid-cols-7 sm:gap-1' : 'space-y-3'}`}>
            {all.map((one) => {
              const items = shown.on[one];
              const outside = month && one.slice(0, 7) !== day.slice(0, 7);
              const visible = month ? items.slice(0, items.length > ON_ONE_DAY + 1 ? ON_ONE_DAY : items.length) : items;
              return (
                <li key={one} className={`min-w-0 rounded-xl border p-2 ${one === today() ? 'border-emerald-600 dark:border-emerald-400' : 'border-slate-200 dark:border-slate-800'} ${outside ? 'bg-slate-100 dark:bg-slate-900' : 'bg-white dark:bg-night-card'} ${month ? `sm:min-h-28 ${items.length ? '' : 'hidden sm:block'}` : 'p-4'}`}>
                  <h3 className={`text-sm ${outside ? 'muted' : 'font-bold'}`}>
                    <Link to={address('day', one)} className="inline-block min-h-6 min-w-6 underline-offset-2 hover:underline">
                      {month ? <><span className="sm:hidden">{written(one, { weekday: 'long', day: 'numeric', month: 'long' })}</span><span className="hidden sm:inline"><span className="sr-only">{written(one, { weekday: 'long', month: 'long' })} </span><span aria-hidden="true" className="muted font-normal">{written(one, { weekday: 'short' })} </span>{Number(one.slice(8))}</span></> : written(one, { weekday: 'long', day: 'numeric', month: 'long' })}
                    </Link>
                    {one === today() && <span className="sr-only"> (today)</span>}
                  </h3>
                  <ul className={month ? 'mt-1 space-y-2' : 'mt-2 space-y-3'}>
                    {visible.map((item) => (
                      <li key={item.id} className="min-w-0">
                        <Link to={item.to} className={`link break-words ${month ? 'text-sm sm:line-clamp-3 sm:text-xs' : ''}`} dir="auto">{item.name}</Link>
                        <p className={`muted break-words ${month ? 'text-sm sm:text-xs' : 'text-sm'}`}>{[item.time, ...item.about, ...(month ? [] : item.more)].filter(Boolean).join(' · ')}</p>
                      </li>
                    ))}
                  </ul>
                  {visible.length < items.length && <p className="mt-1 text-xs"><Link to={address('day', one)}>{items.length - visible.length} more<span className="sr-only"> on {dayText(one)}</span></Link></p>}
                  {!month && writes(business) && <p className="mt-2 text-sm"><Link to={`/edit-post?day=${one}`}>Write a post<span className="sr-only"> for {dayText(one)}</span></Link></p>}
                </li>
              );
            })}
          </ol>
          {writes(business) && <Link to={`/edit-post?day=${day}`} className="button button-main mt-6">Write a post</Link>}
        </>
      )}
    </>
  );
}

const PostList = ({ posts, business }) => (
  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
    {posts.map((post) => (
      <li key={post.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <Link to={ofPost(post.id)} className="link break-words" dir="auto">{post.name}</Link>
          <p className="muted break-words text-sm">{[plannedText(post), channels[post.channel], formats[post.format], post.campaign?.name, post.assigneeId && personName(business, post.assigneeId)].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`shrink-0 text-sm ${post.status === 'review' ? 'font-semibold' : 'muted'}`}>{postStates[post.status]}</span>
      </li>
    ))}
  </ul>
);

export function Posts({ business }) {
  const { typed, setTyped, words } = useSearch();
  const [status, setStatus] = useState('');
  const [boxes, setBoxes] = useState({ undated: false, archived: false });
  const [page, setPage] = useState(1);
  const { data, error } = useLoaded(() => recordsOf(business).list('posts', { search: words, status, page, undated: boxes.undated ? 1 : 0, archived: boxes.archived ? 1 : 0 }), `${words}|${status}|${page}|${boxes.undated}|${boxes.archived}`);
  const box = (name, label) => <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={boxes[name]} onChange={(event) => { setBoxes({ ...boxes, [name]: event.target.checked }); setPage(1); }} />{label}</label>;
  return (
    <>
      <Title>Posts</Title>
      <Tabs here="/posts" />
      {writes(business) && <Link to="/edit-post" className="button button-main">Write a post</Link>}
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-60"><Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} /></div>
        <Field label="Status" options={choices(postStates)} choose="All" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
        {box('undated', 'Without a day')}
        {box('archived', 'Archived only')}
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || status || boxes.undated || boxes.archived ? 'Nothing found.' : 'No posts yet.'}</p>}
      {data?.total > 0 && <><p role="status" className="muted text-sm">{data.total} {data.total === 1 ? 'post' : 'posts'}</p><div className="card mt-2 py-1 sm:py-2"><PostList posts={data.items} business={business} /></div><Pages {...data} onPage={setPage} /></>}
      {manages(business) && <p className="mt-6 text-sm"><Link to="/import-campaigns">Bring campaigns over from the demo</Link></p>}
    </>
  );
}

const members = (business, chosen) => [...people(business), ...(chosen && !business.members.some((one) => one.userId === chosen) ? [{ value: chosen, label: 'A former member' }] : [])];

export function EditPost({ business, user }) {
  const { value } = useAddress();
  const id = value('id');
  const records = recordsOf(business);
  const { data, error } = useLoaded(async () => {
    const linked = !id && value('campaign');
    const [post, campaign] = await Promise.all([id ? records.one('posts', id) : null, linked ? records.one('campaigns', linked) : null]);
    return { id, post: post ?? { plannedOn: isDay(value('day')) ? value('day') : '', campaign, assigneeId: userId(business, user), channel: 'instagram', format: 'image' } };
  }, id);
  if (error) return <><Title>Not available</Title><Problem error={error} /></>;
  if (!data || data.id !== id) return <Loading />;
  return <PostForm key={id} {...{ id, business }} post={data.post} />;
}

function PostForm({ id, post, business }) {
  const records = recordsOf(business);
  const [images, setImages] = useState(post.files ?? []);
  if (post.archivedAt || !writes(business)) return <><Title>Not available</Title><Notice>{post.archivedAt ? 'Restore this post before you change it.' : 'Your role lets you read posts, not change them.'} <Link to={id ? ofPost(id) : '/posts'}>Back</Link></Notice></>;
  const posted = post.status === 'posted';
  const save = async (typed) => {
    const values = posted ? typed : { ...typed, images: images.map((image) => image.id) };
    navigate(ofPost((id ? await records.change('posts', post, values) : await records.add('posts', values)).id));
  };
  const area = (name, label, rest) => <Field label={label} name={name} multiline defaultValue={post[name] ?? ''} dir="auto" {...rest} />;
  const input = (name, label, rest) => <Field label={label} name={name} defaultValue={post[name] ?? ''} autoComplete="off" {...rest} />;
  return (
    <>
      <p className="mb-4 text-sm"><Link to={id ? ofPost(id) : '/posts'}>{id ? 'Back without saving' : 'Back to posts'}</Link></p>
      <Title>{id ? 'Change this post' : 'Write a post'}</Title>
      {posted && <div className="mb-6"><Notice>This was posted, so its text, images, channel and format stay as they are.</Notice></div>}
      {['review', 'approved'].includes(post.status) && <div className="mb-6"><Notice>This post is {post.status === 'review' ? 'waiting for a review' : 'approved'}. If you change its text, images, channel or format, it becomes a draft again.</Notice></div>}
      <section className="card max-w-3xl" aria-label="Post">
        <Form button="Save" onSend={save}>
          {input('name', 'What it is about', { maxLength: 200, required: true, dir: 'auto', hint: 'Only your team sees this.' })}
          {!posted && (
            <>
              <Columns>
                <Field label="Channel" name="channel" options={choices(channels)} defaultValue={post.channel} />
                <Field label="Format" name="format" options={choices(formats)} defaultValue={post.format} />
              </Columns>
              {area('text', 'Text of the post', { rows: 8, maxLength: 10000 })}
              {input('callToAction', 'Call to action', { maxLength: 300, dir: 'auto', hint: 'What people should do next, for example “Call us to order”.' })}
              {input('hashtags', 'Hashtags', { maxLength: 500, dir: 'auto', hint: 'For example #bread #bremen.' })}
              <PostImages business={business} images={images} onChange={setImages} />
            </>
          )}
          <Columns>
            {input('plannedOn', 'Day to post it', { type: 'date' })}
            {input('plannedTime', 'Time', { type: 'time', hint: 'In the time of your business. It is only a note: nothing is posted by itself.' })}
            {input('dueOn', 'Ready by', { type: 'date' })}
            <Field label="Responsible" name="assigneeId" options={members(business, post.assigneeId)} choose="Nobody" defaultValue={post.assigneeId ?? ''} />
          </Columns>
          <Picker label="Campaign" name="campaignId" kind="campaigns" business={business} chosen={post.campaign} />
          {area('audience', 'Who it is for', { rows: 2, maxLength: 1000 })}
          {area('direction', 'How it should look', { rows: 3, maxLength: 2000, hint: 'For the people who make the picture or video.' })}
        </Form>
      </section>
    </>
  );
}

const Facts = ({ items }) => { const known = items.filter(([, value]) => value); return known.length > 0 && <dl className="grid gap-5 sm:grid-cols-2">{known.map(([label, value]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 whitespace-pre-line break-words" dir="auto">{value}</dd></div>)}</dl>; };

const NUMBERS = { reach: 'People reached', reactions: 'Reactions', clicks: 'Clicks', enquiries: 'Enquiries' };
const whole = (number) => (number === null ? 'Not entered' : number.toLocaleString('en-GB'));

function PostResults({ post, business, may, send }) {
  const [editing, setEditing] = useState(false);
  return (
    <Section title="Results">
      {!editing && (post.measuredOn
        ? <><Facts items={Object.entries(NUMBERS).map(([name, label]) => [label, whole(post[name])])} /><p className="muted mt-4 text-sm">Entered by {personName(business, post.measuredById)}, from {dayText(post.measuredOn)}. The app does not check these numbers.</p></>
        : <p className="muted">No results entered yet.</p>)}
      {may && !editing && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="button button-plain" onClick={() => setEditing(true)}>{post.measuredOn ? 'Change results' : 'Enter results'}</button>
          {post.measuredOn && <Confirm label="Remove results" question={`Remove the results of ${post.name}? The numbers cannot be brought back.`} yes="Yes, remove them" onYes={() => send({})} />}
        </div>
      )}
      {editing && (
        <>
          <Form button="Save results" onSend={send}>
            <p className="text-sm">Copy the numbers from {channels[post.channel] === channels.other ? 'the channel' : channels[post.channel]}. Leave out what you do not know: an empty field is not counted as zero.</p>
            <Columns>
              {Object.entries(NUMBERS).map(([name, label]) => <Field key={name} label={label} name={name} inputMode="numeric" maxLength={9} autoComplete="off" defaultValue={post[name] ?? ''} hint={{ reactions: 'Likes, comments and shares together.', enquiries: 'People who asked about buying because of it.' }[name]} />)}
              <Field label="Numbers from" name="measuredOn" type="date" min={post.postedOn} max={today()} defaultValue={today()} required />
            </Columns>
          </Form>
          <button type="button" className="button button-plain mt-3" onClick={() => setEditing(false)}>Cancel</button>
        </>
      )}
    </Section>
  );
}

export function OnePost({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: post, error, reload } = useLoaded(() => records.one('posts', id), id);
  const [asking, setAsking] = useState('');
  const [copied, setCopied] = useState(null);
  const back = <p className="mb-4 text-sm"><Link to="/posts">Back to posts</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (post?.id !== id) return <Loading />;
  const mine = post.createdById === userId(business, user);
  const may = writes(business) && !post.archivedAt;
  const act = (step, values) => async () => { await records.decidePost(post, step, values); setAsking(''); reload(); };
  const archive = (archived) => async () => { await records.change('posts', post, { archived }); reload(); };
  const ready = post.text || post.files.length > 0;
  const complete = [post.text, post.callToAction, post.hashtags].filter(Boolean).join('\n\n');
  const copy = async () => { try { await navigator.clipboard.writeText(complete); setCopied(true); } catch { setCopied(false); } };
  return (
    <>
      {back}
      <Title intro={`${postStates[post.status]}. Added by ${personName(business, post.createdById)}, ${timeText(post.createdAt)}`}>{post.name}</Title>
      <div className="space-y-4">
        {post.archivedAt && <Notice>This post is archived. It is hidden from lists and the calendar, and nothing was deleted.</Notice>}
        {post.status === 'draft' && post.statusNote && <Notice><strong>To change:</strong> <span className="whitespace-pre-line">{post.statusNote}</span> ({personName(business, post.decidedById)})</Notice>}
        {post.status === 'approved' && <Notice>Approved by {personName(business, post.decidedById)}. This app does not post it. Copy the text{post.files.length > 0 && ', download the images'}, post it yourself, then write it down here.</Notice>}
        {post.status === 'posted' && <Notice>{personName(business, post.postedById)} wrote down that this was posted on {dayText(post.postedOn)}. {post.postedLink && <a className="link break-all" href={post.postedLink} target="_blank" rel="noopener noreferrer">See it there</a>}</Notice>}
        {may && !ready && <Notice>There is no text or image yet, so it cannot be reviewed.</Notice>}
        <div className="flex flex-wrap gap-2">
          {may && <Link to={`/edit-post?id=${id}`} className="button button-plain">Change</Link>}
          {may && post.status === 'draft' && ready && <Step label="Ask for a review" main={!manages(business)} run={act('submit')} />}
          {may && manages(business) && ['draft', 'review'].includes(post.status) && ready && <Step label="Approve" main run={act('approve')} />}
          {may && post.status === 'approved' && asking !== 'posted' && <button type="button" className="button button-main" onClick={() => setAsking('posted')}>I posted it</button>}
          {may && post.status === 'posted' && !post.measuredOn && <Confirm key="unposted" label="It was not posted" question={`Take back that ${post.name} was posted? It is approved again.`} yes="Yes, take it back" onYes={act('unposted')} />}
          {may && manages(business) && ['review', 'approved'].includes(post.status) && asking !== 'return' && <button type="button" className="button button-plain" onClick={() => setAsking('return')}>Send back</button>}
          {may && !manages(business) && mine && post.status === 'review' && <Step label="Take back" run={act('return')} />}
          {(manages(business) || (mine && writes(business))) && (post.archivedAt
            ? <Confirm key="restore" label="Restore" question={`Restore ${post.name}?`} yes="Yes, restore" onYes={archive(false)} />
            : <Confirm key="archive" label="Archive" question={`Archive ${post.name}? It disappears from lists and the calendar, and can be restored.`} yes="Yes, archive" onYes={archive(true)} />)}
        </div>
      </div>
      {asking === 'posted' && (
        <Section title="I posted it">
          <Form button="Write it down" onSend={(values) => act('posted', values)()}>
            <Field label="Posted on" name="postedOn" type="date" max={today()} defaultValue={today()} required />
            <Field label="Link to it" name="postedLink" inputMode="url" maxLength={300} autoComplete="off" hint="Optional. Your team can open it from here." />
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
      {post.status === 'posted' && <PostResults key={post.updatedAt} post={post} business={business} may={may} send={(values) => act('results', values)()} />}
      <Section title="Text">
        {complete ? <p className="whitespace-pre-line break-words" dir="auto">{complete}</p> : <p className="muted">No text yet.</p>}
        {complete && <button type="button" className="button button-plain mt-4" onClick={copy}>Copy text</button>}
        <p role="status" className="mt-2 text-sm">{copied === true && 'Copied.'}{copied === false && 'This browser does not allow copying. Mark the text and copy it yourself.'}</p>
      </Section>
      {post.files.length > 0 && (
        <Section title={post.files.length === 1 ? 'Image' : 'Images'}>
          <ol className="grid gap-6 sm:grid-cols-2">
            {post.files.map((file) => (
              <li key={file.id} className="min-w-0 space-y-2">
                <img src={records.fileAddress(file.id)} alt={file.description ?? ''} width={file.width} height={file.height} className="h-auto max-w-full rounded-xl" />
                <p className="muted break-words text-sm" dir="auto">{file.description ?? 'No description.'}</p>
                <a className="button button-plain" href={records.fileAddress(file.id)} download={file.name}>Download<span className="sr-only"> {file.name}</span></a>
              </li>
            ))}
          </ol>
        </Section>
      )}
      <Section title="Plan">
        <Facts items={[['Channel', channels[post.channel]], ['Format', formats[post.format]], ['Day to post it', plannedText(post)], ['Ready by', post.dueOn && dayText(post.dueOn)], ['Responsible', personName(business, post.assigneeId)],
          ['Campaign', post.campaign && <Link to={ofCampaign(post.campaign.id)}>{post.campaign.name}</Link>], ['Who it is for', post.audience], ['How it should look', post.direction]]} />
      </Section>
    </>
  );
}

// A currency without a budget says nothing. Whoever may not decide about budgets does not send one.
const cleanCampaign = (values) => ({ ...values, ...('budget' in values && !values.budget ? { currency: '' } : {}) });
const CampaignFields = ({ business, campaign = {} }) => (
  <>
    <Field label="Name" name="name" maxLength={200} defaultValue={campaign.name ?? ''} autoComplete="off" dir="auto" required />
    <Field label="Objective" name="objective" multiline rows={2} maxLength={1000} defaultValue={campaign.objective ?? ''} dir="auto" hint="What should be different afterwards, for example 20 orders for rye bread." />
    <Field label="Who it is for" name="audience" multiline rows={2} maxLength={1000} defaultValue={campaign.audience ?? ''} dir="auto" />
    <Columns>
      <Field label="First day" name="startsOn" type="date" defaultValue={campaign.startsOn ?? ''} />
      <Field label="Last day" name="endsOn" type="date" defaultValue={campaign.endsOn ?? ''} />
      <Field label="Responsible" name="ownerId" options={members(business, campaign.ownerId)} choose="Nobody" defaultValue={campaign.ownerId ?? ''} />
    </Columns>
    {manages(business) && (
      <Columns>
        <Field label="Budget" name="budget" inputMode="decimal" maxLength={18} autoComplete="off" defaultValue={campaign.budget ?? ''} hint="What it may cost, for example 1250.50. Everyone in the business can see it." />
        <Field label="Currency" name="currency" options={currencies} defaultValue={campaign.currency ?? business.currency} />
      </Columns>
    )}
  </>
);
const span = ({ startsOn, endsOn }) => (startsOn && endsOn ? `${dayText(startsOn)} to ${dayText(endsOn)}` : startsOn ? `From ${dayText(startsOn)}` : endsOn ? `Until ${dayText(endsOn)}` : 'No days yet');

export function Campaigns({ business, user }) {
  const { typed, setTyped, words } = useSearch();
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const { data, error } = useLoaded(() => recordsOf(business).list('campaigns', { search: words, page, archived: archived ? 1 : 0 }), `${words}|${page}|${archived}`);
  return (
    <>
      <Title intro="A campaign gives several posts one objective.">Campaigns</Title>
      <Tabs here="/campaigns" />
      {!adding && writes(business) && <button type="button" className="button button-main" onClick={() => setAdding(true)}>Add campaign</button>}
      {adding && (
        <Section title="Add campaign">
          <Form button="Save" onSend={async (values) => navigate(ofCampaign((await recordsOf(business).add('campaigns', cleanCampaign(values))).id))}><CampaignFields business={business} campaign={{ ownerId: userId(business, user) }} /></Form>
          <button type="button" className="button button-plain mt-3" onClick={() => setAdding(false)}>Cancel</button>
        </Section>
      )}
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-60"><Field label="Search" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={archived} onChange={(event) => { setArchived(event.target.checked); setPage(1); }} />Archived only</label>
      </div>
      <div className="mt-4"><Problem error={error} /></div>
      {!data && !error && <Loading />}
      {data && !data.total && <p className="muted mt-4">{words || archived ? 'Nothing found.' : 'No campaigns yet.'}</p>}
      {data?.total > 0 && (
        <>
          <p role="status" className="muted text-sm">{data.total} {data.total === 1 ? 'campaign' : 'campaigns'}</p>
          <ul className="card mt-2 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
            {data.items.map((one) => <li key={one.id} className="py-3"><Link to={ofCampaign(one.id)} className="link break-words" dir="auto">{one.name}</Link><p className="muted break-words text-sm">{span(one)}</p></li>)}
          </ul>
          <Pages {...data} onPage={setPage} />
        </>
      )}
    </>
  );
}

const amounts = (items) => (items.length ? items.map(money).join('\n') : 'None');
/** Only facts that exist. The others say why they are missing. */
const Figures = ({ items }) => <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map(([label, value, note]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 whitespace-pre-line break-words font-semibold">{value}</dd>{note && <dd className="muted text-sm">{note}</dd>}</div>)}</dl>;

function CampaignResults({ campaign, business }) {
  const { data, error } = useLoaded(() => recordsOf(business).campaignResults(campaign.id), campaign.id);
  if (!data) return <Section title="Results"><Problem error={error} />{!error && <Loading />}</Section>;
  const { posts, money: spending } = data;
  const compared = spending?.spent.length > 0;
  return (
    <Section title="Results">
      <Figures items={[
        ['Posts that went out', whole(posts.posted), posts.posted > 0 && `${whole(posts.measured)} with results`],
        ...Object.entries(NUMBERS).map(([name, label]) => [label, whole(posts[name]), name === 'reach' && posts.reach !== null && 'Someone who saw two posts counts twice.']),
        ['Deals it brought', whole(data.deals), `${whole(data.wonDeals)} won`],
        ['Value of the won deals', amounts(data.won), 'As written in the deals, not what was paid.'],
        ...(campaign.budget ? [['Budget', money({ amount: campaign.budget, currency: campaign.currency })]] : []),
        ...(spending ? [['Spent', amounts(spending.spent), 'From your expenses.']] : []),
        ...(spending?.budgetLeft ? [[spending.budgetLeft.amount.startsWith('-') ? 'Over the budget' : 'Left of the budget', money({ ...spending.budgetLeft, amount: spending.budgetLeft.amount.replace('-', '') })]] : []),
        ...(spending?.perDeal ? [['Spent for each deal', money(spending.perDeal)]] : []),
        ...(spending?.perEnquiry ? [['Spent for each enquiry', money(spending.perEnquiry)]] : []),
        ...(spending?.difference ? [['Won deals minus spending', money(spending.difference), `${spending.returned}% of what was spent. It leaves out what your goods or work cost.`]] : [])
      ]} />
      <div className="muted mt-5 space-y-2 text-sm">
        {!spending && <p>Your role does not see expenses, so what was spent is not shown.</p>}
        {compared && !spending.difference && <p>Won deals and spending are compared only when all amounts have the same currency. Nothing is converted.</p>}
        <p>These figures come only from what your team wrote down. To count a deal{spending ? ' or an expense' : ''}, choose this campaign in it.</p>
      </div>
      {campaign.deals.length > 0 && <ul className="mt-5 space-y-2" aria-label="Deals it brought">{campaign.deals.map((deal) => <li key={deal.id} className="break-words"><Link to={`/deal?id=${deal.id}`}>{deal.name}</Link><span className="muted text-sm"> · {stages[deal.stage]}{deal.amount && ` · ${money(deal)}`}</span></li>)}</ul>}
    </Section>
  );
}

export function Results({ business }) {
  const [from, setFrom] = useState(shift(today(), -89));
  const [to, setTo] = useState(today());
  const ready = isDay(from) && isDay(to) && from <= to;
  const { data, error } = useLoaded(() => (ready ? recordsOf(business).results(from, to) : Promise.resolve(null)), `${from}|${to}`);
  const heads = ['Channel', 'Posts', 'With results', ...Object.values(NUMBERS)];
  const row = (one) => [whole(one.posted), whole(one.measured), ...Object.keys(NUMBERS).map((name) => whole(one[name]))];
  return (
    <>
      <Title intro="Numbers your team typed in. The app does not read them from any network and does not check them.">Results</Title>
      <Tabs here="/marketing-results" />
      <Columns>
        <Field label="Posted from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Field label="Until" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </Columns>
      <div className="mt-4"><Problem error={error} />{!ready && <Notice kind="error">Choose a first day that is not after the last one.</Notice>}</div>
      {ready && !data && !error && <Loading />}
      {data && !data.channels.length && <p className="muted mt-4">No posts went out in this time.</p>}
      {data?.channels.length > 0 && (
        <Section title="By channel">
          <table className="w-full text-left text-sm">
            <thead className="sr-only sm:not-sr-only sm:table-header-group"><tr>{heads.map((head, n) => <th key={head} scope="col" className={`muted pb-2 font-normal ${n ? 'sm:text-right' : ''}`}>{head}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {[...data.channels.map((one) => [channels[one.channel], one]), ...(data.channels.length > 1 ? [['Together', data.all]] : [])].map(([name, one]) => (
                <tr key={name} className="block py-3 sm:table-row">
                  <th scope="row" className="block font-semibold sm:table-cell sm:py-3">{name}</th>
                  {row(one).map((value, n) => <td key={heads[n + 1]} className={`flex justify-between gap-4 sm:table-cell sm:py-3 sm:text-right ${value === 'Not entered' ? 'muted' : ''}`}><span aria-hidden="true" className="muted sm:hidden">{heads[n + 1]}</span>{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted mt-4 text-sm">Someone who saw two posts counts twice. Networks count differently, so compare a channel best with itself.</p>
        </Section>
      )}
      {data?.waiting.length > 0 && (
        <Section title="Still without results">
          <ul className="space-y-2">{data.waiting.map((post) => <li key={post.id} className="break-words"><Link to={ofPost(post.id)}>{post.name}</Link><span className="muted text-sm"> · {channels[post.channel]} · {dayText(post.postedOn)}</span></li>)}</ul>
          {data.waiting.length === 20 && <p className="muted mt-3 text-sm">The oldest 20 are shown.</p>}
        </Section>
      )}
    </>
  );
}

export function Campaign({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.one('campaigns', id), id);
  const [saved, setSaved] = useState(false);
  const back = <p className="mb-4 text-sm"><Link to="/campaigns">Back to campaigns</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (data?.id !== id) return <Loading />;
  const may = writes(business) && !data.archivedAt;
  const archive = (archived) => async () => { await records.change('campaigns', data, { archived }); setSaved(false); reload(); };
  return (
    <>
      {back}
      <Title intro={`${span(data)}. Added by ${personName(business, data.createdById)}, ${timeText(data.createdAt)}`}>{data.name}</Title>
      {data.archivedAt && <Notice>This campaign is archived. Its posts stay where they are.</Notice>}
      <Section title="Posts">
        {data.posts.length ? <PostList posts={data.posts} business={business} /> : <p className="muted">No posts yet.</p>}
        {data.posts.length === 200 && <p className="muted mt-2 text-sm">The first 200 are shown.</p>}
        {may && <Link to={`/edit-post?campaign=${id}`} className="button button-main mt-4">Write a post</Link>}
      </Section>
      <CampaignResults key={`results ${data.updatedAt}`} campaign={data} business={business} />
      <Section title="Details">
        {may ? <Form key={data.updatedAt} button="Save changes" onSend={async (values) => { setSaved(false); await records.change('campaigns', data, cleanCampaign(values)); setSaved(true); reload(); }}><CampaignFields business={business} campaign={data} /></Form>
          : <Facts items={[['Objective', data.objective], ['Who it is for', data.audience], ['Responsible', personName(business, data.ownerId)], ['Budget', data.budget && money({ amount: data.budget, currency: data.currency })]]} />}
        {saved && <div className="mt-4"><Notice>Saved.</Notice></div>}
      </Section>
      {(manages(business) || (writes(business) && data.createdById === userId(business, user))) && (
        <div className="mt-6">{data.archivedAt
          ? <Confirm key="restore" label="Restore" question={`Restore ${data.name}?`} yes="Yes, restore" onYes={archive(false)} />
          : <Confirm key="archive" label="Archive" question={`Archive ${data.name}? It disappears from lists and the calendar. Its posts stay.`} yes="Yes, archive" onYes={archive(true)} />}</div>
      )}
    </>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function MarketingPlan({ business }) {
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.plans(), business.id);
  const [result, setResult] = useState(null);
  return (
    <>
      <Title intro="Three themes, an objective for each week, and suggested posts. You can change all of it.">90-day plan</Title>
      <Tabs here="/marketing-plan" />
      <Problem error={error} />
      {!data && !error && <Loading />}
      {result && <Notice>{result}</Notice>}
      {data && !data.plans.length && !manages(business) && <p className="muted">No plan yet.</p>}
      {data?.plans.map((plan) => <OnePlan key={plan.id + plan.updatedAt} {...{ plan, business }} onChange={(message) => { setResult(message); reload(); }} />)}
      {data && manages(business) && <NewPlan key={data.plans.length} business={business} data={data} onDone={(message) => { setResult(message); reload(); }} />}
    </>
  );
}

const partOf = (plan, first, length) => `${dayText(shift(plan.startsOn, first))} to ${dayText(shift(plan.startsOn, Math.min(first + length, 90) - 1))}`;

function OnePlan({ plan, business, onChange }) {
  const records = recordsOf(business);
  const rows = [...plan.themes.map((text, n) => ({ text, name: `theme${n}`, label: `Theme ${n + 1}`, when: partOf(plan, n * 30, 30) })), ...plan.objectives.map((text, n) => ({ text, name: `week${n}`, label: `Week ${n + 1}`, when: partOf(plan, n * 7, 7) }))];
  const pick = (values, prefix, count) => Array.from({ length: count }, (_, n) => values[`${prefix}${n}`]);
  return (
    <Section title={`From ${partOf(plan, 0, 90)}`}>
      <p className="mb-5 text-sm">{plan.posts} {plan.posts === 1 ? 'post' : 'posts'} of this plan {plan.posts === 1 ? 'is' : 'are'} in the <Link to={`/marketing?view=month&day=${plan.startsOn}`}>calendar</Link>.</p>
      {manages(business) ? (
        <>
          <Form button="Save plan" onSend={async (values) => { await records.savePlan(plan, { themes: pick(values, 'theme', 3), objectives: pick(values, 'week', 13) }); onChange('The plan is saved.'); }}>
            {rows.map(({ text, name, label, when }) => <Field key={name} label={label} name={name} defaultValue={text} maxLength={300} autoComplete="off" dir="auto" hint={when} />)}
          </Form>
          <div className="mt-5">
            <Confirm label="Remove this plan" question="Remove this plan? Its themes and objectives go for good. Suggested posts that nobody changed are archived with it. Posts you worked on stay." yes="Yes, remove it"
              onYes={async () => { const { removed, kept } = await records.removePlan(plan); onChange(`The plan is removed, with ${removed} unchanged ${removed === 1 ? 'suggestion' : 'suggestions'}.${kept ? ` ${kept} ${kept === 1 ? 'post' : 'posts'} you worked on stayed.` : ''}`); }} />
          </div>
        </>
      ) : <Facts items={rows.map(({ label, when, text }) => [`${label}, ${when}`, text])} />}
    </Section>
  );
}

function NewPlan({ business, data, onDone }) {
  const [open, setOpen] = useState(!data.plans.length);
  const [days, setDays] = useState([0, 2, 4]);
  const [chosen, setChosen] = useState(['instagram']);
  const covered = data.plans.map((plan) => shift(plan.startsOn, 90)).sort().at(-1);
  const [startsOn, setStartsOn] = useState(covered && covered > today() ? covered : today());
  if (!open) return <button type="button" className="button button-plain mt-6" onClick={() => setOpen(true)}>Make another plan</button>;
  const box = (list, set, value, label) => <label key={value} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={list.includes(value)} onChange={(event) => set(event.target.checked ? [...list, value] : list.filter((other) => other !== value))} />{label}</label>;
  const count = isDay(startsOn) ? Array.from({ length: 90 }, (_, n) => weekday(shift(startsOn, n))).filter((one) => days.includes(one)).length : 0;
  const send = async (values) => {
    // The channels take turns in the order shown. The server counts weekdays from Sunday.
    const plan = await recordsOf(business).addPlan({ startsOn, themes: [0, 1, 2].map((n) => values[`theme${n}`]), weekdays: days.map((one) => (one + 1) % 7), channels: Object.keys(channels).filter((one) => chosen.includes(one)) });
    onDone(`The plan is ready, with ${plan.posts} suggested ${plan.posts === 1 ? 'post' : 'posts'}.`);
  };
  return (
    <Section title="Make a plan">
      <Form button={count ? `Make the plan with ${count} suggested posts` : 'Make the plan without posts'} onSend={send}>
        <Field label="First day" type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} required />
        {data.themes.map((theme, n) => <Field key={theme} label={`Theme ${n + 1}, days ${n * 30 + 1} to ${n * 30 + 30}`} name={`theme${n}`} defaultValue={theme} maxLength={300} autoComplete="off" dir="auto" />)}
        <fieldset><legend className="mb-1.5 text-sm font-semibold">Suggest a post on these days</legend><div className="grid grid-cols-2 gap-x-6 sm:grid-cols-4">{WEEKDAYS.map((label, n) => box(days, setDays, n, label))}</div></fieldset>
        <fieldset><legend className="mb-1.5 text-sm font-semibold">Channels, which take turns</legend><div className="grid grid-cols-2 gap-x-6 sm:grid-cols-4">{Object.entries(channels).map(([value, label]) => box(chosen, setChosen, value, label))}</div></fieldset>
        <p className="muted text-sm">Each suggestion is a draft with an idea and a format. The ideas come from a fixed list in English. They say nothing about your business, and you write the texts.</p>
      </Form>
    </Section>
  );
}
