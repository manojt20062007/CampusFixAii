export type UserRole =
  | 'SUPER_ADMIN'
  | 'TENANT_ADMIN'
  | 'REPORTER'
  | 'LEVEL_OFFICER'
  | 'TECHNICIAN'
  | 'DEPT_MANAGER';

export type IncidentStatus =
  | 'SUBMITTED'
  | 'OPEN'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'RESOLUTION_SUBMITTED'
  | 'RESOLVED'
  | 'CLOSED'
  | 'REOPENED'
  | 'REJECTED'
  | 'DUPLICATE_LINKED';

export type PriorityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type TenantStatus = 'ACTIVE' | 'SUSPENDED';

export type LocationVerificationStatus =
  | 'VERIFIED_NEAR_CAMPUS'
  | 'OUTSIDE_RADIUS'
  | 'DENIED'
  | 'UNAVAILABLE'
  | 'UNCERTAIN'
  | 'FALLBACK_ACCEPTED';

export type AttachmentKind = 'ISSUE_PHOTO' | 'REPORTER_SELFIE' | 'AFTER_REPAIR';

export type NotificationType =
  | 'INCIDENT_SUBMITTED'
  | 'LEVEL_ASSIGNED'
  | 'REVIEW_ESCALATED'
  | 'FINAL_AUTHORITY_ALERT'
  | 'TECH_ASSIGNED'
  | 'TECH_OVERDUE'
  | 'RESOLUTION_SUBMITTED'
  | 'RESOLUTION_APPROVED'
  | 'RESOLUTION_REJECTED'
  | 'INCIDENT_REJECTED'
  | 'INCIDENT_REOPENED'
  | 'DUPLICATE_LINKED';

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  city: string;
  status: TenantStatus;
  created_at: string;
  updated_at: string;
}

export interface TenantSettings {
  id: string;
  tenant_id: string;
  campus_name: string;
  campus_lat: number;
  campus_lng: number;
  campus_radius_meters: number; // 500 - 1000 default range, configurable
  allow_location_fallback: boolean;
  location_fallback_note: string;
  require_selfie: boolean;
  selfie_privacy_notice: string;
  selfie_retention_days: number;
  selfie_accessible_roles: UserRole[];
  require_after_repair_photo: boolean;
  allow_reporter_reopen_days: number;
  share_reports_within_tenant: boolean;
  categories: string[];
  default_repair_sla_hours: number;
  final_authority_label: string;
  final_authority_role: UserRole;
  updated_at: string;
}

export interface User {
  id: string;
  tenant_id: string | null; // null only for SaaS Super Admin
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  department_id: string | null;
  workflow_level_id: string | null;
  phone?: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type PublicUser = Omit<User, 'password_hash'>;

export interface Department {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  description: string;
  categories: string[];
  active: boolean;
  created_at: string;
}

export interface LocationItem {
  id: string;
  tenant_id: string;
  campus: string;
  block: string;
  floor: string;
  room_or_area: string;
  active: boolean;
  created_at: string;
}

export interface WorkflowLevel {
  id: string;
  tenant_id: string;
  order_index: number;
  name: string;
  assigned_role: UserRole;
  assigned_group_label: string;
  review_timeout_minutes: number;
  notify_roles: UserRole[];
  next_level_id: string | null;
  can_assign_technician: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Incident {
  id: string;
  tenant_id: string;
  reference_code: string;
  title: string;
  description: string;
  reporter_id: string;
  department_id: string;
  category: string;
  priority: PriorityLevel;
  status: IncidentStatus;
  // Structured location
  campus: string;
  block: string;
  floor: string;
  room_or_area: string;
  location_id: string | null;
  // Minimized near-campus check metadata (no continuous tracking)
  location_check_status: LocationVerificationStatus;
  location_distance_meters: number | null;
  location_accuracy_meters: number | null;
  location_fallback_reason: string | null;
  // Workflow & Escalation state
  current_workflow_level_id: string | null;
  review_due_at: string | null;
  review_escalated_count: number;
  final_authority_reached: boolean;
  // Technician & Resolution summary
  active_assignment_id: string | null;
  duplicate_of_incident_id: string | null;
  rejection_reason: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  reopen_count: number;
  created_at: string;
  updated_at: string;
}

export interface Assignment {
  id: string;
  tenant_id: string;
  incident_id: string;
  technician_id: string;
  assigned_by_id: string;
  status: 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED' | 'REASSIGNED' | 'REJECTED_BY_VERIFIER';
  repair_due_at: string;
  overdue_notified_at: string | null;
  blocker_reason: string | null;
  revised_eta: string | null;
  repair_notes: string | null;
  accepted_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IncidentEvent {
  id: string;
  tenant_id: string;
  incident_id: string;
  actor_id: string | null; // null for system/job events
  actor_name: string;
  actor_role: string;
  event_type: string;
  previous_state: string | null;
  new_state: string | null;
  reason: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface Attachment {
  id: string;
  tenant_id: string;
  incident_id: string;
  uploaded_by_id: string;
  kind: AttachmentKind;
  object_key: string; // protected Stratus/local storage key
  mime_type: string;
  size_bytes: number;
  capture_source: 'LIVE_CAMERA' | 'DEV_SIMULATION';
  is_sensitive: boolean;
  created_at: string;
}

export interface AIAssessment {
  id: string;
  tenant_id: string;
  incident_id: string;
  source: 'RULE_BASED' | 'ML_TRAINED' | 'AI_ASSISTED';
  suggested_category: string;
  suggested_priority: PriorityLevel;
  suggested_department_id: string;
  suggested_department_name: string;
  confidence_label: 'LOW' | 'MEDIUM' | 'HIGH';
  rationale: string;
  duplicate_candidates: Array<{
    incident_id: string;
    reference_code: string;
    title: string;
    status: IncidentStatus;
    similarity_score: number;
    reason: string;
  }>;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  tenant_id: string | null;
  user_id: string;
  incident_id: string | null;
  type: NotificationType;
  title: string;
  message: string;
  idempotency_key: string;
  read: boolean;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string;
  actor_email: string;
  actor_role: UserRole;
  tenant_id: string | null;
  action: string;
  details: string;
  created_at: string;
}

export interface DatabaseSchema {
  tenants: Tenant[];
  tenant_settings: TenantSettings[];
  users: User[];
  departments: Department[];
  locations: LocationItem[];
  workflow_levels: WorkflowLevel[];
  incidents: Incident[];
  assignments: Assignment[];
  incident_events: IncidentEvent[];
  attachments: Attachment[];
  ai_assessments: AIAssessment[];
  notifications: NotificationItem[];
  audit_logs: AuditLog[];
}

export type TableName = keyof DatabaseSchema;
