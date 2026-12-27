import React, { useState } from 'react';
import { Mic, Send, Bot, ArrowRight } from 'lucide-react';
import { useSme } from '../context/SmeContext';

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function JamboAIAssistant({ onSelectTab }) {
  const { invoices, leads, faqs, campaigns, paidTotal, outstandingAmount, pipelineValue, formatMoney } = useSme();
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState([]);

  // Matches a few key words and answers only from stored records.
  const answer = (question) => {
    const has = (...words) => words.some((word) => question.toLowerCase().includes(word));

    if (has('profit', 'revenue', 'report', 'forecast')) {
      return ['advisor', `Your paid invoices total ${formatMoney(paidTotal)}. Expenses aren't tracked yet, so profit can't be calculated.`];
    }
    if (has('invoice', 'unpaid', 'bookkeeping', 'bill')) {
      const unpaid = invoices.filter((i) => i.status !== 'Paid').length;
      return ['bookkeeping', `You have ${count(unpaid, 'unpaid invoice')} totalling ${formatMoney(outstandingAmount)}.`];
    }
    if (has('marketing', 'campaign', 'post', 'status')) {
      return ['marketing', `You have ${count(campaigns.length, 'saved campaign')}. None are published. You can create a draft from a template in the marketing tool.`];
    }
    if (has('lead', 'sales', 'follow up', 'client')) {
      return ['leads', `You have ${count(leads.length, 'lead')} worth ${formatMoney(pipelineValue)}.`];
    }
    if (has('customer', 'support', 'faq', 'help')) {
      return ['customer_service', `You have ${count(faqs.length, 'saved FAQ')}. Replies to customers are simulated.`];
    }
    return ['overview', "This demo can't do that yet. Try asking about invoices, leads or FAQs."];
  };

  const handleExecute = (e) => {
    e.preventDefault();
    if (!command.trim()) return;
    const [actionTab, response] = answer(command);
    setHistory([{ id: Date.now(), query: command, response, actionTab }, ...history]);
    setCommand('');
  };

  return (
    <div className="glass-panel rounded-2xl border border-emerald-500/30 p-6 bg-gradient-to-br from-white via-emerald-50/30 to-slate-50 dark:from-[#101827] dark:via-[#0E1726] dark:to-[#0A0E17] relative overflow-hidden shadow-md dark:shadow-2xl transition-colors">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-slate-900 dark:text-white font-extrabold text-base sm:text-lg flex items-center gap-2">
              Jambo AI (demo)
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-semibold">
                English only
              </span>
            </h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs">Answers a few set questions from your saved records. It does not use AI yet.</p>
          </div>
        </div>
      </div>

      {/* Command Form */}
      <form onSubmit={handleExecute} className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="e.g. 'Who has unpaid invoices?' or 'How many leads do I have?'"
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl pl-4 pr-10 py-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-emerald-500 shadow-sm"
          />
          <button
            type="button"
            disabled
            className="absolute right-3 top-3 text-slate-400 opacity-50 cursor-not-allowed"
            title="Voice: coming soon"
            aria-label="Voice: coming soon"
          >
            <Mic className="w-4 h-4" />
          </button>
        </div>

        <button
          type="submit"
          disabled={!command.trim()}
          className="bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:hover:bg-emerald-600 dark:text-slate-950 font-bold px-5 py-3 rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-lg transition-all shrink-0 disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          <span>Ask</span>
        </button>
      </form>

      {/* Latest answers */}
      {history.length > 0 && (
        <div className="mt-4 space-y-2.5">
          {history.slice(0, 2).map((item) => (
            <div key={item.id} className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-sm">
              <div>
                <span className="text-slate-500 dark:text-slate-400 font-medium">You asked: "{item.query}"</span>
                <p className="text-emerald-700 dark:text-emerald-300 font-medium mt-0.5">{item.response}</p>
              </div>
              {onSelectTab && item.actionTab !== 'overview' && (
                <button
                  onClick={() => onSelectTab(item.actionTab)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 text-xs font-semibold shrink-0 flex items-center gap-1 transition-all"
                >
                  Open tool <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
