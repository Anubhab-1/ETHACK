"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { authApi, AuthUser } from "@/lib/api";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string, mfaCode?: string, recoveryCode?: string) => Promise<AuthUser>;
  signup: (name: string, email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  login: async () => {
    throw new Error("AuthProvider not mounted");
  },
  signup: async () => {
    throw new Error("AuthProvider not mounted");
  },
  logout: async () => {},
  refreshUser: async () => null,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const res = await authApi.session();
      setUser(res.authenticated ? res.user : null);
      return res.authenticated ? res.user : null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<AuthUser | null>).detail;
      if (detail !== undefined) {
        setUser(detail);
        setLoading(false);
      } else {
        void refreshUser();
      }
    };
    window.addEventListener("aether:auth-changed", onChanged);
    return () => window.removeEventListener("aether:auth-changed", onChanged);
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string, mfaCode?: string, recoveryCode?: string) => {
    const loggedIn = await authApi.login(email, password, mfaCode, recoveryCode);
    setUser(loggedIn);
    return loggedIn;
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    const created = await authApi.signup(name, email, password);
    setUser(created);
    return created;
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, signup, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
