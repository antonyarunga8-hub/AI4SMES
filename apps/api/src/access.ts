/** What each role may do. Everyone in a business can see its customer records and content. The database also refuses changes by viewers, and hides finance. */
const ABILITIES = {
  owner: ['records.write', 'records.manage', 'finance.manage', 'content.manage', 'purchasing.manage', 'business.manage'],
  admin: ['records.write', 'records.manage', 'finance.manage', 'content.manage', 'purchasing.manage', 'business.manage'],
  sales_manager: ['records.write', 'records.manage'],
  finance_manager: ['records.write', 'finance.manage', 'purchasing.manage'],
  marketing_manager: ['records.write', 'content.manage'],
  purchasing_manager: ['records.write', 'purchasing.manage'],
  member: ['records.write'],
  viewer: []
} as const satisfies Record<string, readonly string[]>;

/**
 * records.write: add and change customers, deals, tasks, history, content, suppliers and purchases.
 * records.manage: archive what others added, import and export.
 * finance.manage: see and work with invoices, payments and expenses. The others do not see them.
 * content.manage: approve content or send it back, archive what others wrote, and import.
 * purchasing.manage: approve purchases, write orders, note that a supplier was checked, and archive and export suppliers.
 * business.manage: see the activity log. The login library decides who may invite and rename.
 */
export type Ability = 'records.write' | 'records.manage' | 'finance.manage' | 'content.manage' | 'purchasing.manage' | 'business.manage';

export const ROLES = Object.keys(ABILITIES);

/** A role this server does not know may do nothing. */
export const abilitiesOf = (role: string): readonly Ability[] => (Object.hasOwn(ABILITIES, role) ? ABILITIES[role as keyof typeof ABILITIES] : []);
