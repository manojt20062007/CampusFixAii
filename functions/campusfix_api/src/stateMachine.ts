import { IncidentStatus, UserRole } from './types';

export interface TransitionRule {
  from: IncidentStatus[];
  to: IncidentStatus;
  allowedRoles: UserRole[];
  requiresReason?: boolean;
}

export const ALLOWED_TRANSITIONS: TransitionRule[] = [
  {
    from: ['SUBMITTED'],
    to: 'OPEN',
    allowedRoles: ['LEVEL_OFFICER', 'DEPT_MANAGER', 'TENANT_ADMIN'],
  },
  {
    from: ['SUBMITTED', 'OPEN', 'REOPENED'],
    to: 'ASSIGNED',
    allowedRoles: ['LEVEL_OFFICER', 'DEPT_MANAGER', 'TENANT_ADMIN'],
  },
  {
    from: ['SUBMITTED', 'OPEN', 'REOPENED', 'ON_HOLD'],
    to: 'REJECTED',
    allowedRoles: ['LEVEL_OFFICER', 'DEPT_MANAGER', 'TENANT_ADMIN'],
    requiresReason: true,
  },
  {
    from: ['SUBMITTED', 'OPEN', 'REOPENED'],
    to: 'DUPLICATE_LINKED',
    allowedRoles: ['LEVEL_OFFICER', 'DEPT_MANAGER', 'TENANT_ADMIN'],
    requiresReason: true,
  },
  {
    from: ['ASSIGNED'],
    to: 'ACCEPTED',
    allowedRoles: ['TECHNICIAN'],
  },
  {
    from: ['ACCEPTED', 'ON_HOLD'],
    to: 'IN_PROGRESS',
    allowedRoles: ['TECHNICIAN'],
  },
  {
    from: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'],
    to: 'ON_HOLD',
    allowedRoles: ['TECHNICIAN', 'DEPT_MANAGER', 'TENANT_ADMIN'],
    requiresReason: true,
  },
  {
    from: ['IN_PROGRESS', 'ACCEPTED'],
    to: 'RESOLUTION_SUBMITTED',
    allowedRoles: ['TECHNICIAN'],
  },
  {
    from: ['RESOLUTION_SUBMITTED'],
    to: 'RESOLVED',
    allowedRoles: ['DEPT_MANAGER', 'TENANT_ADMIN'],
  },
  {
    from: ['RESOLUTION_SUBMITTED'],
    to: 'IN_PROGRESS', // verifier rejection returns work to active state
    allowedRoles: ['DEPT_MANAGER', 'TENANT_ADMIN'],
    requiresReason: true,
  },
  {
    from: ['RESOLVED'],
    to: 'CLOSED',
    allowedRoles: ['DEPT_MANAGER', 'TENANT_ADMIN', 'REPORTER'],
  },
  {
    from: ['RESOLVED', 'CLOSED', 'REJECTED'],
    to: 'REOPENED',
    allowedRoles: ['REPORTER', 'DEPT_MANAGER', 'TENANT_ADMIN'],
    requiresReason: true,
  },
];

export function canTransition(
  from: IncidentStatus,
  to: IncidentStatus,
  role: UserRole,
  reason?: string | null
): { allowed: boolean; error?: string } {
  const rule = ALLOWED_TRANSITIONS.find((r) => r.from.includes(from) && r.to === to);
  if (!rule) {
    return {
      allowed: false,
      error: `Invalid state transition from ${from} to ${to}.`,
    };
  }
  if (!rule.allowedRoles.includes(role)) {
    return {
      allowed: false,
      error: `Role ${role} is not permitted to transition incidents from ${from} to ${to}.`,
    };
  }
  if (rule.requiresReason && (!reason || !reason.trim())) {
    return {
      allowed: false,
      error: `A reason is required to transition from ${from} to ${to}.`,
    };
  }
  return { allowed: true };
}
