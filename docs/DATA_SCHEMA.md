# Data Store Schema

Every tenant-owned table includes `tenant_id`. IDs and timestamps are generated strictly on the server. Image bytes are never stored in the database—only protected `object_key` references and metadata.

| Table | Tenant-Scoped | Key Columns |
| --- | --- | --- |
| `tenants` | Root | `id`, `slug` (unique), `name`, `short_name`, `city`, `status` (`ACTIVE`/`SUSPENDED`), `created_at`, `updated_at` |
| `tenant_settings` | Yes (`tenant_id`) | `id`, `tenant_id`, `campus_name`, `campus_lat`, `campus_lng`, `campus_radius_meters`, `allow_location_fallback`, `location_fallback_note`, `require_selfie`, `selfie_privacy_notice`, `selfie_retention_days`, `selfie_accessible_roles`, `require_after_repair_photo`, `allow_reporter_reopen_days`, `share_reports_within_tenant`, `categories`, `default_repair_sla_hours`, `final_authority_label`, `final_authority_role`, `updated_at` |
| `users` | Yes (`tenant_id` nullable only for `SUPER_ADMIN`) | `id`, `tenant_id`, `email` (unique), `password_hash`, `full_name`, `role`, `department_id`, `workflow_level_id`, `active`, `created_at`, `updated_at` |
| `departments` | Yes | `id`, `tenant_id`, `name`, `code`, `description`, `categories[]`, `active`, `created_at` |
| `locations` | Yes | `id`, `tenant_id`, `campus`, `block`, `floor`, `room_or_area`, `active`, `created_at` |
| `workflow_levels` | Yes | `id`, `tenant_id`, `order_index`, `name`, `assigned_role`, `assigned_group_label`, `review_timeout_minutes`, `notify_roles[]`, `next_level_id`, `can_assign_technician`, `active`, `created_at`, `updated_at` |
| `incidents` | Yes | `id`, `tenant_id`, `reference_code`, `title`, `description`, `reporter_id`, `department_id`, `category`, `priority`, `status`, `campus`, `block`, `floor`, `room_or_area`, `location_id`, `location_check_status`, `location_distance_meters`, `location_accuracy_meters`, `location_fallback_reason`, `current_workflow_level_id`, `review_due_at`, `review_escalated_count`, `final_authority_reached`, `active_assignment_id`, `duplicate_of_incident_id`, `rejection_reason`, `resolved_at`, `closed_at`, `reopen_count`, `created_at`, `updated_at` |
| `assignments` | Yes | `id`, `tenant_id`, `incident_id`, `technician_id`, `assigned_by_id`, `status`, `repair_due_at`, `overdue_notified_at`, `blocker_reason`, `revised_eta`, `repair_notes`, `accepted_at`, `completed_at`, `created_at`, `updated_at` |
| `incident_events` | Yes (append-only) | `id`, `tenant_id`, `incident_id`, `actor_id`, `actor_name`, `actor_role`, `event_type`, `previous_state`, `new_state`, `reason`, `metadata`, `created_at` |
| `attachments` | Yes | `id`, `tenant_id`, `incident_id`, `uploaded_by_id`, `kind` (`ISSUE_PHOTO`/`REPORTER_SELFIE`/`AFTER_REPAIR`), `object_key`, `mime_type`, `size_bytes`, `capture_source`, `is_sensitive`, `created_at` |
| `ai_assessments` | Yes | `id`, `tenant_id`, `incident_id`, `source` (`RULE_BASED`/`AI_ASSISTED`), `suggested_category`, `suggested_priority`, `suggested_department_id`, `suggested_department_name`, `confidence_label`, `rationale`, `duplicate_candidates[]`, `created_at` |
| `notifications` | Yes (`tenant_id` nullable for platform alerts) | `id`, `tenant_id`, `user_id`, `incident_id`, `type`, `title`, `message`, `idempotency_key` (unique), `read`, `created_at` |
| `audit_logs` | Platform | `id`, `actor_id`, `actor_email`, `actor_role`, `tenant_id`, `action`, `details`, `created_at` |

## Object Storage Key Layout (Stratus / Local Disk)

```
<tenant_id>/<incident_id>/<attachment_id>.<ext>
```

Internal keys are never returned to the browser. Clients fetch image bytes strictly via:
`GET /api/t/:slug/attachments/:id/content`
which validates tenant membership, incident visibility, and (for `REPORTER_SELFIE`) `tenant_settings.selfie_accessible_roles`.
