import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { DataStoreAdapter, ObjectStorageAdapter } from './adapters/interfaces';
import { config } from './config';
import { createNotificationOnce, runEscalationCheck } from './escalation';
import {
  detectImageMimeFromBuffer,
  generateReferenceCode,
  hashPassword,
  haversineDistanceMeters,
  newId,
  signSessionToken,
  toPublicUser,
  verifyPassword,
  verifySessionToken,
} from './security';
import { canTransition } from './stateMachine';
import {
  getClassifierStatus,
  getHybridSuggestion,
  retrainClassifierFromIncidents,
} from './suggestions';
import {
  Attachment,
  Incident,
  PriorityLevel,
  Tenant,
  User,
  UserRole,
  WorkflowLevel,
} from './types';

interface AuthedRequest extends Request {
  authUser?: User;
  tenant?: Tenant;
}

const VALID_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'TENANT_ADMIN',
  'REPORTER',
  'LEVEL_OFFICER',
  'TECHNICIAN',
  'DEPT_MANAGER',
];

const TENANT_ROLES: UserRole[] = [
  'TENANT_ADMIN',
  'REPORTER',
  'LEVEL_OFFICER',
  'TECHNICIAN',
  'DEPT_MANAGER',
];

export function createApp(store: DataStoreAdapter, storage: ObjectStorageAdapter) {
  const app = express();

  const allowedOrigins = config.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.env === 'local-dev') {
          callback(null, true);
          return;
        }
        const matched = allowedOrigins.some((allowed) => {
          if (allowed === '*') return true;
          if (allowed.startsWith('*.')) {
            return origin.endsWith(allowed.slice(1));
          }
          return origin === allowed;
        });
        callback(null, matched);
      },
      credentials: true,
    })
  );
  // Allow base64 image uploads up to ~16MB JSON payload (actual image size enforced per file)
  app.use(express.json({ limit: '16mb' }));

  // Health & environment info (no secrets leaked)
  app.get('/api/health', (_req, res) => {
    const ml = getClassifierStatus();
    res.json({
      status: 'ok',
      service: 'campusfix_api',
      mode: config.env,
      storage_mode: storage.mode,
      datastore_mode: store.mode,
      ai_mode: ml.gemini_enabled ? 'hybrid-gemini+ml' : ml.ml_model_loaded ? 'ml-trained' : 'rule-based',
      ai_pipeline: ml.active_pipeline,
      timestamp: new Date().toISOString(),
    });
  });

  // Public list of active tenants for the landing selector (minimal non-sensitive fields)
  app.get('/api/public/tenants', (_req, res) => {
    const tenants = store.getTable('tenants').map((t) => ({
      slug: t.slug,
      name: t.name,
      short_name: t.short_name,
      city: t.city,
      status: t.status,
    }));
    res.json({ tenants });
  });

  // Public tenant metadata for login screen context (does NOT grant access!)
  app.get('/api/public/tenants/:slug', (req, res) => {
    const tenant = store.getTable('tenants').find((t) => t.slug === req.params.slug);
    if (!tenant) {
      res.status(404).json({ error: 'College tenant not found.' });
      return;
    }
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    res.json({
      tenant: {
        slug: tenant.slug,
        name: tenant.name,
        short_name: tenant.short_name,
        city: tenant.city,
        status: tenant.status,
      },
      campus_name: settings?.campus_name || tenant.name,
    });
  });

  // --- Auth Helpers ---
  function extractToken(req: Request): string | null {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
    if (typeof req.query.token === 'string' && req.query.token.trim()) {
      return req.query.token.trim();
    }
    return null;
  }

  function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    const token = extractToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const user = store.getTable('users').find((u) => u.id === payload.sub && u.active);
    if (!user) {
      res.status(401).json({ error: 'User account not found or deactivated.' });
      return;
    }
    req.authUser = user;
    next();
  }

  function requireRoles(...roles: UserRole[]) {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      if (!req.authUser || !roles.includes(req.authUser.role)) {
        res.status(403).json({ error: 'Permission denied for your role.' });
        return;
      }
      next();
    };
  }

  function resolveTenantMember(req: AuthedRequest, res: Response, next: NextFunction) {
    const slug = String(req.params.slug || '');
    const tenant = store.getTable('tenants').find((t) => t.slug === slug);
    if (!tenant) {
      res.status(404).json({ error: `Tenant '${slug}' not found.` });
      return;
    }
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    // Enforce strict tenant isolation: path NEVER grants access.
    if (req.authUser.role !== 'SUPER_ADMIN' && req.authUser.tenant_id !== tenant.id) {
      res.status(403).json({
        error: 'Access denied: your account does not belong to this college tenant.',
      });
      return;
    }
    if (tenant.status === 'SUSPENDED' && req.authUser.role !== 'SUPER_ADMIN') {
      res.status(403).json({
        error: 'This college workspace is currently suspended. Contact your administrator.',
      });
      return;
    }
    req.tenant = tenant;
    next();
  }

  // Helper: check whether user may view a specific incident
  function canViewIncident(user: User, incident: Incident, tenantSettingsShare = false): boolean {
    if (user.role === 'SUPER_ADMIN') return true;
    if (user.tenant_id !== incident.tenant_id) return false;
    if (user.role === 'TENANT_ADMIN' || user.role === 'DEPT_MANAGER' || user.role === 'LEVEL_OFFICER') {
      return true;
    }
    if (user.role === 'REPORTER') {
      return tenantSettingsShare || incident.reporter_id === user.id;
    }
    if (user.role === 'TECHNICIAN') {
      const assignments = store.getTable('assignments');
      const assignedToTech = assignments.some(
        (a) => a.incident_id === incident.id && a.technician_id === user.id
      );
      const inSharedDeptQueue =
        !incident.active_assignment_id &&
        user.department_id &&
        incident.department_id === user.department_id;
      return Boolean(assignedToTech || inSharedDeptQueue);
    }
    return false;
  }

  function decodeAndValidateImage(
    dataUrl: string,
    label: string
  ): { buffer: Buffer; mime: string } {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      throw new Error(`${label} must be a valid JPEG, PNG, or WEBP camera capture.`);
    }
    const declaredMime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0) {
      throw new Error(`${label} is empty.`);
    }
    if (buffer.length > config.maxImageBytes) {
      throw new Error(
        `${label} exceeds maximum allowed size (${Math.round(config.maxImageBytes / 1024 / 1024)} MB).`
      );
    }
    const detectedMime = detectImageMimeFromBuffer(buffer);
    if (!detectedMime || detectedMime !== declaredMime) {
      throw new Error(`${label} file signature does not match declared image type.`);
    }
    return { buffer, mime: detectedMime };
  }

  function recordAudit(actor: User, tenantId: string | null, action: string, details: string) {
    store.insert('audit_logs', {
      id: newId('aud'),
      actor_id: actor.id,
      actor_email: actor.email,
      actor_role: actor.role,
      tenant_id: tenantId,
      action,
      details,
      created_at: new Date().toISOString(),
    });
  }

  // --- AUTH ENDPOINTS ---
  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
    tenantSlug: z.string().optional(),
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password.' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const user = store.getTable('users').find((u) => u.email.toLowerCase() === email);
    if (!user || !user.active || !verifyPassword(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    let tenant: Tenant | undefined;
    if (parsed.data.tenantSlug) {
      tenant = store.getTable('tenants').find((t) => t.slug === parsed.data.tenantSlug);
      if (!tenant) {
        res.status(404).json({ error: 'Selected college tenant was not found.' });
        return;
      }
      if (user.role !== 'SUPER_ADMIN' && user.tenant_id !== tenant.id) {
        res.status(403).json({
          error: `This account does not belong to ${tenant.name}. Please sign in at your own college portal.`,
        });
        return;
      }
      if (tenant.status === 'SUSPENDED' && user.role !== 'SUPER_ADMIN') {
        res.status(403).json({ error: 'This college tenant is currently suspended.' });
        return;
      }
    } else if (user.tenant_id) {
      tenant = store.getTable('tenants').find((t) => t.id === user.tenant_id);
      if (tenant?.status === 'SUSPENDED') {
        res.status(403).json({ error: 'Your college tenant is currently suspended.' });
        return;
      }
    }

    const token = signSessionToken(user);
    res.json({
      token,
      user: toPublicUser(user),
      tenant: tenant
        ? {
            id: tenant.id,
            slug: tenant.slug,
            name: tenant.name,
            short_name: tenant.short_name,
            city: tenant.city,
            status: tenant.status,
          }
        : null,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const tenant = user.tenant_id
      ? store.getTable('tenants').find((t) => t.id === user.tenant_id) || null
      : null;
    res.json({ user: toPublicUser(user), tenant });
  });

  // --- DEMO ACCOUNT LIST (enabled in local-dev or when EXPOSE_DEMO_ACCOUNTS=true for hackathon) ---
  if (config.exposeDemoAccounts) {
    app.get('/api/dev/demo-accounts', (_req, res) => {
      const tenants = store.getTable('tenants');
      const users = store.getTable('users').map((u) => {
        const t = tenants.find((item) => item.id === u.tenant_id);
        return {
          email: u.email,
          full_name: u.full_name,
          role: u.role,
          tenant_slug: t?.slug || null,
          tenant_name: t?.short_name || 'Platform',
        };
      });
      res.json({ accounts: users, note: 'Local-dev synthetic demo accounts only.' });
    });
  }

  // --- SUPER ADMIN ROUTES ---
  app.get('/api/super/tenants', requireAuth, requireRoles('SUPER_ADMIN'), (_req, res) => {
    const tenants = store.getTable('tenants');
    const users = store.getTable('users');
    const incidents = store.getTable('incidents');
    const levels = store.getTable('workflow_levels');

    const rows = tenants.map((t) => ({
      ...t,
      user_count: users.filter((u) => u.tenant_id === t.id).length,
      incident_count: incidents.filter((i) => i.tenant_id === t.id).length,
      workflow_level_count: levels.filter((l) => l.tenant_id === t.id && l.active).length,
    }));
    res.json({ tenants: rows });
  });

  const createTenantSchema = z.object({
    name: z.string().min(3).max(120),
    short_name: z.string().min(2).max(40),
    slug: z
      .string()
      .min(2)
      .max(40)
      .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens.'),
    city: z.string().min(2).max(80),
    admin_name: z.string().min(2).max(100),
    admin_email: z.string().email(),
    admin_password: z.string().min(8),
  });

  app.post('/api/super/tenants', requireAuth, requireRoles('SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const parsed = createTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid tenant data.' });
      return;
    }
    const existingSlug = store.getTable('tenants').some((t) => t.slug === parsed.data.slug);
    if (existingSlug) {
      res.status(409).json({ error: 'A tenant with that slug already exists.' });
      return;
    }
    const existingEmail = store
      .getTable('users')
      .some((u) => u.email.toLowerCase() === parsed.data.admin_email.toLowerCase());
    if (existingEmail) {
      res.status(409).json({ error: 'Admin email is already in use.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const tenantId = newId('t');
    const tenant: Tenant = {
      id: tenantId,
      slug: parsed.data.slug,
      name: parsed.data.name,
      short_name: parsed.data.short_name,
      city: parsed.data.city,
      status: 'ACTIVE',
      created_at: nowIso,
      updated_at: nowIso,
    };
    store.insert('tenants', tenant);

    store.insert('tenant_settings', {
      id: newId('ts'),
      tenant_id: tenantId,
      campus_name: `${parsed.data.short_name} Campus`,
      campus_lat: 12.9716,
      campus_lng: 77.5946,
      campus_radius_meters: 750,
      allow_location_fallback: true,
      location_fallback_note: 'Explain exact block and room if GPS is unavailable indoors.',
      require_selfie: true,
      selfie_privacy_notice:
        'Live selfie collected solely to deter spam submissions. No face recognition. Restricted access.',
      selfie_retention_days: 30,
      selfie_accessible_roles: ['TENANT_ADMIN', 'LEVEL_OFFICER', 'DEPT_MANAGER'],
      require_after_repair_photo: true,
      allow_reporter_reopen_days: 7,
      share_reports_within_tenant: false,
      categories: ['Electrical', 'Plumbing', 'IT / Network', 'Safety & Security', 'Civil & Structural', 'Furniture'],
      default_repair_sla_hours: 24,
      final_authority_label: 'Campus Director',
      final_authority_role: 'TENANT_ADMIN',
      updated_at: nowIso,
    });

    const deptId = newId('dept');
    store.insert('departments', {
      id: deptId,
      tenant_id: tenantId,
      name: 'General Maintenance',
      code: 'MAINT',
      description: 'Default maintenance department created with tenant.',
      categories: ['Electrical', 'Plumbing', 'IT / Network', 'Safety & Security', 'Civil & Structural', 'Furniture'],
      active: true,
      created_at: nowIso,
    });

    const wl1 = newId('wl');
    const wl2 = newId('wl');
    store.insert('workflow_levels', {
      id: wl1,
      tenant_id: tenantId,
      order_index: 1,
      name: 'Initial Reviewer',
      assigned_role: 'LEVEL_OFFICER',
      assigned_group_label: 'Campus Review Desk',
      review_timeout_minutes: 360,
      notify_roles: ['LEVEL_OFFICER'],
      next_level_id: wl2,
      can_assign_technician: true,
      active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    store.insert('workflow_levels', {
      id: wl2,
      tenant_id: tenantId,
      order_index: 2,
      name: 'Final Authority',
      assigned_role: 'TENANT_ADMIN',
      assigned_group_label: 'College Administration',
      review_timeout_minutes: 1440,
      notify_roles: ['TENANT_ADMIN'],
      next_level_id: null,
      can_assign_technician: true,
      active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const adminUser: User = {
      id: newId('u'),
      tenant_id: tenantId,
      email: parsed.data.admin_email.toLowerCase(),
      password_hash: hashPassword(parsed.data.admin_password),
      full_name: parsed.data.admin_name,
      role: 'TENANT_ADMIN',
      department_id: null,
      workflow_level_id: wl2,
      active: true,
      created_at: nowIso,
      updated_at: nowIso,
    };
    store.insert('users', adminUser);

    recordAudit(
      req.authUser!,
      tenantId,
      'TENANT_CREATED',
      `Created tenant ${tenant.name} (${tenant.slug}) with initial admin ${adminUser.email}.`
    );

    res.status(201).json({ tenant, initial_admin: toPublicUser(adminUser) });
  });

  app.patch('/api/super/tenants/:id', requireAuth, requireRoles('SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(3).max(120).optional(),
      short_name: z.string().min(2).max(40).optional(),
      city: z.string().min(2).max(80).optional(),
      slug: z
        .string()
        .min(2)
        .max(40)
        .regex(/^[a-z0-9-]+$/)
        .optional(),
      status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
      return;
    }
    const existing = store.getTable('tenants').find((t) => t.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    if (
      parsed.data.slug &&
      parsed.data.slug !== existing.slug &&
      store.getTable('tenants').some((t) => t.slug === parsed.data.slug)
    ) {
      res.status(409).json({ error: 'Slug already taken by another tenant.' });
      return;
    }
    const updated = store.updateById('tenants', existing.id, {
      ...parsed.data,
      updated_at: new Date().toISOString(),
    });
    recordAudit(
      req.authUser!,
      existing.id,
      parsed.data.status && parsed.data.status !== existing.status
        ? `TENANT_${parsed.data.status}`
        : 'TENANT_UPDATED',
      `Updated tenant ${existing.slug}: ${JSON.stringify(parsed.data)}`
    );
    res.json({ tenant: updated });
  });

  app.get('/api/super/audit-logs', requireAuth, requireRoles('SUPER_ADMIN'), (_req, res) => {
    const logs = store
      .getTable('audit_logs')
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 100);
    res.json({ logs });
  });

  // --- TENANT-SCOPED ROUTES ---
  const tRouter = express.Router({ mergeParams: true });
  tRouter.use(requireAuth, resolveTenantMember);

  // Bootstrap tenant context (settings, departments, locations, workflow levels, staff lists)
  tRouter.get('/bootstrap', (req: AuthedRequest, res) => {
    const tenant = req.tenant!;
    const user = req.authUser!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    const departments = store.getTable('departments').filter((d) => d.tenant_id === tenant.id);
    const locations = store.getTable('locations').filter((l) => l.tenant_id === tenant.id);
    const workflow_levels = store
      .getTable('workflow_levels')
      .filter((w) => w.tenant_id === tenant.id)
      .sort((a, b) => a.order_index - b.order_index);
    const technicians = store
      .getTable('users')
      .filter((u) => u.tenant_id === tenant.id && u.role === 'TECHNICIAN' && u.active)
      .map(toPublicUser);
    const unread_notifications = store
      .getTable('notifications')
      .filter((n) => n.user_id === user.id && !n.read).length;

    res.json({
      tenant,
      settings,
      departments,
      locations,
      workflow_levels,
      technicians,
      unread_notifications,
      user: toPublicUser(user),
    });
  });

  // Dashboard stats
  tRouter.get('/dashboard', (req: AuthedRequest, res) => {
    const tenant = req.tenant!;
    const user = req.authUser!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    const allIncidents = store.getTable('incidents').filter((i) => i.tenant_id === tenant.id);
    const visible = allIncidents.filter((i) => canViewIncident(user, i, settings?.share_reports_within_tenant));
    const assignments = store.getTable('assignments').filter((a) => a.tenant_id === tenant.id);
    const nowMs = Date.now();

    const openStatuses = new Set(['SUBMITTED', 'OPEN', 'REOPENED', 'ON_HOLD']);
    const activeAssigned = new Set(['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'RESOLUTION_SUBMITTED']);

    const overdueReviewCount = visible.filter(
      (i) =>
        (i.status === 'SUBMITTED' || i.status === 'OPEN' || i.status === 'REOPENED') &&
        i.review_due_at &&
        new Date(i.review_due_at).getTime() <= nowMs
    ).length;

    const overdueRepairCount = visible.filter((i) => {
      if (!i.active_assignment_id) return false;
      const asg = assignments.find((a) => a.id === i.active_assignment_id);
      return (
        asg &&
        (asg.status === 'ASSIGNED' || asg.status === 'ACCEPTED' || asg.status === 'IN_PROGRESS') &&
        new Date(asg.repair_due_at).getTime() <= nowMs
      );
    }).length;

    // Repeat issues by block + category
    const repeatMap = new Map<string, number>();
    for (const i of visible) {
      const key = `${i.block} · ${i.category}`;
      repeatMap.set(key, (repeatMap.get(key) || 0) + 1);
    }
    const repeatIssues = Array.from(repeatMap.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([label, count]) => ({ label, count }));

    const byStatus: Record<string, number> = {};
    for (const i of visible) {
      byStatus[i.status] = (byStatus[i.status] || 0) + 1;
    }

    const recent = [...visible]
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 6);

    res.json({
      stats: {
        total: visible.length,
        open: visible.filter((i) => openStatuses.has(i.status)).length,
        assigned: visible.filter((i) => activeAssigned.has(i.status)).length,
        overdue: overdueReviewCount + overdueRepairCount,
        overdue_review: overdueReviewCount,
        overdue_repair: overdueRepairCount,
        awaiting_verification: visible.filter((i) => i.status === 'RESOLUTION_SUBMITTED').length,
        resolved: visible.filter((i) => i.status === 'RESOLVED' || i.status === 'CLOSED').length,
      },
      repeat_issues: repeatIssues,
      by_status: byStatus,
      recent_incidents: recent,
    });
  });

  // Live preview of hybrid AI/ML suggestion before submitting complaint
  tRouter.post('/suggestions/preview', async (req: AuthedRequest, res) => {
    const schema = z.object({
      title: z.string().min(1),
      description: z.string().default(''),
      block: z.string().default(''),
      floor: z.string().default(''),
      room_or_area: z.string().default(''),
      issue_photo_data_url: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide title text for suggestion preview.' });
      return;
    }
    const tenant = req.tenant!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    const departments = store.getTable('departments').filter((d) => d.tenant_id === tenant.id);
    const existingIncidents = store.getTable('incidents').filter((i) => i.tenant_id === tenant.id);

    const suggestion = await getHybridSuggestion({
      ...parsed.data,
      departments,
      categories: settings?.categories || ['General Maintenance'],
      existingIncidents,
    });
    // Hide duplicate candidate details from ordinary reporters if tenant does not share reports
    if (req.authUser!.role === 'REPORTER' && !settings?.share_reports_within_tenant) {
      suggestion.duplicate_candidates = [];
    }
    res.json({ suggestion });
  });

  // Server-side near-campus distance verification check
  tRouter.post('/location/check', (req: AuthedRequest, res) => {
    const schema = z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracy_meters: z.number().min(0).max(50000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      return;
    }
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === req.tenant!.id);
    if (!settings) {
      res.status(500).json({ error: 'Tenant settings missing.' });
      return;
    }
    const distance = haversineDistanceMeters(
      parsed.data.lat,
      parsed.data.lng,
      settings.campus_lat,
      settings.campus_lng
    );
    const accuracy = parsed.data.accuracy_meters ? Math.round(parsed.data.accuracy_meters) : null;
    let status: Incident['location_check_status'] = 'OUTSIDE_RADIUS';
    if (accuracy !== null && accuracy > settings.campus_radius_meters) {
      status = 'UNCERTAIN';
    } else if (distance <= settings.campus_radius_meters) {
      status = 'VERIFIED_NEAR_CAMPUS';
    }
    res.json({
      status,
      distance_meters: distance,
      accuracy_meters: accuracy,
      radius_meters: settings.campus_radius_meters,
      campus_name: settings.campus_name,
    });
  });

  // List incidents (filtered by tenant + role)
  tRouter.get('/incidents', (req: AuthedRequest, res) => {
    const tenant = req.tenant!;
    const user = req.authUser!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    const allUsers = store.getTable('users').filter((u) => u.tenant_id === tenant.id);
    const departments = store.getTable('departments').filter((d) => d.tenant_id === tenant.id);
    const levels = store.getTable('workflow_levels').filter((w) => w.tenant_id === tenant.id);
    const assignments = store.getTable('assignments').filter((a) => a.tenant_id === tenant.id);

    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const overdueOnly = req.query.overdue === 'true';
    const nowMs = Date.now();

    let rows = store
      .getTable('incidents')
      .filter((i) => i.tenant_id === tenant.id)
      .filter((i) => canViewIncident(user, i, settings?.share_reports_within_tenant));

    if (statusFilter) {
      const wanted = statusFilter.split(',');
      rows = rows.filter((i) => wanted.includes(i.status));
    }
    if (search) {
      rows = rows.filter(
        (i) =>
          i.reference_code.toLowerCase().includes(search) ||
          i.title.toLowerCase().includes(search) ||
          i.block.toLowerCase().includes(search) ||
          i.room_or_area.toLowerCase().includes(search) ||
          i.category.toLowerCase().includes(search)
      );
    }

    const enriched = rows
      .map((i) => {
        const reporter = allUsers.find((u) => u.id === i.reporter_id);
        const dept = departments.find((d) => d.id === i.department_id);
        const level = levels.find((l) => l.id === i.current_workflow_level_id);
        const asg = i.active_assignment_id
          ? assignments.find((a) => a.id === i.active_assignment_id)
          : undefined;
        const tech = asg ? allUsers.find((u) => u.id === asg.technician_id) : undefined;
        const reviewOverdue =
          (i.status === 'SUBMITTED' || i.status === 'OPEN' || i.status === 'REOPENED') &&
          Boolean(i.review_due_at && new Date(i.review_due_at).getTime() <= nowMs);
        const repairOverdue = Boolean(
          asg &&
            (asg.status === 'ASSIGNED' || asg.status === 'ACCEPTED' || asg.status === 'IN_PROGRESS') &&
            new Date(asg.repair_due_at).getTime() <= nowMs
        );
        return {
          ...i,
          reporter_name: reporter?.full_name || 'Unknown',
          department_name: dept?.name || 'Unassigned',
          current_level_name: level?.name || null,
          assigned_technician_name: tech?.full_name || null,
          repair_due_at: asg?.repair_due_at || null,
          is_review_overdue: reviewOverdue,
          is_repair_overdue: repairOverdue,
        };
      })
      .filter((i) => (!overdueOnly ? true : i.is_review_overdue || i.is_repair_overdue))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    res.json({ incidents: enriched });
  });

  // Create incident (Student/Faculty Reporter or staff)
  const createIncidentSchema = z.object({
    title: z.string().min(5, 'Title must be at least 5 characters.').max(140),
    description: z.string().min(10, 'Description must be at least 10 characters.').max(2000),
    campus: z.string().min(1),
    block: z.string().min(1, 'Block is required.'),
    floor: z.string().min(1, 'Floor is required.'),
    room_or_area: z.string().min(1, 'Room or area is required.'),
    location_id: z.string().nullable().optional(),
    category: z.string().optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
    department_id: z.string().optional(),
    location_check: z.object({
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
      accuracy_meters: z.number().min(0).max(50000).optional(),
      status: z.enum(['CHECKED', 'DENIED', 'UNAVAILABLE', 'UNCERTAIN']),
      fallback_reason: z.string().max(400).optional(),
    }),
    issue_photo_data_url: z.string().min(20, 'Live camera issue photo is required.'),
    issue_photo_source: z.enum(['LIVE_CAMERA', 'DEV_SIMULATION']).default('LIVE_CAMERA'),
    selfie_data_url: z.string().optional(),
    selfie_source: z.enum(['LIVE_CAMERA', 'DEV_SIMULATION']).default('LIVE_CAMERA'),
  });

  tRouter.post('/incidents', async (req: AuthedRequest, res) => {
    const parsed = createIncidentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid complaint data.' });
      return;
    }

    const tenant = req.tenant!;
    const user = req.authUser!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    if (!settings) {
      res.status(500).json({ error: 'Tenant settings missing.' });
      return;
    }

    if (settings.require_selfie && !parsed.data.selfie_data_url) {
      res.status(400).json({
        error: 'Live reporter selfie capture is required by this college policy.',
      });
      return;
    }

    // Validate images strictly on the server (type + magic bytes + size)
    let issueImg: { buffer: Buffer; mime: string };
    let selfieImg: { buffer: Buffer; mime: string } | null = null;
    try {
      issueImg = decodeAndValidateImage(parsed.data.issue_photo_data_url, 'Issue photo');
      if (parsed.data.selfie_data_url) {
        selfieImg = decodeAndValidateImage(parsed.data.selfie_data_url, 'Reporter selfie');
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid image upload.' });
      return;
    }

    // Compute near-campus check on server — never trust browser "verified" flag!
    let locStatus: Incident['location_check_status'] = 'UNAVAILABLE';
    let distanceMeters: number | null = null;
    let accuracyMeters: number | null = parsed.data.location_check.accuracy_meters
      ? Math.round(parsed.data.location_check.accuracy_meters)
      : null;
    let fallbackReason: string | null = parsed.data.location_check.fallback_reason?.trim() || null;

    if (
      parsed.data.location_check.lat !== undefined &&
      parsed.data.location_check.lng !== undefined
    ) {
      distanceMeters = haversineDistanceMeters(
        parsed.data.location_check.lat,
        parsed.data.location_check.lng,
        settings.campus_lat,
        settings.campus_lng
      );
      if (accuracyMeters !== null && accuracyMeters > settings.campus_radius_meters) {
        locStatus = 'UNCERTAIN';
      } else if (distanceMeters <= settings.campus_radius_meters) {
        locStatus = 'VERIFIED_NEAR_CAMPUS';
      } else {
        locStatus = 'OUTSIDE_RADIUS';
      }
    } else if (parsed.data.location_check.status === 'DENIED') {
      locStatus = settings.allow_location_fallback && fallbackReason ? 'FALLBACK_ACCEPTED' : 'DENIED';
    } else if (parsed.data.location_check.status === 'UNCERTAIN') {
      locStatus = settings.allow_location_fallback && fallbackReason ? 'FALLBACK_ACCEPTED' : 'UNCERTAIN';
    } else {
      locStatus =
        settings.allow_location_fallback && fallbackReason ? 'FALLBACK_ACCEPTED' : 'UNAVAILABLE';
    }

    if (
      (locStatus === 'OUTSIDE_RADIUS' ||
        locStatus === 'DENIED' ||
        locStatus === 'UNAVAILABLE' ||
        locStatus === 'UNCERTAIN') &&
      !settings.allow_location_fallback
    ) {
      res.status(400).json({
        error: `Near-campus location check (${locStatus}) could not be verified and fallback is disabled by this college.`,
      });
      return;
    }

    // Generate hybrid AI/ML/rule suggestions (Gemini text + issue photo -> ML Naive Bayes -> Rule-based)
    const departments = store.getTable('departments').filter((d) => d.tenant_id === tenant.id);
    const existingIncidents = store.getTable('incidents').filter((i) => i.tenant_id === tenant.id);
    const suggestion = await getHybridSuggestion({
      title: parsed.data.title,
      description: parsed.data.description,
      block: parsed.data.block,
      floor: parsed.data.floor,
      room_or_area: parsed.data.room_or_area,
      departments,
      categories: settings.categories,
      existingIncidents,
      issuePhotoDataUrl: parsed.data.issue_photo_data_url,
    });

    // Pick first active workflow level for this tenant (dynamic per college!)
    const firstLevel = store
      .getTable('workflow_levels')
      .filter((w) => w.tenant_id === tenant.id && w.active)
      .sort((a, b) => a.order_index - b.order_index)[0];

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const incId = newId('inc');
    const seq = existingIncidents.length + 1;
    const referenceCode = generateReferenceCode(tenant.slug, seq);

    const chosenDeptId =
      parsed.data.department_id && departments.some((d) => d.id === parsed.data.department_id)
        ? parsed.data.department_id
        : suggestion.suggested_department_id || departments[0]?.id || '';

    const incident: Incident = {
      id: incId,
      tenant_id: tenant.id,
      reference_code: referenceCode,
      title: parsed.data.title.trim(),
      description: parsed.data.description.trim(),
      reporter_id: user.id,
      department_id: chosenDeptId,
      category: parsed.data.category || suggestion.suggested_category,
      priority: (parsed.data.priority || suggestion.suggested_priority) as PriorityLevel,
      status: 'SUBMITTED',
      campus: parsed.data.campus.trim(),
      block: parsed.data.block.trim(),
      floor: parsed.data.floor.trim(),
      room_or_area: parsed.data.room_or_area.trim(),
      location_id: parsed.data.location_id || null,
      location_check_status: locStatus,
      location_distance_meters: distanceMeters,
      location_accuracy_meters: accuracyMeters,
      location_fallback_reason: fallbackReason,
      current_workflow_level_id: firstLevel?.id || null,
      review_due_at: firstLevel
        ? new Date(nowMs + firstLevel.review_timeout_minutes * 60_000).toISOString()
        : null,
      review_escalated_count: 0,
      final_authority_reached: false,
      active_assignment_id: null,
      duplicate_of_incident_id: null,
      rejection_reason: null,
      resolved_at: null,
      closed_at: null,
      reopen_count: 0,
      created_at: nowIso,
      updated_at: nowIso,
    };

    store.insert('incidents', incident);

    // Save attachments in protected storage (never raw base64 in DB)
    const extForMime = (m: string) => (m === 'image/png' ? 'png' : m === 'image/webp' ? 'webp' : 'jpg');
    const issueAttId = newId('att');
    const issueKey = `${tenant.id}/${incId}/${issueAttId}.${extForMime(issueImg.mime)}`;
    await storage.putObject(issueKey, issueImg.buffer, issueImg.mime);
    const issueAttachment: Attachment = {
      id: issueAttId,
      tenant_id: tenant.id,
      incident_id: incId,
      uploaded_by_id: user.id,
      kind: 'ISSUE_PHOTO',
      object_key: issueKey,
      mime_type: issueImg.mime,
      size_bytes: issueImg.buffer.length,
      capture_source:
        config.env === 'local-dev' ? parsed.data.issue_photo_source : 'LIVE_CAMERA',
      is_sensitive: false,
      created_at: nowIso,
    };
    store.insert('attachments', issueAttachment);

    if (selfieImg) {
      const selfieAttId = newId('att');
      const selfieKey = `${tenant.id}/${incId}/${selfieAttId}.${extForMime(selfieImg.mime)}`;
      await storage.putObject(selfieKey, selfieImg.buffer, selfieImg.mime);
      store.insert('attachments', {
        id: selfieAttId,
        tenant_id: tenant.id,
        incident_id: incId,
        uploaded_by_id: user.id,
        kind: 'REPORTER_SELFIE',
        object_key: selfieKey,
        mime_type: selfieImg.mime,
        size_bytes: selfieImg.buffer.length,
        capture_source:
          config.env === 'local-dev' ? parsed.data.selfie_source : 'LIVE_CAMERA',
        is_sensitive: true,
        created_at: nowIso,
      });
    }

    // Store AI/Rule assessment
    store.insert('ai_assessments', {
      id: newId('ai'),
      tenant_id: tenant.id,
      incident_id: incId,
      source: suggestion.source,
      suggested_category: suggestion.suggested_category,
      suggested_priority: suggestion.suggested_priority,
      suggested_department_id: suggestion.suggested_department_id,
      suggested_department_name: suggestion.suggested_department_name,
      confidence_label: suggestion.confidence_label,
      rationale: suggestion.rationale,
      duplicate_candidates: suggestion.duplicate_candidates,
      created_at: nowIso,
    });

    // Record initial audit event
    store.insert('incident_events', {
      id: newId('evt'),
      tenant_id: tenant.id,
      incident_id: incId,
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      event_type: 'INCIDENT_SUBMITTED',
      previous_state: null,
      new_state: 'SUBMITTED',
      reason: `Report submitted (location check: ${locStatus}${
        distanceMeters !== null ? `, ${distanceMeters}m from campus center` : ''
      }). Routed to ${firstLevel?.name || 'review queue'}.`,
      created_at: nowIso,
    });

    // Notify first review level members
    if (firstLevel) {
      const reviewers = store
        .getTable('users')
        .filter(
          (u) =>
            u.tenant_id === tenant.id &&
            u.active &&
            (u.workflow_level_id === firstLevel.id || firstLevel.notify_roles.includes(u.role))
        );
      for (const r of reviewers) {
        createNotificationOnce(store, {
          tenant_id: tenant.id,
          user_id: r.id,
          incident_id: incId,
          type: 'LEVEL_ASSIGNED',
          title: `New ${incident.priority} complaint: ${referenceCode}`,
          message: `${incident.title} (${incident.block}, ${incident.room_or_area}) routed to ${firstLevel.name}.`,
          idempotency_key: `submit:${incId}:${firstLevel.id}:${r.id}`,
        });
      }
    }

    res.status(201).json({ incident, suggestion });
  });

  // Get single incident detail
  tRouter.get('/incidents/:id', (req: AuthedRequest, res) => {
    const tenant = req.tenant!;
    const user = req.authUser!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    const incident = store
      .getTable('incidents')
      .find((i) => i.id === req.params.id && i.tenant_id === tenant.id);

    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    if (!canViewIncident(user, incident, settings?.share_reports_within_tenant)) {
      res.status(403).json({ error: 'You do not have permission to view this incident.' });
      return;
    }

    const users = store.getTable('users').filter((u) => u.tenant_id === tenant.id);
    const departments = store.getTable('departments').filter((d) => d.tenant_id === tenant.id);
    const levels = store
      .getTable('workflow_levels')
      .filter((w) => w.tenant_id === tenant.id)
      .sort((a, b) => a.order_index - b.order_index);

    const assignments = store
      .getTable('assignments')
      .filter((a) => a.incident_id === incident.id && a.tenant_id === tenant.id)
      .map((a) => ({
        ...a,
        technician_name: users.find((u) => u.id === a.technician_id)?.full_name || 'Unknown',
        assigned_by_name: users.find((u) => u.id === a.assigned_by_id)?.full_name || 'Unknown',
      }))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const events = store
      .getTable('incident_events')
      .filter((e) => e.incident_id === incident.id && e.tenant_id === tenant.id)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    const canSeeSelfie =
      incident.reporter_id === user.id ||
      user.role === 'SUPER_ADMIN' ||
      Boolean(settings?.selfie_accessible_roles.includes(user.role));

    const attachments = store
      .getTable('attachments')
      .filter((a) => a.incident_id === incident.id && a.tenant_id === tenant.id)
      .map((a) => ({
        ...a,
        accessible: a.kind !== 'REPORTER_SELFIE' || canSeeSelfie,
        object_key: undefined, // Do not leak internal object keys to browser
      }));

    const aiAssessment = store
      .getTable('ai_assessments')
      .find((a) => a.incident_id === incident.id && a.tenant_id === tenant.id);

    // Only authorized reviewers see duplicate candidates
    const safeAssessment = aiAssessment
      ? {
          ...aiAssessment,
          duplicate_candidates:
            user.role === 'REPORTER' ? [] : aiAssessment.duplicate_candidates,
        }
      : null;

    res.json({
      incident: {
        ...incident,
        reporter_name: users.find((u) => u.id === incident.reporter_id)?.full_name || 'Unknown',
        reporter_email:
          user.role === 'REPORTER' && incident.reporter_id !== user.id
            ? undefined
            : users.find((u) => u.id === incident.reporter_id)?.email,
        department_name: departments.find((d) => d.id === incident.department_id)?.name || 'Unassigned',
        current_level_name: levels.find((l) => l.id === incident.current_workflow_level_id)?.name || null,
      },
      assignments,
      events,
      attachments,
      ai_assessment: safeAssessment,
      workflow_levels: levels,
      can_view_selfie: canSeeSelfie,
    });
  });

  // Protected attachment retrieval with strict tenant & resource checks
  tRouter.get('/attachments/:id/content', async (req: AuthedRequest, res) => {
    const tenant = req.tenant!;
    const user = req.authUser!;
    const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
    const att = store
      .getTable('attachments')
      .find((a) => a.id === req.params.id && a.tenant_id === tenant.id);

    if (!att) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    const incident = store
      .getTable('incidents')
      .find((i) => i.id === att.incident_id && i.tenant_id === tenant.id);
    if (!incident || !canViewIncident(user, incident, settings?.share_reports_within_tenant)) {
      res.status(403).json({ error: 'Access denied to this attachment.' });
      return;
    }
    if (att.kind === 'REPORTER_SELFIE') {
      const allowed =
        incident.reporter_id === user.id ||
        user.role === 'SUPER_ADMIN' ||
        Boolean(settings?.selfie_accessible_roles.includes(user.role));
      if (!allowed) {
        res.status(403).json({
          error: 'Reporter selfie is restricted to authorized roles under tenant privacy policy.',
        });
        return;
      }
    }

    const file = await storage.getObject(att.object_key);
    if (!file.exists) {
      res.status(404).json({ error: 'Stored file object not found.' });
      return;
    }
    res.setHeader('Content-Type', att.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(file.data);
  });

  // Reviewer updates AI suggestion / classification (category, priority, department)
  tRouter.patch(
    '/incidents/:id/classify',
    requireRoles('LEVEL_OFFICER', 'DEPT_MANAGER', 'TENANT_ADMIN'),
    (req: AuthedRequest, res) => {
      const schema = z.object({
        category: z.string().min(1).optional(),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
        department_id: z.string().min(1).optional(),
        reason: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid classification update.' });
        return;
      }
      const incident = store
        .getTable('incidents')
        .find((i) => i.id === req.params.id && i.tenant_id === req.tenant!.id);
      if (!incident) {
        res.status(404).json({ error: 'Incident not found.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const updated = store.updateById('incidents', incident.id, {
        ...(parsed.data.category ? { category: parsed.data.category } : {}),
        ...(parsed.data.priority ? { priority: parsed.data.priority } : {}),
        ...(parsed.data.department_id ? { department_id: parsed.data.department_id } : {}),
        updated_at: nowIso,
      });
      store.insert('incident_events', {
        id: newId('evt'),
        tenant_id: req.tenant!.id,
        incident_id: incident.id,
        actor_id: req.authUser!.id,
        actor_name: req.authUser!.full_name,
        actor_role: req.authUser!.role,
        event_type: 'CLASSIFICATION_UPDATED',
        previous_state: `${incident.category} / ${incident.priority}`,
        new_state: `${updated?.category} / ${updated?.priority}`,
        reason: parsed.data.reason || 'Reviewer corrected classification suggestion.',
        created_at: nowIso,
      });
      res.json({ incident: updated });
    }
  );

  // Explicit state transition endpoint (enforces stateMachine.ts rules)
  tRouter.post('/incidents/:id/transition', (req: AuthedRequest, res) => {
    const schema = z.object({
      to_status: z.enum([
        'OPEN',
        'REJECTED',
        'DUPLICATE_LINKED',
        'ACCEPTED',
        'IN_PROGRESS',
        'ON_HOLD',
        'CLOSED',
        'REOPENED',
      ]),
      reason: z.string().max(500).optional(),
      duplicate_of_incident_id: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status transition request.' });
      return;
    }

    const tenant = req.tenant!;
    const user = req.authUser!;
    const incident = store
      .getTable('incidents')
      .find((i) => i.id === req.params.id && i.tenant_id === tenant.id);
    if (!incident) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }

    // Extra reporter check
    if (user.role === 'REPORTER' && incident.reporter_id !== user.id) {
      res.status(403).json({ error: 'You may only update your own submitted reports.' });
      return;
    }

    const check = canTransition(incident.status, parsed.data.to_status, user.role, parsed.data.reason);
    if (!check.allowed) {
      res.status(403).json({ error: check.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const patch: Partial<Incident> = {
      status: parsed.data.to_status,
      updated_at: nowIso,
    };

    if (parsed.data.to_status === 'REJECTED') {
      patch.rejection_reason = parsed.data.reason || null;
      patch.review_due_at = null;
    }
    if (parsed.data.to_status === 'DUPLICATE_LINKED') {
      if (!parsed.data.duplicate_of_incident_id) {
        res.status(400).json({ error: 'Select a target incident to link as duplicate.' });
        return;
      }
      const target = store
        .getTable('incidents')
        .find((i) => i.id === parsed.data.duplicate_of_incident_id && i.tenant_id === tenant.id);
      if (!target) {
        res.status(404).json({ error: 'Target duplicate incident not found in this tenant.' });
        return;
      }
      patch.duplicate_of_incident_id = target.id;
      patch.review_due_at = null;
    }
    if (parsed.data.to_status === 'CLOSED') {
      patch.closed_at = nowIso;
    }
    if (parsed.data.to_status === 'REOPENED') {
      patch.reopen_count = incident.reopen_count + 1;
      patch.closed_at = null;
      const firstLevel = store
        .getTable('workflow_levels')
        .filter((w) => w.tenant_id === tenant.id && w.active)
        .sort((a, b) => a.order_index - b.order_index)[0];
      if (firstLevel) {
        patch.current_workflow_level_id = firstLevel.id;
        patch.review_due_at = new Date(
          Date.now() + firstLevel.review_timeout_minutes * 60_000
        ).toISOString();
      }
    }

    // Keep active assignment in sync for technician transitions
    if (incident.active_assignment_id) {
      if (parsed.data.to_status === 'ACCEPTED') {
        store.updateById('assignments', incident.active_assignment_id, {
          status: 'ACCEPTED',
          accepted_at: nowIso,
          updated_at: nowIso,
        });
      } else if (parsed.data.to_status === 'IN_PROGRESS') {
        store.updateById('assignments', incident.active_assignment_id, {
          status: 'IN_PROGRESS',
          updated_at: nowIso,
        });
      } else if (parsed.data.to_status === 'ON_HOLD') {
        store.updateById('assignments', incident.active_assignment_id, {
          status: 'ON_HOLD',
          blocker_reason: parsed.data.reason || null,
          updated_at: nowIso,
        });
      }
    }

    const updated = store.updateById('incidents', incident.id, patch);
    store.insert('incident_events', {
      id: newId('evt'),
      tenant_id: tenant.id,
      incident_id: incident.id,
      actor_id: user.id,
      actor_name: user.full_name,
      actor_role: user.role,
      event_type: `STATUS_${parsed.data.to_status}`,
      previous_state: incident.status,
      new_state: parsed.data.to_status,
      reason: parsed.data.reason || null,
      created_at: nowIso,
    });

    res.json({ incident: updated });
  });

  // Assign or reassign technician
  tRouter.post(
    '/incidents/:id/assign',
    requireRoles('LEVEL_OFFICER', 'DEPT_MANAGER', 'TENANT_ADMIN'),
    (req: AuthedRequest, res) => {
      const schema = z.object({
        technician_id: z.string().min(1),
        repair_sla_hours: z.number().min(0.5).max(720).optional(),
        note: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select a valid technician and SLA hours.' });
        return;
      }
      const tenant = req.tenant!;
      const user = req.authUser!;
      const incident = store
        .getTable('incidents')
        .find((i) => i.id === req.params.id && i.tenant_id === tenant.id);
      if (!incident) {
        res.status(404).json({ error: 'Incident not found.' });
        return;
      }
      const tech = store
        .getTable('users')
        .find(
          (u) =>
            u.id === parsed.data.technician_id &&
            u.tenant_id === tenant.id &&
            u.role === 'TECHNICIAN' &&
            u.active
        );
      if (!tech) {
        res.status(404).json({ error: 'Technician not found in this college tenant.' });
        return;
      }

      const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
      const slaHours = parsed.data.repair_sla_hours || settings?.default_repair_sla_hours || 24;
      const nowIso = new Date().toISOString();

      // Mark prior active assignment as reassigned
      if (incident.active_assignment_id) {
        store.updateById('assignments', incident.active_assignment_id, {
          status: 'REASSIGNED',
          updated_at: nowIso,
        });
      }

      const asgId = newId('asg');
      const repairDueAt = new Date(Date.now() + slaHours * 3600_000).toISOString();
      const assignment = store.insert('assignments', {
        id: asgId,
        tenant_id: tenant.id,
        incident_id: incident.id,
        technician_id: tech.id,
        assigned_by_id: user.id,
        status: 'ASSIGNED',
        repair_due_at: repairDueAt,
        overdue_notified_at: null,
        blocker_reason: null,
        revised_eta: null,
        repair_notes: null,
        accepted_at: null,
        completed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      const updated = store.updateById('incidents', incident.id, {
        status: 'ASSIGNED',
        active_assignment_id: asgId,
        review_due_at: null, // Review timer stops; separate technician repair timer begins!
        updated_at: nowIso,
      });

      store.insert('incident_events', {
        id: newId('evt'),
        tenant_id: tenant.id,
        incident_id: incident.id,
        actor_id: user.id,
        actor_name: user.full_name,
        actor_role: user.role,
        event_type: 'TECHNICIAN_ASSIGNED',
        previous_state: incident.status,
        new_state: 'ASSIGNED',
        reason: `Assigned to ${tech.full_name} (repair SLA: ${slaHours}h). ${parsed.data.note || ''}`.trim(),
        created_at: nowIso,
      });

      createNotificationOnce(store, {
        tenant_id: tenant.id,
        user_id: tech.id,
        incident_id: incident.id,
        type: 'TECH_ASSIGNED',
        title: `Assigned work: ${incident.reference_code}`,
        message: `${incident.title} (${incident.block}, ${incident.room_or_area}). Due in ${slaHours}h.`,
        idempotency_key: `assign:${asgId}:${tech.id}`,
      });

      res.status(201).json({ incident: updated, assignment });
    }
  );

  // Technician records blocker / revised ETA
  tRouter.post('/incidents/:id/blocker', requireRoles('TECHNICIAN'), (req: AuthedRequest, res) => {
    const schema = z.object({
      blocker_reason: z.string().min(5).max(500),
      revised_eta: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a blocker reason (at least 5 characters).' });
      return;
    }
    const incident = store
      .getTable('incidents')
      .find((i) => i.id === req.params.id && i.tenant_id === req.tenant!.id);
    if (!incident || !incident.active_assignment_id) {
      res.status(404).json({ error: 'Active technician assignment not found.' });
      return;
    }
    const asg = store.getTable('assignments').find((a) => a.id === incident.active_assignment_id);
    if (!asg || asg.technician_id !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the assigned technician can update this work order.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const updatedAsg = store.updateById('assignments', asg.id, {
      blocker_reason: parsed.data.blocker_reason,
      revised_eta: parsed.data.revised_eta || asg.revised_eta,
      updated_at: nowIso,
    });
    store.insert('incident_events', {
      id: newId('evt'),
      tenant_id: req.tenant!.id,
      incident_id: incident.id,
      actor_id: req.authUser!.id,
      actor_name: req.authUser!.full_name,
      actor_role: req.authUser!.role,
      event_type: 'BLOCKER_RECORDED',
      previous_state: incident.status,
      new_state: incident.status,
      reason: `Blocker: ${parsed.data.blocker_reason}${
        parsed.data.revised_eta ? ` · Revised ETA: ${parsed.data.revised_eta}` : ''
      }`,
      created_at: nowIso,
    });
    res.json({ assignment: updatedAsg });
  });

  // Technician submits resolution + repair notes + live after-repair photo
  tRouter.post(
    '/incidents/:id/resolve',
    requireRoles('TECHNICIAN'),
    async (req: AuthedRequest, res) => {
      const schema = z.object({
        repair_notes: z.string().min(10, 'Provide detailed repair notes (min 10 characters).').max(2000),
        after_repair_photo_data_url: z.string().optional(),
        capture_source: z.enum(['LIVE_CAMERA', 'DEV_SIMULATION']).default('LIVE_CAMERA'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid resolution data.' });
        return;
      }
      const tenant = req.tenant!;
      const user = req.authUser!;
      const settings = store.getTable('tenant_settings').find((s) => s.tenant_id === tenant.id);
      const incident = store
        .getTable('incidents')
        .find((i) => i.id === req.params.id && i.tenant_id === tenant.id);
      if (!incident || !incident.active_assignment_id) {
        res.status(404).json({ error: 'Incident or active assignment not found.' });
        return;
      }
      const asg = store.getTable('assignments').find((a) => a.id === incident.active_assignment_id);
      if (!asg || asg.technician_id !== user.id) {
        res.status(403).json({ error: 'Only the assigned technician can submit resolution.' });
        return;
      }
      const check = canTransition(incident.status, 'RESOLUTION_SUBMITTED', user.role);
      if (!check.allowed) {
        res.status(403).json({ error: check.error });
        return;
      }
      if (settings?.require_after_repair_photo && !parsed.data.after_repair_photo_data_url) {
        res.status(400).json({ error: 'After-repair camera evidence photo is required by college policy.' });
        return;
      }

      const nowIso = new Date().toISOString();
      if (parsed.data.after_repair_photo_data_url) {
        try {
          const img = decodeAndValidateImage(
            parsed.data.after_repair_photo_data_url,
            'After-repair photo'
          );
          const attId = newId('att');
          const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
          const key = `${tenant.id}/${incident.id}/${attId}.${ext}`;
          await storage.putObject(key, img.buffer, img.mime);
          store.insert('attachments', {
            id: attId,
            tenant_id: tenant.id,
            incident_id: incident.id,
            uploaded_by_id: user.id,
            kind: 'AFTER_REPAIR',
            object_key: key,
            mime_type: img.mime,
            size_bytes: img.buffer.length,
            capture_source: config.env === 'local-dev' ? parsed.data.capture_source : 'LIVE_CAMERA',
            is_sensitive: false,
            created_at: nowIso,
          });
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid photo.' });
          return;
        }
      }

      store.updateById('assignments', asg.id, {
        status: 'COMPLETED',
        repair_notes: parsed.data.repair_notes,
        completed_at: nowIso,
        updated_at: nowIso,
      });

      const updated = store.updateById('incidents', incident.id, {
        status: 'RESOLUTION_SUBMITTED',
        updated_at: nowIso,
      });

      store.insert('incident_events', {
        id: newId('evt'),
        tenant_id: tenant.id,
        incident_id: incident.id,
        actor_id: user.id,
        actor_name: user.full_name,
        actor_role: user.role,
        event_type: 'RESOLUTION_SUBMITTED',
        previous_state: incident.status,
        new_state: 'RESOLUTION_SUBMITTED',
        reason: parsed.data.repair_notes,
        created_at: nowIso,
      });

      // Notify Department Managers / Verifiers
      const verifiers = store
        .getTable('users')
        .filter(
          (u) =>
            u.tenant_id === tenant.id &&
            u.active &&
            (u.role === 'DEPT_MANAGER' || u.role === 'TENANT_ADMIN')
        );
      for (const v of verifiers) {
        createNotificationOnce(store, {
          tenant_id: tenant.id,
          user_id: v.id,
          incident_id: incident.id,
          type: 'RESOLUTION_SUBMITTED',
          title: `Verify repair: ${incident.reference_code}`,
          message: `${user.full_name} submitted repair completion for "${incident.title}".`,
          idempotency_key: `res_sub:${incident.id}:${nowIso}:${v.id}`,
        });
      }

      res.json({ incident: updated });
    }
  );

  // Manager / Verifier approves or rejects submitted resolution
  tRouter.post(
    '/incidents/:id/verify',
    requireRoles('DEPT_MANAGER', 'TENANT_ADMIN'),
    (req: AuthedRequest, res) => {
      const schema = z.object({
        decision: z.enum(['APPROVE', 'REJECT']),
        reason: z.string().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid verification decision.' });
        return;
      }
      const tenant = req.tenant!;
      const user = req.authUser!;
      const incident = store
        .getTable('incidents')
        .find((i) => i.id === req.params.id && i.tenant_id === tenant.id);
      if (!incident) {
        res.status(404).json({ error: 'Incident not found.' });
        return;
      }
      if (incident.status !== 'RESOLUTION_SUBMITTED') {
        res.status(400).json({ error: 'Incident is not awaiting resolution verification.' });
        return;
      }
      const nowIso = new Date().toISOString();

      if (parsed.data.decision === 'APPROVE') {
        const updated = store.updateById('incidents', incident.id, {
          status: 'RESOLVED',
          resolved_at: nowIso,
          updated_at: nowIso,
        });
        store.insert('incident_events', {
          id: newId('evt'),
          tenant_id: tenant.id,
          incident_id: incident.id,
          actor_id: user.id,
          actor_name: user.full_name,
          actor_role: user.role,
          event_type: 'RESOLUTION_APPROVED',
          previous_state: 'RESOLUTION_SUBMITTED',
          new_state: 'RESOLVED',
          reason: parsed.data.reason || 'Repair verified and approved.',
          created_at: nowIso,
        });
        createNotificationOnce(store, {
          tenant_id: tenant.id,
          user_id: incident.reporter_id,
          incident_id: incident.id,
          type: 'RESOLUTION_APPROVED',
          title: `Issue resolved: ${incident.reference_code}`,
          message: `"${incident.title}" has been verified as resolved.`,
          idempotency_key: `res_ok:${incident.id}:${nowIso}`,
        });
        res.json({ incident: updated });
      } else {
        if (!parsed.data.reason || !parsed.data.reason.trim()) {
          res.status(400).json({ error: 'A rejection reason is required to return work to active state.' });
          return;
        }
        if (incident.active_assignment_id) {
          store.updateById('assignments', incident.active_assignment_id, {
            status: 'REJECTED_BY_VERIFIER',
            updated_at: nowIso,
          });
        }
        const updated = store.updateById('incidents', incident.id, {
          status: 'IN_PROGRESS',
          updated_at: nowIso,
        });
        store.insert('incident_events', {
          id: newId('evt'),
          tenant_id: tenant.id,
          incident_id: incident.id,
          actor_id: user.id,
          actor_name: user.full_name,
          actor_role: user.role,
          event_type: 'RESOLUTION_REJECTED',
          previous_state: 'RESOLUTION_SUBMITTED',
          new_state: 'IN_PROGRESS',
          reason: parsed.data.reason.trim(),
          created_at: nowIso,
        });
        res.json({ incident: updated });
      }
    }
  );

  // Manual trigger for idempotent escalation check (Tenant Admin / Manager / local dev testing)
  tRouter.post(
    '/escalation/run',
    requireRoles('TENANT_ADMIN', 'DEPT_MANAGER', 'SUPER_ADMIN'),
    (_req, res) => {
      const summary = runEscalationCheck(store);
      res.json({ summary });
    }
  );

  // Hybrid AI / ML model status & online retraining from real complaints
  tRouter.get(
    '/admin/ml/status',
    requireRoles('TENANT_ADMIN', 'DEPT_MANAGER', 'SUPER_ADMIN'),
    (_req, res) => {
      res.json({ ml: getClassifierStatus() });
    }
  );

  tRouter.post(
    '/admin/ml/retrain',
    requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'),
    (req: AuthedRequest, res) => {
      const allIncidents = store.getTable('incidents');
      const result = retrainClassifierFromIncidents(allIncidents);
      recordAudit(
        req.authUser!,
        req.tenant!.id,
        'ML_MODEL_RETRAINED',
        `Retrained Naive Bayes classifier v${result.version} (${result.total_samples} samples; ${result.live_incident_samples} live incidents).`
      );
      res.json({ retrain: result, status: getClassifierStatus() });
    }
  );

  // Notifications
  tRouter.get('/notifications', (req: AuthedRequest, res) => {
    const items = store
      .getTable('notifications')
      .filter((n) => n.user_id === req.authUser!.id && (!n.tenant_id || n.tenant_id === req.tenant!.id))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    res.json({ notifications: items });
  });

  tRouter.patch('/notifications/:id/read', (req: AuthedRequest, res) => {
    const item = store
      .getTable('notifications')
      .find((n) => n.id === req.params.id && n.user_id === req.authUser!.id);
    if (!item) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const updated = store.updateById('notifications', item.id, { read: true });
    res.json({ notification: updated });
  });

  // --- TENANT ADMIN CONFIGURATION ---
  tRouter.patch(
    '/admin/settings',
    requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'),
    (req: AuthedRequest, res) => {
      const schema = z.object({
        campus_name: z.string().min(2).max(120).optional(),
        campus_lat: z.number().min(-90).max(90).optional(),
        campus_lng: z.number().min(-180).max(180).optional(),
        campus_radius_meters: z.number().min(100).max(10000).optional(),
        allow_location_fallback: z.boolean().optional(),
        location_fallback_note: z.string().max(400).optional(),
        require_selfie: z.boolean().optional(),
        selfie_retention_days: z.number().min(1).max(365).optional(),
        require_after_repair_photo: z.boolean().optional(),
        share_reports_within_tenant: z.boolean().optional(),
        default_repair_sla_hours: z.number().min(1).max(720).optional(),
        final_authority_label: z.string().min(2).max(80).optional(),
        categories: z.array(z.string().min(2).max(50)).min(1).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
        return;
      }
      const existing = store
        .getTable('tenant_settings')
        .find((s) => s.tenant_id === req.tenant!.id);
      if (!existing) {
        res.status(404).json({ error: 'Tenant settings not found.' });
        return;
      }
      const updated = store.updateById('tenant_settings', existing.id, {
        ...parsed.data,
        updated_at: new Date().toISOString(),
      });
      res.json({ settings: updated });
    }
  );

  tRouter.get('/admin/users', requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const users = store
      .getTable('users')
      .filter((u) => u.tenant_id === req.tenant!.id)
      .map(toPublicUser);
    res.json({ users });
  });

  tRouter.post('/admin/users', requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const schema = z.object({
      full_name: z.string().min(2).max(100),
      email: z.string().email(),
      password: z.string().min(8),
      role: z.enum(TENANT_ROLES as [UserRole, ...UserRole[]]),
      department_id: z.string().nullable().optional(),
      workflow_level_id: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    if (store.getTable('users').some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const user = store.insert('users', {
      id: newId('u'),
      tenant_id: req.tenant!.id,
      email,
      password_hash: hashPassword(parsed.data.password),
      full_name: parsed.data.full_name,
      role: parsed.data.role,
      department_id: parsed.data.department_id || null,
      workflow_level_id: parsed.data.workflow_level_id || null,
      active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    res.status(201).json({ user: toPublicUser(user) });
  });

  tRouter.post('/admin/departments', requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      code: z.string().min(2).max(12),
      description: z.string().max(300).default(''),
      categories: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid department fields.' });
      return;
    }
    const dept = store.insert('departments', {
      id: newId('dept'),
      tenant_id: req.tenant!.id,
      name: parsed.data.name,
      code: parsed.data.code.toUpperCase(),
      description: parsed.data.description,
      categories: parsed.data.categories,
      active: true,
      created_at: new Date().toISOString(),
    });
    res.status(201).json({ department: dept });
  });

  tRouter.post('/admin/locations', requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const schema = z.object({
      campus: z.string().min(2).max(100),
      block: z.string().min(1).max(80),
      floor: z.string().min(1).max(40),
      room_or_area: z.string().min(1).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid location fields.' });
      return;
    }
    const location = store.insert('locations', {
      id: newId('loc'),
      tenant_id: req.tenant!.id,
      ...parsed.data,
      active: true,
      created_at: new Date().toISOString(),
    });
    res.status(201).json({ location });
  });

  tRouter.put('/admin/workflow-levels', requireRoles('TENANT_ADMIN', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const levelSchema = z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      assigned_role: z.enum(VALID_ROLES as [UserRole, ...UserRole[]]),
      assigned_group_label: z.string().min(2).max(80),
      review_timeout_minutes: z.number().min(5).max(60 * 24 * 14),
      notify_roles: z.array(z.enum(VALID_ROLES as [UserRole, ...UserRole[]])).min(1),
      can_assign_technician: z.boolean().default(true),
      active: z.boolean().default(true),
    });
    const schema = z.object({
      levels: z.array(levelSchema).min(1).max(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workflow levels.' });
      return;
    }
    const tenantId = req.tenant!.id;
    const nowIso = new Date().toISOString();
    const otherLevels = store.getTable('workflow_levels').filter((w) => w.tenant_id !== tenantId);

    const newLevels: WorkflowLevel[] = parsed.data.levels.map((l, idx) => ({
      id: l.id && l.id.startsWith('wl_') ? l.id : newId('wl'),
      tenant_id: tenantId,
      order_index: idx + 1,
      name: l.name,
      assigned_role: l.assigned_role,
      assigned_group_label: l.assigned_group_label,
      review_timeout_minutes: l.review_timeout_minutes,
      notify_roles: l.notify_roles,
      next_level_id: null,
      can_assign_technician: l.can_assign_technician,
      active: l.active,
      created_at: nowIso,
      updated_at: nowIso,
    }));

    // Chain next_level_id across active ordered levels
    for (let i = 0; i < newLevels.length; i++) {
      const nextActive = newLevels.slice(i + 1).find((w) => w.active);
      newLevels[i].next_level_id = nextActive ? nextActive.id : null;
    }

    store.replaceTable('workflow_levels', [...otherLevels, ...newLevels]);
    res.json({ workflow_levels: newLevels });
  });

  app.use('/api/t/:slug', tRouter);

  // Fallback error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api error]', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
