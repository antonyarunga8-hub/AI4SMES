/** What each role may do. Everyone in a business can see its records. The database also refuses changes by viewers. */
const ABILITIES = {
  owner: ['records.write', 'records.manage', 'business.manage'],
  admin: ['records.write', 'records.manage', 'business.manage'],
  sales_manager: ['records.write', 'records.manage'],
  member: ['records.write'],
  viewer: []
} as const satisfies Record<string, readonly string[]>;

/**
 * records.write: add and change customers, deals, tasks and history.
 * records.manage: archive what others added, import and export.
 * business.manage: see the activity log. The login library decides who may invite and rename.
 */
export type Ability = 'records.write' | 'records.manage' | 'business.manage';

export const ROLES = Object.keys(ABILITIES);

/** A role this server does not know may do nothing. */
export const abilitiesOf = (role: string): readonly Ability[] => (Object.hasOwn(ABILITIES, role) ? ABILITIES[role as keyof typeof ABILITIES] : []);
