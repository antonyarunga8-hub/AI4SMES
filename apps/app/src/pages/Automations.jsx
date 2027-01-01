import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Problem, Section, choices, dayText, people, personName, timeText, today } from '../records.jsx';
import { navigate, useAddress } from '../router.js';
import { triggers, weekdays } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Step, Title, useLoaded } from '../ui.jsx';

const ofRule = (id) => `/automation?id=${id}`;
const decides = (business) => business.can.includes('business.manage');
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const whenText = ({ trigger, days }) => ({
  invoice_late: `When an invoice is ${many(days, 'day')} late`,
  order_late: `When an order is ${many(days, 'day')} late`,
  deal_won: days ? `${many(days, 'day')} after a deal is won` : 'When a deal is won',
  deal_quiet: `When nothing happened with a deal for ${many(days, 'day')}`,
  weekly: `Every ${weekdays[days]}`,
  monthly: `On day ${days} of every month`
}[trigger]);
const stateText = ({ enabled, resting }) => (resting ? 'Resting' : enabled ? 'On' : 'Off');
const intro = 'A rule adds tasks for your team by itself. It sends nothing, pays nothing and changes nothing else.';

export function Automations({ business }) {
  const { data, error } = useLoaded(() => recordsOf(business).list('automations', {}), business.id);
  return (
    <>
      <p className="mb-4 text-sm"><Link to="/tasks">Back to tasks</Link></p>
      <Title intro={intro}>Automatic tasks</Title>
      {decides(business) ? <Link to="/edit-automation" className="button button-main">Add a rule</Link> : <p className="muted text-sm">Owners and admins decide about these rules.</p>}
      <Problem error={error} />
      {!data && !error && <Loading />}
      {data && !data.items.length && <p className="muted mt-4">No rules yet.</p>}
      {data?.items.length > 0 && (
        <ul className="card mt-6 divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
          {data.items.map((rule) => (
            <li key={rule.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
              <span className="min-w-0 break-words"><Link to={ofRule(rule.id)}>{rule.taskName}</Link><span className="muted block text-sm">{whenText(rule)}</span></span>
              <span className="muted shrink-0 text-sm"><strong>{stateText(rule)}</strong> · {many(rule.made, 'task')} added</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function EditAutomation({ business }) {
  const { value } = useAddress();
  const id = value('id');
  const { data, error } = useLoaded(async () => ({ id, rule: id ? await recordsOf(business).one('automations', id) : { trigger: 'invoice_late', days: 7, taskName: '' } }), id);
  if (error) return <><Title>Not available</Title><Problem error={error} /></>;
  if (!data || data.id !== id) return <Loading />;
  if (!decides(business) || data.rule.enabled) return <><Title>Not available</Title><Notice>{data.rule.enabled ? 'Switch the rule off before you change it.' : 'Owners and admins decide about these rules.'} <Link to={id ? ofRule(id) : '/automations'}>Back</Link></Notice></>;
  return <RuleForm key={id} {...{ id, business }} rule={data.rule} />;
}

function RuleForm({ id, rule, business }) {
  const [trigger, setTrigger] = useState(rule.trigger);
  const records = recordsOf(business);
  const save = async ({ older, ...values }) => {
    const all = { ...values, older: Boolean(older) };
    navigate(ofRule((id ? await records.change('automations', rule, all) : await records.add('automations', all)).id));
  };
  const same = trigger === rule.trigger;
  const number = (rest) => <Field key={trigger} name="days" type="number" inputMode="numeric" step={1} max={365} required defaultValue={same ? rule.days : ''} {...rest} />;
  const byDate = trigger === 'weekly' || trigger === 'monthly';
  const byDeal = trigger === 'deal_won' || trigger === 'deal_quiet';
  return (
    <>
      <p className="mb-4 text-sm"><Link to={id ? ofRule(id) : '/automations'}>{id ? 'Back without saving' : 'Back to automatic tasks'}</Link></p>
      <Title intro="A new rule is switched off. You see what it would do before you switch it on.">{id ? 'Change this rule' : 'Add a rule'}</Title>
      <section className="card max-w-2xl" aria-label="Rule">
        <Form button="Save" onSend={save}>
          <Columns>
            <Field label="When" name="trigger" options={choices(triggers)} value={trigger} onChange={(event) => setTrigger(event.target.value)} />
            {trigger === 'weekly' && <Field key="weekly" label="Weekday" name="days" options={[1, 2, 3, 4, 5, 6, 0].map((n) => ({ value: n, label: weekdays[n] }))} defaultValue={same ? rule.days : 1} />}
            {trigger === 'monthly' && number({ label: 'Day of the month', min: 1, max: 28, hint: 'From 1 to 28, so that every month has it.' })}
            {trigger === 'deal_won' && number({ label: 'Days after that', min: 0, hint: '0 means at once.' })}
            {['invoice_late', 'order_late', 'deal_quiet'].includes(trigger) && number({ label: trigger === 'deal_quiet' ? 'Days without a change, note or task' : 'Days late', min: 1 })}
          </Columns>
          <Field label="Task to add" name="taskName" maxLength={120} autoComplete="off" dir="auto" required defaultValue={rule.taskName} hint={{ invoice_late: 'The number of the invoice is added. Everyone in the business sees tasks, so it does not name the customer or the amount.', order_late: 'The number of the order is added.' }[trigger] ?? (byDeal ? 'The task has a link to the deal.' : undefined)} />
          <Columns>
            <Field label="Assigned to" name="assigneeId" options={people(business)} choose={byDeal ? 'Whoever is responsible for the deal' : 'Nobody'} defaultValue={rule.assigneeId ?? ''} />
            <Field label="Days to do it" name="dueInDays" type="number" inputMode="numeric" min={0} max={365} step={1} defaultValue={rule.dueInDays ?? ''} hint="0 means due on the same day. Leave it empty for no due date." />
          </Columns>
          {!byDate && (
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="older" className="mt-0.5 h-5 w-5 shrink-0" defaultChecked={rule.older} />Also add tasks for what is already so when the rule is switched on</label>
          )}
        </Form>
      </section>
    </>
  );
}

export function Automation({ business }) {
  const { value } = useAddress();
  const id = value('id');
  const records = recordsOf(business);
  const { data: rule, error, reload } = useLoaded(() => records.one('automations', id), id);
  const [added, setAdded] = useState(null);
  if (error) return <><Title>Not available</Title><Problem error={error} /></>;
  if (!rule) return <Loading />;
  const may = decides(business);
  const act = (step) => async () => { const answer = await records.decideRule(rule, step); if (step === 'remove') navigate('/automations'); else { setAdded(step === 'start' ? answer.added : null); reload(); } };
  const now = rule.ready > 50 ? 'It would add 50 tasks at once, and more on the days after.' : rule.ready ? `It would add ${many(rule.ready, 'task')} at once.` : 'It would add no task at once.';
  return (
    <>
      <p className="mb-4 text-sm"><Link to="/automations">Back to automatic tasks</Link></p>
      <Title intro={`${whenText(rule)}. ${stateText(rule)}.`}>{rule.taskName}</Title>
      <div className="mb-6 space-y-4">
        {rule.resting && <Notice kind="error">This rule rests, because the person who switched it on is no longer an owner or admin. An owner or admin can switch it off and on again.</Notice>}
        {added !== null && <Notice>The rule is on. {added ? `It added ${many(added, 'task')}.` : 'There was nothing to add yet.'}</Notice>}
        {may && !rule.enabled && <Notice>This rule is off. {now}</Notice>}
      </div>
      {may && (
        <div className="mb-6 flex flex-wrap gap-2">
          {rule.enabled ? <Step key="pause" label="Switch off" run={act('pause')} /> : <Step key="start" label="Switch on" main run={act('start')} />}
          {!rule.enabled && <Link to={`/edit-automation?id=${rule.id}`} className="button button-plain">Change</Link>}
          <Confirm label="Remove" question="Remove this rule? The tasks it added stay." yes="Yes, remove it" onYes={act('remove')} />
        </div>
      )}
      <Section title="What it does">
        <dl className="grid gap-5 sm:grid-cols-2">
          {[
            ['Assigned to', rule.assigneeId ? personName(business, rule.assigneeId) : rule.trigger.startsWith('deal') ? 'Whoever is responsible for the deal' : 'Nobody'],
            ['Days to do it', rule.dueInDays === null ? 'No due date' : rule.dueInDays === 0 ? 'Due on the same day' : many(rule.dueInDays, 'day')],
            !['weekly', 'monthly'].includes(rule.trigger) && ['Counts', rule.older ? 'Also what was already so before it was switched on' : 'Only from the day it was switched on'],
            rule.enabled && ['Switched on', `${timeText(rule.enabledAt)}, by ${personName(business, rule.enabledById)}`]
          ].filter(Boolean).map(([label, text]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 break-words">{text}</dd></div>)}
        </dl>
        <p className="muted mt-5 text-sm">The app looks every five minutes and adds at most 50 tasks a day for a rule. A new day begins at midnight UTC.</p>
      </Section>
      <Section title="Tasks it added">
        {rule.tasks.length ? (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {rule.tasks.map((task) => (
              <li key={task.id} className="py-3">
                <p className="break-words font-semibold">{task.name}</p>
                <p className="muted break-words text-sm">{task.doneAt ? 'Done' : 'Open'} · {personName(business, task.assigneeId)} · added {timeText(task.createdAt)}
                  {task.deal && <> · <Link to={`/deal?id=${task.deal.id}`}>{task.deal.name}</Link></>}{task.supplier && <> · <Link to={`/supplier?id=${task.supplier.id}`}>{task.supplier.name}</Link></>}
                </p>
              </li>
            ))}
          </ul>
        ) : <p className="muted">None yet.</p>}
        {rule.made > rule.tasks.length && <p className="muted mt-3 text-sm">The latest {rule.tasks.length} of {rule.made} are shown.</p>}
      </Section>
    </>
  );
}

// What waits for someone, in the order they should look at it.
const WAITING = {
  tasks: ['Your tasks that are due or late', () => '/tasks', 'due'],
  posts: ['Posts to go out today or earlier', (id) => `/post?id=${id}`, 'planned for'],
  returned_texts: ['Your texts that were sent back', (id) => `/content-item?id=${id}`],
  returned_posts: ['Your posts that were sent back', (id) => `/post?id=${id}`],
  returned_purchases: ['Your purchases that were sent back', (id) => `/purchase?id=${id}`],
  review_texts: ['Texts waiting for a review', (id) => `/content-item?id=${id}`],
  review_posts: ['Posts waiting for a review', (id) => `/post?id=${id}`],
  review_purchases: ['Purchases waiting for approval', (id) => `/purchase?id=${id}`],
  late_orders: ['Orders that are late', (id) => `/purchase?id=${id}`],
  ending_documents: ['Documents that end soon', (id) => `/document?id=${id}`, 'on'],
  ending_customer_documents: ['Customer documents that end soon', (id) => `/customer-document?id=${id}`, 'on'],
  recurring_drafts: ['Invoices to check and issue', (id) => `/invoice?id=${id}`, 'dated'],
  deals: ['Your deals past their expected close', (id) => `/deal?id=${id}`, 'expected']
};

/** Worked out from the records each time, so nothing here has to be ticked off. */
export function Attention({ business }) {
  const { data, error } = useLoaded(() => recordsOf(business).attention(today()), business.id);
  const groups = Object.keys(WAITING).map((kind) => data?.find((group) => group.kind === kind)).filter(Boolean);
  return (
    <Section title="Needs your attention">
      <Problem error={error} />
      {data && !groups.length && <p className="muted text-sm">Nothing is waiting for you.</p>}
      {groups.length > 0 && (
        <dl className="grid gap-6 sm:grid-cols-2">
          {groups.map(({ kind, total, items }) => {
            const [label, to, word] = WAITING[kind];
            return (
              <div key={kind} className="min-w-0">
                <dt className="font-semibold">{label} ({total})</dt>
                {items.map(({ id, name, on }) => <dd key={id} className="mt-1 break-words text-sm"><Link to={to(id)}>{name}</Link>{on && <span className="muted"> · {word} {dayText(on)}</span>}</dd>)}
                {total > items.length && <dd className="muted mt-1 text-sm">and {total - items.length} more</dd>}
              </div>
            );
          })}
        </dl>
      )}
    </Section>
  );
}
