"use client";
/**
 * AETHER — AppShell
 * Persistent collapsible sidebar + topbar wrapper for all inner pages.
 * Replaces the one-off navigation each page currently builds independently.
 */

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api, isUsingMockData, logoutUser, AuthUser } from "@/lib/api";
import { useAether, SUPPORTED_CITIES } from "@/lib/AetherContext";
import { AuthModal } from "@/components/AuthModal";
import { PageTransition } from "@/components/MotionPrimitives";
import {
  LayoutDashboard,
  Shield,
  BarChart2,
  Users,
  ChevronLeft,
  ChevronRight,
  Wifi,
  WifiOff,
  Menu,
  X,
  Hexagon,
  Home,
  LogIn,
  LogOut,
  ShieldCheck,
  Sun,
  Moon,
} from "lucide-react";

const NAV_SECTIONS: Array<{
  label: string;
  items: Array<{ href: string; icon: typeof Home; label: string; shortLabel: string; badge?: string | null }>;
}> = [
  {
    label: "Workspaces",
    items: [
      { href: "/", icon: Home, label: "Overview", shortLabel: "Home" },
      { href: "/dashboard", icon: LayoutDashboard, label: "Live Air Map", shortLabel: "Map", badge: "LIVE" },
      { href: "/operations", icon: Shield, label: "Operations", shortLabel: "Ops" },
      { href: "/analytics", icon: BarChart2, label: "Analytics", shortLabel: "Analytics" },
      { href: "/citizen", icon: Users, label: "Citizen Hub", shortLabel: "Citizen" },
    ],
  },
];

const BADGE_COLORS: Record<string, string> = {
  LIVE: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  AI: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  NLP: "bg-rose-500/20 text-rose-400 border-rose-500/30",
  ML: "bg-purple-500/20 text-purple-400 border-purple-500/30",
  ADMIN: "bg-amber-500/20 text-amber-400 border-amber-500/30",
};

function getAQIColor(aqi: number | null) {
  if (aqi === null) return "#64748b";
  if (aqi <= 50) return "#22c55e";
  if (aqi <= 100) return "#84cc16";
  if (aqi <= 200) return "#eab308";
  if (aqi <= 300) return "#f97316";
  if (aqi <= 400) return "#ef4444";
  return "#991b1b";
}

function getAQILabel(aqi: number | null) {
  if (aqi === null) return "\u2014";
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Satisfactory";
  if (aqi <= 200) return "Moderate";
  if (aqi <= 300) return "Poor";
  if (aqi <= 400) return "Very Poor";
  return "Severe";
}

interface AppShellProps {
  children: React.ReactNode;
  city?: string;
  liveAQI?: number | null;
}

interface SidebarContentProps {
  collapsed: boolean;
  pathname: string;
  city: string;
  onChangeCity: (c: string) => void;
  liveAQI?: number | null;
  aqiColor: string;
  aqiLabel: string;
  timeStr: string;
  dateStr: string;
  online: boolean;
  usingMock: boolean;
  authUser: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  isOfficerOrAbove: boolean;
  theme: "dark" | "light";
  onToggleTheme: () => void;
}

function SidebarContent({
  collapsed,
  pathname,
  city,
  onChangeCity,
  liveAQI,
  aqiColor,
  aqiLabel,
  timeStr,
  dateStr,
  online,
  usingMock,
  authUser,
  onOpenAuth,
  onLogout,
  isOfficerOrAbove,
  theme,
  onToggleTheme,
}: SidebarContentProps) {
  return (
    <div className="flex flex-col h-full">
      <div className={`flex items-center ${collapsed ? "justify-center px-2 py-4" : "gap-3 px-4 py-4"} border-b border-white/5`}>
        <div className="flex-none text-orange-500">
          <Hexagon size={collapsed ? 28 : 24} strokeWidth={1.5} fill="rgba(249,115,22,0.1)" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <div className="font-black text-white text-base tracking-tight leading-none">AETHER</div>
            <div className="text-[10px] text-slate-500 mt-0.5 truncate">Air Quality Intelligence</div>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="mx-3 mt-3 mb-1 p-3 rounded-xl border border-white/6 bg-gradient-to-br from-slate-900/60 to-slate-900/30">
          <div className="flex items-center justify-between mb-1.5">
            <select
              value={city}
              onChange={(e) => onChangeCity(e.target.value)}
              aria-label="Active City"
              className="bg-transparent text-[10px] text-slate-300 font-semibold uppercase tracking-wider focus:outline-none cursor-pointer hover:text-orange-400 transition-colors"
            >
              {SUPPORTED_CITIES.map((c) => (
                <option key={c} value={c} className="bg-gray-900 text-slate-200">
                  {c} AQI
                </option>
              ))}
            </select>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: aqiColor }} />
              <span className="text-[10px] text-slate-400 font-mono" suppressHydrationWarning>{timeStr}</span>
            </span>
          </div>
          {liveAQI !== undefined && liveAQI !== null ? (
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black font-mono text-data" style={{ color: aqiColor }}>{liveAQI}</span>
              <span className="text-xs font-semibold" style={{ color: aqiColor }}>{aqiLabel}</span>
            </div>
          ) : (
            <div className="h-7 skeleton rounded w-20" />
          )}
        </div>
      )}

      {collapsed && (
        <div className="flex flex-col items-center gap-1 py-2 border-b border-white/5">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black" style={{ background: `${aqiColor}22`, color: aqiColor }}>
            {liveAQI ?? "\u2014"}
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-2 px-2 space-y-4 hide-scrollbar">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            {!collapsed && (
              <p className="text-[9px] font-bold uppercase tracking-widest text-slate-600 px-2 mb-1">
                {section.label}
              </p>
            )}
            <div className="space-y-0.5">
              {section.items
                .filter((item) => item.href !== "/operations" || isOfficerOrAbove)
                .map((item) => {
                const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={collapsed ? item.label : undefined}
                    aria-current={pathname === item.href ? "page" : undefined}
                    className={`flex items-center ${collapsed ? "justify-center px-2" : "gap-2.5 px-3"} py-2 rounded-lg text-sm transition-all duration-150 group relative ${
                      isActive
                        ? "bg-orange-500/12 text-orange-400 border border-orange-500/20"
                        : "text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent"
                    }`}
                  >
                    <Icon size={15} strokeWidth={isActive ? 2.2 : 1.8} className="flex-none" />
                    {!collapsed && (
                      <>
                        <span className="flex-1 font-medium text-[13px] truncate">{item.label}</span>
                        {item.badge && (
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${BADGE_COLORS[item.badge] || "bg-slate-700 text-slate-300"}`}>
                            {item.badge}
                          </span>
                        )}
                      </>
                    )}
                    {isActive && (
                      <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-4 bg-orange-500 rounded-r" />
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={`border-t border-white/5 ${collapsed ? "p-2" : "p-3"} space-y-2.5`}>
        {!collapsed ? (
          authUser ? (
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white/[0.03] border border-white/10">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-200 truncate">{authUser.name}</div>
                <div className="text-[9px] uppercase tracking-wider text-orange-400 font-semibold">
                  {authUser.role.replace("_", " ")}
                </div>
              </div>
              <button
                onClick={onLogout}
                className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                title="Sign out"
              >
                <LogOut size={13} />
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-orange-500/15 border border-white/10 hover:border-orange-500/30 text-[11px] font-medium text-slate-300 hover:text-orange-300 transition-colors cursor-pointer"
            >
              <LogIn size={13} />
              <span>Sign In</span>
            </button>
          )
        ) : (
          <div className="flex justify-center">
            {authUser ? (
              <button
                onClick={onLogout}
                className="p-1.5 rounded-md text-orange-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                title={`Signed in as ${authUser.name} (${authUser.role}) — Click to sign out`}
              >
                <ShieldCheck size={14} />
              </button>
            ) : (
              <button
                onClick={onOpenAuth}
                className="p-1.5 rounded-md text-slate-400 hover:text-orange-400 hover:bg-orange-500/10 transition-colors cursor-pointer"
                title="Sign In"
              >
                <LogIn size={14} />
              </button>
            )}
          </div>
        )}

        {!collapsed ? (
          <div className="flex items-center justify-between text-[10px] text-slate-600">
            <span className={`flex items-center gap-1 ${usingMock ? "text-amber-400" : ""}`}>
              {!online ? <WifiOff size={10} className="text-red-500" /> : <Wifi size={10} className={usingMock ? "text-amber-400" : "text-emerald-500"} />}
              {!online ? "Offline" : usingMock ? "Cached / Demo" : "Connected"}
            </span>
            <button
              onClick={onToggleTheme}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-white/10 hover:border-orange-500/40 text-slate-400 hover:text-orange-400 transition-colors cursor-pointer"
              title={theme === "dark" ? "Switch to Light Operational Theme" : "Switch to Dark Control Room Theme"}
            >
              {theme === "dark" ? <Sun size={10} /> : <Moon size={10} />}
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
          </div>
        ) : (
          <div className="flex justify-center">
            {online ? <Wifi size={12} className="text-emerald-500" /> : <WifiOff size={12} className="text-red-500" />}
          </div>
        )}
      </div>
    </div>
  );
}

export function AppShell({ children, city: propCity, liveAQI }: AppShellProps) {
  const pathname = usePathname();
  const { city: ctxCity, setCity, authUser, isOfficerOrAbove } = useAether();
  const city = propCity || ctxCity;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [time, setTime] = useState(new Date());
  const [online, setOnline] = useState(true);
  const [usingMock, setUsingMock] = useState(false);
  const [fetchedAQI, setFetchedAQI] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    const saved = localStorage.getItem("aether_theme");
    if (saved === "light" || saved === "dark") {
      setTheme(saved);
      document.documentElement.setAttribute("data-theme", saved);
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("aether_theme", next);
    document.documentElement.setAttribute("data-theme", next);
  };

  useEffect(() => {
    const onOpenAuth = () => setAuthModalOpen(true);
    window.addEventListener("aether:open-auth", onOpenAuth);
    return () => window.removeEventListener("aether:open-auth", onOpenAuth);
  }, []);

  useEffect(() => {
    setUsingMock(isUsingMockData());
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<{ isMock: boolean }>).detail;
      if (detail) setUsingMock(detail.isMock);
    };
    window.addEventListener("aether:data-mode", onMode);
    return () => window.removeEventListener("aether:data-mode", onMode);
  }, []);

  useEffect(() => {
    if (liveAQI !== undefined && liveAQI !== null) return;
    let active = true;
    setFetchedAQI(null);
    api.liveAQI(city)
      .then((pts) => {
        if (!active) return;
        const valid = pts.filter((p) => p.aqi !== null && p.aqi !== undefined);
        if (valid.length > 0) {
          setFetchedAQI(Math.round(valid.reduce((s, p) => s + (p.aqi || 0), 0) / valid.length));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [city, liveAQI]);

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    if (typeof window !== "undefined") {
      const path = pathname.split("/").filter(Boolean)[0] || "Home";
      const formatted = path.charAt(0).toUpperCase() + path.slice(1);
      const titleName = formatted === "Home" ? "Urban Environmental Intelligence" : formatted;
      document.title = `${titleName} | AETHER`;
    }
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    // Trigger window resize event repeatedly during transition to ensure Leaflet maps and charts scale smoothly
    const startTime = Date.now();
    const interval = setInterval(() => {
      window.dispatchEvent(new Event("resize"));
      if (Date.now() - startTime > 400) {
        clearInterval(interval);
      }
    }, 16); // ~60fps
    return () => clearInterval(interval);
  }, [collapsed]);

  const resolvedAQI = liveAQI ?? fetchedAQI;
  const aqiColor = getAQIColor(resolvedAQI);
  const aqiLabel = getAQILabel(resolvedAQI);
  const timeStr = time.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const dateStr = time.toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <div className="flex h-screen bg-gray-950 overflow-hidden">
      <aside
        className={`relative hidden md:flex flex-col flex-none transition-all duration-300 ease-in-out app-sidebar ${
          collapsed ? "w-[56px]" : "w-[220px]"
        }`}
      >
        <SidebarContent
          collapsed={collapsed}
          pathname={pathname}
          city={city}
          onChangeCity={setCity}
          liveAQI={resolvedAQI}
          aqiColor={aqiColor}
          aqiLabel={aqiLabel}
          timeStr={timeStr}
          dateStr={dateStr}
          online={online}
          usingMock={usingMock}
          authUser={authUser}
          onOpenAuth={() => setAuthModalOpen(true)}
          onLogout={logoutUser}
          isOfficerOrAbove={isOfficerOrAbove}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <button
          onClick={() => setCollapsed((current) => !current)}
          className="absolute top-1/2 -right-3.5 -translate-y-1/2 hidden md:flex w-7 h-7 rounded-full border border-orange-500/40 bg-gray-900 hover:bg-orange-500 text-orange-400 hover:text-white items-center justify-center transition-all z-50 shadow-lg shadow-orange-500/10 cursor-pointer"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight size={14} strokeWidth={2.5} /> : <ChevronLeft size={14} strokeWidth={2.5} />}
        </button>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-[10000] md:hidden">
          <div className="absolute inset-0 bg-black/75 backdrop-blur-md" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-[260px] app-sidebar flex flex-col shadow-2xl z-[10001] bg-gray-950 border-r border-white/10">
            <SidebarContent
              collapsed={false}
              pathname={pathname}
              city={city}
              onChangeCity={setCity}
              liveAQI={resolvedAQI}
              aqiColor={aqiColor}
              aqiLabel={aqiLabel}
              timeStr={timeStr}
              dateStr={dateStr}
              online={online}
              usingMock={usingMock}
              authUser={authUser}
              onOpenAuth={() => { setMobileOpen(false); setAuthModalOpen(true); }}
              onLogout={logoutUser}
              isOfficerOrAbove={isOfficerOrAbove}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 right-3 p-2 rounded-lg bg-red-500/20 text-red-400 border border-red-500/30 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
              title="Close menu"
            >
              <X size={16} strokeWidth={2.5} />
            </button>
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="flex md:hidden items-center gap-2 px-3 py-2.5 border-b border-white/10 bg-gray-950/95 backdrop-blur-xl flex-none z-[1100]">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-xl bg-orange-500/20 text-orange-400 border border-orange-500/30 hover:bg-orange-500 hover:text-white transition-all shadow-md flex items-center justify-center cursor-pointer active:scale-95"
            title="Open menu"
            aria-label="Open menu"
          >
            <Menu size={18} strokeWidth={2.5} />
          </button>
          <Link href="/" className="flex items-center gap-1.5 flex-1 min-w-0">
            <Hexagon size={18} className="text-orange-500 shrink-0" strokeWidth={2} fill="rgba(249,115,22,0.15)" />
            <span className="font-black text-white text-sm tracking-tight truncate">AETHER</span>
          </Link>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="Select City"
            className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer"
          >
            {SUPPORTED_CITIES.map((c) => (
              <option key={c} value={c} className="bg-gray-950">{c}</option>
            ))}
          </select>
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-orange-400 cursor-pointer"
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          {resolvedAQI !== null && resolvedAQI !== undefined && (
            <span className="text-[11px] font-black px-2 py-1 rounded-lg border font-mono shadow-sm shrink-0" style={{ color: aqiColor, background: `${aqiColor}18`, borderColor: `${aqiColor}44` }}>
              {resolvedAQI}
            </span>
          )}
        </div>

        {/* ── Desktop / Laptop Top Context & Quick-Jump Bar ── */}
        <header className="hidden md:flex items-center justify-between gap-4 px-5 py-2 border-b border-white/10 bg-gray-950/90 backdrop-blur-md flex-none z-[900]">
          <div className="flex items-center gap-2 text-xs">
            <Link href="/" className="text-slate-400 hover:text-white font-medium transition-colors">
              AETHER
            </Link>
            <span className="text-slate-600">/</span>
            <span className="font-semibold text-white">
              {pathname === "/"
                ? "Overview"
                : pathname.startsWith("/dashboard")
                  ? "Live Air Map"
                  : pathname.startsWith("/operations")
                    ? "Operations & Dispatch"
                    : pathname.startsWith("/analytics")
                      ? "Analytics & Forecast"
                      : pathname.startsWith("/citizen")
                        ? "Citizen & Advisory Hub"
                        : pathname.replace("/", "")}
            </span>
            {resolvedAQI !== null && resolvedAQI !== undefined && (
              <span
                className="ml-2 text-[11px] font-mono font-bold px-2 py-0.5 rounded-full border"
                style={{ color: aqiColor, background: `${aqiColor}15`, borderColor: `${aqiColor}38` }}
              >
                {city} · AQI {resolvedAQI} ({aqiLabel})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg bg-white/[0.03] border border-white/10 p-0.5">
              {SUPPORTED_CITIES.map((c) => (
                <button
                  key={c}
                  onClick={() => setCity(c)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    city === c
                      ? "bg-orange-500/20 text-orange-400 font-semibold"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <button
              onClick={toggleTheme}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 hover:border-orange-500/40 text-[11px] text-slate-300 hover:text-orange-400 transition-colors cursor-pointer"
              title={theme === "dark" ? "Switch to Light Operational Theme" : "Switch to Dark Control Room Theme"}
            >
              {theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            {authUser ? (
              <span className="text-[11px] px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10 text-slate-200 font-medium">
                {authUser.name} · <span className="text-orange-400 uppercase text-[10px]">{authUser.role.replace("_", " ")}</span>
              </span>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-semibold text-orange-300 cursor-pointer"
              >
                <LogIn size={12} />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-16 md:pb-0">
          <PageTransition
            key={pathname}
            className={pathname.startsWith("/dashboard") ? "h-full w-full" : "min-h-full w-full"}
          >
            {children}
          </PageTransition>
        </main>

        {/* ── Mobile Bottom Navigation Bar (Phone Screens) ── */}
        <nav
          aria-label="Mobile Navigation"
          className="fixed bottom-0 left-0 right-0 z-[9999] md:hidden bg-gray-950/95 backdrop-blur-xl border-t border-white/10 px-1.5 pt-1.5 pb-[max(0.35rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-2xl pointer-events-auto"
        >
          {[
            { href: "/", icon: Home, label: "Home" },
            { href: "/dashboard", icon: LayoutDashboard, label: "Map" },
            ...(isOfficerOrAbove ? [{ href: "/operations", icon: Shield, label: "Ops" }] : []),
            { href: "/analytics", icon: BarChart2, label: "Analytics" },
            { href: "/citizen", icon: Users, label: "Citizen" },
          ].map((navItem) => {
            const isActive = pathname === navItem.href || (navItem.href !== "/" && pathname.startsWith(navItem.href));
            const IconComponent = navItem.icon;
            return (
              <Link
                key={navItem.href}
                href={navItem.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl transition-colors ${
                  isActive
                    ? "text-orange-400 bg-orange-500/10 font-bold"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <IconComponent size={18} strokeWidth={isActive ? 2.5 : 1.8} />
                <span className="text-[10px] font-medium tracking-tight">{navItem.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
