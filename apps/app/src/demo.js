// Reads the file from "Download my data" in the AI4SMEs demo. Nothing leaves the browser here.

// The demo's sample leads as it first shows them. "lastContact" is left out: the demo changes it on its own.
const SAMPLES = [
  { id: 1, name: 'Safari Tours & Travel', contact: 'Dennis Mutua', location: 'Nairobi', stage: 'Qualified', val: 120000, source: 'WhatsApp Bot', phone: '+254 711 223 344' },
  { id: 2, name: 'Kilifi Organics Store', contact: 'Fatuma Ali', location: 'Mombasa', stage: 'Negotiation', val: 65000, source: 'Website Lead Form', phone: '+254 722 334 455' },
  { id: 3, name: 'Eldoret Tech Academy', contact: 'Peter Kiprop', location: 'Eldoret', stage: 'Discovery', val: 95000, source: 'AI Business Directory', phone: '+254 733 445 566' },
  { id: 4, name: 'Uganda Agro Trade', contact: 'Josephine Musisi', location: 'Kampala', stage: 'Qualified', val: 210000, source: 'LinkedIn AI Agent', phone: '+256 701 234 567' },
  { id: 5, name: 'Kigali Logistics Hub', contact: 'Paul Nkurunziza', location: 'Kigali', stage: 'Closed Won', val: 150000, source: 'Direct Referral', phone: '+250 788 123 456' }
];
const STAGES = { Discovery: 'discovery', Qualified: 'qualified', Negotiation: 'negotiation', 'Closed Won': 'won' };
// Other records in the file, and the ids of the demo's own samples.
const OTHERS = {
  invoices: ['INV-2026-080', 'INV-2026-081', 'INV-2026-082', 'INV-2026-083', 'INV-2026-084'],
  campaigns: [1, 2],
  faqs: [1, 2, 3]
};

const list = (data, name) => {
  try {
    const items = JSON.parse(data[`ai4smes_${name}`] ?? '[]');
    return Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : null;
  } catch {
    return null;
  }
};
const text = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : '');

function readLead(lead) {
  const sample = SAMPLES.find((s) => s.id === lead.id);
  const same = sample && Object.entries(sample).every(([field, value]) => lead[field] === value);
  const value = lead.val;
  // The demo saved 0 when the field was empty. Anything but a plain amount is shown, never guessed.
  const plain = typeof value === 'number' && value >= 0 && /^\d{1,12}(\.\d{1,4})?$/.test(String(value));
  const phone = text(lead.phone);
  return {
    kind: !sample ? 'own' : same ? 'sample' : 'changed',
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

/** What the file contains, or null if it is not such a file. */
export function readDemoFile(contents) {
  let file;
  try {
    file = JSON.parse(contents);
  } catch {
    return null;
  }
  if (file?.format !== 'ai4smes-browser-export' || file.version !== 1 || !file.data || typeof file.data !== 'object') return null;
  const leads = list(file.data, 'leads');
  let currency = '';
  try { currency = text(JSON.parse(file.data.ai4smes_profile).currency); } catch { /* Only a hint for the person. */ }
  return {
    leads: (leads ?? []).map(readLead).filter((lead) => lead.company),
    unreadable: leads === null || Object.keys(file.data).some((key) => key.startsWith('ai4smes_leads_damaged_')),
    currency,
    others: Object.entries(OTHERS).map(([name, samples]) => ({ name, count: (list(file.data, name) ?? []).filter((item) => !samples.includes(item.id)).length })).filter(({ count }) => count)
  };
}
