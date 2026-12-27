import React, { useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { TrendingUp, Lightbulb, Sparkles, CheckCircle2, Check, Printer, X, FileText } from 'lucide-react';
import { useSme } from '../context/SmeContext';

const MONTHS_SHOWN = 12;

/** Paid invoice totals per month of issue, latest 12 months, with empty months kept as 0. */
function paidByMonth(invoices) {
  const totals = {};
  invoices.forEach((inv) => {
    const month = /^\d{4}-\d{2}/.exec(inv.date)?.[0];
    if (inv.status === 'Paid' && month) totals[month] = (totals[month] || 0) + inv.amount;
  });
  const used = Object.keys(totals).sort();
  if (used.length === 0) return [];

  const months = [];
  let [year, month] = used.at(-1).split('-').map(Number);
  while (months.length < MONTHS_SHOWN) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key < used[0]) break;
    months.unshift({
      month: new Date(year, month - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
      total: totals[key] || 0
    });
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
}

const suggestions = [
  {
    id: 'rec_1',
    title: "Optimize Wholesale Inventory Re-orders",
    category: "Costs",
    desc: "Compare supplier prices and plan your re-orders before stock runs low."
  },
  {
    id: 'rec_2',
    title: "Launch WhatsApp Loyalty Flash Sale",
    category: "Sales",
    desc: "Contact past customers who haven't ordered recently with a limited offer."
  },
  {
    id: 'rec_3',
    title: "Automate Overdue Invoice Collections",
    category: "Cash flow",
    desc: "Set a regular day to follow up on unpaid invoices. Automatic reminders are planned."
  }
];

export default function BusinessAdvisor({ theme }) {
  const { invoices, leads, paidTotal, outstandingAmount, pipelineValue, formatMoney, businessProfile } = useSme();
  const businessName = businessProfile?.name || 'Safari Ventures Africa';

  const [showReportModal, setShowReportModal] = useState(false);
  const [notedIds, setNotedIds] = useState({});

  const chartData = paidByMonth(invoices);
  const light = theme === 'light';

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="glass-panel p-6 rounded-2xl border border-violet-500/30 flex items-center justify-between flex-wrap gap-4 bg-violet-50 dark:bg-violet-950/10 transition-colors">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-violet-500/20 border border-violet-500/40 flex items-center justify-center text-violet-600 dark:text-violet-400">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-slate-900 dark:text-white font-bold text-lg sm:text-xl">{businessName} • Business Summary</h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm mt-0.5">Totals from your saved invoices and leads. AI advice is planned.</p>
          </div>
        </div>

        <button 
          onClick={() => setShowReportModal(true)}
          className="bg-violet-600 hover:bg-violet-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all shadow"
        >
          <FileText className="w-4 h-4" /> View & print report
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-2xl">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">Paid invoices</span>
          <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">{formatMoney(paidTotal)}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">All paid invoices</p>
        </div>

        <div className="glass-panel p-5 rounded-2xl">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">Net profit</span>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-2">Not available yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Available once expenses can be tracked</p>
        </div>

        <div className="glass-panel p-5 rounded-2xl">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">Unpaid invoices</span>
          <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-2">{formatMoney(outstandingAmount)}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Pending and overdue</p>
        </div>

        <div className="glass-panel p-5 rounded-2xl">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">Lead value</span>
          <p className="text-2xl font-extrabold text-violet-600 dark:text-violet-400 mt-2">{formatMoney(pipelineValue)}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Total of {leads.length} leads</p>
        </div>
      </div>

      {/* Paid invoices chart */}
      <div className="glass-panel rounded-2xl p-6">
        <div className="mb-6">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Paid Invoices by Month
          </h4>
          <p className="text-slate-500 dark:text-slate-400 text-xs">By invoice date, up to the latest {MONTHS_SHOWN} months</p>
        </div>

        {chartData.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">No paid invoices yet.</p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={light ? '#E2E8F0' : '#1E293B'} />
                <XAxis dataKey="month" stroke={light ? '#64748B' : '#94A3B8'} fontSize={12} tickLine={false} />
                <YAxis stroke={light ? '#64748B' : '#94A3B8'} fontSize={12} width={90} tickLine={false} axisLine={false} tickFormatter={(v) => formatMoney(v).replace(' ', '\u00a0')} />
                <Tooltip
                  cursor={{ fill: light ? '#F1F5F9' : '#1E293B', opacity: 0.5 }}
                  contentStyle={{
                    backgroundColor: light ? '#FFFFFF' : '#0F172A',
                    borderColor: light ? '#CBD5E1' : '#1E293B',
                    borderRadius: '12px',
                    fontSize: '12px'
                  }}
                  labelStyle={{ color: light ? '#0F172A' : '#FFF' }}
                  itemStyle={{ color: light ? '#0F172A' : '#FFF' }}
                  formatter={(value) => [formatMoney(value), 'Paid invoices']}
                />
                <Bar dataKey="total" fill={light ? '#059669' : '#10B981'} radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Example suggestions */}
      <div className="glass-panel rounded-2xl p-6">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-amber-500" /> Example Suggestions
          </h4>
          <p className="text-slate-500 dark:text-slate-400 text-xs">General ideas, not based on your records. Marks are cleared when you leave this page.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {suggestions.map((rec) => (
            <div key={rec.id} className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-3">
              <div>
                <span className="inline-block mb-2 text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-amber-700 dark:text-amber-400">{rec.category}</span>
                <h5 className="font-bold text-slate-900 dark:text-white text-sm">{rec.title}</h5>
                <p className="text-slate-600 dark:text-slate-300 text-xs mt-1 leading-relaxed">{rec.desc}</p>
              </div>

              <button 
                onClick={() => setNotedIds(prev => ({ ...prev, [rec.id]: true }))}
                disabled={notedIds[rec.id]}
                className={`w-full text-xs font-bold py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  notedIds[rec.id]
                    ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40'
                    : 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                }`}
              >
                {notedIds[rec.id] ? <Check className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {notedIds[rec.id] ? "Noted" : "Mark as noted"}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Printable summary */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white text-slate-900 w-full max-w-2xl rounded-2xl p-6 sm:p-8 shadow-2xl relative overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between border-b pb-4 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black text-lg">
                  AI
                </div>
                <div>
                  <h3 className="font-extrabold text-base sm:text-lg">Business Summary Report</h3>
                  <p className="text-xs text-slate-500">{businessName} • Generated {new Date().toLocaleDateString('en-GB')}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 shadow"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button onClick={() => setShowReportModal(false)} aria-label="Close" className="text-slate-400 hover:text-slate-700 p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-6 text-xs sm:text-sm">
              <p className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-slate-700">
                This summary uses the invoices and leads stored in this browser. It may include sample records.
              </p>

              <div>
                <h4 className="font-bold text-xs uppercase text-slate-500 tracking-wider mb-2">Totals</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  {[
                    ['Paid invoices', formatMoney(paidTotal)],
                    ['Unpaid invoices', formatMoney(outstandingAmount)],
                    ['Lead value', formatMoney(pipelineValue)],
                    ['Net profit', 'Not available yet']
                  ].map(([label, value]) => (
                    <div key={label} className="p-3 bg-slate-100 rounded-lg">
                      <span className="text-[11px] text-slate-500">{label}</span>
                      <p className="font-extrabold text-sm sm:text-base text-slate-900 mt-1">{value}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="font-bold text-xs uppercase text-slate-500 tracking-wider mb-2">Example suggestions</h4>
                <ul className="space-y-2">
                  {suggestions.map((r) => (
                    <li key={r.id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="font-bold text-xs text-slate-800">{r.title}</span>
                      <p className="text-xs text-slate-600 mt-1">{r.desc}</p>
                    </li>
                  ))}
                </ul>
              </div>

              <p className="border-t pt-4 text-xs text-slate-500">Created with the AI4SMEs demo</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
