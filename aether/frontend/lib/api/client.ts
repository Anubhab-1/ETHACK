import { getMockFallbackData } from "./mockFallback";

export let API_BASE = "";

if (typeof window !== "undefined") {
  const hostname = window.location.hostname;
  const isLocalIp =
    /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(hostname) ||
    hostname.startsWith("127.0.0.");

  if (process.env.NEXT_PUBLIC_API_URL) {
    API_BASE = process.env.NEXT_PUBLIC_API_URL;
  } else if (isLocalIp) {
    API_BASE = `http://${hostname}:8000`;
  } else {
    API_BASE = process.env.NODE_ENV === "development" ? "http://localhost:8000" : "";
  }
} else {
  API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
}

API_BASE = API_BASE.replace(/\/$/, "");

let isBackendOffline = false;
let lastOfflineCheck = 0;
const OFFLINE_PROBE_INTERVAL = 25000;
let _usingMockData = false;

export function isUsingMockData(): boolean {
  return _usingMockData;
}

function setMockMode(val: boolean) {
  if (_usingMockData !== val) {
    _usingMockData = val;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("aether:data-mode", { detail: { isMock: val } }));
    }
  }
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit,
  timeoutMs = 12000
): Promise<T> {
  const isOfflineWindow =
    isBackendOffline && Date.now() - lastOfflineCheck < OFFLINE_PROBE_INTERVAL;

  if (isOfflineWindow) {
    const immediateMock = getMockFallbackData<T>(path, options);
    if (immediateMock !== undefined) {
      setMockMode(true);
      return immediateMock;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const token =
    typeof window !== "undefined" ? localStorage.getItem("aether_auth_token") : null;
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options?.headers,
      },
    });
    if (!res.ok) {
      throw new Error(`API error ${res.status}`);
    }
    isBackendOffline = false;
    setMockMode(false);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof TypeError) {
      isBackendOffline = true;
      lastOfflineCheck = Date.now();
    }
    console.warn(`[AETHER API] Call to ${path} failed, using fallback:`, err);
    const fallback = getMockFallbackData<T>(path, options);
    if (fallback !== undefined) {
      setMockMode(true);
      return fallback;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
