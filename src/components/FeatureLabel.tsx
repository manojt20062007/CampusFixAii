import React from 'react';

type Kind = 'LIVE' | 'RULE_BASED' | 'ML_TRAINED' | 'AI_ASSISTED' | 'LOCAL_MOCK' | 'FUTURE';

const STYLES: Record<Kind, string> = {
  LIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  RULE_BASED: 'bg-amber-50 text-amber-800 border-amber-200',
  ML_TRAINED: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  AI_ASSISTED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  LOCAL_MOCK: 'bg-slate-100 text-slate-700 border-slate-300',
  FUTURE: 'bg-purple-50 text-purple-800 border-purple-200',
};

const LABELS: Record<Kind, string> = {
  LIVE: 'Live',
  RULE_BASED: 'Rule-based',
  ML_TRAINED: 'ML Trained',
  AI_ASSISTED: 'Gemini AI',
  LOCAL_MOCK: 'Local-dev adapter',
  FUTURE: 'Future option',
};

export const FeatureLabel: React.FC<{ kind: Kind; label?: string }> = ({ kind, label }) => (
  <span
    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${STYLES[kind]}`}
  >
    {label || LABELS[kind]}
  </span>
);
