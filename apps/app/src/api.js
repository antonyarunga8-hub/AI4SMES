/** An answer from the server that is not a success. `code` picks the text to show. */
export class ApiError extends Error {
  constructor(status, code, { field, existing } = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.field = field;
    this.existing = existing;
  }
}

async function request(method, path, body) {
  // A file is sent as it is, everything else as JSON.
  const isFile = body instanceof Blob;
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': isFile ? 'application/octet-stream' : 'application/json' } : undefined,
      body: isFile ? body : body && JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  const answer = await response.json().catch(() => null);
  if (response.ok) return answer;
  throw new ApiError(response.status, response.status === 429 ? 'TOO_MANY' : response.status >= 500 ? 'SERVER' : answer?.code, answer ?? {});
}

const get = (path) => request('GET', path);
const post = (path, body = {}) => request('POST', path, body);
const business = (path, body) => post(`/auth/organization/${path}`, body);

/** The records of one business: companies, contacts, deals, tasks, notes, invoices, expenses, purchases and content. */
export function recordsOf({ id }) {
  const base = `/v1/businesses/${encodeURIComponent(id)}`;
  return {
    list: (kind, query) => get(`${base}/${kind}?${new URLSearchParams(Object.entries(query).filter(([, value]) => value))}`),
    one: (kind, recordId) => get(`${base}/${kind}/${encodeURIComponent(recordId)}`),
    add: (kind, values) => post(`${base}/${kind}`, values),
    // The server refuses the change if someone else was faster.
    change: (kind, record, values) => request('PATCH', `${base}/${kind}/${record.id}`, { updatedAt: record.updatedAt, ...values }),
    finance: (part, query = {}) => get(`${base}/finance/${part}?${new URLSearchParams(query)}`),
    saveFinanceSettings: (values) => request('PATCH', `${base}/finance/settings`, values),
    /** `kind` is invoices, recurring-invoices, or offers, which is what the server calls quotes for customers. */
    saveDraft: (kind, { id: draftId, updatedAt }, values) => request('PUT', `${base}/${kind}/${draftId}`, { ...values, updatedAt }),
    /** Issues, voids, credits or pays an invoice, or cancels one of its payments. */
    act: (invoice, action, values) => post(`${base}/invoices/${invoice.id}/${action}`, { ...values, updatedAt: invoice.updatedAt }),
    /** Switches a recurring invoice on or off, or removes it. */
    decideRecurring: (one, step) => post(`${base}/recurring-invoices/${one.id}/${step}`, { updatedAt: one.updatedAt }),
    /** Issues or withdraws a quote, writes down the answer, or makes an invoice from it. */
    decideOffer: (offer, step, values) => post(`${base}/offers/${offer.id}/${step}`, { ...values, updatedAt: offer.updatedAt }),
    savePurchase: ({ id: purchaseId, updatedAt }, values) => request('PUT', `${base}/purchases/${purchaseId}`, { ...values, updatedAt }),
    /** Asks a supplier, writes down an answer or delivery, or chooses, approves, orders or cancels. */
    buy: (purchase, action, values) => post(`${base}/purchases/${purchase.id}/${action}`, { ...values, updatedAt: purchase.updatedAt }),
    purchasingReport: (days) => get(`${base}/purchasing/report?${days}`),
    supplierHistory: (supplierId) => get(`${base}/suppliers/${encodeURIComponent(supplierId)}/history`),
    pipeline: (limit) => get(`${base}/pipeline?limit=${limit}`),
    /** What waits for this person, on the day where they are. */
    attention: (day) => get(`${base}/attention?today=${day}`),
    /** Switches a rule on or off, or removes it. */
    decideRule: (rule, step) => post(`${base}/automations/${rule.id}/${step}`, { updatedAt: rule.updatedAt }),
    /** Submits, approves, returns, publishes, plans or withdraws content, or restores one of its versions. */
    decide: (item, step, values) => post(`${base}/content/${item.id}/${step}`, { ...values, updatedAt: item.updatedAt }),
    /** The settings of the public website. */
    site: () => get(`${base}/site`),
    saveSite: (values) => request('PUT', `${base}/site`, values),
    versions: (contentId) => get(`${base}/content/${encodeURIComponent(contentId)}/versions`),
    version: (contentId, number) => get(`${base}/content/${encodeURIComponent(contentId)}/versions/${number}`),
    calendar: (from, to) => get(`${base}/calendar?from=${from}&to=${to}`),
    plans: () => get(`${base}/plans`),
    addPlan: (values) => post(`${base}/plans`, values),
    savePlan: ({ id: planId, updatedAt }, values) => request('PATCH', `${base}/plans/${planId}`, { ...values, updatedAt }),
    removePlan: ({ id: planId, updatedAt }) => post(`${base}/plans/${planId}/remove`, { updatedAt }),
    /** Submits, approves or returns a post, or writes down that someone posted it. */
    decidePost: (item, step, values) => post(`${base}/posts/${item.id}/${step}`, { ...values, updatedAt: item.updatedAt }),
    results: (from, to) => get(`${base}/marketing/results?from=${from}&to=${to}`),
    campaignResults: (campaignId) => get(`${base}/campaigns/${campaignId}/results`),
    addFile: (data, about) => request('POST', `${base}/files?${new URLSearchParams(about)}`, data),
    removeFile: (fileId) => request('DELETE', `${base}/files/${fileId}`, {}),
    fileAddress: (fileId) => `/api${base}/files/${fileId}/data`,
    /** Papers of a supplier or purchase. They are apart from the files that a text can show. */
    addDocument: (data, about) => request('POST', `${base}/documents?${new URLSearchParams(about)}`, data),
    removeDocument: (documentId) => request('DELETE', `${base}/documents/${documentId}`, {}),
    documentAddress: (documentId) => `/api${base}/documents/${documentId}/data`,
    /** `kind` is leads, invoices, faqs or campaigns. */
    importDemo: (kind, items) => post(`${base}/import/demo-${kind}`, { [kind]: items }),
    lookAtMerge: (kind, keepId, fromId) => get(`${base}/${kind}/${encodeURIComponent(keepId)}/merge?${new URLSearchParams({ from: fromId })}`),
    merge: (kind, keep, from, take) => post(`${base}/${kind}/${keep.id}/merge`, { fromId: from.id, updatedAt: keep.updatedAt, fromUpdatedAt: from.updatedAt, take }),
    checkList: (kind, rows) => post(`${base}/import/${kind}/check`, { rows }),
    importList: (kind, rows) => post(`${base}/import/${kind}`, { rows }),
    /** Everything in one file. The first asks whether it can start, because a download cannot explain itself. */
    everything: () => get(`${base}/everything`),
    everythingAddress: `/api${base}/everything/download`,
    /** The way back, into an empty business. The second tries it and saves nothing. */
    mayReadBack: () => get(`${base}/everything/read`),
    tryReadBack: (file) => request('POST', `${base}/everything/read/check`, file),
    readBack: (file) => request('POST', `${base}/everything/read`, file),
    exportAddress: (kind) => `/api${base}/export/${kind}.csv`
  };
}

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
