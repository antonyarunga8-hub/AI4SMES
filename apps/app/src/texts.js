// Shared texts, kept in one place for later translation.
export const roles = {
  owner: { name: 'Owner', can: 'Can do everything, including adding owners and changing the country and currency' },
  admin: { name: 'Admin', can: 'Can do everything except adding owners and changing the country and currency' },
  sales_manager: { name: 'Sales manager', can: 'Can add and change customers, deals and tasks, issue quotes, archive what others added, and import and export' },
  finance_manager: { name: 'Finance manager', can: 'Can work with quotes, invoices, credit notes, payments and expenses, approve purchases and write orders, add and change customers, deals and tasks, and archive what they added' },
  marketing_manager: { name: 'Marketing manager', can: 'Can write, approve and publish content, approve posts, make marketing plans, set campaign budgets, archive what others wrote, add and change customers, deals and tasks, and archive what they added' },
  purchasing_manager: { name: 'Purchasing manager', can: 'Can approve purchases, write orders, note that a supplier was checked, archive and export suppliers, add and change customers, deals and tasks, and archive what they added' },
  member: { name: 'Member', can: 'Can add and change customers, deals, tasks, content, posts, campaigns, suppliers and purchases, and archive what they added' },
  viewer: { name: 'Viewer', can: 'Can see customers, deals, tasks, content, marketing, purchasing with its prices, and members, but no finance, and change nothing' }
};

export const stages = { discovery: 'Discovery', qualified: 'Qualified', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' };
export const noteKinds = { note: 'Note', call: 'Call', meeting: 'Meeting', email: 'Email', message: 'Message' };
export const invoiceStates = { draft: 'Draft', open: 'Unpaid', overdue: 'Overdue', paid: 'Paid', refund: 'Money to give back', credited: 'Credited', void: 'Void', discarded: 'Discarded' };
export const quoteStates = { draft: 'Draft', open: 'Waiting for an answer', expired: 'Expired', accepted: 'Accepted', invoiced: 'Has an invoice', declined: 'Declined', withdrawn: 'Withdrawn', discarded: 'Discarded' };
export const purchaseStates = { draft: 'Draft', review: 'Waiting for approval', approved: 'Approved', ordered: 'Ordered', received: 'Received', cancelled: 'Cancelled' };
export const contentStates = { draft: 'Draft', review: 'Waiting for review', approved: 'Approved' };
export const postStates = { draft: 'Draft', review: 'Waiting for review', approved: 'Approved', posted: 'Posted' };
export const channels = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube', x: 'X', whatsapp: 'WhatsApp', email: 'Email', website: 'Website', print: 'Print', other: 'Another channel' };
export const formats = {
  text: 'Text', image: 'Image', carousel: 'Several images', story: 'Story', short_video: 'Short video', long_video: 'Long video', article: 'Article', newsletter: 'Newsletter', infographic: 'Infographic', advert: 'Advert', banner: 'Banner', other: 'Something else'
};
export const triggers = { invoice_late: 'An invoice is late', order_late: 'An order is late', deal_won: 'A deal is won', deal_quiet: 'Nothing happens with a deal', weekly: 'Every week', monthly: 'Every month' };
export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const methods = { bank_transfer: 'Bank transfer', cash: 'Cash', card: 'Card', mobile_money: 'Mobile money', cheque: 'Cheque', other: 'Other' };
export const categories = {
  goods: 'Goods and materials', rent: 'Rent', pay: 'Pay and wages', supplies: 'Office supplies', travel: 'Travel', marketing: 'Marketing', software: 'Software',
  utilities: 'Power, water and phone', fees: 'Fees and insurance', taxes: 'Taxes', other: 'Other'
};

export const documentKinds = { contract: 'Contract', quote: 'Quote', order: 'Order', delivery: 'Delivery note', invoice: 'Invoice', certificate: 'Certificate', other: 'Other' };

export const labels = {
  name: 'Name', email: 'Email', phone: 'Phone', website: 'Website', city: 'City', countryCode: 'Country', jobTitle: 'Job title', source: 'Source', companyId: 'Company',
  contactId: 'Contact', amount: 'Amount', currency: 'Currency', expectedClose: 'Expected close', dueOn: 'Due', text: 'What happened',
  customerName: 'Name on the invoice', issuedOn: 'Invoice date', description: 'Description', quantity: 'Quantity', unitPrice: 'Price', taxRate: 'Tax %', paidOn: 'Day', every: 'Every', decidedOn: 'Answered on', decisionNote: 'Remark', dealId: 'Deal', reason: 'Reason',
  publishAt: 'Date and time', language: 'Language', homeId: 'First page', title: 'Title', summary: 'Summary', body: 'Text', category: 'Category', slug: 'Web address', tags: 'Tags', searchTitle: 'Title for search engines', searchDescription: 'Description for search engines', note: 'What should change',
  channel: 'Channel', format: 'Format', callToAction: 'Call to action', hashtags: 'Hashtags', audience: 'Who it is for', direction: 'How it should look', plannedOn: 'Day to post it', plannedTime: 'Time', assigneeId: 'Responsible', ownerId: 'Responsible',
  campaignId: 'Campaign', objective: 'Objective', startsOn: 'First day', endsOn: 'Last day', postedOn: 'Posted on', postedLink: 'Link to it', channels: 'Channels', budget: 'Budget',
  reach: 'People reached', reactions: 'Reactions', clicks: 'Clicks', enquiries: 'Enquiries', measuredOn: 'Numbers from',
  supplierId: 'Supplier', budgetId: 'Which budget pays for it', askedOn: 'Asked on', answeredOn: 'Answered on', deliverOn: 'They deliver on', validUntil: 'Price valid until', arrivedOn: 'Arrived on', neededOn: 'Needed by', checkedOn: 'Checked on', checkNote: 'How you checked', choiceReason: 'Why not the cheapest', offers: 'Products and services', paymentTerms: 'Payment terms', contactName: 'Contact person', unit: 'Unit',
  trigger: 'When', days: 'Days', taskName: 'Task to add', dueInDays: 'Number of days',
  tax: 'Tax in it', spentOn: 'Date', taxName: 'Name of the tax', nextNumber: 'Next number'
};

const errors = {
  CURRENCY_FIXED: 'The currency is fixed, because the business already has a record with an amount.',
  CHANGED_MEANWHILE: 'Someone else changed this in the meantime, so nothing was saved. Reload the page and make your change again.',
  NOT_A_DRAFT: 'This invoice was already issued or discarded, so it cannot be changed. Reload the page.',
  NOT_ISSUED: 'Only an issued invoice can be paid.',
  HAS_PAYMENTS: 'Cancel its payments first.',
  TOO_MUCH: 'This is more than is still owed.',
  TOO_MUCH_BACK: 'This is more than the customer gets back.',
  TOO_MUCH_CREDIT: 'This is more than is left of the invoice, or more than its tax.',
  OTHER_TAX: 'Check the tax. Use a rate that is on the invoice.',
  ALREADY_CREDITED: 'Part of this invoice was already credited. Credit the rest by its items.',
  CANNOT_CREDIT: 'Only an issued invoice can be credited.',
  HAS_CREDIT: 'This invoice has a credit note, so it cannot be made void. Credit the rest instead.',
  HAS_REFUND: 'Money of this payment was given back. Cancel that entry first.',
  OFFER_NOT_DRAFT: 'This quote was already issued or discarded, so it cannot be changed. Reload the page.',
  NOT_OPEN: 'This quote is not waiting for an answer any more. Reload the page.',
  NOT_ANSWERED: 'This quote has no answer yet. Reload the page.',
  NOT_ACCEPTED: 'Only an accepted quote can become an invoice.',
  HAS_INVOICE: 'This quote already has an invoice. Reload the page to see it.',
  NUMBER_TAKEN: 'The next invoice number is already used. Choose a higher one in the invoice settings.',
  NUMBER_TOO_LOW: 'The next number can only go up. Reload the page to see the current one.',
  ALREADY_DONE: 'This was already done. Reload the page to see it.',
  SLUG_TAKEN: 'Another page or article already has this web address. Choose a different one.',
  PURCHASE_CLOSED: 'This was already ordered, received or cancelled, so it cannot change. Reload the page.',
  WRONG_STEP: 'This purchase is at another step now. Reload the page to see it.',
  NO_QUOTE_CHOSEN: 'Choose a quote first.',
  NO_PRICE: 'This supplier has not given a price.',
  ALREADY_ASKED: 'This supplier is already on the list.',
  ALREADY_ANSWERED: 'This answer was already written down. Reload the page to see it.',
  QUOTE_CHOSEN: 'This quote is chosen. Choose another one first.',
  NOT_ORDERED: 'Nothing is on its way for this purchase. Reload the page.',
  TOO_MANY_SUPPLIERS: 'There can be at most 100 suppliers on the list.',
  POSTED: 'This was already posted, so its text and images cannot change. Reload the page.',
  NOT_POSTED: 'Only something that was posted has results. Reload the page.',
  HAS_RESULTS: 'Results were entered for this post. Remove them first.',
  PLAN_EXISTS: 'Another plan already covers some of these 90 days. Choose a later first day.',
  NOT_A_FILE: 'This file cannot be used. Choose a complete JPEG, PNG or WebP image, or a PDF.',
  NOT_AN_IMAGE: 'Choose an image. A post cannot show a PDF.',
  TOO_LARGE: 'This file is larger than 5 MB. Choose a smaller one.',
  STORAGE_FULL: 'The storage of this business is full. Delete files or documents that nobody needs.',
  LIST_TOO_LARGE: 'This list is too large for one time. Split it into smaller files, each with the line of column names.',
  DOWNLOAD_RUNNING: 'Another download is still running. Wait until it is finished, then try again.',
  BUSINESS_NOT_EMPTY: 'This business already has records, so nothing was read. Create a new business and read the file there.',
  READING_RUNNING: 'The server is reading another download. Wait a few minutes, then try again.',
  NOT_A_DOWNLOAD: 'This is not a complete download from this app. Choose the zip file as it was saved. Nothing was changed.',
  DOWNLOAD_TOO_NEW: 'This download was made by a newer version of the app, so it cannot be read here. Nothing was changed.',
  DOWNLOAD_TOO_LARGE: 'This download is too large to read at once. Nothing was changed.',
  TOO_MANY_FILES: 'There are too many files for one download.',
  TOO_MANY_BUDGETS: 'There can be at most 200 budgets. Archive one first.',
  TOO_MANY_DOCUMENTS: 'There can be at most 50 documents here. Delete one first.',
  FILE_IN_USE: 'A text or post still shows this file. Reload the page to see which one.',
  FILE_MISSING: 'This text shows an image or file that was deleted. Change the text and take it out.',
  NO_WEBSITE: 'Your website is not open, so nobody could read this. Open it first, then publish.',
  NOT_APPROVED: 'Only an approved text can be published. Reload the page to see its status.',
  PUBLISHED: 'This text is on your website. Take it offline first.',
  ADDRESS_TAKEN: 'Another website already has this address. Choose a different one.',
  TOO_MANY_RULES: 'There can be at most 20 rules. Remove one first.',
  RECURRING_ON: 'Switch this recurring invoice off before you change it. Reload the page to see it.',
  RECURRING_OVER: 'Its last day has passed. Change the last day first.',
  TOO_MANY_RECURRING: 'There can be at most 200 recurring invoices. Remove one first.',
  SWITCHED_ON: 'Switch the rule off before you change it. Reload the page to see it.',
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

/** The kinds of records in a download, by the names of its files. */
export const downloadKinds = {
  companies: 'Companies', contacts: 'Contacts', deals: 'Deals', tasks: 'Tasks', history: 'History', quotes: 'Quotes', invoices: 'Invoices', payments: 'Payments', 'credit-notes': 'Credit notes', 'recurring-invoices': 'Recurring invoices',
  expenses: 'Expenses', suppliers: 'Suppliers', purchases: 'Purchases', 'supplier-quotes': 'Quotes from suppliers', deliveries: 'Deliveries', 'purchase-budgets': 'Purchasing budgets', texts: 'Texts', 'published-texts': 'Published texts',
  campaigns: 'Campaigns', posts: 'Posts', plans: '90-day plans', automations: 'Rules for automatic tasks', files: 'Images and files', documents: 'Documents'
};

const fieldText = ({ code, field }) => {
  if (code === 'DOWNLOAD_DAMAGED') return `This download is damaged or was changed, so nothing was read.${downloadKinds[field] ? ` The problem is in: ${downloadKinds[field]}.` : ''} Try another copy of the file.`;
  if (field === 'lines') return 'Check the items. There must be at least one, and the total must be above zero.';
  if (field === 'customerName') return 'Say who this is for. Choose a company or contact, or write a name of up to 200 characters.';
  if (code === 'INVALID_FIELD' && field === 'validUntil') return 'Check the last day it is valid. It cannot be before the date of the quote.';
  if (code === 'INVALID_FIELD' && field === 'issuedOn') return 'Check the date. A credit note cannot be older than its invoice, or in the future.';
  if (code === 'INVALID_FIELD' && field === 'decidedOn') return 'Check the day of the answer. It cannot be in the future.';
  if (code === 'INVALID_FIELD' && field === 'dueOn') return 'Check the due date. It cannot be before the invoice date.';
  if (code === 'INVALID_FIELD' && field === 'slug') return 'Check the web address. Use small letters, numbers and single hyphens, for example about-us.';
  if (code === 'INVALID_FIELD' && field === 'endsOn') return 'Check the last day. It cannot be before the first day.';
  if (code === 'INVALID_FIELD' && field === 'postedOn') return 'Check the day. It cannot be in the future.';
  if (field === 'measuredOn') return 'Check the day. It cannot be before the day it was posted, or in the future.';
  if (['reach', 'reactions', 'clicks', 'enquiries'].includes(field)) return `Check the field “${labels[field]}”. Write a whole number without dots or commas, for example 1200.`;
  if (code === 'INVALID_FIELD' && field === 'budget') return 'Check the budget. Write it like 1250.50, with no more decimals than the currency has.';
  if (code === 'MISSING_FIELD' && field === 'plannedOn') return 'Choose the day too, or leave the time empty.';
  if (field === 'items') return 'Check the items. There must be 1 to 100.';
  if (['checkedOn', 'checkNote'].includes(field)) return 'Say when the supplier was checked and how, or leave both empty. The day cannot be in the future.';
  if (code === 'INVALID_FIELD' && field === 'answeredOn') return 'Check the day of the answer. It cannot be before the day you asked, or in the future.';
  if (code === 'INVALID_FIELD' && field === 'quantity') return 'Check the quantity. Write a number above zero, for example 2.5.';
  if (code === 'INVALID_FIELD' && ['askedOn', 'arrivedOn'].includes(field)) return 'Check the day. It cannot be in the future.';
  if (field === 'images') return 'Check the images. One of them was deleted, or there are more than 10.';
  if (field === 'publishAt') return 'Choose a time that is still to come, within the next two years.';
  if (field === 'address') return 'Check the address. Use 3 to 50 small letters from a to z, numbers and single hyphens, for example berg-bakery.';
  if (code === 'INVALID_FIELD' && field === 'tags') return 'Check the tags. There can be 20, with up to 50 characters each.';
  if (code === 'INVALID_FIELD' && field === 'tax') return 'Check the tax. It is part of the amount, so it must be smaller.';
  if (code === 'INVALID_FIELD' && field === 'amount') return 'Check the amount. Write it like 1250.50, with no more decimals than the currency has.';
  return (code === 'INVALID_FIELD' || code === 'MISSING_FIELD') && labels[field] ? `Check the field “${labels[field]}”.` : undefined;
};

export const errorText = (error) => errors[error?.code] ?? fieldText(error ?? {}) ?? 'This did not work. Reload the page and try again.';

const fields = { name: 'name', countryCode: 'country', currency: 'currency' };

const things = { company: 'a company', contact: 'a contact', deal: 'a deal', task: 'a task', note: 'a note', invoice: 'an invoice', payment: 'a payment', expense: 'an expense', finance_settings: 'the invoice settings', campaign: 'a campaign', purchase_budget: 'a purchasing budget', supplier: 'a supplier' };
const verbs = { created: 'added', updated: 'changed', archived: 'archived', restored: 'restored', completed: 'completed', reopened: 'reopened', issued: 'issued', voided: 'voided', discarded: 'discarded', cancelled: 'cancelled' };
function describeRecord(action) {
  const [thing, verb] = action.split('.');
  if (action === 'finance_settings.created') return 'opened the invoice settings for the first time';
  if (action === 'invoice.discarded') return 'discarded a draft invoice';
  if (action === 'credit_note.created') return 'wrote a credit note';
  if (action === 'payment.refunded') return 'wrote down that money was given back';
  if (thing === 'recurring_invoice') return { created: 'added a recurring invoice', updated: 'changed a recurring invoice', started: 'switched on a recurring invoice', paused: 'switched off a recurring invoice', archived: 'removed a recurring invoice' }[verb];
  if (thing === 'offer') return { created: 'wrote a quote', updated: 'changed a quote', issued: 'issued a quote', accepted: 'wrote down that a customer accepted a quote', declined: 'wrote down that a customer declined a quote', reopened: 'took back the answer to a quote', withdrawn: 'withdrew a quote', discarded: 'discarded a draft quote', invoiced: 'made an invoice from a quote' }[verb];
  if (thing === 'document') return { created: 'added a document', deleted: 'deleted a document' }[verb];
  if (thing === 'file') return { created: 'added an image or file', deleted: 'deleted an image or file' }[verb];
  if (thing === 'post') return { created: 'wrote a new post', updated: 'changed a post', submitted: 'asked for a review of a post', approved: 'approved a post', returned: 'made a post a draft again', posted: 'wrote down that a post went out', unposted: 'took back that a post went out', measured: 'changed the results of a post', archived: 'archived a post', restored: 'restored a post' }[verb];
  if (thing === 'purchase') return { created: 'added a purchase', updated: 'changed a purchase', chosen: 'chose a quote', submitted: 'asked for approval of a purchase', approved: 'approved a purchase', returned: 'made a purchase a draft again', ordered: 'wrote a purchase order', received: 'wrote down that an order is complete', cancelled: 'cancelled a purchase' }[verb];
  if (thing === 'quote') return { created: 'wrote down that a supplier was asked for a price', answered: 'wrote down a quote', declined: 'wrote down that a supplier declined', archived: 'removed a quote' }[verb];
  if (action === 'delivery.created') return 'wrote down a delivery';
  if (thing === 'plan') return { created: 'made a 90-day plan', updated: 'changed a 90-day plan', archived: 'removed a 90-day plan' }[verb];
  if (thing === 'publication') return { published: 'published a text on the website', withdrawn: 'took a text off the website' }[verb];
  if (thing === 'site') return { created: 'set up the website', updated: 'changed the website settings', opened: 'opened the website', closed: 'closed the website' }[verb];
  if (thing === 'content') return { created: 'wrote a new text', updated: 'changed a text', submitted: 'asked for a review of a text', approved: 'approved a text', scheduled: 'planned when a text goes online', unscheduled: 'cancelled a planned time for a text', returned: 'made a text a draft again', archived: 'archived a text', restored: 'restored a text' }[verb];
  if (thing === 'automation') return { created: 'added a rule for automatic tasks', updated: 'changed a rule for automatic tasks', started: 'switched on a rule for automatic tasks', paused: 'switched off a rule for automatic tasks', archived: 'removed a rule for automatic tasks' }[verb];
  if (verb === 'merged') return `merged two ${thing === 'company' ? 'companies' : 'contacts'}`;
  if (action === 'deal.moved') return 'moved a deal to another stage';
  return things[thing] && verbs[verb] ? `${verbs[verb]} ${things[thing]}` : undefined;
}

/** One line of the activity log. */
export function describe({ action, actor, actorType, subject, changedFields }) {
  const who = actor ?? (actorType === 'system' ? 'The system' : 'A former member');
  const whom = subject ?? 'a former member';
  if (action === 'task.automated') return `A rule that ${who} switched on added a task`;
  if (action === 'invoice.automated') return `A recurring invoice that ${who} switched on wrote a draft`;
  const what = {
    'organization.created': 'created the business',
    'organization.updated': `changed the ${changedFields.map((field) => fields[field] ?? field).join(' and ')} of the business`,
    'organization.downloaded': 'downloaded everything the business has saved',
    'organization.restored': 'filled this business from a download',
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
