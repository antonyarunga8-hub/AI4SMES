import React from 'react';
import { useSme } from '../context/SmeContext';
import { Smartphone, CheckCircle, ArrowRight, X, Lock } from 'lucide-react';

const primaryButton = "w-full bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:hover:bg-emerald-600 dark:text-slate-950 font-bold py-3.5 rounded-xl text-xs sm:text-sm shadow-lg flex items-center justify-center gap-2 transition-all";

// A simulation only: it contacts nobody, asks for no PIN and never changes an invoice.
export default function MpesaStkModal() {
  const { stkModal, setStkModal, closeStkModal, formatMoney } = useSme();

  if (!stkModal.isOpen) return null;

  const goTo = (status) => setStkModal(prev => ({ ...prev, status }));

  return (
    <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div role="dialog" aria-label="M-Pesa payment demo" className="bg-white dark:bg-[#121824] rounded-3xl max-w-sm w-full p-6 border border-slate-200 dark:border-slate-700 shadow-2xl relative text-slate-900 dark:text-white animate-in fade-in zoom-in duration-200">
        <button
          onClick={closeStkModal}
          aria-label="Close"
          className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 dark:hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center mb-3">
            <Smartphone className="w-6 h-6" />
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Simulation only
          </span>
          <h3 className="text-lg font-extrabold mt-0.5">M-Pesa payment demo</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Nothing is sent to M-Pesa or to any phone
          </p>
        </div>

        {/* Step 1: the invoice being used as the example */}
        {stkModal.status === 'idle' && (
          <div className="space-y-4">
            <div className="p-4 bg-slate-50 dark:bg-slate-900/70 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Invoice:</span>
                <span className="font-mono font-bold">{stkModal.invoice?.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Customer:</span>
                <span className="font-semibold">{stkModal.invoice?.client}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Customer phone:</span>
                <span className="font-mono font-semibold">{stkModal.phone}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-sm font-bold">
                <span>Amount:</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">
                  {formatMoney(stkModal.amount)}
                </span>
              </div>
            </div>

            <button onClick={() => goTo('example')} className={primaryButton}>
              <span>Show example</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Step 2: what the customer would see on their own phone */}
        {stkModal.status === 'example' && (
          <div className="space-y-4">
            <div className="bg-[#111827] text-white p-5 rounded-2xl border-2 border-emerald-500 shadow-xl space-y-3 font-sans">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold border-b border-slate-700 pb-2">
                <Lock className="w-3.5 h-3.5" />
                <span>Example of the customer's phone</span>
              </div>
              <p className="text-xs text-slate-300">
                Do you want to pay {formatMoney(stkModal.amount)}?
              </p>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              In a real payment, the customer enters their PIN on their own phone, never on this page.
            </p>
            <button onClick={() => goTo('done')} className={primaryButton}>
              <span>Finish simulation</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Step 3: finished, with nothing changed */}
        {stkModal.status === 'done' && (
          <div className="text-center space-y-4">
            <CheckCircle className="w-10 h-10 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold">
              Simulation finished. No money moved, and the invoice has not changed.
            </p>
            <button onClick={closeStkModal} className={primaryButton}>Close</button>
          </div>
        )}
      </div>
    </div>
  );
}
