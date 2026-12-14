"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Moon, Sparkles, Sun, X } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { AvatarMenu } from "@/components/AvatarMenu";

const NAV_LINKS = [
  { href: "/dashboard", label: "Map" },
  { href: "/analytics", label: "Forecast" },
  { href: "/citizen", label: "Community" },
  { href: "/about", label: "About" },
];

export function PublicHeader() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("aether_theme");
    const attr = document.documentElement.getAttribute("data-theme");
    const resolved: "light" | "dark" =
      saved === "light" || saved === "dark"
        ? saved
        : attr === "light" || attr === "dark"
          ? attr
          : "dark";
    setTheme(resolved);
    document.documentElement.setAttribute("data-theme", resolved);
    document.documentElement.classList.toggle("dark", resolved === "dark");
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    localStorage.setItem("aether_theme", next);
    document.documentElement.setAttribute("data-theme", next);
    if (next === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-900/10 dark:border-white/[0.08] bg-[#F4F7FB]/75 dark:bg-[#050914]/65 backdrop-blur-xl">
      <div className="max-w-[1240px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="flex items-center gap-2.5 group hover:opacity-90 transition-opacity duration-200"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-full flex items-center justify-center border border-amber-500/40 bg-gradient-to-br from-amber-400/25 via-orange-500/20 to-sky-400/20 shadow-[0_0_16px_rgba(249,115,22,0.28)]"
          >
            <Sparkles className="w-4 h-4 text-amber-500 dark:text-amber-300" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-[16px] font-bold tracking-[0.12em] text-slate-900 dark:text-white">
              AETHER
            </span>
            <span className="text-[9px] font-medium uppercase tracking-[0.22em] text-slate-500 dark:text-[#9AA6B8]">
              Air Intelligence
            </span>
          </span>
        </Link>

        {/* Centered Frosted Glass Pill Navigation */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-1 p-1 rounded-full border border-slate-900/12 dark:border-white/14 bg-white/70 dark:bg-white/[0.06] backdrop-blur-xl shadow-[0_8px_24px_rgba(15,23,42,0.06)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.35)]"
        >
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && pathname?.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-4 py-1.5 rounded-full text-[14px] font-medium transition-all duration-200 ${
                  active
                    ? "bg-slate-900 text-white dark:bg-white/15 dark:text-white shadow-sm"
                    : "text-slate-600 dark:text-[#CBD5E1] hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/[0.06]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="p-2 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/75 dark:bg-white/[0.07] text-slate-700 dark:text-[#CBD5E1] hover:text-slate-950 dark:hover:text-white backdrop-blur-md transition-colors duration-200 cursor-pointer"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {user ? (
            <div className="hidden sm:block">
              <AvatarMenu />
            </div>
          ) : (
            <Link
              href="/login"
              className="hidden sm:inline-flex items-center px-4 py-1.5 rounded-full border border-slate-900/15 dark:border-white/18 bg-white/80 dark:bg-white/[0.08] text-[14px] font-medium text-slate-900 dark:text-white hover:bg-white dark:hover:bg-white/15 backdrop-blur-md transition-colors duration-200"
            >
              Sign in
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/75 dark:bg-white/[0.07] text-slate-700 dark:text-white transition-colors duration-200 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-900/10 dark:border-white/10 bg-[#F4F7FB]/95 dark:bg-[#050914]/95 backdrop-blur-xl px-4 py-4 space-y-2">
          <nav aria-label="Mobile" className="flex flex-col space-y-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 rounded-xl text-[16px] font-medium text-slate-700 dark:text-[#CBD5E1] hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/5 transition-colors duration-200"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-1">
            {user ? (
              <>
                <Link
                  href="/citizen?mine=1"
                  onClick={() => setMobileOpen(false)}
                  className="block px-3 py-2.5 rounded-xl text-[15px] font-medium text-slate-900 dark:text-white hover:bg-slate-900/5 dark:hover:bg-white/5"
                >
                  My reports
                </Link>
                {(user.role === "commissioner" || user.role === "field_officer") && (
                  <Link
                    href="/operations"
                    onClick={() => setMobileOpen(false)}
                    className="block px-3 py-2.5 rounded-xl text-[15px] font-medium text-slate-900 dark:text-white hover:bg-slate-900/5 dark:hover:bg-white/5"
                  >
                    Workspace
                  </Link>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await logout();
                    } finally {
                      setMobileOpen(false);
                    }
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-[15px] font-medium text-rose-600 dark:text-rose-400 hover:bg-slate-900/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  Sign out ({user.name})
                </button>
              </>
            ) : (
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2.5 rounded-xl text-[15px] font-medium text-slate-900 dark:text-white hover:bg-slate-900/5 dark:hover:bg-white/5"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
