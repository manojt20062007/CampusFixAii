import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FolderOpen,
  PauseCircle,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { IncidentStatus } from '../types/domain';

const STATUS_META: Record<
  IncidentStatus,
  { label: string; className: string; Icon: React.FC<{ className?: string }> }
> = {
  SUBMITTED: {
    label: 'Submitted',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
    Icon: Clock,
  },
  OPEN: {
    label: 'Open Review',
    className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    Icon: FolderOpen,
  },
  ASSIGNED: {
    label: 'Assigned',
    className: 'bg-violet-50 text-violet-800 border-violet-200',
    Icon: UserCheck,
  },
  ACCEPTED: {
    label: 'Accepted',
    className: 'bg-blue-50 text-blue-800 border-blue-200',
    Icon: ClipboardCheck,
  },
  IN_PROGRESS: {
    label: 'In Progress',
    className: 'bg-amber-50 text-amber-900 border-amber-300',
    Icon: Wrench,
  },
  ON_HOLD: {
    label: 'On Hold',
    className: 'bg-slate-100 text-slate-800 border-slate-300',
    Icon: PauseCircle,
  },
  RESOLUTION_SUBMITTED: {
    label: 'Awaiting Verification',
    className: 'bg-cyan-50 text-cyan-900 border-cyan-300',
    Icon: ShieldCheck,
  },
  RESOLVED: {
    label: 'Resolved',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Icon: CheckCircle2,
  },
  CLOSED: {
    label: 'Closed',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: CheckCircle2,
  },
  REOPENED: {
    label: 'Reopened',
    className: 'bg-orange-50 text-orange-900 border-orange-300',
    Icon: RotateCcw,
  },
  REJECTED: {
    label: 'Rejected',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
    Icon: XCircle,
  },
  DUPLICATE_LINKED: {
    label: 'Duplicate Linked',
    className: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200',
    Icon: Copy,
  },
};

export const StatusBadge: React.FC<{ status: IncidentStatus }> = ({ status }) => {
  const meta = STATUS_META[status] || {
    label: status,
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: AlertCircle,
  };
  const Icon = meta.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${meta.className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
};
