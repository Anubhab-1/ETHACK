"use client";

import Link from "next/link";
import { WifiOff, RefreshCw, Home, Map } from "lucide-react";

export default function OfflinePage() {
  return (
    <main className="min-h-screen bg-surface text-text-primary flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-border-subtle bg-surface-2 p-6 text-center space-y-4 shadow-xl">
        <div className="w-12 h-12 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center mx-auto">
          <WifiOff className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold">You are offline</h1>
          <p className="text-xs text-text-muted leading-relaxed">
            AETHER could not reach the live telemetry network. Cached pages and your saved Exposure Twin profile remain available when you reconnect.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border-subtle bg-surface-elevated text-xs font-medium text-text-primary"
          >
            <Map className="w-3.5 h-3.5 text-orange-500" />
            <span>Dashboard</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border-subtle bg-surface-elevated text-xs font-medium text-text-primary"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
