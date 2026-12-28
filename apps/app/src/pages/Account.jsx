import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { navigate, useAddress } from '../router.js';
import { errorText } from '../texts.js';
import { Field, Form, Link, Notice, TestNotice, Title, useAction } from '../ui.jsx';

export function Frame({ children }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5"><Logo /></div>
      <TestNotice />
      <main className="card">{children}</main>
    </div>
  );
}

export function Logo() {
  return (
    <>
      <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-amber-500 text-sm font-black text-slate-950">AI4</span>
      <span className="text-lg font-extrabold tracking-tight">AI4SMEs</span>
    </>
  );
}

const withInvitation = (path, invitation) => (invitation ? `${path}?invitation=${encodeURIComponent(invitation)}` : path);
const email = { label: 'Email', name: 'email', type: 'email', autoComplete: 'email', required: true };
const newPassword = { label: 'Password', name: 'password', type: 'password', autoComplete: 'new-password', minLength: 10, maxLength: 128, required: true, hint: 'At least 10 characters. A few unrelated words work well.' };

function SendAgain({ address, invitation }) {
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-3">
      <button type="button" className="button button-plain" disabled={busy} onClick={() => run(async () => { setSent(false); await api.resendConfirmation(address, invitation); setSent(true); })}>Send the email again</button>
      {sent && <Notice>We sent it again.</Notice>}
      {error && <Notice kind="error">{errorText(error)}</Notice>}
    </div>
  );
}

export function Login({ onLogin }) {
  const { value } = useAddress();
  const invitation = value('invitation');
  const [address, setAddress] = useState('');
  return (
    <>
      <Title>Log in</Title>
      <div className="space-y-5">
        {value('confirmed') && (value('error')
          ? <Notice kind="error">This link has expired or is not valid. Log in to get a new one.</Notice>
          : <Notice>Your email is confirmed. You can log in now.</Notice>)}
        {value('reset') && <Notice>Your new password is saved. Log in with it now.</Notice>}
        {invitation && !value('confirmed') && <Notice>Log in or register with the email address that received the invitation.</Notice>}
        <Form
          button="Log in"
          onSend={async ({ email, password }) => {
            setAddress(email);
            await api.logIn(email, password);
            await onLogin();
          }}
          onError={(error) => error.code === 'EMAIL_NOT_VERIFIED'
            ? <div className="space-y-3"><Notice kind="error">Confirm your email first. Open the link we sent to {address}.</Notice><SendAgain address={address} invitation={invitation} /></div>
            : undefined}
        >
          <Field {...email} />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        </Form>
        <p className="text-sm"><Link to="/forgot">Forgot your password?</Link></p>
        <p className="muted text-sm">New here? <Link to={withInvitation('/register', invitation)}>Create an account</Link></p>
      </div>
    </>
  );
}

export function Register() {
  const invitation = useAddress().value('invitation');
  const [sentTo, setSentTo] = useState(null);
  if (sentTo) return (
    <>
      <Title>Check your email</Title>
      <div className="space-y-5">
        <p>We sent a link to <strong className="break-all">{sentTo}</strong>. Open it to confirm your email, then log in.</p>
        <p className="muted text-sm">Nothing arrived? Look in your spam folder. If you already have an account, <Link to={withInvitation('/login', invitation)}>log in</Link> or <Link to="/forgot">reset your password</Link>.</p>
        <SendAgain address={sentTo} invitation={invitation} />
      </div>
    </>
  );
  return (
    <>
      <Title>Create an account</Title>
      <div className="space-y-5">
        {invitation && <Notice>Use the email address that received the invitation.</Notice>}
        <Form button="Create account" onSend={async (values) => { await api.register({ ...values, invitation }); setSentTo(values.email); }}>
          <Field label="Your name" name="name" autoComplete="name" maxLength={100} required />
          <Field {...email} />
          <Field {...newPassword} />
        </Form>
        <p className="muted text-sm">Already have an account? <Link to={withInvitation('/login', invitation)}>Log in</Link></p>
      </div>
    </>
  );
}

export function Forgot() {
  const [sentTo, setSentTo] = useState(null);
  return (
    <>
      <Title>{sentTo ? 'Check your email' : 'Reset your password'}</Title>
      <div className="space-y-5">
        {sentTo
          ? <p>If <strong className="break-all">{sentTo}</strong> has an account, we sent it a link to choose a new password. The link works for one hour.</p>
          : <Form button="Send a link" onSend={async ({ email }) => { await api.requestReset(email); setSentTo(email); }}><Field {...email} /></Form>}
        <p className="text-sm"><Link to="/login">Back to log in</Link></p>
      </div>
    </>
  );
}

export function Reset({ onChange }) {
  const { value } = useAddress();
  const [token] = useState(() => value('token'));
  // Keep the one-time code out of the address bar and the history.
  useEffect(() => { if (token) window.history.replaceState(null, '', '/reset'); }, [token]);
  return (
    <>
      <Title>Choose a new password</Title>
      {token ? (
        <div className="space-y-5">
          <p className="muted text-sm">This logs you out on every device.</p>
          <Form
            button="Save password"
            onSend={async ({ password }) => { await api.resetPassword(token, password); await onChange(); navigate('/login?reset=1', { replace: true }); }}
            onError={(error) => error.code === 'INVALID_TOKEN' ? <Notice kind="error">{errorText(error)} <Link to="/forgot">Get a new link</Link></Notice> : undefined}
          >
            <Field {...newPassword} label="New password" />
          </Form>
        </div>
      ) : <Notice kind="error">This link has expired or was already used. <Link to="/forgot">Get a new link</Link></Notice>}
    </>
  );
}
