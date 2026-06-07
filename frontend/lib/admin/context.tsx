'use client';

import React, { createContext, useCallback, useState } from 'react';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'moderator';
}

interface AdminContextType {
  user: AdminUser | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  loading: boolean;
}

const defaultAdminValue: AdminContextType = {
  user: null,
  isAuthenticated: false,
  login: async () => {},
  logout: () => {},
  loading: false,
};

const AdminContext = createContext<AdminContextType>(defaultAdminValue);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(false);

  const login = useCallback(async (email: string, password: string) => {
    setLoading(true);
    try {
      // Mock login - replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 800));
      
      if (email === 'admin@veritas.com' && password === 'admin123') {
        const mockUser: AdminUser = {
          id: '1',
          name: 'Admin',
          email: 'admin@veritas.com',
          role: 'admin',
        };
        setUser(mockUser);
        localStorage.setItem('admin-user', JSON.stringify(mockUser));
      } else {
        throw new Error('Invalid credentials');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    setUser(null);
    localStorage.removeItem('admin-user');
  }, []);

  // Load user on mount
  React.useEffect(() => {
    const stored = localStorage.getItem('admin-user');
    if (stored) {
      try {
        setUser(JSON.parse(stored));
      } catch {
        localStorage.removeItem('admin-user');
      }
    }
  }, []);

  return (
    <AdminContext.Provider value={{ user, isAuthenticated: !!user, login, logout, loading }}>
      {children}
    </AdminContext.Provider>
  );
}

export function useAdmin() {
  const context = React.useContext(AdminContext);
  return context;
}
