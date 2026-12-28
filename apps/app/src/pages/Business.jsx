import React, { useState } from 'react';
import { api } from '../api.js';
import { countries, countryName, currencies } from '../regions.js';
import { navigate, useAddress } from '../router.js';
import { describe, errorText, roles } from '../texts.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useAction, useLoaded } from '../ui.jsx';

export function Choose({ businesses, onSwitch }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Title>Choose a business</Title>
      <ul className="space-y-2">
        {businesses.map(({ id, name, countryCode, currency }) => (
          <li key={id}>
            <button type="button" disabled={busy} onClick={() => run(() => onSwitch(id))} className="w-full rounded-xl border border-slate-300 px-4 py-3 text-left hover:border-emerald-600 dark:border-slate-700 dark:hover:border-emerald-400">
              <span className="block break-words font-semibold">{name}</span>
              <span className="muted text-sm">{countryName(countryCode)}, {currency}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && <div className="mt-4"><Notice kind="error">{errorText(error)}</Notice></div>}
      <p className="mt-5 text-sm"><Link to="/new-business">Create another business</Link></p>
    </>
  );
}

const nameField = { label: 'Business name', name: 'name', autoComplete: 'organization', maxLength: 100, required: true };
const countryField = { label: 'Country', name: 'countryCode', options: countries, required: true };
const currencyField = { label: 'Currency', name: 'currency', options: currencies, required: true };

export function NewBusiness({ first, onChange }) {
  return (
    <>
      <Title intro={first ? 'You can invite other people afterwards.' : undefined}>{first ? 'Create your first business' : 'Create a business'}</Title>
      <Form button="Create business" onSend={async (values) => { await api.createBusiness(values); await onChange(); navigate('/'); }}>
        <Field {...nameField} />
        <Field {...countryField} choose="Choose a country" defaultValue="" />
        <Field {...currencyField} choose="Choose a currency" defaultValue="" hint="An owner can still correct this later, until the business has its first record with an amount." />
      </Form>
      {first
        ? <p className="muted mt-5 text-sm">Joining someone else's business? Open the link in your invitation email instead.</p>
        : <p className="mt-5 text-sm"><Link to="/">Back</Link></p>}
    </>
  );
}

export function Invitation({ user, onChange }) {
  const id = useAddress().value('id') ?? '';
  const { data, error } = useLoaded(() => api.invitation(id), id);
  const { busy, error: failed, run } = useAction();
  if (!data && !error) return <Loading />;
  if (error) return (
    <>
      <Title>Invitation</Title>
      <div className="space-y-5">
        <Notice kind="error">
          {['OFFLINE', 'SERVER', 'TOO_MANY'].includes(error.code)
            ? errorText(error)
            : <>This invitation cannot be used. It may have expired, been cancelled or been accepted already, or it was sent to a different address. You are logged in as <strong className="break-all">{user.email}</strong>.</>}
        </Notice>
        <p className="text-sm"><Link to="/">Go to my businesses</Link></p>
      </div>
    </>
  );
  const answer = (send) => run(async () => { await send(id); await onChange(); navigate('/', { replace: true }); });
  return (
    <>
      <Title>{`Join ${data.organizationName}`}</Title>
      <div className="space-y-5">
        <p><span className="break-all">{data.inviterEmail}</span> invited you as {roles[data.role].name.toLowerCase()}.</p>
        <p className="muted text-sm">{roles[data.role].can}.</p>
        {failed && <Notice kind="error">{errorText(failed)}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="button button-main" disabled={busy} onClick={() => answer(api.acceptInvitation)}>Join</button>
          <button type="button" className="button button-plain" disabled={busy} onClick={() => answer(api.declineInvitation)}>Decline</button>
        </div>
      </div>
    </>
  );
}

export function Home({ user, business }) {
  const facts = [['Country', countryName(business.countryCode)], ['Currency', business.currency], ['Your role', roles[business.role].name], ['Members', business.members.length]];
  return (
    <>
      <Title intro={`Welcome, ${user.name}.`}>{business.name}</Title>
      <dl className="card grid grid-cols-2 gap-5 lg:grid-cols-4">
        {facts.map(([label, value]) => <div key={label}><dt className="muted text-sm">{label}</dt><dd className="mt-0.5 break-words font-semibold">{value}</dd></div>)}
      </dl>
      <p className="muted mt-6 max-w-prose text-sm">Invoices, customers and the other tools are not here yet. For now you can set up your business and invite the people you work with.</p>
      {business.role !== 'member' && business.members.length === 1 && <Link to="/members" className="button button-main mt-5">Invite someone</Link>}
    </>
  );
}

const roleOptions = (mine) => Object.entries(roles).filter(([role]) => mine === 'owner' || role !== 'owner').map(([value, { name }]) => ({ value, label: name }));

function Member({ member, user, business, onChange }) {
  const { busy, error, run } = useAction();
  const [role, setRole] = useState(member.role);
  const me = member.email === user.email;
  const manage = business.role === 'owner' || (business.role === 'admin' && member.role !== 'owner');
  return (
    <li className="flex flex-wrap items-center gap-3 py-4">
      <div className="min-w-0 flex-1 basis-52">
        <p className="break-words font-semibold">{member.name}{me && <span className="muted font-normal"> (you)</span>}</p>
        <p className="muted break-all text-sm">{member.email}</p>
      </div>
      {manage ? (
        <select aria-label={`Role of ${member.name}`} className="input w-auto" value={role} disabled={busy} onChange={(event) => setRole(event.target.value)}>
          {roleOptions(business.role).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      ) : <span className="text-sm font-semibold">{roles[member.role].name}</span>}
      {manage && role !== member.role && <button type="button" className="button button-main" disabled={busy} onClick={() => run(async () => { await api.changeRole(business.id, member.id, role); await onChange(); })}>Save role</button>}
      {manage && !me && <Confirm label={<>Remove<span className="sr-only"> {member.name}</span></>} question={`Remove ${member.name} from ${business.name}? They lose access at once.`} yes="Yes, remove" onYes={async () => { await api.removeMember(business.id, member.id); await onChange(); }} />}
      {me && <Confirm label="Leave" question={`Leave ${business.name}? You lose access at once, and someone must invite you to return.`} yes="Yes, leave" onYes={async () => { await api.leaveBusiness(business.id); await onChange(); navigate('/'); }} />}
      {error && <div className="w-full"><Notice kind="error">{errorText(error)}</Notice></div>}
    </li>
  );
}

function Invitations({ business }) {
  const { data, error, reload } = useLoaded(() => api.invitations(business.id), business.id);
  const [sentTo, setSentTo] = useState(null);
  const open = data?.filter((i) => i.status === 'pending' && new Date(i.expiresAt) > new Date()) ?? [];
  return (
    <>
      <section className="card mt-6" aria-labelledby="invite">
        <h2 id="invite" className="mb-4 text-lg font-bold">Invite someone</h2>
        <div className="space-y-5">
          <Form button="Send invitation" onSend={async ({ email, role }, form) => { setSentTo(null); await api.invite(business.id, email, role); setSentTo(email); form.reset(); reload(); }}>
            <Field label="Their email" name="email" type="email" autoComplete="off" required />
            <Field label="Role" name="role" options={roleOptions(business.role)} defaultValue="member" />
          </Form>
          {sentTo && <Notice>Invitation sent to <span className="break-all">{sentTo}</span>. It works for 48 hours.</Notice>}
          <dl className="muted space-y-1 text-sm">
            {roleOptions(business.role).map(({ value, label }) => <div key={value}><dt className="inline font-semibold">{label}: </dt><dd className="inline">{roles[value].can}.</dd></div>)}
          </dl>
        </div>
      </section>
      <section className="card mt-6" aria-labelledby="open-invitations">
        <h2 id="open-invitations" className="text-lg font-bold">Open invitations</h2>
        {error && <div className="mt-3"><Notice kind="error">{errorText(error)}</Notice></div>}
        {data && !open.length && <p className="muted mt-2 text-sm">None.</p>}
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {open.map(({ id, email, role, expiresAt }) => (
            <li key={id} className="flex flex-wrap items-center gap-3 py-4">
              <div className="min-w-0 flex-1 basis-52">
                <p className="break-all font-semibold">{email}</p>
                <p className="muted text-sm">{roles[role].name}, until {new Date(expiresAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>
              </div>
              <Confirm label={<>Cancel<span className="sr-only"> the invitation for {email}</span></>} question={`Cancel the invitation for ${email}? Its link stops working.`} yes="Yes, cancel it" onYes={async () => { await api.cancelInvitation(id); reload(); }} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function Members({ user, business, onChange }) {
  return (
    <>
      <Title>Members</Title>
      <section className="card py-1 sm:py-2" aria-label="Members">
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {business.members.map((member) => <Member key={member.id + member.role} {...{ member, user, business, onChange }} />)}
        </ul>
      </section>
      {business.role !== 'member' && <Invitations business={business} />}
    </>
  );
}

export function Settings({ business, onChange }) {
  const [saved, setSaved] = useState(false);
  const owner = business.role === 'owner';
  return (
    <>
      <Title>Business settings</Title>
      <section className="card max-w-xl space-y-5">
        <Form key={business.id} button="Save" onSend={async (values) => { setSaved(false); await api.updateBusiness(business.id, values); await onChange(); setSaved(true); }}>
          <Field {...nameField} defaultValue={business.name} />
          {owner && <Field {...countryField} defaultValue={business.countryCode} />}
          {owner && <Field {...currencyField} defaultValue={business.currency} hint="This will be fixed once the business has its first record with an amount." />}
        </Form>
        {!owner && <p className="muted text-sm">Country: {countryName(business.countryCode)}. Currency: {business.currency}. Only an owner can change these.</p>}
        {saved && <Notice>Saved.</Notice>}
      </section>
    </>
  );
}

export function Activity({ business }) {
  const { data, error } = useLoaded(api.activity, business.id);
  return (
    <>
      <Title intro="The latest 100 changes. They cannot be edited or deleted here.">Activity log</Title>
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      {!data && !error && <Loading />}
      {data && (
        <ol className="card divide-y divide-slate-200 py-1 sm:py-2 dark:divide-slate-800">
          {data.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6">
              <span className="break-words">{describe(entry)}</span>
              <time dateTime={entry.createdAt} className="muted shrink-0 text-sm">{new Date(entry.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</time>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
