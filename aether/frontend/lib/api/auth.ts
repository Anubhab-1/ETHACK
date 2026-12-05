import { API_BASE } from "./client";
import type { AuthUser } from "./types";

export const authApi = {
  login: async (email: string, password: string) => {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "Invalid credentials");
    }
    const data = (await res.json()) as {
      access_token: string;
      token_type: string;
      role: string;
      name: string;
      expires_in: number;
    };
    if (typeof window !== "undefined") {
      localStorage.setItem("aether_auth_token", data.access_token);
      localStorage.setItem(
        "aether_auth_user",
        JSON.stringify({ email, role: data.role, name: data.name })
      );
      window.dispatchEvent(new Event("aether:auth-changed"));
    }
    return data;
  },

  register: async (name: string, email: string, password: string) => {
    const res = await fetch(`${API_BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "Registration failed");
    }
    const data = (await res.json()) as {
      access_token: string;
      token_type: string;
      role: string;
      name: string;
      expires_in: number;
    };
    if (typeof window !== "undefined") {
      localStorage.setItem("aether_auth_token", data.access_token);
      localStorage.setItem(
        "aether_auth_user",
        JSON.stringify({ email, role: data.role, name: data.name })
      );
      window.dispatchEvent(new Event("aether:auth-changed"));
    }
    return data;
  },
};

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("aether_auth_user");
    const token = localStorage.getItem("aether_auth_token");
    if (!raw || !token) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function logoutUser() {
  if (typeof window === "undefined") return;
  const token = localStorage.getItem("aether_auth_token");
  if (token) {
    fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }
  localStorage.removeItem("aether_auth_token");
  localStorage.removeItem("aether_auth_user");
  window.dispatchEvent(new Event("aether:auth-changed"));
}
