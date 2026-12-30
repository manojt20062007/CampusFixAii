# Role & Permission Matrix

All permissions are enforced server-side in `functions/campusfix_api/src/app.ts` and `stateMachine.ts`. The frontend hides unavailable actions for clarity only; security never relies on UI hiding.

| Capability | Super Admin | Tenant Admin | Dept. Manager / Verifier | Level Officer | Technician | Student / Faculty Reporter |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Create / edit / suspend tenants | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| View SaaS audit log | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Manage users, roles, departments, locations | ❌ (via tenant console if needed) | ✅ (own tenant) | ❌ | ❌ | ❌ | ❌ |
| Configure geofence, selfie policy, workflow levels & timers | ❌ | ✅ (own tenant) | ❌ | ❌ | ❌ | ❌ |
| Submit new infrastructure complaint | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| View own submitted reports | — | ✅ | ✅ | ✅ | — | ✅ |
| View all tenant incidents | ✅ | ✅ | ✅ | ✅ | Assigned or unassigned dept. queue only | Only if tenant policy shares reports |
| View possible duplicate candidates | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Override category / priority / department | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Reject or link duplicate (with reason) | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Assign / reassign technician | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Accept work, start, hold, log blocker/ETA | ❌ | ❌ | ❌ | ❌ | ✅ (assigned) | ❌ |
| Submit repair notes + after-repair photo | ❌ | ❌ | ❌ | ❌ | ✅ (assigned) | ❌ |
| Approve or reject submitted resolution | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ |
| Confirm & close resolved report | ❌ | ✅ | ✅ | ❌ | ❌ | ✅ (own) |
| Reopen resolved / closed / rejected report (with reason) | ❌ | ✅ | ✅ | ❌ | ❌ | ✅ (own) |
| View restricted reporter selfie | ✅ | Per tenant policy | Per tenant policy | Per tenant policy | ❌ (unless policy grants) | ✅ (own upload only) |
| Trigger escalation check manually | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
