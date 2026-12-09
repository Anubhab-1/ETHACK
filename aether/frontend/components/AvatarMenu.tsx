"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, FileText, LogOut, Settings, Shield, ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AvatarMenu({ compact = false }: { compact?: boolean }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!user) return null;

  const isOfficial =
    user.role === "commissioner" ||
    user.role === "admin" ||
    user.role === "field_officer" ||
    user.role === "technician" ||
    user.role === "ward_official";
  const isAdminOrComm = user.role === "commissioner" || user.role === "admin";
  const initials = getInitials(user.name || user.email || "U");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        className="inline-flex items-center gap-2 px-2 py-1 rounded-full border border-border-subtle bg-surface-elevated hover:border-border-hover text-xs font-medium text-text-primary transition-colors cursor-pointer"
      >
        <span className="w-6 h-6 rounded-full bg-accent-solid text-on-accent flex items-center justify-center text-[11px] font-bold">
          {initials}
        </span>
        {!compact && <span className="hidden lg:inline max-w-[110px] truncate">{user.name}</span>}
        <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-52 rounded-xl border border-border-subtle bg-surface-2 shadow-xl py-1.5 z-[1200]"
        >
          <div className="px-3 py-2 border-b border-border-subtle">
            <p className="text-xs font-semibold text-text-primary truncate">{user.name}</p>
            <p className="text-[11px] text-text-muted truncate">{user.email}</p>
          </div>

          <Link
            href="/citizen?mine=1"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-elevated"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>My reports</span>
          </Link>

          <Link
            href="/account"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-elevated"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Account & Preferences</span>
          </Link>

          {isAdminOrComm && (
            <Link
              href="/admin"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-elevated"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Admin & Observability</span>
            </Link>
          )}

          {isOfficial && (
            <Link
              href="/operations"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-elevated"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Workspace</span>
            </Link>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              try {
                await logout();
                setOpen(false);
              } catch (err) {
                console.error("Logout failed:", err);
              }
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-surface-elevated cursor-pointer text-left"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
