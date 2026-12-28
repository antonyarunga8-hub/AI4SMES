import React, { createContext, useContext, useState } from 'react';
import confetti from 'canvas-confetti';
import { useStoredState } from './useStoredState';

const SmeContext = createContext(null);

export const currencySymbols = {
  KES: 'KES ',
  USD: '$',
  NGN: '₦',
  GHS: 'GH₵',
  ZAR: 'R '
};

export const currencyMultipliers = {
  KES: 1,
  USD: 0.0077,
  NGN: 12.5,
  GHS: 0.12,
  ZAR: 0.14
};

const initialProfile = {
  name: 'Safari Ventures Africa',
  currency: 'KES',
  sector: 'Retail & Wholesale',
  phone: '+254 712 000 111',
  tillNumber: '982121',
  paybill: '4082210',
  email: 'contact@safariventures.co.ke',
  address: 'Westlands Commercial Hub, Nairobi',
  country: 'Kenya',
  autoReminders: true,
  autoMarketing: true,
  autoBot: true
};

// Sample payment numbers must never reach a customer, so they are left out of invoices.
export const ownPaymentDetails = (profile) => ({
  tillNumber: profile.tillNumber === initialProfile.tillNumber ? '' : profile.tillNumber,
  paybill: profile.paybill === initialProfile.paybill ? '' : profile.paybill
});

const initialInvoices = [
  { id: 'INV-2026-084', client: 'Westlands Electronics', amount: 25000, status: 'Paid', date: '2026-08-02', category: 'Retail Supply', phone: '+254 712 345 678' },
  { id: 'INV-2026-083', client: 'Kazi Tech Solutions', amount: 45000, status: 'Overdue', date: '2026-07-28', category: 'IT Consulting', phone: '+254 722 987 654' },
  { id: 'INV-2026-082', client: 'Safari Supplies Ltd', amount: 18500, status: 'Pending', date: '2026-08-03', category: 'Hardware', phone: '+254 733 112 233' },
  { id: 'INV-2026-081', client: 'Amani Retailers', amount: 32000, status: 'Pending', date: '2026-08-01', category: 'Wholesale', phone: '+254 701 445 566' },
  { id: 'INV-2026-080', client: 'Kilimani Medical Center', amount: 88000, status: 'Paid', date: '2026-07-25', category: 'Equipment', phone: '+254 788 990 011' }
];

const initialLeads = [
  { id: 1, name: "Safari Tours & Travel", contact: "Dennis Mutua", location: "Nairobi", score: 94, stage: "Qualified", val: 120000, source: "WhatsApp Bot", phone: "+254 711 223 344", lastContact: "Today" },
  { id: 2, name: "Kilifi Organics Store", contact: "Fatuma Ali", location: "Mombasa", score: 88, stage: "Negotiation", val: 65000, source: "Website Lead Form", phone: "+254 722 334 455", lastContact: "Yesterday" },
  { id: 3, name: "Eldoret Tech Academy", contact: "Peter Kiprop", location: "Eldoret", score: 76, stage: "Discovery", val: 95000, source: "AI Business Directory", phone: "+254 733 445 566", lastContact: "3 days ago" },
  { id: 4, name: "Uganda Agro Trade", contact: "Josephine Musisi", location: "Kampala", score: 91, stage: "Qualified", val: 210000, source: "LinkedIn AI Agent", phone: "+256 701 234 567", lastContact: "Today" },
  { id: 5, name: "Kigali Logistics Hub", contact: "Paul Nkurunziza", location: "Kigali", score: 82, stage: "Closed Won", val: 150000, source: "Direct Referral", phone: "+250 788 123 456", lastContact: "1 week ago" }
];

const initialCampaigns = [
  { id: 1, platform: 'WhatsApp Status & Story', content: '🚀 Big News! Get 15% off all inventory items this Friday. Tap link to order via WhatsApp!', time: 'Friday 8:00 AM', status: 'Scheduled' },
  { id: 2, platform: 'Instagram & Facebook', content: 'Empowering local businesses with AI-driven bookkeeping! Connect with us on WhatsApp.', time: 'Tomorrow 2:00 PM', status: 'Scheduled' }
];

const initialFaqs = [
  { id: 1, question: "What are your business opening hours?", answer: "We are open Monday to Saturday from 8:00 AM to 6:00 PM EAT. AI Customer Service handles inquiries 24/7.", category: "Hours & Location" },
  { id: 2, question: "How do I make a payment via M-Pesa / Mobile Money?", answer: "Send payment to Paybill 4082210 or Till Number 982121. AI will issue instant receipt confirmation.", category: "Payments" },
  { id: 3, question: "Do you deliver across East Africa?", answer: "Yes! We ship across Kenya, Uganda, Tanzania, and Rwanda within 24-48 hours.", category: "Shipping" }
];

const initialAppointments = [
  { id: 101, client: "Dr. Kamau - Kilimani Clinic", service: "AI Setup Consultation", date: "Today, 2:30 PM", status: "Confirmed" },
  { id: 102, client: "Grace Wanjiku - Apex Retail", service: "Bookkeeping Onboarding", date: "Tomorrow, 10:00 AM", status: "Confirmed" },
  { id: 103, client: "David Ochieng - Logistics Ltd", service: "WhatsApp Bot Setup", date: "Friday, 4:00 PM", status: "Pending" }
];

const initialNotifications = [
  { id: 1, title: "Overdue Invoice Alert", message: "Kazi Tech Solutions has an overdue invoice of KES 45,000 (3 days past due).", time: "10 mins ago", type: "warning", read: false },
  { id: 2, title: "New Qualified Lead", message: "Safari Tours & Travel scored 94/100 purchase propensity via WhatsApp.", time: "1 hour ago", type: "success", read: false },
  { id: 3, title: "Campaign Scheduled", message: "Friday WhatsApp Status Flash Sale scheduled for 8:00 AM.", time: "2 hours ago", type: "info", read: true }
];

export function SmeProvider({ children }) {
  // Business Profile
  const [businessProfile, setBusinessProfile] = useStoredState('ai4smes_profile', initialProfile);

  // Merge partial profile updates (used by the landing-page onboarding modal)
  const updateBusinessProfile = (patch) => {
    setBusinessProfile(prev => ({ ...prev, ...patch }));
  };

  // Currency
  const [currency, setCurrency] = useState(businessProfile.currency || 'KES');

  // Core data collections, kept in localStorage
  const [invoices, setInvoices] = useStoredState('ai4smes_invoices', initialInvoices);
  const [leads, setLeads] = useStoredState('ai4smes_leads', initialLeads);
  const [campaigns, setCampaigns] = useStoredState('ai4smes_campaigns', initialCampaigns);
  const [faqs, setFaqs] = useStoredState('ai4smes_faqs', initialFaqs);
  const [appointments] = useStoredState('ai4smes_appointments', initialAppointments);
  const [notifications, setNotifications] = useStoredState('ai4smes_notifications', initialNotifications);

  // M-Pesa simulation: it never changes an invoice and never asks for a PIN
  const [stkModal, setStkModal] = useState({
    isOpen: false,
    invoice: null,
    phone: '',
    amount: 0,
    status: 'idle' // 'idle' | 'example' | 'done'
  });

  // Currency Converter Formatter
  const formatMoney = (amountInKes, targetCurrency = currency) => {
    const mult = currencyMultipliers[targetCurrency] || 1;
    const sym = currencySymbols[targetCurrency] || 'KES ';
    const converted = amountInKes * mult;
    return sym + converted.toLocaleString(undefined, { maximumFractionDigits: 0 });
  };

  // Totals, calculated only from stored records
  const paidTotal = invoices.filter(i => i.status === 'Paid').reduce((acc, curr) => acc + curr.amount, 0);
  const pendingInvoices = invoices.filter(i => i.status === 'Pending' || i.status === 'Overdue');
  const outstandingAmount = pendingInvoices.reduce((acc, curr) => acc + curr.amount, 0);
  const pipelineValue = leads.reduce((acc, curr) => acc + curr.val, 0);

  // Invoice Handlers
  const createInvoice = async (invoiceData) => {
    const newInv = {
      id: `INV-2026-0${invoices.length + 85}`,
      date: new Date().toISOString().split('T')[0],
      status: 'Pending',
      ...invoiceData
    };
    setInvoices(prev => [newInv, ...prev]);
    addNotification({
      title: "Invoice Generated",
      message: `Invoice #${newInv.id} created for ${newInv.client} (${formatMoney(newInv.amount)}).`,
      type: "info"
    });
    confetti({ particleCount: 40, spread: 50 });
    return newInv;
  };

  const markInvoicePaid = (id) => {
    setInvoices(prev => prev.map(inv => inv.id === id ? { ...inv, status: 'Paid' } : inv));
    const inv = invoices.find(i => i.id === id);
    addNotification({
      title: "Invoice marked as paid",
      message: `You marked invoice #${id} for ${inv?.client || 'Client'} as paid.`,
      type: "success"
    });
    confetti({ particleCount: 60, spread: 70 });
  };

  const sendInvoiceReminder = (id) => {
    const inv = invoices.find(i => i.id === id);
    addNotification({
      title: "Reminder noted",
      message: `Remember to contact ${inv?.client} about invoice #${id}. No message was sent.`,
      type: "info"
    });
  };

  // Lead Handlers
  const addLead = async (leadData) => {
    const newL = {
      id: Date.now(),
      stage: 'Discovery',
      lastContact: 'Just now',
      ...leadData
    };
    setLeads(prev => [newL, ...prev]);
    addNotification({
      title: "New Lead Added",
      message: `${newL.name} added to pipeline (${formatMoney(newL.val)}).`,
      type: "success"
    });
    return newL;
  };

  const updateLeadStage = (id, newStage) => {
    setLeads(prev => prev.map(l => l.id === id ? { ...l, stage: newStage, lastContact: 'Today' } : l));
  };

  const followUpLead = (id) => {
    const lead = leads.find(l => l.id === id);
    setLeads(prev => prev.map(l => l.id === id ? { ...l, lastContact: 'Just now' } : l));
    addNotification({
      title: "Follow-up noted",
      message: `Follow-up with ${lead?.contact} (${lead?.name}) noted. No message was sent.`,
      type: "info"
    });
  };

  // Campaign Handlers
  const createCampaign = async (campData) => {
    const newCamp = {
      id: Date.now(),
      time: new Date().toISOString().split('T')[0],
      status: 'Saved',
      ...campData
    };
    setCampaigns(prev => [newCamp, ...prev]);
    addNotification({
      title: "Campaign saved",
      message: `Draft for ${newCamp.platform} saved. It has not been published.`,
      type: "success"
    });
    confetti({ particleCount: 35, spread: 50 });
    return newCamp;
  };

  // FAQ Handlers
  const addFaq = (faqData) => {
    const newF = { id: Date.now(), ...faqData };
    setFaqs(prev => [...prev, newF]);
    addNotification({
      title: "FAQ added",
      message: `New FAQ saved: "${newF.question.slice(0, 30)}..."`,
      type: "info"
    });
  };

  // Notifications
  const addNotification = (notif) => {
    const n = {
      id: Date.now(),
      time: "Just now",
      read: false,
      ...notif
    };
    setNotifications(prev => [n, ...prev]);
  };

  const markNotificationRead = (id) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  };

  const clearNotifications = () => {
    setNotifications([]);
  };

  // M-Pesa payment simulation
  const triggerStkPush = (invoice) => {
    setStkModal({
      isOpen: true,
      invoice,
      phone: invoice.phone || businessProfile.phone || '+254 712 345 678',
      amount: invoice.amount,
      status: 'idle'
    });
  };

  const closeStkModal = () => {
    setStkModal({ isOpen: false, invoice: null, phone: '', amount: 0, status: 'idle' });
  };

  const value = {
    businessProfile,
    setBusinessProfile,
    updateBusinessProfile,
    currency,
    setCurrency,
    formatMoney,
    invoices,
    createInvoice,
    markInvoicePaid,
    sendInvoiceReminder,
    leads,
    addLead,
    updateLeadStage,
    followUpLead,
    campaigns,
    createCampaign,
    faqs,
    addFaq,
    appointments,
    notifications,
    addNotification,
    markNotificationRead,
    clearNotifications,
    stkModal,
    setStkModal,
    triggerStkPush,
    closeStkModal,
    paidTotal,
    outstandingAmount,
    pipelineValue
  };

  return <SmeContext.Provider value={value}>{children}</SmeContext.Provider>;
}

export function useSme() {
  const context = useContext(SmeContext);
  if (!context) {
    throw new Error('useSme must be used within an SmeProvider');
  }
  return context;
}
