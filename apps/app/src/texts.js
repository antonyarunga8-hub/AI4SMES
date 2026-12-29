// Shared texts, kept in one place for later translation.
export const roles = {
  owner: { name: 'Owner', can: 'Can do everything, including adding owners and changing the country and currency' },
  admin: { name: 'Admin', can: 'Can do everything except adding owners and changing the country and currency' },
  sales_manager: { name: 'Sales manager', can: 'Can add and change customers, deals and tasks, archive what others added, and import and export' },
  member: { name: 'Member', can: 'Can add and change customers, deals and tasks, and archive what they added' },
  viewer: { name: 'Viewer', can: 'Can see customers, deals, tasks and members, but change nothing' }
};

export const stages = { discovery: 'Discovery', qualified: 'Qualified', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' };
export const noteKinds = { note: 'Note', call: 'Call', meeting: 'Meeting', email: 'Email', message: 'Message' };

const labels = {
  name: 'Name', email: 'Email', phone: 'Phone', website: 'Website', city: 'City', countryCode: 'Country', jobTitle: 'Job title', source: 'Source', companyId: 'Company',
  contactId: 'Contact', amount: 'Amount', currency: 'Currency', expectedClose: 'Expected close', dueOn: 'Due', text: 'What happened'
};

const errors = {
  CURRENCY_FIXED: 'The currency is fixed, because the business already has a record with an amount.',
  CHANGED_MEANWHILE: 'Someone else changed this in the meantime, so nothing was saved. Reload the page and make your change again.',
  ARCHIVED: 'This record is archived. Restore it first.',
  NOT_FOUND: 'This record does not exist in this business.',
  NOT_ALLOWED: 'You are not allowed to do this. Ask an owner or admin.',
  OFFLINE: 'The server cannot be reached. Check your connection and try again.',
  SERVER: 'Something went wrong on our side. Nothing was changed. Please try again.',
  TOO_MANY: 'Too many attempts. Wait a minute, then try again.',
  NOT_A_TESTER: 'This is a closed test. Only email addresses on the test list can be used.',
  INVALID_EMAIL_OR_PASSWORD: 'The email or password is not correct.',
  INVALID_EMAIL: 'Enter a valid email address.',
  PASSWORD_TOO_SHORT: 'The password needs at least 10 characters.',
  PASSWORD_TOO_LONG: 'The password can have at most 128 characters.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  INVALID_NAME: 'Enter a name of up to 100 characters.',
  INVALID_COUNTRY: 'Choose a country.',
  INVALID_CURRENCY: 'Choose a currency.',
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: 'This person is already a member.',
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: 'This person already has an open invitation.',
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: 'A business needs at least one owner. Make someone else an owner first.',
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: 'A business needs at least one owner. Make someone else an owner first.'
};

const fieldText = ({ code, field }) => {
  if (code === 'INVALID_FIELD' && field === 'amount') return 'Check the amount. Write it like 1250.50, with no more decimals than the currency has.';
  return (code === 'INVALID_FIELD' || code === 'MISSING_FIELD') && labels[field] ? `Check the field “${labels[field]}”.` : undefined;
};

export const errorText = (error) => errors[error?.code] ?? fieldText(error ?? {}) ?? 'This did not work. Reload the page and try again.';

const fields = { name: 'name', countryCode: 'country', currency: 'currency' };

const things = { company: 'a company', contact: 'a contact', deal: 'a deal', task: 'a task', note: 'a note' };
const verbs = { created: 'added', updated: 'changed', archived: 'archived', restored: 'restored', completed: 'completed', reopened: 'reopened' };
function describeRecord(action) {
  const [thing, verb] = action.split('.');
  if (action === 'deal.moved') return 'moved a deal to another stage';
  return things[thing] && verbs[verb] ? `${verbs[verb]} ${things[thing]}` : undefined;
}

/** One line of the activity log. */
export function describe({ action, actor, actorType, subject, changedFields }) {
  const who = actor ?? (actorType === 'system' ? 'The system' : 'A former member');
  const whom = subject ?? 'a former member';
  const what = {
    'organization.created': 'created the business',
    'organization.updated': `changed the ${changedFields.map((field) => fields[field] ?? field).join(' and ')} of the business`,
    'member.joined': 'joined',
    'member.left': 'left',
    'member.removed': `removed ${whom}`,
    'member.updated': `changed the role of ${whom}`,
    'invitation.created': 'invited someone',
    'invitation.accepted': 'accepted an invitation',
    'invitation.rejected': 'declined an invitation',
    'invitation.canceled': 'cancelled an invitation'
  }[action];
  return `${who} ${what ?? describeRecord(action) ?? `did something new (${action})`}`;
}
