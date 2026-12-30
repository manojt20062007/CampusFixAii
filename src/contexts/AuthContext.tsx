import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../lib/api';
import { Tenant, User } from '../types/domain';

interface AuthContextValue {
  user: User | null;
  tenant: Tenant | null;
  loading: boolean;
  login: (params: { email: string; password: string; tenantSlug?: string }) => Promise<{
    user: User;
    tenant: Tenant | null;
  }>;
  logout: () => void;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setTenant(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest<{ user: User; tenant: Tenant | null }>('/api/auth/me');
      setUser(data.user);
      setTenant(data.tenant);
    } catch {
      setStoredToken(null);
      setUser(null);
      setTenant(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (params: { email: string; password: string; tenantSlug?: string }) => {
      const data = await apiRequest<{
        token: string;
        user: User;
        tenant: Tenant | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      setStoredToken(data.token);
      setUser(data.user);
      setTenant(data.tenant);
      return { user: data.user, tenant: data.tenant };
    },
    []
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setTenant(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, tenant, loading, login, logout, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
