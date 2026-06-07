'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient, AppMode } from '@/lib/api/client';
import { toast } from 'sonner';

export type AuthView = 'login' | 'register' | 'otp' | 'forgot-password' | 'reset-password';

interface AuthContextType {
  user: any | null;
  isLoggedIn: boolean;
  isLoading: boolean;
  isModalOpen: boolean;
  modalView: AuthView;
  appMode: AppMode;
  setAppMode: (mode: AppMode) => void;
  openModal: (view?: AuthView) => void;
  closeModal: () => void;
  setModalView: (view: AuthView) => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const DEFAULT_APP_MODE: AppMode =
  process.env.NEXT_PUBLIC_APP_MODE === 'ailogy' ? 'ailogy' : 'veritas';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalView, setModalView] = useState<AuthView>('login');
  const [appMode, setAppModeState] = useState<AppMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('appMode') as AppMode;
      if (saved) {
        // Initialize client mode immediately
        apiClient.setMode(saved);
        return saved;
      }
      localStorage.setItem('appMode', DEFAULT_APP_MODE);
    }
    apiClient.setMode(DEFAULT_APP_MODE);
    return DEFAULT_APP_MODE;
  });

  // Keep client mode in sync if state changes (failsafe)
  useEffect(() => {
    apiClient.setMode(appMode);
  }, [appMode]);

  const setAppMode = useCallback((mode: AppMode) => {
    const currentMode = typeof window !== 'undefined'
      ? (localStorage.getItem('appMode') as AppMode | null)
      : appMode;
    if (currentMode === mode) return;

    const isOnLoginPage = typeof window !== 'undefined' && window.location.pathname === '/login';
    setIsLoading(!isOnLoginPage);
    setUser(null);
    setAppModeState(mode);
    localStorage.setItem('appMode', mode);
    localStorage.removeItem('accessToken');
    apiClient.setMode(mode);
    toast.info(`Switched to ${mode === 'ailogy' ? 'AILOGY' : 'Veritas'}. Please sign in again.`);
    if (!isOnLoginPage) {
      window.location.href = '/login';
    }
  }, [appMode]);

  const refreshUser = useCallback(async () => {
    // BYPASS FOR TESTING: Always provide a mock user if requested
    const BYPASS_AUTH = false; // Set to false to re-enable real login

    try {
      setIsLoading(true);
      let token = localStorage.getItem('accessToken');

      // 1. Check for real token first
      if (token) {
        const profile = await apiClient.getProfile().catch((err) => {
          console.warn("[AuthContext] Profile fetch failed; treating user as signed out:", err);
          return null;
        });

        if (profile) {
          if (profile.username || profile.id) {
            setUser(profile);
          } else if (profile.data?.user) {
            setUser(profile.data.user);
          } else if (profile.user) {
            setUser(profile.user);
          }
          setIsLoading(false);
          return;
        }
      }

      // 2. Optional local-only bypass. Keep disabled for AILOGY so the
      // production backend account/token flow is always exercised.
      if (BYPASS_AUTH) {
        console.log("[AuthContext] AUTH BYPASS ACTIVE: Providing mock tester account.");
        setUser({
          id: 'debug-tester-id',
          username: appMode === 'ailogy' ? 'AILOGY UI Tester' : 'Veritas Tester',
          email: 'tester@ailogy.dev',
          role: 'admin',
          avatar_url: 'https://github.com/shadcn.png'
        });
        setIsLoading(false);
        return;
      }

      // Default behavior (if no bypass)
      setUser(null);
    } catch (error) {
      console.error("[AuthContext] refreshUser critical error:", error);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, [appMode]);

  const openModal = useCallback((view: AuthView = 'login') => {
    setModalView(view);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiClient.logout();
      setUser(null);
      localStorage.removeItem('accessToken');
      toast.success('Logged out successfully');
      window.location.href = '/';
    } catch (error) {
      toast.error('Failed to logout');
    }
  }, []);

  useEffect(() => {
    const handleForceLogout = () => {
      console.warn("[AuthContext] Force logout event received.");
      setUser(null);
      localStorage.removeItem('accessToken');
      if (user) {
        toast.error('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.');
      }
    };

    window.addEventListener('auth:force-logout', handleForceLogout);
    return () => window.removeEventListener('auth:force-logout', handleForceLogout);
  }, [user]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoggedIn: !!user,
        isLoading,
        isModalOpen,
        modalView,
        appMode,
        setAppMode,
        openModal,
        closeModal,
        setModalView,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
