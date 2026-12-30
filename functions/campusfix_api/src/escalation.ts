import { DataStoreAdapter } from './adapters/interfaces';
import { newId } from './security';
import { NotificationItem, NotificationType, User } from './types';

export interface EscalationSummary {
  checked_at: string;
  review_escalations: number;
  final_authority_alerts: number;
  tech_overdue_alerts: number;
  notifications_created: number;
}

export function createNotificationOnce(
  store: DataStoreAdapter,
  params: {
    tenant_id: string | null;
    user_id: string;
    incident_id: string | null;
    type: NotificationType;
    title: string;
    message: string;
    idempotency_key: string;
  }
): boolean {
  const existing = store.getTable('notifications');
  if (existing.some((n) => n.idempotency_key === params.idempotency_key)) {
    return false;
  }
  const item: NotificationItem = {
    id: newId('ntf'),
    tenant_id: params.tenant_id,
    user_id: params.user_id,
    incident_id: params.incident_id,
    type: params.type,
    title: params.title,
    message: params.message,
    idempotency_key: params.idempotency_key,
    read: false,
    created_at: new Date().toISOString(),
  };
  store.insert('notifications', item);
  return true;
}

/**
 * Idempotent escalation engine — safe to run repeatedly from Catalyst Job Scheduling
 * or manual local-dev trigger. Never creates duplicate notifications for the same
 * (incident, level, timer type) key.
 */
export function runEscalationCheck(store: DataStoreAdapter, nowDate = new Date()): EscalationSummary {
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();

  const summary: EscalationSummary = {
    checked_at: nowIso,
    review_escalations: 0,
    final_authority_alerts: 0,
    tech_overdue_alerts: 0,
    notifications_created: 0,
  };

  const tenants = store.getTable('tenants').filter((t) => t.status === 'ACTIVE');
  const settings = store.getTable('tenant_settings');
  const levels = store.getTable('workflow_levels');
  const users = store.getTable('users').filter((u) => u.active);
  const incidents = store.getTable('incidents');
  const assignments = store.getTable('assignments');

  for (const tenant of tenants) {
    const tenantSettings = settings.find((s) => s.tenant_id === tenant.id);
    const tenantLevels = levels
      .filter((l) => l.tenant_id === tenant.id && l.active)
      .sort((a, b) => a.order_index - b.order_index);
    const tenantUsers = users.filter((u) => u.tenant_id === tenant.id);

    // 1. Check Review Timers (separate from technician repair timers)
    const reviewable = incidents.filter(
      (i) =>
        i.tenant_id === tenant.id &&
        (i.status === 'SUBMITTED' || i.status === 'OPEN' || i.status === 'REOPENED') &&
        i.review_due_at &&
        new Date(i.review_due_at).getTime() <= nowMs
    );

    for (const inc of reviewable) {
      const currentLevel = tenantLevels.find((l) => l.id === inc.current_workflow_level_id);
      if (!currentLevel) continue;

      // Determine next active level
      let nextLevel = currentLevel.next_level_id
        ? tenantLevels.find((l) => l.id === currentLevel.next_level_id)
        : undefined;
      if (!nextLevel) {
        nextLevel = tenantLevels.find((l) => l.order_index > currentLevel.order_index);
      }

      if (nextLevel) {
        const nextDue = new Date(nowMs + nextLevel.review_timeout_minutes * 60_000).toISOString();
        store.updateById('incidents', inc.id, {
          current_workflow_level_id: nextLevel.id,
          review_due_at: nextDue,
          review_escalated_count: inc.review_escalated_count + 1,
          updated_at: nowIso,
        });
        store.insert('incident_events', {
          id: newId('evt'),
          tenant_id: tenant.id,
          incident_id: inc.id,
          actor_id: null,
          actor_name: 'Escalation Scheduler',
          actor_role: 'SYSTEM',
          event_type: 'REVIEW_ESCALATED',
          previous_state: currentLevel.name,
          new_state: nextLevel.name,
          reason: `Review SLA expired at ${currentLevel.name}. Auto-escalated to ${nextLevel.name}.`,
          created_at: nowIso,
        });

        const recipients = findRecipients(tenantUsers, nextLevel.notify_roles, nextLevel.id);
        for (const r of recipients) {
          const created = createNotificationOnce(store, {
            tenant_id: tenant.id,
            user_id: r.id,
            incident_id: inc.id,
            type: 'REVIEW_ESCALATED',
            title: `Escalated to ${nextLevel.name}: ${inc.reference_code}`,
            message: `${inc.title} passed the ${currentLevel.name} review timer and requires attention.`,
            idempotency_key: `esc:${inc.id}:${currentLevel.id}->${nextLevel.id}:${r.id}`,
          });
          if (created) summary.notifications_created++;
        }
        summary.review_escalations++;
      } else if (!inc.final_authority_reached) {
        // Reached final escalation level -> keep overdue and alert final authority
        const authorityLabel = tenantSettings?.final_authority_label || 'Final Authority';
        const authorityRole = tenantSettings?.final_authority_role || 'TENANT_ADMIN';

        store.updateById('incidents', inc.id, {
          final_authority_reached: true,
          updated_at: nowIso,
        });
        store.insert('incident_events', {
          id: newId('evt'),
          tenant_id: tenant.id,
          incident_id: inc.id,
          actor_id: null,
          actor_name: 'Escalation Scheduler',
          actor_role: 'SYSTEM',
          event_type: 'FINAL_AUTHORITY_ALERT',
          previous_state: currentLevel.name,
          new_state: `${currentLevel.name} (OVERDUE)`,
          reason: `Final escalation level reached. Kept visible as overdue and routed to ${authorityLabel}.`,
          created_at: nowIso,
        });

        const recipients = tenantUsers.filter((u) => u.role === authorityRole);
        for (const r of recipients) {
          const created = createNotificationOnce(store, {
            tenant_id: tenant.id,
            user_id: r.id,
            incident_id: inc.id,
            type: 'FINAL_AUTHORITY_ALERT',
            title: `Final authority overdue alert: ${inc.reference_code}`,
            message: `${inc.title} exceeded the final review timer at ${currentLevel.name}.`,
            idempotency_key: `final:${inc.id}:${currentLevel.id}:${r.id}`,
          });
          if (created) summary.notifications_created++;
        }
        summary.final_authority_alerts++;
      }
    }

    // 2. Check Technician Repair Timers (separate from review timer)
    const activeAssignments = assignments.filter(
      (a) =>
        a.tenant_id === tenant.id &&
        (a.status === 'ASSIGNED' || a.status === 'ACCEPTED' || a.status === 'IN_PROGRESS') &&
        !a.overdue_notified_at &&
        new Date(a.repair_due_at).getTime() <= nowMs
    );

    for (const asg of activeAssignments) {
      const inc = incidents.find((i) => i.id === asg.incident_id);
      if (!inc) continue;

      store.updateById('assignments', asg.id, {
        overdue_notified_at: nowIso,
        updated_at: nowIso,
      });
      store.insert('incident_events', {
        id: newId('evt'),
        tenant_id: tenant.id,
        incident_id: inc.id,
        actor_id: null,
        actor_name: 'Escalation Scheduler',
        actor_role: 'SYSTEM',
        event_type: 'TECHNICIAN_OVERDUE',
        previous_state: inc.status,
        new_state: inc.status,
        reason: 'Technician repair deadline passed. Requested blocker reason and revised ETA.',
        created_at: nowIso,
      });

      const techNotify = createNotificationOnce(store, {
        tenant_id: tenant.id,
        user_id: asg.technician_id,
        incident_id: inc.id,
        type: 'TECH_OVERDUE',
        title: `Repair overdue: ${inc.reference_code}`,
        message: `Please record a blocker reason and updated ETA for "${inc.title}".`,
        idempotency_key: `tech_overdue:${asg.id}:${asg.technician_id}`,
      });
      if (techNotify) summary.notifications_created++;

      const assignerNotify = createNotificationOnce(store, {
        tenant_id: tenant.id,
        user_id: asg.assigned_by_id,
        incident_id: inc.id,
        type: 'TECH_OVERDUE',
        title: `Assigned repair overdue: ${inc.reference_code}`,
        message: `Technician repair SLA expired for "${inc.title}".`,
        idempotency_key: `tech_overdue:${asg.id}:${asg.assigned_by_id}`,
      });
      if (assignerNotify) summary.notifications_created++;

      summary.tech_overdue_alerts++;
    }
  }

  return summary;
}

function findRecipients(tenantUsers: User[], roles: User['role'][], levelId: string): User[] {
  const byLevel = tenantUsers.filter((u) => u.workflow_level_id === levelId);
  const byRole = tenantUsers.filter((u) => roles.includes(u.role));
  const merged = new Map<string, User>();
  for (const u of [...byLevel, ...byRole]) {
    merged.set(u.id, u);
  }
  return Array.from(merged.values());
}
