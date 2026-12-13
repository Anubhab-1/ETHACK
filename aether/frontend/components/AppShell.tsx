"use client";
/**
 * AETHER — AppShell
 * Persistent collapsible sidebar + topbar wrapper for all inner pages.
 * Replaces the one-off navigation each page currently builds independently.
 */

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, isDemoEnvironment, getMockSources, isUsingMockData, isSourceMock, MockSource, logoutUser, AuthUser } from "@/lib/api";
import { useAether, SUPPORTED_CITIES } from "@/lib/AetherContext";
import { AvatarMenu } from "@/components/AvatarMenu";
import { AtmosphericBackdrop } from "@/components/AtmosphericBackdrop";
import { PageTransition } from "@/components/MotionPrimitives";
import { getAQITextColor } from "@/lib/aqi-colors";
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
  Bookmark,
  Settings,
  ShieldAlert,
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
        { href: "/account", icon: Settings, label: "Account & Prefs", shortLabel: "Account" },
        { href: "/admin", icon: ShieldAlert, label: "Admin", shortLabel: "Admin", badge: "ADMIN" },
      ],
    },
  ];

const BADGE_COLORS: Record<string, string> = {
  LIVE: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border-emerald-500/35",
  AI: "bg-blue-500/15 text-blue-900 dark:text-blue-300 border-blue-500/35",
  NLP: "bg-rose-500/15 text-rose-900 dark:text-rose-300 border-rose-500/35",
  ML: "bg-purple-500/15 text-purple-900 dark:text-purple-300 border-purple-500/35",
  ADMIN: "bg-amber-500/15 text-amber-900 dark:text-amber-300 border-amber-500/35",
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
  headerActions?: React.ReactNode;
}

interface SidebarContentProps {
  collapsed: boolean;
  pathname: string;
  city: string;
  onChangeCity: (c: string) => void;
  liveAQI?: number | null;
  aqiColor: string;
  aqiTextColor: string;
  aqiLabel: string;
  timeStr: string;
  dateStr: string;
  online: boolean;
  usingMock: boolean;
  authUser: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  isOfficerOrAbove: boolean;
  isCommissioner: boolean;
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
  aqiTextColor,
  aqiLabel,
  timeStr,
  dateStr,
  online,
  usingMock,
  authUser,
  onOpenAuth,
  onLogout,
  isOfficerOrAbove,
  isCommissioner,
  theme,
  onToggleTheme,
}: SidebarContentProps) {
  return (
    <div className="flex flex-col h-full">
      <div className={`flex items-center ${collapsed ? "justify-center px-2 py-4" : "gap-3 px-4 py-4"} border-b border-border-subtle`}>
        <div className="flex-none text-orange-500">
          <Hexagon size={collapsed ? 28 : 24} strokeWidth={1.5} fill="rgba(249,115,22,0.1)" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <div className="font-display font-black text-text-primary text-base tracking-tight leading-none">AETHER</div>
            <div className="text-[10px] text-text-muted mt-0.5 truncate">Air Quality Intelligence</div>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="mx-3 mt-3 mb-1 p-3 rounded-xl border border-border-subtle bg-surface-elevated">
          <div className="flex items-center justify-between mb-1.5">
            <select
              value={city}
              onChange={(e) => onChangeCity(e.target.value)}
              aria-label="Active City"
              className="bg-transparent text-[10px] text-text-secondary font-semibold uppercase tracking-wider focus:outline-none cursor-pointer hover:text-orange-500 transition-colors"
            >
              {SUPPORTED_CITIES.map((c) => (
                <option key={c} value={c} className="bg-surface-2 text-text-primary">
                  {c} AQI
                </option>
              ))}
            </select>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: aqiColor }} />
              <span className="text-[10px] text-text-muted font-mono" suppressHydrationWarning>{timeStr}</span>
            </span>
          </div>
          {liveAQI !== undefined && liveAQI !== null ? (
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black font-mono text-data" style={{ color: aqiTextColor }}>{liveAQI}</span>
              <span className="text-xs font-semibold" style={{ color: aqiTextColor }}>{aqiLabel}</span>
            </div>
          ) : (
            <div className="h-7 skeleton rounded w-20" />
          )}
        </div>
      )}

      {collapsed && (
        <div className="flex flex-col items-center gap-1 py-2 border-b border-border-subtle">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black font-mono" style={{ background: `${aqiColor}22`, color: aqiTextColor }}>
            {liveAQI ?? "\u2014"}
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-2 px-2 space-y-4 hide-scrollbar">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            {!collapsed && (
              <p className="text-[9px] font-bold uppercase tracking-widest text-text-muted px-2 mb-1">
                {section.label}
              </p>
            )}
            <div className="space-y-0.5">
              {section.items
                .filter((item) => {
                  if (item.href === "/operations") return isOfficerOrAbove;
                  if (item.href === "/admin") return isCommissioner;
                  return true;
                })
                .map((item) => {
                  const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      aria-current={pathname === item.href ? "page" : undefined}
                      className={`flex items-center ${collapsed ? "justify-center px-2" : "gap-2.5 px-3"} py-2 rounded-lg text-sm transition-all duration-150 group relative ${isActive
                        ? "bg-orange-500/12 text-orange-800 dark:text-orange-400 border border-orange-500/30"
                        : "text-text-muted hover:text-text-primary hover:bg-surface-elevated border border-transparent"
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

      <div className={`border-t border-border-subtle ${collapsed ? "p-2" : "p-3"} space-y-2.5`}>
        {!collapsed ? (
          authUser ? (
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-surface-elevated border border-border-subtle">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-text-primary truncate">{authUser.name}</div>
                <div className="text-[9px] uppercase tracking-wider text-orange-500 font-semibold">
                  {authUser.role.replace("_", " ")}
                </div>
              </div>
              <button
                onClick={onLogout}
                className="p-1.5 rounded-md text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                title="Sign out"
              >
                <LogOut size={13} />
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-orange-500/15 border border-border-subtle hover:border-orange-500/35 text-[11px] font-medium text-text-secondary hover:text-orange-500 transition-colors cursor-pointer"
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
          <div className="flex items-center justify-between text-[10px] text-text-muted">
            <span className={`flex items-center gap-1 ${usingMock ? "text-amber-700 dark:text-amber-400" : ""}`}>
              {!online ? <WifiOff size={10} className="text-red-500" /> : <Wifi size={10} className={usingMock ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"} />}
              {!online ? "Offline" : usingMock ? "Cached / Demo" : "Connected"}
            </span>
            <button
              onClick={onToggleTheme}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-border-subtle hover:border-orange-500/40 text-text-secondary hover:text-orange-800 dark:hover:text-orange-400 transition-colors cursor-pointer"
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

export function AppShell({ children, city: propCity, liveAQI, headerActions }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { city: ctxCity, setCity, savedLocations, toggleSavedLocation, authUser, isOfficerOrAbove, isCommissioner } = useAether();
  const city = propCity || ctxCity;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [time, setTime] = useState(new Date());
  const [online, setOnline] = useState(true);
  const demoEnv = isDemoEnvironment();
  const [usingMock, setUsingMock] = useState(false);
  const [usingMockLive, setUsingMockLive] = useState(false);
  const [mockSources, setMockSources] = useState<MockSource[]>([]);
  const [fetchedAQI, setFetchedAQI] = useState<number | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    const saved = localStorage.getItem("aether_theme");
    const resolved =
      saved === "light" || saved === "dark"
        ? saved
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setTheme(resolved);
    document.documentElement.setAttribute("data-theme", resolved);
    document.documentElement.classList.toggle("dark", resolved === "dark");
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("aether_theme", next);
    document.documentElement.setAttribute("data-theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", next === "dark" ? "#030712" : "#f1f5f9");
    }
  };

  useEffect(() => {
    setUsingMock(isUsingMockData());
    setUsingMockLive(isSourceMock("liveAQI"));
    setMockSources(getMockSources());
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<{ isMock: boolean; sources?: MockSource[] }>).detail;
      if (detail) {
        setUsingMock(detail.isMock);
        setMockSources(detail.sources || getMockSources());
        setUsingMockLive(detail.sources ? detail.sources.includes("liveAQI") : detail.isMock);
      }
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
      .catch(() => { });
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
  const aqiTextColor = getAQITextColor(resolvedAQI);
  const aqiLabel = getAQILabel(resolvedAQI);
  const timeStr = time.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const dateStr = time.toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <div className="flex h-[100dvh] bg-surface text-text-primary overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[9999] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-orange-600 focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>
      <aside
        className={`relative hidden md:flex flex-col flex-none transition-all duration-300 ease-in-out app-sidebar ${collapsed ? "w-[56px]" : "w-[220px]"
          }`}
      >
        <SidebarContent
          collapsed={collapsed}
          pathname={pathname}
          city={city}
          onChangeCity={setCity}
          liveAQI={resolvedAQI}
          aqiColor={aqiColor}
          aqiTextColor={aqiTextColor}
          aqiLabel={aqiLabel}
          timeStr={timeStr}
          dateStr={dateStr}
          online={online}
          usingMock={usingMock}
          authUser={authUser}
          onOpenAuth={() => router.push(`/login?next=${encodeURIComponent(pathname)}`)}
          onLogout={logoutUser}
          isOfficerOrAbove={isOfficerOrAbove}
          isCommissioner={isCommissioner}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <button
          onClick={() => setCollapsed((current) => !current)}
          className="absolute top-1/2 -right-3.5 -translate-y-1/2 hidden md:flex w-7 h-7 rounded-full border border-border-hover bg-surface-2 hover:bg-orange-500 hover:border-orange-500 text-orange-500 hover:text-white items-center justify-center transition-all z-50 shadow-md cursor-pointer"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight size={14} strokeWidth={2.5} /> : <ChevronLeft size={14} strokeWidth={2.5} />}
        </button>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-[10000] md:hidden">
          <div className="absolute inset-0 bg-black/75 backdrop-blur-md" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-[260px] app-sidebar flex flex-col shadow-2xl z-[10001] bg-surface-2 border-r border-border-subtle">
            <SidebarContent
              collapsed={false}
              pathname={pathname}
              city={city}
              onChangeCity={setCity}
              liveAQI={resolvedAQI}
              aqiColor={aqiColor}
              aqiTextColor={aqiTextColor}
              aqiLabel={aqiLabel}
              timeStr={timeStr}
              dateStr={dateStr}
              online={online}
              usingMock={usingMock}
              authUser={authUser}
              onOpenAuth={() => { setMobileOpen(false); router.push(`/login?next=${encodeURIComponent(pathname)}`); }}
              onLogout={logoutUser}
              isOfficerOrAbove={isOfficerOrAbove}
          isCommissioner={isCommissioner}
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
        <div className="flex md:hidden items-center gap-2 px-3 py-2.5 border-b border-border-subtle bg-surface-2 backdrop-blur-xl flex-none z-[1100]">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-xl bg-orange-500/15 text-orange-500 border border-orange-500/30 hover:bg-orange-500 hover:text-white transition-all shadow-sm flex items-center justify-center cursor-pointer active:scale-95"
            title="Open menu"
            aria-label="Open menu"
          >
            <Menu size={18} strokeWidth={2.5} />
          </button>
          <Link href="/" className="flex items-center gap-1.5 flex-1 min-w-0">
            <Hexagon size={18} className="text-orange-500 shrink-0" strokeWidth={2} fill="rgba(249,115,22,0.15)" />
            <span className="font-display font-black text-text-primary text-sm tracking-tight truncate">AETHER</span>
          </Link>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="Select City"
            className="px-2 py-1 rounded-lg bg-surface-elevated border border-border-subtle text-[11px] font-medium text-text-primary cursor-pointer"
          >
            {SUPPORTED_CITIES.map((c) => (
              <option key={c} value={c} className="bg-surface-2 text-text-primary">{c}</option>
            ))}
          </select>
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg border border-border-subtle text-text-secondary hover:text-orange-500 cursor-pointer"
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          {resolvedAQI !== null && resolvedAQI !== undefined && (
            <span
              title={usingMockLive ? "Demo data, live feed unavailable" : `${city} live AQI`}
              className={`text-[11px] font-black px-2 py-1 rounded-lg border font-mono shadow-sm shrink-0 ${usingMockLive ? "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300" : ""}`}
              style={usingMockLive ? undefined : { color: aqiTextColor, background: `${aqiColor}18`, borderColor: `${aqiColor}44` }}
            >
              {usingMockLive ? `${resolvedAQI} · Demo` : resolvedAQI}
            </span>
          )}
        </div>
        {headerActions && (
          <div className="flex md:hidden items-center gap-1.5 px-3 py-1.5 border-b border-border-subtle bg-surface-2/95 overflow-x-auto hide-scrollbar flex-none z-[1050]">
            {headerActions}
          </div>
        )}

        {/* ── Desktop / Laptop Top Context & Quick-Jump Bar ── */}
        <header className="hidden md:flex items-center justify-between gap-1.5 lg:gap-2 px-2 lg:px-4 py-2 border-b border-border-subtle bg-surface-2 backdrop-blur-md flex-none z-[900]">
          <div className="flex items-center gap-1.5 lg:gap-2 text-xs shrink-0 min-w-0">
            <Link href="/" className="hidden xl:inline text-text-muted hover:text-text-primary font-medium transition-colors whitespace-nowrap">
              AETHER
            </Link>
            <span className="hidden xl:inline text-text-muted">/</span>
            <span className="hidden lg:inline font-semibold text-text-primary whitespace-nowrap">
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
                title={usingMockLive ? "Demo data, live feed unavailable" : `${city} live AQI`}
                className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-bold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${usingMockLive ? "border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300" : ""}`}
                style={usingMockLive ? undefined : { color: aqiTextColor, background: `${aqiColor}18`, borderColor: `${aqiColor}38` }}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${usingMockLive ? "bg-amber-500" : ""}`} style={usingMockLive ? undefined : { background: aqiColor }} aria-hidden="true" />
                <span>{usingMockLive ? `Demo data · ${city} · ${resolvedAQI} (${aqiLabel})` : `${city} · ${resolvedAQI} (${aqiLabel})`}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 lg:gap-1.5 shrink-0">
            {headerActions && (
              <div className="flex items-center gap-1">
                {headerActions}
              </div>
            )}
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              aria-label="Select city"
              className="xl:hidden px-1.5 lg:px-2 py-1 rounded-lg bg-surface-elevated border border-border-subtle text-[11px] font-medium text-text-primary cursor-pointer"
            >
              {SUPPORTED_CITIES.map((c) => (
                <option key={c} value={c} className="bg-surface-2 text-text-primary">{c}</option>
              ))}
            </select>
            <div className="hidden xl:flex items-center rounded-lg bg-surface-elevated border border-border-subtle p-0.5">
              {SUPPORTED_CITIES.map((c) => (
                <button
                  key={c}
                  onClick={() => setCity(c)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${city === c
                    ? "bg-orange-500/20 text-orange-800 dark:text-orange-400 font-semibold"
                    : "text-text-muted hover:text-text-primary"
                    }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <button
              onClick={() => toggleSavedLocation(city)}
              aria-label={savedLocations.includes(city) ? `Remove ${city} from saved locations` : `Save ${city} to saved locations`}
              aria-pressed={savedLocations.includes(city)}
              title={savedLocations.includes(city) ? `${city} saved` : `Save ${city}`}
              className={`flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                savedLocations.includes(city)
                  ? "border-orange-500/40 bg-orange-500/15 text-orange-700 dark:text-orange-300"
                  : "border-border-subtle text-text-muted hover:text-text-primary"
              }`}
            >
              <Bookmark size={12} fill={savedLocations.includes(city) ? "currentColor" : "none"} />
            </button>
            <button
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to Light Operational Theme" : "Switch to Dark Control Room Theme"}
              className="flex items-center gap-1 px-1.5 lg:px-2 py-1 rounded-lg border border-border-subtle hover:border-orange-500/40 text-[11px] text-text-secondary hover:text-orange-800 dark:hover:text-orange-400 transition-colors cursor-pointer whitespace-nowrap active:scale-[0.98]"
              title={theme === "dark" ? "Switch to Light Operational Theme" : "Switch to Dark Control Room Theme"}
            >
              {theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
              <span className="hidden lg:inline">{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            {authUser ? (
              <AvatarMenu />
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(pathname)}`}
                aria-label="Sign in"
                title="Sign in"
                className="flex items-center gap-1 px-1.5 lg:px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-semibold text-orange-800 dark:text-orange-400 whitespace-nowrap active:scale-[0.98]"
              >
                <LogIn size={12} />
                <span className="hidden lg:inline">Sign in</span>
              </Link>
            )}
          </div>
        </header>

        {!online && (
          <div role="status" className="px-4 py-1.5 bg-amber-500/15 border-b border-amber-500/30 text-amber-900 dark:text-amber-300 text-xs font-medium flex items-center justify-center gap-2">
            <WifiOff size={13} />
            <span>You appear to be offline — showing cached telemetry where available.</span>
          </div>
        )}
        {(demoEnv || usingMock) && (
          <div role="status" className="px-4 py-1.5 bg-amber-500/20 border-b border-amber-500/40 text-amber-950 dark:text-amber-200 text-xs font-semibold flex items-center justify-center gap-2">
            <span>DEMO ENVIRONMENT ACTIVE — Displaying synthetic / illustrative data{mockSources.length > 0 ? ` (${mockSources.join(", ")})` : ""}. Not live municipal telemetry.</span>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-16 md:pb-0 focus:outline-none">
          {!pathname.startsWith("/dashboard") && (
            <div aria-hidden="true" className="pointer-events-none sticky top-0 h-0 z-0 overflow-visible">
              <div className="relative h-[420px] w-full overflow-hidden">
                <AtmosphericBackdrop
                  variant="ambient"
                  city={city}
                  aqi={resolvedAQI ?? null}
                  windSpeed={null}
                  color={aqiColor}
                  isDark={theme === "dark"}
                />
              </div>
            </div>
          )}
          <PageTransition
            key={pathname}
            className={pathname.startsWith("/dashboard") ? "relative z-10 h-full w-full" : "relative z-10 min-h-full w-full"}
          >
            {children}
          </PageTransition>
        </main>

        {/* ── Mobile Bottom Navigation Bar (Phone Screens) ── */}
        <nav
          aria-label="Mobile Navigation"
          className="fixed bottom-0 left-0 right-0 z-[9999] md:hidden bg-surface-2 backdrop-blur-xl border-t border-border-subtle px-1.5 pt-1.5 pb-[max(0.35rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-2xl pointer-events-auto"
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
                className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl transition-colors ${isActive
                  ? "text-orange-500 bg-orange-500/10 font-bold"
                  : "text-text-muted hover:text-text-primary"
                  }`}
              >
                <IconComponent size={18} strokeWidth={isActive ? 2.5 : 1.8} />
                <span className="text-[10px] font-medium tracking-tight">{navItem.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
