import { API_BASE, apiFetch, getCsrfToken } from "./client";
import type { AuthUser, UserSessionItem } from "./types";

interface AuthResponse {
  role: string;
  name: string;
  email: string;
  expires_in: number;
}

let _cachedUser: AuthUser | null = null;

function notifyAuth(user: AuthUser | null) {
  _cachedUser = user;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("aether:auth-changed", { detail: user }));
  }
}

export const authApi = {
  login: async (
    email: string,
    password: string,
    mfaCode?: string,
    recoveryCode?: string
  ): Promise<AuthUser> => {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        ...(mfaCode ? { mfa_code: mfaCode } : {}),
        ...(recoveryCode ? { recovery_code: recoveryCode } : {}),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const error = new Error(err.detail || "Invalid email or password") as Error & {
        mfaRequired?: boolean;
        status?: number;
      };
      error.status = res.status;
      if (res.status === 403 && String(err.detail || "").toLowerCase().includes("mfa")) {
        error.mfaRequired = true;
      }
      throw error;
    }
    const data = (await res.json()) as AuthResponse;
    const me = await authApi.me().catch(() => ({
      email: data.email,
      role: data.role,
      name: data.name,
    }));
    const user: AuthUser = me || { email: data.email, role: data.role, name: data.name };
    notifyAuth(user);
    return user;
  },

  signup: async (name: string, email: string, password: string): Promise<AuthUser> => {
    const res = await fetch(`${API_BASE}/api/auth/signup`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "Sign up failed");
    }
    const data = (await res.json()) as AuthResponse;
    const me = await authApi.me().catch(() => ({
      email: data.email,
      role: data.role,
      name: data.name,
    }));
    const user: AuthUser = me || { email: data.email, role: data.role, name: data.name };
    notifyAuth(user);
    return user;
  },

  session: async (): Promise<{ authenticated: boolean; user: AuthUser | null }> => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/session`, {
        method: "GET",
        credentials: "include",
      });
      if (!res.ok) {
        notifyAuth(null);
        return { authenticated: false, user: null };
      }
      const data = (await res.json()) as { authenticated: boolean; user: AuthUser | null };
      if (!data.authenticated && getCsrfToken()) {
        const csrf = getCsrfToken();
        const refRes = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: csrf ? { "X-CSRF-Token": csrf } : {},
        });
        if (refRes.ok) {
          const retry = await fetch(`${API_BASE}/api/auth/session`, {
            method: "GET",
            credentials: "include",
          });
          if (retry.ok) {
            const retryData = (await retry.json()) as { authenticated: boolean; user: AuthUser | null };
            notifyAuth(retryData.authenticated ? retryData.user : null);
            return retryData;
          }
        }
      }
      notifyAuth(data.authenticated ? data.user : null);
      return data;
    } catch {
      notifyAuth(null);
      return { authenticated: false, user: null };
    }
  },

  me: async (): Promise<AuthUser | null> => {
    let res = await fetch(`${API_BASE}/api/auth/me`, {
      method: "GET",
      credentials: "include",
    });
    if (res.status === 401) {
      const csrf = getCsrfToken();
      const refRes = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: csrf ? { "X-CSRF-Token": csrf } : {},
      });
      if (refRes.ok) {
        res = await fetch(`${API_BASE}/api/auth/me`, {
          method: "GET",
          credentials: "include",
        });
      }
    }
    if (!res.ok) {
      notifyAuth(null);
      return null;
    }
    const user = (await res.json()) as AuthUser;
    notifyAuth(user);
    return user;
  },

  logout: async (): Promise<void> => {
    const csrf = getCsrfToken();
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: csrf ? { "X-CSRF-Token": csrf } : {},
    }).catch(() => {});
    notifyAuth(null);
  },

  requestVerification: (channel: "email" | "phone", phoneNumber?: string) =>
    apiFetch<{ status: string; channel: string; delivered?: boolean; expires_in_seconds: number }>(
      "/api/auth/verify/request",
      {
        method: "POST",
        body: JSON.stringify({ channel, ...(phoneNumber ? { phone_number: phoneNumber } : {}) }),
      }
    ),

  confirmVerification: (token: string) =>
    apiFetch<{ status: string; purpose: string }>("/api/auth/verify/confirm", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  requestPasswordReset: (email: string) =>
    apiFetch<{ status: string; expires_in_seconds: number }>("/api/auth/password-reset/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  confirmPasswordReset: (token: string, newPassword: string) =>
    apiFetch<{ status: string }>("/api/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify({ token, new_password: newPassword }),
    }),

  enrollMfa: () =>
    apiFetch<{ status: string; secret: string; otpauth_uri: string; recovery_codes: string[] }>(
      "/api/auth/mfa/enroll",
      { method: "POST" }
    ),

  confirmMfa: (code: string) =>
    apiFetch<{ status: string; mfa_enabled: boolean }>("/api/auth/mfa/confirm", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),

  disableMfa: (currentPassword: string, code: string) =>
    apiFetch<{ status: string; mfa_enabled: boolean }>("/api/auth/mfa/disable", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, code }),
    }),

  recoverAccount: (email: string, recoveryCode: string, newPassword: string) =>
    apiFetch<{ status: string }>("/api/auth/recover", {
      method: "POST",
      body: JSON.stringify({ email, recovery_code: recoveryCode, new_password: newPassword }),
    }),

  listSessions: () =>
    apiFetch<{ sessions: UserSessionItem[] }>("/api/auth/sessions"),

  revokeSession: (sessionId: number) =>
    apiFetch<{ status: string; session_id: number }>(`/api/auth/sessions/${sessionId}`, {
      method: "DELETE",
    }),

  revokeAllSessions: () =>
    apiFetch<{ status: string }>("/api/auth/sessions/revoke-all", {
      method: "POST",
    }),

  getMemberships: () =>
    apiFetch<{ role: string; memberships: any[] }>("/api/auth/memberships"),

  assignMembership: (payload: {
    user_email: string;
    role: string;
    ward_id?: number | null;
    organization_slug?: string | null;
    organization_name?: string | null;
    city?: string;
  }) =>
    apiFetch<{ status: string; user_email: string; role: string }>("/api/auth/admin/memberships", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    const csrf = getCsrfToken();
    const res = await fetch(`${API_BASE}/api/auth/change-password`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "Unable to change password");
    }
  },
};

export function getStoredUser(): AuthUser | null {
  return _cachedUser;
}

export function logoutUser() {
  void authApi.logout();
}
