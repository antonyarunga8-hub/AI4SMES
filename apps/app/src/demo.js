// Reads the file from "Download my data" in the AI4SMEs demo. Nothing leaves the browser here.

// The demo's sample leads as it first shows them. "lastContact" is left out: the demo changes it on its own.
const SAMPLES = [
  { id: 1, name: 'Safari Tours & Travel', contact: 'Dennis Mutua', location: 'Nairobi', stage: 'Qualified', val: 120000, source: 'WhatsApp Bot', phone: '+254 711 223 344' },
  { id: 2, name: 'Kilifi Organics Store', contact: 'Fatuma Ali', location: 'Mombasa', stage: 'Negotiation', val: 65000, source: 'Website Lead Form', phone: '+254 722 334 455' },
  { id: 3, name: 'Eldoret Tech Academy', contact: 'Peter Kiprop', location: 'Eldoret', stage: 'Discovery', val: 95000, source: 'AI Business Directory', phone: '+254 733 445 566' },
  { id: 4, name: 'Uganda Agro Trade', contact: 'Josephine Musisi', location: 'Kampala', stage: 'Qualified', val: 210000, source: 'LinkedIn AI Agent', phone: '+256 701 234 567' },
  { id: 5, name: 'Kigali Logistics Hub', contact: 'Paul Nkurunziza', location: 'Kigali', stage: 'Closed Won', val: 150000, source: 'Direct Referral', phone: '+250 788 123 456' }
];
const SAMPLE_INVOICES = [
  { id: 'INV-2026-084', client: 'Westlands Electronics', amount: 25000, status: 'Paid', date: '2026-08-02', category: 'Retail Supply', phone: '+254 712 345 678' },
  { id: 'INV-2026-083', client: 'Kazi Tech Solutions', amount: 45000, status: 'Overdue', date: '2026-07-28', category: 'IT Consulting', phone: '+254 722 987 654' },
  { id: 'INV-2026-082', client: 'Safari Supplies Ltd', amount: 18500, status: 'Pending', date: '2026-08-03', category: 'Hardware', phone: '+254 733 112 233' },
  { id: 'INV-2026-081', client: 'Amani Retailers', amount: 32000, status: 'Pending', date: '2026-08-01', category: 'Wholesale', phone: '+254 701 445 566' },
  { id: 'INV-2026-080', client: 'Kilimani Medical Center', amount: 88000, status: 'Paid', date: '2026-07-25', category: 'Equipment', phone: '+254 788 990 011' }
];
const SAMPLE_QUESTIONS = [
  { id: 1, question: 'What are your business opening hours?', answer: 'We are open Monday to Saturday from 8:00 AM to 6:00 PM EAT. AI Customer Service handles inquiries 24/7.', category: 'Hours & Location' },
  { id: 2, question: 'How do I make a payment via M-Pesa / Mobile Money?', answer: 'Send payment to Paybill 4082210 or Till Number 982121. AI will issue instant receipt confirmation.', category: 'Payments' },
  { id: 3, question: 'Do you deliver across East Africa?', answer: 'Yes! We ship across Kenya, Uganda, Tanzania, and Rwanda within 24-48 hours.', category: 'Shipping' }
];
// Without a phone number for the customer, the demo saved the number of the business itself, or one of these.
const NOT_THEIRS = ['+254 712 000 111', '+254 700 000 000'];
const STAGES = { Discovery: 'discovery', Qualified: 'qualified', Negotiation: 'negotiation', 'Closed Won': 'won' };
const SAMPLE_CAMPAIGNS = [
  { id: 1, platform: 'WhatsApp Status & Story', content: '🚀 Big News! Get 15% off all inventory items this Friday. Tap link to order via WhatsApp!' },
  { id: 2, platform: 'Instagram & Facebook', content: 'Empowering local businesses with AI-driven bookkeeping! Connect with us on WhatsApp.' }
];

const list = (data, name) => {
  try {
    const items = JSON.parse(data[`ai4smes_${name}`] ?? '[]');
    return Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : null;
  } catch {
    return null;
  }
};
const text = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : '');

/** Whether the person added a record, or it came with the demo and was changed or not. */
function kindOf(item, samples) {
  const sample = samples.find((s) => s.id === item.id);
  if (!sample) return 'own';
  return Object.entries(sample).every(([field, value]) => item[field] === value) ? 'sample' : 'changed';
}
/** Anything but a plain amount is shown, never guessed. */
const isPlain = (value) => typeof value === 'number' && value >= 0 && /^\d{1,12}(\.\d{1,4})?$/.test(String(value));

function readLead(lead) {
  const value = lead.val;
  const plain = isPlain(value); // The demo saved 0 when the field was empty.
  const phone = text(lead.phone);
  return {
    kind: kindOf(lead, SAMPLES),
    // The stage may change in the demo later, so it is not part of the key.
    key: `demo|${text(lead.id)}|${text(lead.name)}`.slice(0, 300),
    company: text(lead.name),
    contact: text(lead.contact),
    // The demo filled in this prefix by itself.
    phone: phone === '+254' ? '' : phone,
    city: text(lead.location),
    source: text(lead.source),
    stage: STAGES[lead.stage] ?? 'discovery',
    unknownStage: !STAGES[lead.stage],
    amount: plain && value > 0 ? String(value) : '',
    unreadableAmount: plain || value === undefined || value === null ? '' : text(value) || 'unreadable'
  };
}

const unusable = (what, value) => (text(value) ? `Its ${what} “${text(value)}” cannot be used.` : `It has no ${what}.`);

function readInvoice(invoice, ownPhone) {
  const phone = text(invoice.phone);
  const usable = isPlain(invoice.amount) && invoice.amount > 0;
  const day = /^20\d\d-\d\d-\d\d$/.test(invoice.date) ? invoice.date : '';
  return {
    kind: kindOf(invoice, SAMPLE_INVOICES),
    // It may be marked as paid in the demo later, so that is not part of the key.
    key: `demo|${text(invoice.id)}|${text(invoice.date)}|${text(invoice.amount)}|${text(invoice.client)}`.slice(0, 300),
    number: text(invoice.id),
    client: text(invoice.client),
    phone: phone === ownPhone || NOT_THEIRS.includes(phone) ? '' : phone,
    category: text(invoice.category),
    issuedOn: day,
    paid: invoice.status === 'Paid',
    amount: usable ? String(invoice.amount) : '',
    // Without these there is no invoice to bring over.
    problem: !usable ? unusable('amount', invoice.amount) : !day ? unusable('date', invoice.date) : !text(invoice.id) ? 'It has no number.' : ''
  };
}

function readQuestion(item) {
  // An answer keeps its line breaks.
  const [question, answer] = [text(item.question), text(item.answer) && String(item.answer).trim()];
  return {
    kind: kindOf(item, SAMPLE_QUESTIONS),
    key: `demo|${text(item.id)}|${question}`.slice(0, 300),
    question,
    answer,
    // The demo gave every question of its owner this category.
    category: item.category === 'Custom FAQ' ? '' : text(item.category),
    problem: !answer ? unusable('answer', item.answer) : question.length > 200 ? 'It is longer than 200 characters.' : answer.length > 30000 ? 'Its answer is longer than 30,000 characters.' : ''
  };
}

function readCampaign(item) {
  const words = text(item.content) && String(item.content).trim();
  return {
    kind: kindOf(item, SAMPLE_CAMPAIGNS),
    key: `demo|${text(item.id)}|${text(item.platform)}`.slice(0, 300),
    platform: text(item.platform).slice(0, 100),
    text: words,
    name: text(item.content) || text(item.platform),
    // The demo saved the day on which it was written, not a day to post it.
    savedOn: /^20\d\d-\d\d-\d\d$/.test(item.time) ? item.time : '',
    problem: !words ? unusable('text', item.content) : words.length > 10000 ? 'Its text is longer than 10,000 characters.' : ''
  };
}

/** What the file contains, or null if it is not such a file. */
export function readDemoFile(contents) {
  let file;
  try {
    file = JSON.parse(contents);
  } catch {
    return null;
  }
  if (file?.format !== 'ai4smes-browser-export' || file.version !== 1 || !file.data || typeof file.data !== 'object') return null;
  let profile = {};
  try { profile = JSON.parse(file.data.ai4smes_profile) ?? {}; } catch { /* Only a hint for the person. */ }
  const kinds = {};
  for (const [name, readOne, named] of [['leads', readLead, 'company'], ['invoices', (item) => readInvoice(item, text(profile.phone)), 'client'], ['faqs', readQuestion, 'question'], ['campaigns', readCampaign, 'name']]) {
    const items = list(file.data, name);
    kinds[name] = {
      items: (items ?? []).map(readOne).filter((item) => item[named]),
      damaged: items === null || Object.keys(file.data).some((key) => key.startsWith(`ai4smes_${name}_damaged_`))
    };
  }
  return {
    ...kinds,
    currency: text(profile.currency)
  };
}
