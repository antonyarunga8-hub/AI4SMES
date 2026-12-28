/** An answer from the server that is not a success. `code` picks the text to show. */
export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body && JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  const answer = await response.json().catch(() => null);
  if (response.ok) return answer;
  throw new ApiError(response.status, response.status === 429 ? 'TOO_MANY' : response.status >= 500 ? 'SERVER' : answer?.code);
}

const get = (path) => request('GET', path);
const post = (path, body = {}) => request('POST', path, body);
const business = (path, body) => post(`/auth/organization/${path}`, body);

// Email links come back to these screens. An invitation is remembered on the way.
const loginScreen = (invitation) => `/login?confirmed=1${invitation ? `&invitation=${encodeURIComponent(invitation)}` : ''}`;

// Every change names its business. Another tab may have switched to a different one.
export const api = {
  session: () => get('/auth/get-session'),
  register: ({ name, email, password, invitation }) => post('/auth/sign-up/email', { name, email, password, callbackURL: loginScreen(invitation) }),
  resendConfirmation: (email, invitation) => post('/auth/send-verification-email', { email, callbackURL: loginScreen(invitation) }),
  logIn: (email, password) => post('/auth/sign-in/email', { email, password }),
  logOut: () => post('/auth/sign-out'),
  requestReset: (email) => post('/auth/request-password-reset', { email, redirectTo: '/reset' }),
  resetPassword: (token, newPassword) => post('/auth/reset-password', { token, newPassword }),

  businesses: () => get('/auth/organization/list'),
  currentBusiness: () => get('/business'),
  activity: () => get('/business/activity'),
  // The login library needs a unique short name. Nobody sees it.
  createBusiness: (values) => business('create', { ...values, slug: crypto.randomUUID() }),
  switchBusiness: (organizationId) => business('set-active', { organizationId }),
  updateBusiness: (organizationId, data) => business('update', { organizationId, data }),
  leaveBusiness: (organizationId) => business('leave', { organizationId }),

  invitations: (organizationId) => get(`/auth/organization/list-invitations?organizationId=${encodeURIComponent(organizationId)}`),
  invite: (organizationId, email, role) => business('invite-member', { organizationId, email, role }),
  cancelInvitation: (invitationId) => business('cancel-invitation', { invitationId }),
  invitation: (id) => get(`/auth/organization/get-invitation?id=${encodeURIComponent(id)}`),
  acceptInvitation: (invitationId) => business('accept-invitation', { invitationId }),
  declineInvitation: (invitationId) => business('reject-invitation', { invitationId }),

  changeRole: (organizationId, memberId, role) => business('update-member-role', { organizationId, memberId, role }),
  removeMember: (organizationId, memberId) => business('remove-member', { organizationId, memberIdOrEmail: memberId })
};
