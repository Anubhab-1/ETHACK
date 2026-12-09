"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, Moon, Sun, X } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { AvatarMenu } from "@/components/AvatarMenu";

const NAV_LINKS = [
  { href: "/dashboard", label: "Map" },
  { href: "/analytics", label: "Forecast" },
  { href: "/citizen", label: "Community" },
  { href: "/about", label: "About" },
];

export function PublicHeader() {
  const { user, logout } = useAuth();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") {
      setTheme(attr);
    } else {
      const saved = localStorage.getItem("aether_theme");
      if (saved === "dark" || saved === "light") {
        setTheme(saved);
      } else {
        setTheme(window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      }
    }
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
    <header className="sticky top-0 z-40 border-b border-slate-900/10 dark:border-white/10 bg-[#F4F7FB]/80 dark:bg-[#070B14]/75 backdrop-blur-md">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="text-[18px] font-bold tracking-tight text-slate-900 dark:text-white hover:opacity-80 transition-opacity duration-200"
        >
          AETHER
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-8">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-[15px] font-medium text-slate-600 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="p-2 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/70 dark:bg-white/[0.06] text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200 cursor-pointer"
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
              className="hidden sm:inline-flex items-center px-4 py-1.5 rounded-full border border-slate-900/15 dark:border-white/15 bg-white/75 dark:bg-white/[0.06] text-[14px] font-medium text-slate-900 dark:text-white hover:bg-white dark:hover:bg-white/10 transition-colors duration-200"
            >
              Sign in
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/70 dark:bg-white/[0.06] text-slate-700 dark:text-white transition-colors duration-200 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-900/10 dark:border-white/10 bg-[#F4F7FB] dark:bg-[#070B14] px-4 py-4 space-y-2">
          <nav aria-label="Mobile" className="flex flex-col space-y-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 rounded-xl text-[16px] font-medium text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/5 transition-colors duration-200"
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
