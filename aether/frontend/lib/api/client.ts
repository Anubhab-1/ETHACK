import { getMockFallbackData } from "./mockFallback";

export let API_BASE = "";

export const BACKEND_WS_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.AETHER_BACKEND_URL ||
  "http://127.0.0.1:8000"
)
  .replace(/\/$/, "")
  .replace(/^http/, "ws");

if (typeof window === "undefined") {
  API_BASE = (
    process.env.AETHER_BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/$/, "");
}

export function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("aether_csrf="));
  return match ? decodeURIComponent(match.split("=")[1] || "") : null;
}

let isBackendOffline = false;
let lastOfflineCheck = 0;
const OFFLINE_PROBE_INTERVAL = 25000;
let _usingMockData = false;

export type MockSource = "heatmap" | "liveAQI" | "forecast" | "reports" | "enforcement" | "other";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message?: string) {
    super(message || `API error ${status}`);
    this.status = status;
  }
}

const GET_CACHE_TTL_MS = 20000;
const _getCache = new Map<string, { data: unknown; expiresAt: number }>();
const _inFlight = new Map<string, Promise<unknown>>();
const _mockSources = new Set<MockSource>();
let _probeTimer: ReturnType<typeof setTimeout> | null = null;
let _probeAttempts = 0;

function resolveSource(path: string): MockSource {
  if (path.includes("/api/aqi/heatmap")) return "heatmap";
  if (path.includes("/api/aqi/live")) return "liveAQI";
  if (path.includes("/api/forecast")) return "forecast";
  if (path.includes("/api/reports")) return "reports";
  if (path.includes("/api/enforcement")) return "enforcement";
  return "other";
}

export function isDemoEnvironment(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === "true";
}

export function isUsingMockData(): boolean {
  return isDemoEnvironment() && (_mockSources.size > 0 || _usingMockData);
}

export function isSourceMock(source: MockSource): boolean {
  return _mockSources.has(source);
}

export function getMockSources(): MockSource[] {
  return Array.from(_mockSources);
}

function scheduleRecoveryProbe() {
  if (typeof window === "undefined" || _probeTimer || _mockSources.size === 0 || _probeAttempts >= 4) {
    return;
  }
  _probeTimer = setTimeout(async () => {
    _probeTimer = null;
    _probeAttempts += 1;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch(`${API_BASE}/api/health/data-sources`, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        isBackendOffline = false;
        _probeAttempts = 0;
        _getCache.clear();
        window.dispatchEvent(new CustomEvent("aether:backend-recovered"));
        return;
      }
    } catch {
      // Backend still waking
    }
    if (_mockSources.size > 0 && _probeAttempts < 4) scheduleRecoveryProbe();
  }, 10000);
}

function setSourceMockMode(source: MockSource, val: boolean) {
  const prevAll = _mockSources.size > 0;
  const prevSource = _mockSources.has(source);
  if (val) {
    _mockSources.add(source);
    scheduleRecoveryProbe();
  } else {
    _mockSources.delete(source);
    if (_mockSources.size === 0) _probeAttempts = 0;
  }
  const nextAll = _mockSources.size > 0;
  _usingMockData = nextAll;
  if (typeof window !== "undefined" && (prevAll !== nextAll || prevSource !== val)) {
    window.dispatchEvent(
      new CustomEvent("aether:data-mode", {
        detail: { isMock: nextAll, sources: Array.from(_mockSources) },
      })
    );
  }
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit,
  timeoutMs = 12000
): Promise<T> {
  const method = (options?.method || "GET").toUpperCase();
  const isGet = method === "GET";

  const source = resolveSource(path);

  if (!isGet) {
    // Invalidate cached GET reads after any mutation
    _getCache.clear();
  } else {
    const cached = _getCache.get(path);
    if (cached && cached.expiresAt > Date.now()) {
      setSourceMockMode(source, false);
      return cached.data as T;
    }
    const existing = _inFlight.get(path);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const isOfflineWindow =
    isBackendOffline && Date.now() - lastOfflineCheck < OFFLINE_PROBE_INTERVAL;

  if (isGet && isDemoEnvironment() && isOfflineWindow) {
    const immediateMock = getMockFallbackData<T>(path, options);
    if (immediateMock !== undefined) {
      setSourceMockMode(source, true);
      return immediateMock;
    }
  }

  const runRequest = async (): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const csrf = !isGet ? getCsrfToken() : null;
    try {
      let res = await fetch(`${API_BASE}${path}`, {
        ...options,
        credentials: "include",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          ...options?.headers,
        },
      });
      if (
        res.status === 401 &&
        typeof window !== "undefined" &&
        !path.startsWith("/api/auth/")
      ) {
        const refreshCsrf = getCsrfToken();
        const refreshRes = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: refreshCsrf ? { "X-CSRF-Token": refreshCsrf } : {},
        });
        if (refreshRes.ok) {
          const nextCsrf = !isGet ? getCsrfToken() : null;
          res = await fetch(`${API_BASE}${path}`, {
            ...options,
            credentials: "include",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              ...(nextCsrf ? { "X-CSRF-Token": nextCsrf } : {}),
              ...options?.headers,
            },
          });
        }
      }
      if (!res.ok) {
        let detail = `API error ${res.status}`;
        try {
          const body = await res.json();
          if (body?.detail) {
            detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
          }
        } catch {
          // ignore non-JSON error bodies
        }
        throw new ApiError(res.status, detail);
      }
      isBackendOffline = false;
      setSourceMockMode(source, false);
      const data = (await res.json()) as T;
      if (isGet) {
        _getCache.set(path, { data, expiresAt: Date.now() + GET_CACHE_TTL_MS });
      }
      return data;
    } catch (err) {
      const isNetworkOrTimeout =
        err instanceof TypeError ||
        (typeof DOMException !== "undefined" && err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");
      const isServerError = err instanceof ApiError && err.status >= 500;

      if (isNetworkOrTimeout) {
        isBackendOffline = true;
        lastOfflineCheck = Date.now();
      }
      if (isGet && isDemoEnvironment() && (isNetworkOrTimeout || isServerError)) {
        console.warn(`[AETHER DEMO] GET ${path} using dedicated demo fallback:`, err);
        const fallback = getMockFallbackData<T>(path, options);
        if (fallback !== undefined) {
          setSourceMockMode(source, true);
          return fallback;
        }
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (isGet) {
        _inFlight.delete(path);
      }
    }
  };

  const promise = runRequest();
  if (isGet) {
    _inFlight.set(path, promise);
  }
  return promise;
}
