import { UserRole } from '../types/domain';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeDue(iso: string | null | undefined): {
  label: string;
  isOverdue: boolean;
} {
  if (!iso) return { label: 'No active timer', isOverdue: false };
  const diffMs = new Date(iso).getTime() - Date.now();
  const absMins = Math.round(Math.abs(diffMs) / 60_000);
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  const span = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  if (diffMs <= 0) {
    return { label: `Overdue by ${span}`, isOverdue: true };
  }
  return { label: `Due in ${span}`, isOverdue: false };
}

export function roleLabel(role: UserRole | string): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'SaaS Super Admin';
    case 'TENANT_ADMIN':
      return 'Tenant Admin';
    case 'REPORTER':
      return 'Student / Faculty';
    case 'LEVEL_OFFICER':
      return 'Level Officer';
    case 'TECHNICIAN':
      return 'Technician';
    case 'DEPT_MANAGER':
      return 'Dept. Manager / Verifier';
    case 'SYSTEM':
      return 'System Scheduler';
    default:
      return role;
  }
}
