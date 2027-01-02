import React, { useCallback, useEffect, useState } from 'react';
import { Contact, FileText, Handshake, History, House, ListChecks, LogOut, Megaphone, Newspaper, Receipt, ScrollText, Settings as Gear, ShoppingCart, Users } from 'lucide-react';
import { api } from './api.js';
import { Forgot, Frame, Login, Logo, Register, Reset } from './pages/Account.jsx';
import { Automation, Automations, EditAutomation } from './pages/Automations.jsx';
import { Activity, Choose, Invitation, Members, NewBusiness, Settings } from './pages/Business.jsx';
import { Content, ContentItem, EditContent } from './pages/Content.jsx';
import { Customers, Home, Pipeline, Record, Suppliers, Tasks } from './pages/Crm.jsx';
import { OneDocument } from './pages/Documents.jsx';
import { Files, OneFile } from './pages/Files.jsx';
import { CreditNote, EditInvoice, Expense, Expenses, Invoice, Invoices, InvoiceSettings } from './pages/Finance.jsx';
import { Import } from './pages/Import.jsx';
import { Calendar, Campaign, Campaigns, EditPost, MarketingPlan, OnePost, Posts, Results } from './pages/Marketing.jsx';
import { EditPurchase, Purchase, Purchases } from './pages/Purchasing.jsx';
import { EditQuote, Quote, Quotes } from './pages/Quotes.jsx';
import { EditRecurring, Recurring, RecurringInvoices } from './pages/Recurring.jsx';
import { PurchaseBudget, PurchaseBudgets, PurchaseReport } from './pages/Spending.jsx';
import { Merge } from './pages/Merge.jsx';
import { ImportList } from './pages/ImportList.jsx';
import { Website } from './pages/Website.jsx';
import { navigate, useAddress } from './router.js';
import { errorText } from './texts.js';
import { Link, Loading, Notice, TestNotice, useAction } from './ui.jsx';

// Which business this browser used last. Only its id, and only a convenience.
const LAST = 'ai4smes_app_last_business';
const remembered = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
const remember = (id) => { try { localStorage.setItem(LAST, id); } catch { /* The app works without it. */ } };

/** Who is logged in, their businesses, and the one they are working in. */
async function loadState() {
  const session = await api.session();
  if (!session) return { user: null };
  const businesses = await api.businesses();
  let id = session.session.activeOrganizationId;
  if (!businesses.some((b) => b.id === id)) {
    id = businesses.length === 1 ? businesses[0].id : businesses.find((b) => b.id === remembered())?.id;
    if (id) await api.switchBusiness(id);
  }
  const business = id ? await api.currentBusiness() : null;
  if (business) remember(business.id);
  return { user: session.user, businesses, business };
}

const pages = [
  { path: '/', label: 'Home', icon: House, Page: Home },
  { path: '/customers', label: 'Customers', icon: Contact, Page: Customers },
  { path: '/deals', label: 'Deals', icon: Handshake, Page: Pipeline, wide: true },
  { path: '/tasks', label: 'Tasks', icon: ListChecks, Page: Tasks },
  { path: '/quotes', label: 'Quotes', icon: ScrollText, Page: Quotes },
  { path: '/invoices', label: 'Invoices', icon: FileText, Page: Invoices, needs: 'finance.manage' },
  { path: '/expenses', label: 'Expenses', icon: Receipt, Page: Expenses, needs: 'finance.manage' },
  { path: '/purchases', label: 'Purchasing', icon: ShoppingCart, Page: Purchases },
  { path: '/content', label: 'Content', icon: Newspaper, Page: Content },
  { path: '/marketing', label: 'Marketing', icon: Megaphone, Page: Calendar, wide: true },
  { path: '/members', label: 'Members', icon: Users, Page: Members },
  { path: '/activity', label: 'Activity log', icon: History, Page: Activity, needs: 'business.manage' },
  { path: '/settings', label: 'Settings', icon: Gear, Page: Settings, needs: 'business.manage' },
  // Screens of one record belong to a list in the menu.
  { path: '/contact', under: '/customers', Page: Record, kind: 'contacts' },
  { path: '/import', under: '/customers', Page: Import, needs: 'records.manage', kind: 'leads' },
  { path: '/merge-companies', under: '/customers', Page: Merge, needs: 'records.manage', kind: 'companies' },
  { path: '/merge-contacts', under: '/customers', Page: Merge, needs: 'records.manage', kind: 'contacts' },
  { path: '/import-companies', under: '/customers', Page: ImportList, needs: 'records.manage', kind: 'companies' },
  { path: '/import-contacts', under: '/customers', Page: ImportList, needs: 'records.manage', kind: 'contacts' },
  { path: '/import-invoices', under: '/invoices', Page: Import, needs: 'finance.manage', kind: 'invoices' },
  { path: '/company', under: '/customers', Page: Record, kind: 'companies' },
  { path: '/deal', under: '/deals', Page: Record, kind: 'deals' },
  { path: '/automations', under: '/tasks', Page: Automations },
  { path: '/automation', under: '/tasks', Page: Automation },
  { path: '/edit-automation', under: '/tasks', Page: EditAutomation },
  { path: '/purchase', under: '/purchases', Page: Purchase },
  { path: '/edit-purchase', under: '/purchases', Page: EditPurchase, wide: true },
  { path: '/purchase-budgets', under: '/purchases', Page: PurchaseBudgets },
  { path: '/purchase-budget', under: '/purchases', Page: PurchaseBudget },
  { path: '/purchase-report', under: '/purchases', Page: PurchaseReport },
  { path: '/document', under: '/purchases', Page: OneDocument },
  { path: '/customer-document', under: '/customers', Page: OneDocument },
  { path: '/suppliers', under: '/purchases', Page: Suppliers },
  { path: '/supplier', under: '/purchases', Page: Record, kind: 'suppliers' },
  { path: '/quote', under: '/quotes', Page: Quote },
  { path: '/edit-quote', under: '/quotes', Page: EditQuote, needs: 'records.write', wide: true },
  { path: '/recurring-invoices', under: '/invoices', Page: RecurringInvoices, needs: 'finance.manage' },
  { path: '/recurring-invoice', under: '/invoices', Page: Recurring, needs: 'finance.manage' },
  { path: '/edit-recurring-invoice', under: '/invoices', Page: EditRecurring, needs: 'finance.manage', wide: true },
  { path: '/credit-note', under: '/invoices', Page: CreditNote, needs: 'finance.manage' },
  { path: '/invoice', under: '/invoices', Page: Invoice, needs: 'finance.manage' },
  { path: '/edit-invoice', under: '/invoices', Page: EditInvoice, needs: 'finance.manage', wide: true },
  { path: '/invoice-settings', under: '/invoices', Page: InvoiceSettings, needs: 'finance.manage' },
  { path: '/content-item', under: '/content', Page: ContentItem },
  { path: '/edit-content', under: '/content', Page: EditContent, wide: true },
  { path: '/files', under: '/content', Page: Files },
  { path: '/file', under: '/content', Page: OneFile },
  { path: '/website', under: '/content', Page: Website, needs: 'content.manage' },
  { path: '/import-questions', under: '/content', Page: Import, needs: 'content.manage', kind: 'faqs' },
  { path: '/posts', under: '/marketing', Page: Posts },
  { path: '/post', under: '/marketing', Page: OnePost },
  { path: '/edit-post', under: '/marketing', Page: EditPost },
  { path: '/campaigns', under: '/marketing', Page: Campaigns },
  { path: '/campaign', under: '/marketing', Page: Campaign },
  { path: '/marketing-results', under: '/marketing', Page: Results },
  { path: '/marketing-plan', under: '/marketing', Page: MarketingPlan },
  { path: '/import-campaigns', under: '/marketing', Page: Import, needs: 'content.manage', kind: 'campaigns' },
  { path: '/expense', under: '/expenses', Page: Expense, needs: 'finance.manage' }
];

function Workspace({ user, businesses, business, onChange, onSwitch }) {
  const { path } = useAddress();
  const { busy, error, run } = useAction();
  const visible = pages.filter((page) => !page.needs || business.can.includes(page.needs));
  const page = visible.find((p) => p.path === path);
  const place = page?.under ?? path;
  useEffect(() => { if (!page) navigate('/', { replace: true }); }, [page]);
  return (
    <div className="min-h-screen md:flex">
      <a href="#content" className="button button-main sr-only focus:not-sr-only focus:absolute focus:z-10 focus:m-2">Skip to content</a>
      <header className="flex flex-wrap print:hidden items-center gap-3 border-b border-slate-200 bg-white p-4 md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:gap-4 md:overflow-y-auto md:border-b-0 md:border-r dark:border-slate-800 dark:bg-night-side">
        <div className="flex flex-1 items-center gap-2.5 md:flex-none"><Logo /></div>
        <div className="order-1 w-full md:order-none">
          <label htmlFor="business" className="muted sr-only mb-1 block text-sm md:not-sr-only">Business</label>
          <select id="business" className="input text-sm font-semibold" value={business.id} disabled={busy} onChange={(event) => { const id = event.target.value; if (id === 'new') navigate('/new-business'); else run(() => onSwitch(id)); }}>
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="new">Create another business…</option>
          </select>
          {error && <div className="mt-3"><Notice kind="error">{errorText(error)}</Notice></div>}
        </div>
        <nav aria-label="Main" className="order-1 grid w-full grid-cols-4 gap-1 md:order-none md:flex-1 md:auto-rows-min md:grid-cols-1">
          {visible.filter((p) => p.label).map(({ path: to, label, icon: Icon }) => (
            <Link key={to} to={to} aria-current={to === place ? 'page' : undefined} className={`flex min-h-11 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-center text-xs font-semibold md:flex-row md:gap-2.5 md:px-3 md:text-left md:text-sm ${to === place ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{label}
            </Link>
          ))}
        </nav>
        <div className="border-slate-200 md:border-t md:pt-4 dark:border-slate-800">
          <p className="muted mb-2 hidden break-all text-sm md:block">{user.email}</p>
          <button type="button" className="button button-plain md:w-full" disabled={busy} onClick={() => run(async () => { await api.logOut(); await onChange(); navigate('/login'); })}><LogOut aria-hidden="true" className="h-4 w-4" />Log out</button>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-8 focus:outline-none md:px-10 print:p-0">
        <div className={`mx-auto ${page?.wide ? 'max-w-7xl' : 'max-w-4xl'}`}><div className="print:hidden"><TestNotice /></div>{page && <page.Page key={business.id + page.path} kind={page.kind} {...{ user, business, onChange }} />}</div>
      </main>
    </div>
  );
}

export default function App() {
  const { path, value } = useAddress();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    const next = await loadState();
    setState(next);
    setError(null);
    return next;
  }, []);
  const start = useCallback(() => { refresh().catch(setError); }, [refresh]);

  // Another tab or person may have changed something while this one was in the background.
  useEffect(() => {
    start();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh().catch(() => {}); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [start, refresh]);

  const switchTo = async (id) => { await api.switchBusiness(id); await refresh(); navigate('/'); };

  const visitorPage = { '/login': Login, '/register': Register, '/forgot': Forgot, '/reset': Reset }[path];
  const user = state?.user;
  const outside = state && !user && !visitorPage;
  const invitation = path === '/invitation' ? value('id') : value('invitation');
  const arrived = user && path === '/login';
  useEffect(() => {
    if (arrived) navigate(invitation ? `/invitation?id=${encodeURIComponent(invitation)}` : '/', { replace: true });
    if (outside) navigate(invitation ? `/login?invitation=${encodeURIComponent(invitation)}` : '/login', { replace: true });
  }, [outside, arrived, invitation]);

  if (error && !state) return <Frame><div className="space-y-4"><Notice kind="error">{errorText(error)}</Notice><button type="button" className="button button-plain" onClick={start}>Try again</button></div></Frame>;
  if (!state || outside || arrived) return <div className="space-y-4 p-6"><div className="flex items-center gap-2.5"><Logo /></div><Loading /></div>;
  if (path === '/reset') return <Frame><Reset onChange={refresh} /></Frame>;
  if (!user) { const Page = visitorPage; return <Frame><Page onLogin={refresh} /></Frame>; }
  if (path === '/invitation') return <Frame><Invitation user={user} onChange={refresh} /></Frame>;
  if (path === '/new-business' || !state.businesses.length) return <Frame><NewBusiness first={!state.businesses.length} onChange={refresh} /></Frame>;
  if (!state.business) return <Frame><Choose businesses={state.businesses} onSwitch={switchTo} /></Frame>;
  return <Workspace {...state} onChange={refresh} onSwitch={switchTo} />;
}
