import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  Shield,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { roleLabel } from '../lib/format';
import { Tenant } from '../types/domain';
import { FeatureLabel } from './FeatureLabel';

interface AppLayoutProps {
  tenant?: Tenant | null;
  tenantSlug?: string;
  unreadCount?: number;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  tenant,
  tenantSlug,
  unreadCount = 0,
  children,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate(tenantSlug ? `/t/${tenantSlug}/login` : '/');
  };

  const isSuper = user?.role === 'SUPER_ADMIN';
  const navItems: Array<{ to: string; label: string; icon: React.ReactNode; badge?: number }> = [];

  if (tenantSlug) {
    navItems.push({
      to: `/t/${tenantSlug}`,
      label: 'Dashboard',
      icon: <LayoutDashboard className="h-4 w-4" />,
    });
    if (user?.role === 'REPORTER' || user?.role === 'TENANT_ADMIN') {
      navItems.push({
        to: `/t/${tenantSlug}/new`,
        label: 'New Complaint',
        icon: <PlusCircle className="h-4 w-4" />,
      });
    }
    const queueLabel =
      user?.role === 'REPORTER'
        ? 'My Reports'
        : user?.role === 'TECHNICIAN'
        ? 'My Work Queue'
        : user?.role === 'LEVEL_OFFICER'
        ? 'Review Queue'
        : 'All Incidents';

    navItems.push({
      to: `/t/${tenantSlug}/incidents`,
      label: queueLabel,
      icon: user?.role === 'TECHNICIAN' ? <Wrench className="h-4 w-4" /> : <ClipboardList className="h-4 w-4" />,
    });
    navItems.push({
      to: `/t/${tenantSlug}/notifications`,
      label: 'Notifications',
      icon: <Bell className="h-4 w-4" />,
      badge: unreadCount,
    });
    if (user?.role === 'TENANT_ADMIN' || isSuper) {
      navItems.push({
        to: `/t/${tenantSlug}/admin`,
        label: 'College Settings',
        icon: <Settings className="h-4 w-4" />,
      });
    }
  }

  if (isSuper) {
    navItems.push({
      to: '/super',
      label: 'SaaS Tenants',
      icon: <Shield className="h-4 w-4" />,
    });
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm">
          <Building2 className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <Link to="/" className="block truncate text-sm font-bold text-slate-900">
            CampusFix AI
          </Link>
          <p className="truncate text-xs text-slate-500">
            {tenant ? tenant.short_name : 'Platform Console'}
          </p>
        </div>
      </div>

      {tenantSlug && (
        <div className="border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-[11px] text-slate-600">
          <div className="flex items-center justify-between">
            <span className="font-mono font-medium text-slate-700">/t/{tenantSlug}</span>
            <FeatureLabel kind="LOCAL_MOCK" label="Local Dev" />
          </div>
        </div>
      )}

      <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === `/t/${tenantSlug}`}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                isActive
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              {item.icon}
              {item.label}
            </span>
            {item.badge ? (
              <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-slate-200 p-4">
        <div className="mb-3 min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{user?.full_name}</p>
          <p className="truncate text-xs text-slate-500">{user ? roleLabel(user.role) : ''}</p>
          <p className="truncate text-[11px] text-slate-400">{user?.email}</p>
        </div>
        <div className="flex flex-col gap-2">
          <button type="button" onClick={handleLogout} className="btn-secondary w-full text-xs">
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate text-sm font-semibold text-slate-900">
            {tenant?.short_name || 'CampusFix AI'}
          </span>
          <span className="w-9" />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
};
