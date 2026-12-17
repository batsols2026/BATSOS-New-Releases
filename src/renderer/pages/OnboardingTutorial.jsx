import React, { useState } from 'react';
import { LayoutGrid, Package, BookOpen, BarChart3, Settings, ChevronRight, X } from 'lucide-react';

const STEPS = [
  {
    title: 'Welcome to BATSOS',
    desc: 'Your professional retail management system',
    icon: '👋',
    content: 'BATSOS helps you run your whole shop - sales, stock, customers, suppliers, staff and reports. Let\'s take a quick tour to get you started.',
  },
  {
    title: 'Register - Your POS Checkout',
    desc: 'Record every sale here',
    icon: <LayoutGrid className="w-12 h-12 text-brand-400" />,
    content: 'Scan barcodes, search for products, select quantity, and complete the sale. Track customer payments and issue receipts.',
  },
  {
    title: 'Inventory - Manage Your Stock',
    desc: 'Organize your product catalog',
    icon: <Package className="w-12 h-12 text-emerald-400" />,
    content: 'Add products, set prices and cost prices, manage options (size, pack, flavor...), organize into categories, and monitor stock levels.',
  },
  {
    title: 'Ledger - Track Everything',
    desc: 'View all transactions and credits',
    icon: <BookOpen className="w-12 h-12 text-indigo-400" />,
    content: 'Review transaction history, track customer credit, manage khata payments, and maintain an audit trail of all activities.',
  },
  {
    title: 'Reports - Understand Your Business',
    desc: 'Generate analytics and exports',
    icon: <BarChart3 className="w-12 h-12 text-amber-400" />,
    content: 'View daily summaries, GST reports, top products, cashier performance, and export everything as PDFs for record-keeping.',
  },
];

export default function OnboardingTutorial({ onComplete }) {
  const [step, setStep] = useState(0);

  const handleNext = () => {
    if (step < STEPS.length - 1) {
      setStep(step + 1);
    } else {
      completeOnboarding();
    }
  };

  const completeOnboarding = async () => {
    if (window.api?.updateStoreSettings) {
      await window.api.updateStoreSettings({ onboarding_completed: 1 });
    }
    onComplete();
  };

  const current = STEPS[step];
  const progress = Math.round(((step + 1) / STEPS.length) * 100);

  return (
    <div className="fixed inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center p-4 z-50">
      {/* Spotlight effect on current icon */}
      <div className="absolute inset-0 opacity-20">
        <div className="absolute inset-0 bg-gradient-radial from-brand-500/20 to-transparent rounded-full blur-3xl" />
      </div>

      {/* Main Card */}
      <div className="relative bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full shadow-2xl">
        {/* Header with Close Button */}
        <div className="flex items-center justify-between p-8 border-b border-slate-700">
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">Step {step + 1} of {STEPS.length}</p>
            <h1 className="text-3xl font-bold text-white mt-2">{current.title}</h1>
            <p className="text-slate-400 mt-1">{current.desc}</p>
          </div>
          <button
            onClick={completeOnboarding}
            className="p-2 hover:bg-slate-800 rounded-lg transition-colors text-slate-400 hover:text-slate-200"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Content */}
        <div className="p-8 space-y-6">
          <div className="flex justify-center mb-6">
            <div className="text-6xl">{current.icon}</div>
          </div>
          <p className="text-slate-300 text-center text-lg leading-relaxed">{current.content}</p>
        </div>

        {/* Progress Bar */}
        <div className="px-8 py-4 border-t border-slate-700 bg-slate-800/30">
          <div className="h-1 bg-slate-700 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-brand-400 to-brand-600 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-xs text-slate-400 mt-2">{progress}% Complete</p>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between p-8 border-t border-slate-700">
          <button
            onClick={completeOnboarding}
            className="text-slate-400 hover:text-slate-200 font-semibold transition-colors"
          >
            {step === STEPS.length - 1 ? 'Done' : 'Skip All'}
          </button>

          <div className="flex gap-3">
            <button
              onClick={() => setStep(Math.max(0, step - 1))}
              disabled={step === 0}
              className="px-6 py-2 text-slate-400 border border-slate-700 rounded-lg hover:border-slate-600 disabled:opacity-50 transition-colors"
            >
              Back
            </button>
            <button
              onClick={handleNext}
              className="px-6 py-2 bg-brand-500 text-white rounded-lg hover:bg-brand-600 font-semibold flex items-center gap-2 transition-colors"
            >
              {step === STEPS.length - 1 ? 'Got It!' : 'Next'}
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
