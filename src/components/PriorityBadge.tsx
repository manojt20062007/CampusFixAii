import React from 'react';
import { AlertOctagon, AlertTriangle, ArrowDown, Minus } from 'lucide-react';
import { PriorityLevel } from '../types/domain';

const PRIORITY_META: Record<
  PriorityLevel,
  { label: string; className: string; Icon: React.FC<{ className?: string }> }
> = {
  LOW: {
    label: 'Low Priority',
    className: 'bg-slate-50 text-slate-700 border-slate-200',
    Icon: ArrowDown,
  },
  MEDIUM: {
    label: 'Medium Priority',
    className: 'bg-blue-50 text-blue-800 border-blue-200',
    Icon: Minus,
  },
  HIGH: {
    label: 'High Priority',
    className: 'bg-orange-50 text-orange-900 border-orange-300',
    Icon: AlertTriangle,
  },
  CRITICAL: {
    label: 'Critical',
    className: 'bg-rose-50 text-rose-900 border-rose-300 font-semibold',
    Icon: AlertOctagon,
  },
};

export const PriorityBadge: React.FC<{ priority: PriorityLevel; compact?: boolean }> = ({
  priority,
  compact = false,
}) => {
  const meta = PRIORITY_META[priority];
  const Icon = meta.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs whitespace-nowrap ${meta.className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{compact ? priority : meta.label}</span>
    </span>
  );
};
