import React from 'react';
import { AlertTriangle, Inbox, Loader2, ShieldAlert } from 'lucide-react';

export const LoadingState: React.FC<{ message?: string }> = ({
  message = 'Loading workspace data…',
}) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-slate-600">
    <Loader2 className="mb-3 h-7 w-7 animate-spin text-brand-600" />
    <p className="text-sm font-medium">{message}</p>
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
    <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-500">
      <Inbox className="h-6 w-6" />
    </div>
    <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
    <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Something went wrong', message, onRetry }) => (
  <div
    role="alert"
    className="flex flex-col items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-900 sm:flex-row sm:items-center sm:justify-between"
  >
    <div className="flex items-start gap-3">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-0.5 text-sm text-rose-800">{message}</p>
      </div>
    </div>
    {onRetry && (
      <button type="button" onClick={onRetry} className="btn-secondary shrink-0">
        Try again
      </button>
    )}
  </div>
);

export const PermissionDeniedState: React.FC<{
  message?: string;
  action?: React.ReactNode;
}> = ({
  message = 'You do not have permission to view this page or resource for the selected college.',
  action,
}) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-amber-200 bg-amber-50 px-6 py-14 text-center">
    <ShieldAlert className="mb-3 h-8 w-8 text-amber-600" />
    <h2 className="text-base font-semibold text-amber-950">Permission Denied</h2>
    <p className="mt-1 max-w-md text-sm text-amber-900">{message}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
