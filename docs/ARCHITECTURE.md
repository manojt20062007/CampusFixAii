# Architecture & Incident Flow

## High-Level Architecture

```mermaid
flowchart LR
  subgraph Client["React + TypeScript + Vite (Tailwind)"]
    UI["Tenant Paths /t/:slug & /super"]
    CAM["Live Camera (getUserMedia)"]
    GEO["Near-Campus Check (Geolocation API)"]
  end

  subgraph API["functions/campusfix_api (Node.js + TS)"]
    AUTH["Session & RBAC Middleware"]
    ISO["Tenant Isolation Guard (tenant_id)"]
    SM["Explicit State Machine"]
    SUG["Rule-Based / AI-Assisted Triage"]
    ESC["Idempotent Escalation Engine"]
  end

  subgraph Adapters["Pluggable Backend Adapters"]
    DS["Data Store (Local JSON -> Catalyst Data Store)"]
    OBJ["Object Storage (Local Disk -> Catalyst Stratus)"]
    JOB["Scheduler (Manual/Ticker -> Catalyst Job Scheduling)"]
  end

  UI -->|"Bearer token"| AUTH
  CAM -->|"Base64 JPEG/PNG/WEBP"| AUTH
  GEO -->|"One-time lat/lng check"| AUTH
  AUTH --> ISO --> SM --> DS
  ISO --> SUG --> DS
  ISO -->|"Protected keys only in DB"| OBJ
  JOB --> ESC --> DS
```

## Incident Lifecycle State Machine

```mermaid
stateDiagram-v2
  [*] --> SUBMITTED
  SUBMITTED --> OPEN: Reviewer opens
  SUBMITTED --> ASSIGNED: Assign technician
  SUBMITTED --> REJECTED: Reject (reason required)
  SUBMITTED --> DUPLICATE_LINKED: Link duplicate (reason required)

  OPEN --> ASSIGNED: Assign technician
  OPEN --> REJECTED: Reject (reason required)
  OPEN --> DUPLICATE_LINKED: Link duplicate (reason required)

  ASSIGNED --> ACCEPTED: Technician accepts
  ACCEPTED --> IN_PROGRESS: Start work
  ASSIGNED --> ON_HOLD: Blocker (reason required)
  ACCEPTED --> ON_HOLD: Blocker (reason required)
  IN_PROGRESS --> ON_HOLD: Blocker (reason required)
  ON_HOLD --> IN_PROGRESS: Resume work

  ACCEPTED --> RESOLUTION_SUBMITTED: Submit repair + photo
  IN_PROGRESS --> RESOLUTION_SUBMITTED: Submit repair + photo

  RESOLUTION_SUBMITTED --> RESOLVED: Verifier approves
  RESOLUTION_SUBMITTED --> IN_PROGRESS: Verifier rejects (reason required)

  RESOLVED --> CLOSED: Reporter/Manager confirms
  RESOLVED --> REOPENED: Reopen (reason required)
  CLOSED --> REOPENED: Reopen (reason required)
  REJECTED --> REOPENED: Reopen (reason required)
  REOPENED --> ASSIGNED: Reassign technician
```

## Escalation Flow (Dynamic per Tenant)

- **College A (`college-a`):** `Campus Officer` (6h) → `Facilities Manager` (12h) → `Campus Director` (24h final authority)
- **College B (`college-b`):** `Floor In-charge` (4h) → `Department Admin` (8h) → `Principal's Office` (24h final authority)
- **Separate Repair Timer:** Starts only when a technician is assigned; review timer stops at assignment.
- **Idempotency:** Every notification stores a unique `idempotency_key` (`esc:<incident>:<from>-><to>:<user>` or `tech_overdue:<assignment>:<user>`), preventing duplicate alerts on retries.
