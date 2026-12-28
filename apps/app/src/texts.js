// Shared texts, kept in one place for later translation.
export const roles = {
  owner: { name: 'Owner', can: 'Can do everything, including adding owners and changing the country and currency' },
  admin: { name: 'Admin', can: 'Can rename the business, invite and remove people, and see the activity log' },
  member: { name: 'Member', can: 'Can work in the business and see its members' }
};

const errors = {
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

export const errorText = (error) => errors[error?.code] ?? 'This did not work. Reload the page and try again.';

const fields = { name: 'name', countryCode: 'country', currency: 'currency' };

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
  return `${who} ${what ?? `did something new (${action})`}`;
}
